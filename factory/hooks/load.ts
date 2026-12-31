// Turns Port's answers into what the panel shows. It only reads (send.ts is the one file that changes something), and knows nothing about Claude Code: `call` is one Port tool call.
import type { Data, Detail, Gate, Item, Line, Part, Question, Region, Scope } from '../types';
import { STATE, chop, clean, cut, hash, human, team, who } from './kit';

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

export const APP: Record<Region, string> = { eu: 'app.port.io', us: 'app.us.port.io' };
const enc = (s: string) => encodeURIComponent(s);
export const webLink = (region: Region, orgId: string, kind: 'item' | 'line', id: string) =>
	`https://${APP[region]}/${enc(orgId)}/_factory_${kind === 'item' ? 'work_item' : 'line'}Entity?identifier=${enc(id)}`;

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

const plain = (s: unknown) => clean(String(s ?? '').replace(/\r/g, ''));
// One line of text, at most n long: a cut always ends in …
export const tidy = (s: unknown, n: number) =>
	cut(
		plain(s)
			.replace(/\s*\n\s*/g, ' ')
			.trim(),
		n,
	);
const title = (s: unknown, id: string, n: number) => tidy(s, n) || id;
// Long text says that it was cut, and by how much. Nothing is dropped in silence.
const whole = (s: unknown, n: number) => {
	const t = plain(s),
		left = Math.max(0, t.length - n);
	return {
		text: left
			? `${chop(t, n)}\n\n**The last ${left.toLocaleString('en-US')} characters are not shown here. Open it in Port to read them.**`
			: t,
		left,
	};
};
// An address is encoded, never cleaned: a cleaned one could open another page.
export const url = (s: unknown) => {
	if (typeof s !== 'string' || s.length > 1999 || !/^https?:\/\/[^\s/]\S*$/.test(s)) return '';
	try {
		return s.replace(/[^\x21-\x7e]+|["<>\\^`{|}]/g, encodeURIComponent);
	} catch {
		return '';
	}
};
const name = (s: unknown) => tidy(s, 120);
const same = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();

// Port says "not found" when the org has no factory lines at all, and "forbidden" when this person may not read them.
const problem = (err: unknown): 'off' | 'denied' | 'down' => {
	const t = String(err);
	return /"error":\s*"not_found"|Blueprint with identifier .* was not found/i.test(t)
		? 'off'
		: /status code 403|"error":\s*"forbidden"/i.test(t)
			? 'denied'
			: 'down';
};
// Port would not say who this is, or refused them: they are not signed in any more.
export const refused = (err: unknown) => /status code 40[13]|"error":\s*"(unauthorized|forbidden)"/i.test(String(err));
const inState = (value: string[], ...more: unknown[]) => ({
	combinator: 'and',
	rules: [{ property: 'state', operator: 'in', value }, ...more],
});
// Port allows no spaces and no control characters in an identifier. One that has them could break the drawing, so it is left out, and so is a name that every object has, such as constructor.
const sound = (id: unknown) => typeof id === 'string' && !!id && !(id in {}) && !/[\s\p{C}]/u.test(id);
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
	return { ...r, entities: r.entities.filter((x: any) => sound(x.identifier)) };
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
		org: title(o.name, o.id, 80),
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
const holds = (roles: string[] | null, want: string[]) => want.some((w) => (roles ?? []).some((r) => same(r, w)));
const asRole = (i: Item, want: string[] | undefined, mine: string[] | null): Item =>
	want?.length ? { ...i, state: 'ask', roles: want.map(name), forMe: holds(mine, want) } : i;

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
		is = (u: unknown) => same(u, me.email);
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
		title: title(x.title, x.identifier, 200),
		line: x.relations?.factory_line?.identifier ?? '',
		stage,
		stageTitle: stage ? title(at?.title, stage, 80) : '',
		state,
		users: users.map(name),
		teams: teams.map(name),
		roles: [],
		owner: name(q.assignee_id),
		by: name(q.requested_by_id),
		since: q.waiting_since ?? t?.started_at ?? (q.state === 'queued' ? x.createdAt : x.updatedAt) ?? '',
		updated: x.updatedAt ?? '',
		exec: t?.executor ?? '',
		progress: q.state === 'queued' || q.state === 'failed' ? '' : human(tidy(q.progress, 200)),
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
	const bad = parts.map((p) => (p.status === 'rejected' ? problem(p.reason) : '')),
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
			title: title(x.title, x.identifier, 80),
			status: q.status ?? 'active',
			why: tidy(q.status_reason, 200),
			max: q.max_running ?? 10 /* Port's documented default */,
			cap: q.line_monthly_spend_limit_usd ?? 0,
			stages: (q.stage_order ?? []).filter(sound).map((k: string) => {
				const st = stageAt.get(`${x.identifier}.${k}`),
					cps: any[] = st?.properties?.checkpoints ?? [],
					gate = cps.find((c) => c.type === 'condition' && c.on === 'input')?.reject_to,
					ruled = cps.filter((c) => c.when).map((c) => String(c.identifier));
				return {
					id: k,
					title: title(st?.title, k.replace(/_/g, ' '), 80),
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
		if (problem(err) !== 'down') return null;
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

// What an approval or a rejection does next, from the stage's own checkpoints.
function outcome(d: Data, i: Item, j: any, p: any): { yes: string; no: string } {
	const line = d.lines.find((l) => l.id === i.line),
		stageName = (id: string) =>
			line?.stages.find((s) => s.id === id)?.title ??
			(id === i.stage && i.stageTitle ? i.stageTitle : id.replace(/_/g, ' ')),
		cps: any[] = j.stage?.checkpoints ?? [];
	const at = cps.findIndex((c) => c.identifier === p.checkpoint),
		me = cps[at],
		here = i.stageTitle || stageName(i.stage),
		n = line?.stages.findIndex((s) => s.id === i.stage) ?? -1,
		next = n < 0 ? undefined : line!.stages[n + 1];
	const more =
		at < 0 ? undefined : cps.slice(at + 1).find((c) => c.type === 'human_input' && c.kind !== 'question' && c.on === me?.on);
	const yes = more
		? `Opens the next approval, “${tidy(more.title ?? more.identifier, 60)}”${more.when || line?.stages[n]?.ruled?.includes(more.identifier) ? ', if it is needed' : ''}.`
		: me?.on === 'input'
			? `“${here}” starts.`
			: next
				? `Moves on to “${next.title}”${next.else ? `, or to “${stageName(next.else)}” if the entry check there says so` : ''}.`
				: n < 0
					? 'Moves on.'
					: 'The work item is finished.';
	const back = me?.rejectTo ?? me?.reject_to;
	return {
		yes,
		no: back === 'cancel' ? 'The work item is cancelled.' : `Goes back to “${stageName(back ?? i.stage)}”, with your note.`,
	};
}
// What a person is shown to decide on, as Port sent it. The same mark twice means the same text and the same form.
export const mark = (p: any) => {
	const t = JSON.stringify([p?.kind, p?.title, p?.review, p?.reviewMessage, p?.questions, p?.schema]);
	return `${hash(t)}.${hash([...t].reverse().join(''))}.${t.length}`;
};
// A form that asks for more than this panel knows is only answered in Port.
const extra = (p: any) =>
	Object.entries(p?.schema?.properties ?? {}).some(
		([k, q]: [string, any]) => !q?.readOnly && !/^(notes|(Question|Choice|Other) [1-6])$/.test(k),
	);
// The questions as Port's own form has them. null when one of them can't be answered here: then the person answers all of them in Port.
export function form(p: any): Question[] | null {
	const qs: any[] = Array.isArray(p?.questions) ? p.questions : [],
		has = p?.schema?.properties ?? {};
	if (p?.kind !== 'question' || !qs.length || qs.length > 6 || extra(p)) return null;
	const out = qs.map((q, i): Question | null => {
		const n = i + 1,
			ask = plain(q?.question).trim(),
			all = has[`Choice ${n}`]?.enum;
		if (!ask || ask.length > 4000) return null;
		if (!q.options?.length) return has[`Question ${n}`] ? { n, ask, options: [] } : null;
		if (
			!Array.isArray(all) ||
			!all.includes('Other') ||
			!has[`Other ${n}`] ||
			all.length > 21 ||
			all.some((o: unknown) => typeof o !== 'string' || !o || o.length > 300 || plain(o) !== o || o.includes('\n'))
		)
			return null;
		const looks = all.map((o: string) =>
			o
				.normalize('NFKC')
				.toLowerCase()
				.replace(/[^\p{L}\p{N}\p{S}]/gu, ''),
		);
		if (new Set([...looks, 'somethingelse']).size !== looks.length + 1) return null; // two that look the same, or like the panel's own
		return { n, ask, options: all.filter((o: string) => o !== 'Other') };
	});
	return out.every(Boolean) ? (out as Question[]) : null;
}
const asked = (q: unknown): string =>
	Array.isArray(q)
		? q
				.map((x, n) =>
					typeof x === 'string'
						? `${n + 1}. ${x}`
						: `${n + 1}. ${x?.question ?? ''}${x?.options?.length ? `\n   Choices: ${x.options.join(' | ')}` : ''}${x?.recommended ? `\n   Recommended: ${x.recommended}` : ''}`,
				)
				.join('\n')
		: String(q ?? '');
const label = (key: string) => {
	const t = tidy(key, 40).replace(/[_-]+/g, ' ').trim();
	return t ? t[0]!.toUpperCase() + t.slice(1) : 'Result';
};
const PULL = /\/(?:pull|pulls|pull-requests|pullrequest|merge_requests)\/\d+/;

export async function readItem(call: Call, d: Data, i: Item): Promise<Detail> {
	const [j, perm] = await Promise.all([
		call('get_work_item', { work_item: i.id }),
		call('simulate_blueprint_permissions', {
			userIdentifier: d.me,
			operation: 'update',
			blueprintIdentifier: '_factory_work_item',
			entityIdentifier: i.id,
		}).catch(() => null),
	]);
	const w = j.workItem ?? {},
		shown: any[] = (j.artifacts ?? []).filter(
			(a: any) => a.exposure !== 'internal' && a.value !== null && a.value !== undefined && a.value !== '',
		),
		links = shown.filter((a) => url(a.value)),
		all: any[] = (j.stageRuns ?? []).filter((q: any) => !q.stage || sound(q.stage)),
		last = all[all.length - 1],
		p = j.pendingInput,
		r = p?.responders ?? {};
	const pull = links.find((a) => PULL.test(a.value)) ?? links.find((a) => /pr_url|pull_request|merge_request/i.test(a.key)),
		other = links.find((a) => a !== pull && url(a.value) !== url(pull?.value)),
		review = whole(p?.review, 20000);
	// Port cuts a long form at its end without saying so. What it should hold, and does not, counts as not shown.
	const lost =
		extra(p) ||
		(p?.reviewArtifacts ?? []).some((r: any) => {
			const a = (j.artifacts ?? []).find((a: any) => a.key === r?.key);
			return !a || (typeof a.value === 'string' && !String(p.review ?? '').includes(a.value.trim()));
		});
	const agent = (q: any) => !!q.executor && !/^(none|human)$/.test(q.executor),
		by =
			(r.users ?? []).some((u: string) => same(u, d.me)) ||
			(r.teams ?? []).some((t: string) => d.teams.includes(t)) ||
			holds(d.roles, r.roles ?? []);
	const told = [...all]
		.reverse()
		.find(
			(q) =>
				q.stage === i.stage &&
				q.outcome === 'rejected' &&
				(q.checkpoints ?? []).some((c: any) => c.type === 'human_input' && c.result === 'rejected'),
		);
	const work: Detail['work'] = {};
	for (const q of all) {
		const o = (work[q.stage] ??= [0, 0, 0]);
		o[0]++;
		o[1] += q.costUsd ?? 0;
		o[2] += q.workSeconds ?? 0;
	}
	// A review already holds what the stage hands over: do not show it twice.
	const texts =
		p && review.text.length > 600
			? []
			: shown
					.filter((a) => !url(a.value) && !(typeof a.value === 'string' && String(p?.review ?? '').includes(a.value.trim())))
					.slice(-4)
					.map((a) => ({
						name: label(a.key),
						text:
							typeof a.value === 'object'
								? '```json\n' + whole(JSON.stringify(a.value, null, 2), 4000).text + '\n```'
								: whole(a.value, 12000).text,
					}));
	return {
		run: String((p ? p.stageRun : last?.identifier) ?? ''),
		id: i.id,
		at: i.updated,
		ver: `${w.state}/${w.stage ?? ''}/${last?.identifier ?? ''}`,
		error: '',
		exec: j.stage?.executor ?? '',
		work,
		made: w.createdAt ?? '',
		owner: name(w.assignee),
		team: (w.team ?? []).map(name),
		helped: Math.max(
			w.humanInterventions ?? 0,
			all.reduce((n, q) => n + (q.humanInterventions ?? 0), 0),
		),
		source: url(w.source?.url),
		ask: p
			? {
					cp: String(p.checkpoint ?? ''),
					form: form(p),
					seen: mark(p),
					title: tidy(p.title, 160),
					review: review.text,
					short: review.left,
					whole: !review.left && !lost && !!review.text.trim(),
					kind: p.kind ?? 'approval',
					questions: whole(asked(p.questions ?? (p.kind === 'question' ? last?.questions : '')), 6000).text,
					responders: [
						...(r.users ?? []).map((u: string) => (same(u, d.me) ? 'you' : who(name(u)))),
						...(r.teams ?? []).map((t: string) => team(name(t))),
						...(r.roles ?? []).map((x: string) => `the ${name(x)} role`),
					],
					...outcome(d, i, j, p),
				}
			: null,
		pr: url(pull?.value),
		link: other ? { name: label(other.key).replace(/ ?url$/i, '') || 'Link', url: url(other.value) } : null,
		texts,
		request: whole(w.description, 4000).text,
		failed: whole(w.outcomeReason, 4000).text,
		runs: all.slice(-12).map((q) => ({
			stage: q.stage,
			n: q.try ?? 1,
			outcome: tidy(q.outcome, 40),
			why:
				q === told
					? !q.outcomeReason || /^["“].*["”] was rejected\.?$/.test(q.outcomeReason)
						? 'It was rejected without a note.'
						: whole(q.outcomeReason, 4000).text
					: '',
			note:
				q.outcome && q.outcome !== 'success' && q !== told
					? tidy(String(q.outcomeReason ?? '').replace(/\s+/g, ' '), 160)
					: '',
			secs: q.workSeconds ?? 0,
			cost: q.costUsd ?? 0,
			who: q.executor ?? '',
			by: name(q.workedBy),
		})),
		ran: all.length,
		agentSecs: all.filter(agent).reduce((n, q) => n + (q.workSeconds ?? 0), 0),
		passed: [...new Set(all.filter((q) => q.outcome === 'success').map((q) => String(q.stage)))],
		tryMax: j.stage?.maxTries ?? 0,
		spent: !!j.spendLimit && (j.spendLimit.remainingUsd ?? 1) <= 0,
		canAnswer: !p ? null : by ? true : r.roles?.length && !d.roles ? null : false,
		canUpdate: perm ? !!perm.hasAccess : null,
	};
}
export const unread = (i: Item, error: string): Detail => ({
	run: '',
	id: i.id,
	at: i.updated,
	ver: i.ver,
	error: tidy(error, 200) || 'No answer',
	exec: '',
	work: {},
	made: '',
	owner: '',
	team: [],
	helped: 0,
	source: '',
	ask: null,
	pr: '',
	link: null,
	texts: [],
	request: '',
	failed: '',
	runs: [],
	ran: 0,
	agentSecs: 0,
	passed: [],
	tryMax: 0,
	spent: false,
	canAnswer: null,
	canUpdate: null,
});

// Details that do not fit lose what was handed over first, then the end of the question. The text says so.
export function squeeze(x: Detail, room: number): Detail {
	const size = (y: Detail) => JSON.stringify(y).length;
	if (size(x) <= room) return x;
	let y: Detail = {
		...x,
		texts: x.texts.length
			? [{ name: 'Results', text: 'They are too long to show here. Open the item in Port to read them.' }]
			: [],
		runs: x.runs.slice(-4),
	};
	for (let n = 12000; size(y) > room && n > 100 && y.ask; n = Math.floor(n / 2)) {
		const t = whole(x.ask!.review, n);
		y = { ...y, ask: { ...y.ask, review: t.text, short: x.ask!.short + t.left, whole: x.ask!.whole && !t.left } };
	}
	return y;
}
