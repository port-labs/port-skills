// Turns Port's lists into what the panel shows. It only reads (send.ts is the one file that changes something), and knows
// nothing about Claude Code: `call` is one Port tool call.
import type { Data, Gate, Item, Line, Part, Region, Scope } from '../types';
import { isSafeId, isSameText, readProblem, readableProgress, shortName, tidy, titleOrId } from './port-text';
import { STATE } from './theme';

// Loading and looking never change anything, because nothing outside this list is called for them.
export const READS: ReadonlySet<string> = new Set([
	'describe_user_details',
	'list_entities',
	'get_work_item',
	'simulate_blueprint_permissions',
]);
export type Call = (tool: string, args: Record<string, unknown>) => Promise<any>;
export const onlyReads =
	(call: Call): Call =>
	async (tool, args) => {
		if (!READS.has(tool)) throw new Error(`${tool} is not a read`);
		return call(tool, args);
	};
// The roles that may answer an item, by item and version, so each one is read once.
export type RoleCache = Map<string, string[]>;
type Connected = { isConnected: true; server: string } | { isConnected: false; reason: string; message: string };

// Which Port to read. A person has one of them, rarely both, and at first neither.
export function pick(links: Record<Region, Connected>, saved?: Region): Scope | Gate {
	const at = (region: Region): Scope | null => {
		const l = links[region];
		return l.isConnected ? { server: l.server, region } : null;
	};
	const eu = at('eu'),
		us = at('us'),
		other: Region = saved === 'eu' ? 'us' : 'eu',
		why = (r: Region) => {
			const l = links[r];
			return l.isConnected ? '' : l.reason;
		};
	if (saved) {
		const s = at(saved);
		if (s) return s;
		const more = at(other) ? { other } : {};
		if (why(saved) === 'auth') return { kind: 'signin', region: saved, ...more };
		return {
			kind: why(saved) === 'failed' ? 'down' : 'blocked',
			region: saved,
			message: tidy((links[saved] as any).message, 200),
			...more,
		};
	}
	if (eu && us) return { kind: 'choose' };
	if (eu || us) return (eu ?? us)!;
	if (why('eu') === 'auth' || why('us') === 'auth') return { kind: 'region' };
	return {
		kind: why('eu') === 'failed' || why('us') === 'failed' ? 'down' : 'blocked',
		message: tidy((links.eu as any).message, 200),
	};
}

const inState = (value: string[], ...more: unknown[]) => ({
	combinator: 'and',
	rules: [{ property: 'state', operator: 'in', value }, ...more],
});
const list = async (
	call: Call,
	blueprint: string,
	limit: number,
	include: string[],
	states?: string[],
	...more: unknown[]
) => {
	const r = await call('list_entities', {
		blueprintIdentifier: `_factory_${blueprint}`,
		limit,
		include,
		...(states ? { query: inState(states, ...more) } : {}),
	});
	return { ...r, entities: r.entities.filter((x: any) => isSafeId(x.identifier)) };
};
const FIELDS = [
	'$identifier',
	'$title',
	'$createdAt',
	'$updatedAt',
	'state',
	'stage',
	'latest_stage_run',
	'factory_line',
	'waiting_on_user_ids',
	'waiting_on_team_ids',
	'waiting_since',
	'assignee_id',
	'requested_by_id',
	'progress',
	'outcome_reason',
	'cost_usd',
];
const LIVE = ['queued', 'running', 'awaiting_input', 'failed'];

type Me = { email: string; teams: string[]; roles: string[] | null; org: string; orgId: string };
async function whoami(call: Call): Promise<Me> {
	const { connectedUser: u, organization: o } = await call('describe_user_details', {});
	if (!u?.email || !o?.id) throw new Error('Port did not say who is signed in.');
	return {
		email: u.email,
		teams: u.teamsIdentifiers ?? [],
		roles: Array.isArray(u.roles)
			? u.roles.filter((r: any) => !r.orgId || r.orgId === o.id).map((r: any) => String(r.name))
			: null,
		org: titleOrId(o.name, o.id, 80),
		orgId: o.id,
	};
}
// Port returns at most 1,000 items. When there are more, the person's own are asked for by name, so they are never among the missing ones.
async function open(call: Call, me: Me, states: string[]): Promise<any> {
	const got = await list(call, 'work_item', 1000, FIELDS, states);
	if (!got.hasMoreEntities) return got;
	let mine: any;
	try {
		mine = await list(call, 'work_item', 1000, FIELDS, states, {
			combinator: 'or',
			rules: [
				{ property: 'waiting_on_user_ids', operator: 'containsAny', value: [me.email] },
				...['assignee_id', 'requested_by_id'].map((property) => ({ property, operator: '=', value: me.email })),
				...(me.teams.length ? [{ property: 'waiting_on_team_ids', operator: 'containsAny', value: me.teams }] : []),
			],
		});
	} catch {
		return { ...got, lost: true };
	}
	const has = new Set(mine.entities.map((x: any) => x.identifier));
	return { hasMoreEntities: true, entities: [...mine.entities, ...got.entities.filter((x: any) => !has.has(x.identifier))] };
}
const roleKey = (key: string, i: Item) => `${key}|${i.id}|${i.updated}`;
export const hasAnyRole = (roles: string[] | null, want: string[]) =>
	want.some((w) => (roles ?? []).some((r) => isSameText(r, w)));
const asRole = (i: Item, want: string[] | undefined, mine: string[] | null): Item =>
	want?.length ? { ...i, state: 'ask', roles: want.map(shortName), forMe: hasAnyRole(mine, want) } : i;

function toItem(x: any, me: Me, key: string, roles: RoleCache, tries: Map<string, any>): Item {
	const q = x.properties ?? {},
		users: string[] = q.waiting_on_user_ids ?? [],
		teams: string[] = q.waiting_on_team_ids ?? [],
		run = x.relations?.latest_stage_run?.identifier ?? '',
		t = tries.get(run),
		named = users.length + teams.length > 0;
	const at = x.relations?.stage,
		stage =
			String(at?.identifier ?? '')
				.split('.')
				.pop() ?? '',
		is = (u: unknown) => isSameText(u, me.email);
	// A stage that no one works on only waits for its checks, whatever Port calls it.
	const state =
		q.state === 'awaiting_input'
			? named
				? 'ask'
				: 'waiting'
			: q.state === 'running' && t?.executor === 'none'
				? 'waiting'
				: Object.hasOwn(STATE, String(q.state))
					? q.state
					: 'waiting';
	const i: Item = {
		id: x.identifier,
		ver: `${q.state}/${stage}/${run}`,
		title: titleOrId(x.title, x.identifier, 200),
		line: x.relations?.factory_line?.identifier ?? '',
		stage,
		stageTitle: stage ? titleOrId(at?.title, stage, 80) : '',
		state,
		users: users.map(shortName),
		teams: teams.map(shortName),
		roles: [],
		owner: shortName(q.assignee_id),
		by: shortName(q.requested_by_id),
		since: q.waiting_since ?? t?.started_at ?? (q.state === 'queued' ? x.createdAt : x.updatedAt) ?? '',
		updated: x.updatedAt ?? '',
		exec: t?.executor ?? '',
		progress: q.state === 'queued' || q.state === 'failed' ? '' : readableProgress(tidy(q.progress, 200)),
		reason: q.state === 'failed' ? tidy(q.outcome_reason, 200) : '',
		cost: q.cost_usd ?? 0,
		forMe: users.some(is) || (q.state === 'failed' && is(q.assignee_id)),
		forTeam: teams.some((t) => me.teams.includes(t)),
		active: is(q.assignee_id) || is(q.requested_by_id),
	};
	return q.state === 'awaiting_input' && !named ? asRole(i, roles.get(roleKey(key, i)), me.roles) : i;
}

const ROLE_READS = 25;
const unnamed = (d: { items: Item[] }) =>
	d.items
		.filter((i) => i.ver.startsWith('awaiting_input/') && !i.users.length && !i.teams.length)
		.sort((a, b) => (a.since < b.since ? -1 : 1));
// Port's list names the people and teams an item waits on, but not the roles. Only the item itself says so.
export async function fillRoles(call: Call, d: Data, roles: RoleCache): Promise<Data | null> {
	const all = unnamed(d),
		look = all.slice(0, ROLE_READS),
		todo = look.filter((i) => !roles.has(roleKey(d.key, i)));
	for (let n = 0; n < todo.length; n += 5)
		await Promise.all(
			todo.slice(n, n + 5).map(async (i) => {
				try {
					const j = await call('get_work_item', { work_item: i.id });
					roles.set(roleKey(d.key, i), (j.pendingInput?.responders?.roles ?? []).map(String));
				} catch {
					/* the next refresh tries again */
				}
			}),
		);
	const items = d.items.map((i) => (look.includes(i) ? asRole(i, roles.get(roleKey(d.key, i)), d.roles) : i)),
		more = all.length > ROLE_READS || d.more.lost || look.some((i) => !roles.has(roleKey(d.key, i)));
	return more === d.more.roles &&
		items.every((i, n) => i === d.items[n] || (i.state === d.items[n]!.state && i.forMe === d.items[n]!.forMe))
		? null
		: { ...d, items, more: { ...d.more, roles: more } };
}

export async function loadAll(
	call: Call,
	on: Scope,
	now: number,
	roles: RoleCache,
	known: (key: string) => unknown = () => {},
): Promise<{ data: Data } | { gate: Gate }> {
	const me = await whoami(call),
		key = `${on.server}|${me.orgId}|${me.email}`,
		missing: Part[] = [];
	await known(key); // before anything else can fail: another person's data must go first
	const parts = await Promise.allSettled([
		open(call, me, LIVE),
		list(call, 'line', 200, [
			'$identifier',
			'$title',
			'status',
			'status_reason',
			'stage_order',
			'max_running',
			'line_monthly_spend_limit_usd',
		]),
		list(call, 'stage', 1000, ['$identifier', '$title', 'checkpoints']),
		list(call, 'stage_run', 1000, ['$identifier', 'started_at', 'executor'], ['running', 'awaiting_input']),
		list(call, 'work_item', 1000, ['$identifier', 'factory_line', 'cost_usd'], ['done']),
	]);
	const bad = parts.map((p) => (p.status === 'rejected' ? readProblem(p.reason) : '')),
		gate = (kind: Gate['kind']) => ({
			gate: { kind, region: on.region, server: on.server, org: me.org, me: me.email } as Gate,
		});
	if (bad[0] === 'off' || bad[1] === 'off') return gate('off');
	const lost = parts.find((p, n) => p.status === 'rejected' && bad[n] === 'down') as PromiseRejectedResult | undefined;
	if (lost) throw lost.reason;
	if (bad[0] && bad[1]) return gate('denied');
	(['items', 'lines', 'stages', 'runs'] as Part[]).forEach((part, n) => {
		if (bad[n]) missing.push(part);
	});
	const [items, lines, stages, runs, done] = parts.map((p) =>
		p.status === 'fulfilled' ? p.value : { entities: [] },
	) as any[];
	if (!missing.length && !items.entities.length && !lines.entities.length) return gate('none');

	const stageAt = new Map<string, any>(stages.entities.map((x: any) => [x.identifier, x])),
		tries = new Map<string, any>(runs.entities.map((x: any) => [x.identifier, x.properties ?? {}]));
	const every: Item[] = items.entities.map((x: any) => toItem(x, me, key, roles, tries));
	const all: Line[] = lines.entities.map((x: any): Line => {
		const q = x.properties ?? {},
			mine = every.filter((i) => i.line === x.identifier),
			f = done.entities.filter((y: any) => y.relations?.factory_line?.identifier === x.identifier);
		return {
			id: x.identifier,
			title: titleOrId(x.title, x.identifier, 80),
			status: q.status ?? 'active',
			why: tidy(q.status_reason, 200),
			max: q.max_running ?? 10 /* Port's documented default */,
			cap: q.line_monthly_spend_limit_usd ?? 0,
			stages: (q.stage_order ?? []).filter(isSafeId).map((k: string) => {
				const st = stageAt.get(`${x.identifier}.${k}`),
					cps: any[] = st?.properties?.checkpoints ?? [],
					gate = cps.find((c) => c.type === 'condition' && c.on === 'input')?.reject_to,
					ruled = cps.filter((c) => c.when).map((c) => String(c.identifier));
				return {
					id: k,
					title: titleOrId(st?.title, k.replace(/_/g, ' '), 80),
					...(gate ? { else: String(gate) } : {}),
					...(ruled.length ? { ruled } : {}),
				};
			}),
			held: mine.filter((i) => i.state !== 'queued').length,
			queued: mine.filter((i) => i.state === 'queued').length,
			stuck: mine.filter((i) => i.state === 'failed').length,
			done: f.length,
			doneCost: f.reduce((n: number, y: any) => n + (y.properties?.cost_usd ?? 0), 0),
			away: {},
		};
	});
	// The drawing takes 100,000 characters in all. A very large factory keeps what matters most to this person, and says what it left out.
	const fit = <T>(from: T[], room: number, size = 0): T[] =>
		from.filter((x) => (size += JSON.stringify(x).length + 1) <= room);
	const near = new Set(every.filter((i) => i.forMe || i.forTeam || i.active).map((i) => i.line)),
		busy = (l: Line) => (near.has(l.id) ? 0 : l.held + l.queued ? 1 : 2);
	const shown = fit(
			[...all].sort((a, b) => busy(a) - busy(b)),
			30000,
		),
		asks = unnamed({ items: every }),
		first = new Set(asks.slice(0, ROLE_READS));
	// What may wait for this person's role is kept as if it were theirs, until the roles are read.
	const rank = (i: Item) =>
		(i.forMe || first.has(i) ? 0 : i.forTeam ? 1 : i.active ? 2 : 3) * 100 +
		(i.line ? 0 : 10) +
		['ask', 'failed', 'running', 'waiting', 'queued'].indexOf(i.state);
	const kept = fit(
		[...every].sort((a, b) => rank(a) - rank(b)),
		62000 - JSON.stringify(shown).length,
	);
	const inside = new Set(kept),
		away: Record<string, number> = {};
	for (const i of every)
		if (!inside.has(i)) {
			away[i.state] = (away[i.state] ?? 0) + 1;
			const l = shown.find((l) => l.id === i.line);
			if (l) l.away[i.state] = (l.away[i.state] ?? 0) + 1;
		}
	const unsure = !!items.lost || unnamed({ items: kept }).length < asks.length;
	return {
		data: {
			key,
			region: on.region,
			me: me.email,
			roles: me.roles,
			teams: me.teams,
			org: me.org,
			orgId: me.orgId,
			at: now,
			items: kept,
			hidden: every.length - kept.length,
			away,
			lines: shown,
			missing,
			error: '',
			more: {
				items: !!items.hasMoreEntities,
				lines: !!lines.hasMoreEntities || shown.length < all.length,
				stages: !!stages.hasMoreEntities,
				done: !!done.hasMoreEntities,
				roles: unsure || asks.some((i) => !roles.has(roleKey(key, i))),
				lost: unsure,
			},
		},
	};
}

// The quiet check behind the line above the prompt: only what could need this person.
export async function peek(
	call: Call,
	on: Scope,
	roles: RoleCache,
	known: (key: string) => unknown = () => {},
): Promise<{ ask: number; fix: number; top: string; key: string } | null> {
	const me = await whoami(call),
		key = `${on.server}|${me.orgId}|${me.email}`;
	await known(key);
	let got: any;
	try {
		got = await open(call, me, ['awaiting_input', 'failed']);
	} catch (err) {
		if (readProblem(err) !== 'down') return null;
		throw err;
	}
	let d = {
		key,
		roles: me.roles,
		more: {},
		items: got.entities.map((x: any) => toItem(x, me, key, roles, new Map())),
	} as unknown as Data;
	d = (await fillRoles(call, d, roles)) ?? d;
	const old = (a: Item, b: Item) => (a.since < b.since ? -1 : 1),
		ask = d.items.filter((i) => i.state === 'ask' && (i.forMe || i.forTeam)).sort(old),
		fix = d.items.filter((i) => i.state === 'failed' && i.forMe).sort(old);
	return { ask: ask.length, fix: fix.length, top: (ask[0] ?? fix[0])?.title ?? '', key };
}
