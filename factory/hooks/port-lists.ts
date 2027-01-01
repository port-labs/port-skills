// Turns one entry of Port's lists into what the panel shows of it, and keeps as many as fit in the panel. It calls nothing.
import type { Item, Line, Stage } from '../types';
import { isSafeId, isSameText, readableProgress, shortName, tidy, titleOrId } from './port-text';
import { STATE, STATE_ORDER } from './theme';
import { itemVersion } from './work';

// One entry of a list, as Port sends it. The names of its properties and relations are Port's own.
export type Entity = {
	identifier: string;
	title?: string | null;
	createdAt?: string;
	updatedAt?: string;
	properties?: Record<string, any>;
	relations?: Record<string, any>;
};

const byIdentifier = (entities: Entity[]) => new Map(entities.map((entity) => [entity.identifier, entity]));
const lineIdOf = (entity: Entity): string | undefined => entity.relations?.factory_line?.identifier;

// ---- work items
// runs: the stage runs that are not over.
export function toItems(entities: Entity[], runs: Entity[], me: { email: string; teams: string[] }): Item[] {
	const runById = byIdentifier(runs);
	return entities.map((entity) => {
		const runId = entity.relations?.latest_stage_run?.identifier ?? '';
		return toItem(entity, runId, runById.get(runId)?.properties, me);
	});
}

function toItem(
	entity: Entity,
	runId: string,
	run: Record<string, any> | undefined,
	me: { email: string; teams: string[] },
): Item {
	const properties = entity.properties ?? {};
	const users: string[] = properties.waiting_on_user_ids ?? [];
	const teams: string[] = properties.waiting_on_team_ids ?? [];
	const isNamed = users.length + teams.length > 0;
	const stage = entity.relations?.stage;
	// Port's identifier of a stage is "line.stage".
	const stageId =
		String(stage?.identifier ?? '')
			.split('.')
			.pop() ?? '';
	const isMe = (user: unknown) => isSameText(user, me.email);

	const portState = properties.state;
	const isQueued = portState === 'queued';
	const isFailed = portState === 'failed';
	const lastChange = isQueued ? entity.createdAt : entity.updatedAt;
	return {
		id: entity.identifier,
		ver: itemVersion(portState, stageId, runId),
		title: titleOrId(entity.title, entity.identifier, 200),
		line: lineIdOf(entity) ?? '',
		stage: stageId,
		stageTitle: stageId ? titleOrId(stage?.title, stageId, 80) : '',
		state: shownState(portState, isNamed, run?.executor),
		users: users.map(shortName),
		teams: teams.map(shortName),
		roles: [],
		owner: shortName(properties.assignee_id),
		by: shortName(properties.requested_by_id),
		since: properties.waiting_since ?? run?.started_at ?? lastChange ?? '',
		updated: entity.updatedAt ?? '',
		exec: run?.executor ?? '',
		progress: isQueued || isFailed ? '' : readableProgress(tidy(properties.progress, 200)),
		reason: isFailed ? tidy(properties.outcome_reason, 200) : '',
		cost: properties.cost_usd ?? 0,
		forMe: users.some(isMe) || (isFailed && isMe(properties.assignee_id)),
		forTeam: teams.some((team) => me.teams.includes(team)),
		active: isMe(properties.assignee_id) || isMe(properties.requested_by_id),
	};
}

// isNamed: Port names the people or teams the item waits on.
function shownState(portState: any, isNamed: boolean, executor: unknown): string {
	if (portState === 'awaiting_input') return isNamed ? 'ask' : 'waiting';
	// A stage that no one works on only waits for its checks, whatever Port calls it.
	if (portState === 'running' && executor === 'none') return 'waiting';
	return Object.hasOwn(STATE, String(portState)) ? portState : 'waiting';
}

export const longestWaitFirst = (one: Item, other: Item) => (one.since < other.since ? -1 : 1);

// Port says that the item waits for input, and names no person and no team. It may wait for a role, which the list does not
// say, or for a review or a merge. Port's own state is only in `ver`: `state` is the panel's, and is "ask" once a role is known.
export const isWithoutNames = (item: Item) =>
	item.ver.startsWith('awaiting_input/') && !item.users.length && !item.teams.length;
// Sorted, the longest wait first: when there are too many to read their roles, the first ones are read.
export const itemsWithoutNames = (items: Item[]) => items.filter(isWithoutNames).sort(longestWaitFirst);

// ---- lines
// items: every open item. done: every finished one.
export function toLines(entities: Entity[], stages: Entity[], items: Item[], done: Entity[]): Line[] {
	const stageById = byIdentifier(stages);
	return entities.map((entity) =>
		toLine(
			entity,
			stageById,
			items.filter((item) => item.line === entity.identifier),
			done.filter((doneItem) => lineIdOf(doneItem) === entity.identifier),
		),
	);
}

// items and done: only those of this line.
function toLine(entity: Entity, stageById: Map<string, Entity>, items: Item[], done: Entity[]): Line {
	const properties = entity.properties ?? {};
	const stageIds: string[] = (properties.stage_order ?? []).filter(isSafeId);
	return {
		id: entity.identifier,
		title: titleOrId(entity.title, entity.identifier, 80),
		status: properties.status ?? 'active',
		why: tidy(properties.status_reason, 200),
		max: properties.max_running ?? 10 /* Port's documented default */,
		cap: properties.line_monthly_spend_limit_usd ?? 0,
		stages: stageIds.map((id) => toStage(id, stageById.get(`${entity.identifier}.${id}`))),
		held: items.filter((item) => item.state !== 'queued').length,
		queued: items.filter((item) => item.state === 'queued').length,
		stuck: items.filter((item) => item.state === 'failed').length,
		done: done.length,
		doneCost: done.reduce((sum, doneItem) => sum + (doneItem.properties?.cost_usd ?? 0), 0),
		away: {},
	};
}

// entity: missing when this person may not read the stages.
function toStage(id: string, entity: Entity | undefined): Stage {
	const checkpoints: any[] = entity?.properties?.checkpoints ?? [];
	const entryCheck = checkpoints.find((checkpoint) => checkpoint.type === 'condition' && checkpoint.on === 'input');
	const elseStage = entryCheck?.reject_to;
	const ruled = checkpoints.filter((checkpoint) => checkpoint.when).map((checkpoint) => String(checkpoint.identifier));
	return {
		id,
		title: titleOrId(entity?.title, id.replace(/_/g, ' '), 80),
		...(elseStage ? { else: String(elseStage) } : {}),
		...(ruled.length ? { ruled } : {}),
	};
}

// ---- what fits
// The drawing takes 100,000 characters in all, so the data has a limit too, in characters of JSON.
const ROOM_FOR_LINES = 30000;
const ROOM_FOR_LINES_AND_ITEMS = 62000;

// A very large factory keeps what matters most to this person, and says what it left out.
// maybeMine: items that may wait for this person's role. They are kept as if they were theirs, until the roles are read.
export function keepWhatFits(
	items: Item[],
	lines: Line[],
	maybeMine: Item[],
): { items: Item[]; lines: Line[]; away: Record<string, number> } {
	const myLines = new Set(items.filter((item) => item.forMe || item.forTeam || item.active).map((item) => item.line));
	const lineRank = (line: Line) => {
		if (myLines.has(line.id)) return 0;
		return line.held + line.queued ? 1 : 2;
	};
	const keptLines = takeWhileRoom(
		[...lines].sort((one, other) => lineRank(one) - lineRank(other)),
		ROOM_FOR_LINES,
	);

	const maybeMineSet = new Set(maybeMine);
	const rank = (item: Item) => itemRank(item, maybeMineSet.has(item));
	const keptItems = takeWhileRoom(
		[...items].sort((one, other) => rank(one) - rank(other)),
		ROOM_FOR_LINES_AND_ITEMS - JSON.stringify(keptLines).length,
	);
	return { items: keptItems, lines: keptLines, away: addLeftOutToLines(items, keptItems, keptLines) };
}

// The lowest is kept first: whose it is counts most, then whether its line is known, then its state. So the order of
// STATE_ORDER also decides what is left out.
function itemRank(item: Item, isMaybeMine: boolean): number {
	return whoseRank(item, isMaybeMine) * 100 + (item.line ? 0 : 10) + STATE_ORDER.indexOf(item.state);
}

function whoseRank(item: Item, isMaybeMine: boolean): number {
	if (item.forMe || isMaybeMine) return 0;
	if (item.forTeam) return 1;
	return item.active ? 2 : 3;
}

// Stops at the first one that does not fit.
function takeWhileRoom<Entry>(from: Entry[], room: number): Entry[] {
	const taken: Entry[] = [];
	let size = 0;
	for (const entry of from) {
		size += JSON.stringify(entry).length + 1;
		if (size > room) break;
		taken.push(entry);
	}
	return taken;
}

// Counts the items that were left out, by state. Writes the count of each line into its `away`, and returns that of all.
function addLeftOutToLines(items: Item[], keptItems: Item[], keptLines: Line[]): Record<string, number> {
	const kept = new Set(keptItems);
	const away: Record<string, number> = {};
	for (const item of items) {
		if (kept.has(item)) continue;
		away[item.state] = (away[item.state] ?? 0) + 1;
		const line = keptLines.find((candidate) => candidate.id === item.line);
		if (line) line.away[item.state] = (line.away[item.state] ?? 0) + 1;
	}
	return away;
}
