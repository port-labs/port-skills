// Reads Port's lists for the panel: which Port, what is asked of it, and what it means when Port does not answer. It only
// reads (send.ts is the one file that changes something), and knows nothing about Claude Code: `call` is one Port tool call.
import type { Data, Gate, Item, Part, Region, Scope } from '../types';
import { isWithoutNames, itemsWithoutNames, keepWhatFits, longestWaitFirst, toItems, toLines } from './port-lists';
import type { Entity } from './port-lists';
import { isSafeId, isSameText, readProblem, shortName, tidy, titleOrId } from './port-text';

// ---- calls to Port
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

// ---- which Port
type Connection = { isConnected: true; server: string } | { isConnected: false; reason: string; message: string };

// Which Port to read. A person has one of them, rarely both, and at first neither. saved: the one they chose before.
export function pick(links: Record<Region, Connection>, saved?: Region): Scope | Gate {
	if (saved) return pickSaved(links, saved);
	const { eu, us } = links;
	if (eu.isConnected && us.isConnected) return { kind: 'choose' };
	if (eu.isConnected) return { server: eu.server, region: 'eu' };
	if (us.isConnected) return { server: us.server, region: 'us' };

	const reasons = [eu.reason, us.reason];
	if (reasons.includes('auth')) return { kind: 'region' };
	return { kind: reasons.includes('failed') ? 'down' : 'blocked', message: tidy(eu.message, 200) };
}

function pickSaved(links: Record<Region, Connection>, saved: Region): Scope | Gate {
	const link = links[saved];
	if (link.isConnected) return { server: link.server, region: saved };

	const other: Region = saved === 'eu' ? 'us' : 'eu';
	const alternative = links[other].isConnected ? { other } : {};
	if (link.reason === 'auth') return { kind: 'signin', region: saved, ...alternative };
	return {
		kind: link.reason === 'failed' ? 'down' : 'blocked',
		region: saved,
		message: tidy(link.message, 200),
		...alternative,
	};
}

// ---- who is signed in
// roles: null when Port did not say.
type Person = { email: string; teams: string[]; roles: string[] | null; org: string; orgId: string };

async function whoami(call: Call): Promise<Person> {
	const { connectedUser: user, organization } = await call('describe_user_details', {});
	if (!user?.email || !organization?.id) throw new Error('Port did not say who is signed in.');
	return {
		email: user.email,
		teams: user.teamsIdentifiers ?? [],
		roles: Array.isArray(user.roles) ? roleNamesIn(user.roles, organization.id) : null,
		org: titleOrId(organization.name, organization.id, 80),
		orgId: organization.id,
	};
}

// Port lists the person's roles in all their organizations. Only those in this one count.
const roleNamesIn = (roles: any[], orgId: string): string[] =>
	roles.filter((role) => !role.orgId || role.orgId === orgId).map((role) => String(role.name));

// Whose data it is: Data.key.
const keyOf = (on: Scope, me: Person) => `${on.server}|${me.orgId}|${me.email}`;

// ---- the lists
type EntityList = { entities: Entity[]; hasMoreEntities?: boolean };
// ownItemsNotRead: there are more items than Port returns, and the question for this person's own failed.
type OpenItems = EntityList & { ownItemsNotRead?: boolean };

const ITEM_FIELDS = [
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
const LINE_FIELDS = [
	'$identifier',
	'$title',
	'status',
	'status_reason',
	'stage_order',
	'max_running',
	'line_monthly_spend_limit_usd',
];
const OPEN_STATES = ['queued', 'running', 'awaiting_input', 'failed'];

async function list(
	call: Call,
	blueprint: 'work_item' | 'line' | 'stage' | 'stage_run',
	limit: number,
	include: string[],
	query?: object,
): Promise<EntityList> {
	const answer = await call('list_entities', {
		blueprintIdentifier: `_factory_${blueprint}`,
		limit,
		include,
		...(query ? { query } : {}),
	});
	return { ...answer, entities: answer.entities.filter((entity: Entity) => isSafeId(entity.identifier)) };
}

const inStates = (states: string[], ...moreRules: object[]) => ({
	combinator: 'and',
	rules: [{ property: 'state', operator: 'in', value: states }, ...moreRules],
});

// Items that wait on this person or their teams, or that they own or asked for.
const isMineRule = (me: Person) => ({
	combinator: 'or',
	rules: [
		{ property: 'waiting_on_user_ids', operator: 'containsAny', value: [me.email] },
		{ property: 'assignee_id', operator: '=', value: me.email },
		{ property: 'requested_by_id', operator: '=', value: me.email },
		...(me.teams.length ? [{ property: 'waiting_on_team_ids', operator: 'containsAny', value: me.teams }] : []),
	],
});

// Port returns at most 1,000 items. When there are more, the person's own are asked for by name, so they are never among the
// missing ones.
async function listOpenItems(call: Call, me: Person, states: string[]): Promise<OpenItems> {
	const first = await list(call, 'work_item', 1000, ITEM_FIELDS, inStates(states));
	if (!first.hasMoreEntities) return first;
	let mine: EntityList;
	try {
		mine = await list(call, 'work_item', 1000, ITEM_FIELDS, inStates(states, isMineRule(me)));
	} catch {
		return { ...first, ownItemsNotRead: true };
	}
	const mineIds = new Set(mine.entities.map((entity) => entity.identifier));
	const others = first.entities.filter((entity) => !mineIds.has(entity.identifier));
	return { hasMoreEntities: true, entities: [...mine.entities, ...others] };
}

// ---- everything the panel shows
// known: is told whose data this is, as soon as that is clear.
export async function loadAll(
	call: Call,
	on: Scope,
	now: number,
	rolesByItem: RoleCache,
	known: (key: string) => unknown = () => {},
): Promise<{ data: Data } | { gate: Gate }> {
	const me = await whoami(call);
	const key = keyOf(on, me);
	const gate = (kind: Gate['kind']) => ({ gate: { kind, region: on.region, server: on.server, org: me.org, me: me.email } });
	await known(key); // before anything else can fail: another person's data must go first

	const answers = await askForLists(call, me);
	const { blocked, missing } = checkAnswers(answers);
	if (blocked) return gate(blocked);
	const [itemsAnswer, linesAnswer, stagesAnswer, runsAnswer, doneAnswer] = answers;
	const items: OpenItems = listOrEmpty(itemsAnswer);
	const lines = listOrEmpty(linesAnswer);
	const stages = listOrEmpty(stagesAnswer);
	const runs = listOrEmpty(runsAnswer);
	const done = listOrEmpty(doneAnswer);
	if (!missing.length && !items.entities.length && !lines.entities.length) return gate('none');

	const allItems = toItems(items.entities, runs.entities, me).map((item) =>
		withKnownRoles(item, key, me.roles, rolesByItem),
	);
	const allLines = toLines(lines.entities, stages.entities, allItems, done.entities);
	const withoutNames = itemsWithoutNames(allItems);
	const kept = keepWhatFits(allItems, allLines, withoutNames.slice(0, ROLE_READS));
	// Some items that may be this person's are not in the data at all: Port did not give them, or they did not fit.
	const mayLackOwnItems = !!items.ownItemsNotRead || itemsWithoutNames(kept.items).length < withoutNames.length;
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
			items: kept.items,
			hidden: allItems.length - kept.items.length,
			away: kept.away,
			lines: kept.lines,
			missing,
			error: '',
			more: {
				items: !!items.hasMoreEntities,
				lines: !!lines.hasMoreEntities || kept.lines.length < allLines.length,
				stages: !!stages.hasMoreEntities,
				done: !!done.hasMoreEntities,
				roles: mayLackOwnItems || withoutNames.some((item) => !rolesByItem.has(roleKey(key, item))),
				lost: mayLackOwnItems,
			},
		},
	};
}

// All five at the same time. One that fails does not stop the others.
const askForLists = (call: Call, me: Person) =>
	Promise.allSettled([
		listOpenItems(call, me, OPEN_STATES),
		list(call, 'line', 200, LINE_FIELDS),
		list(call, 'stage', 1000, ['$identifier', '$title', 'checkpoints']),
		list(call, 'stage_run', 1000, ['$identifier', 'started_at', 'executor'], inStates(['running', 'awaiting_input'])),
		list(call, 'work_item', 1000, ['$identifier', 'factory_line', 'cost_usd'], inStates(['done'])),
	]);

// The parts of the panel, in the order of askForLists. The finished items come after these, and are not a part.
const PARTS: Part[] = ['items', 'lines', 'stages', 'runs'];

// What the lists that Port did not give mean. blocked: there is nothing to show at all. missing: the panel shows the rest, and
// says what is not there. Throws when Port is down for any of them: then the panel keeps what it has.
function checkAnswers(answers: PromiseSettledResult<unknown>[]): { blocked: 'off' | 'denied' | null; missing: Part[] } {
	const problems = answers.map((answer) => (answer.status === 'rejected' ? readProblem(answer.reason) : null));
	const [itemsProblem, linesProblem] = problems;
	if (itemsProblem === 'off' || linesProblem === 'off') return { blocked: 'off', missing: [] };
	for (const answer of answers) {
		if (answer.status === 'rejected' && readProblem(answer.reason) === 'down') throw answer.reason;
	}
	if (itemsProblem && linesProblem) return { blocked: 'denied', missing: [] };
	return { blocked: null, missing: PARTS.filter((_part, index) => problems[index]) };
}

const listOrEmpty = (answer: PromiseSettledResult<EntityList>): EntityList =>
	answer.status === 'fulfilled' ? answer.value : { entities: [] };

// ---- roles
// Port's list names the people and teams an item waits on, but not the roles. Only the item itself says so.

// The roles that may answer an item, by item and version, so each one is read once.
export type RoleCache = Map<string, string[]>;
const roleKey = (key: string, item: Item) => `${key}|${item.id}|${item.updated}`;

// At most this many items are read for their roles in one go, a few at the same time.
const ROLE_READS = 25;
const READS_AT_ONCE = 5;

export const hasAnyRole = (roles: string[] | null, wanted: string[]) =>
	wanted.some((wantedRole) => (roles ?? []).some((role) => isSameText(role, wantedRole)));

// An item that waits for a role needs an answer, and is this person's when they have that role.
function withRoles(item: Item, wanted: string[] | undefined, myRoles: string[] | null): Item {
	if (!wanted?.length) return item;
	return { ...item, state: 'ask', roles: wanted.map(shortName), forMe: hasAnyRole(myRoles, wanted) };
}

// With the roles that an earlier load has read.
const withKnownRoles = (item: Item, key: string, myRoles: string[] | null, rolesByItem: RoleCache): Item =>
	isWithoutNames(item) ? withRoles(item, rolesByItem.get(roleKey(key, item)), myRoles) : item;

// The same data with the roles filled in, or null when that changes nothing on screen.
export async function fillRoles(call: Call, data: Data, rolesByItem: RoleCache): Promise<Data | null> {
	const { items, hasUnreadRoles } = await checkRoles(call, data.items, data.key, data.roles, rolesByItem);
	const more = { ...data.more, roles: hasUnreadRoles || data.more.lost };
	const isSame = items.every((item, index) => {
		const before = data.items[index]!;
		return item.state === before.state && item.forMe === before.forMe;
	});
	return isSame && more.roles === data.more.roles ? null : { ...data, items, more };
}

// Reads the roles of the items that wait longest. hasUnreadRoles: some items in the data may wait for a role that
// was not read.
async function checkRoles(
	call: Call,
	items: Item[],
	key: string,
	myRoles: string[] | null,
	rolesByItem: RoleCache,
): Promise<{ items: Item[]; hasUnreadRoles: boolean }> {
	const withoutNames = itemsWithoutNames(items);
	const checked = withoutNames.slice(0, ROLE_READS);
	const isUnread = (item: Item) => !rolesByItem.has(roleKey(key, item));

	const unread = checked.filter(isUnread);
	for (let start = 0; start < unread.length; start += READS_AT_ONCE) {
		const batch = unread.slice(start, start + READS_AT_ONCE);
		await Promise.all(batch.map((item) => readRoles(call, item, key, rolesByItem)));
	}
	return {
		items: items.map((item) =>
			checked.includes(item) ? withRoles(item, rolesByItem.get(roleKey(key, item)), myRoles) : item,
		),
		hasUnreadRoles: withoutNames.length > ROLE_READS || checked.some(isUnread),
	};
}

async function readRoles(call: Call, item: Item, key: string, rolesByItem: RoleCache): Promise<void> {
	try {
		const answer = await call('get_work_item', { work_item: item.id });
		rolesByItem.set(roleKey(key, item), (answer.pendingInput?.responders?.roles ?? []).map(String));
	} catch {
		/* the next refresh tries again */
	}
}

// ---- the quiet check
// Behind the line above the prompt: only what could need this person. ask, fix: how many. top: the title of the first one.
// null when Port does not let them read the items.
export async function peek(
	call: Call,
	on: Scope,
	rolesByItem: RoleCache,
	known: (key: string) => unknown = () => {},
): Promise<{ ask: number; fix: number; top: string; key: string } | null> {
	const me = await whoami(call);
	const key = keyOf(on, me);
	await known(key);
	let open: OpenItems;
	try {
		open = await listOpenItems(call, me, ['awaiting_input', 'failed']);
	} catch (error) {
		if (readProblem(error) !== 'down') return null;
		throw error;
	}
	const listed = toItems(open.entities, [], me).map((item) => withKnownRoles(item, key, me.roles, rolesByItem));
	const { items } = await checkRoles(call, listed, key, me.roles, rolesByItem);
	const toDecide = items.filter((item) => item.state === 'ask' && (item.forMe || item.forTeam)).sort(longestWaitFirst);
	const toFix = items.filter((item) => item.state === 'failed' && item.forMe).sort(longestWaitFirst);
	return { ask: toDecide.length, fix: toFix.length, top: (toDecide[0] ?? toFix[0])?.title ?? '', key };
}
