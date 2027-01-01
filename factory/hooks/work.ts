// The work in the factory, sorted for a person: in groups, on lines, by who has to do something, and in numbers.
import type { Data, Item, Line, Run, Stage } from '../types';
import { STATE, STATE_ORDER } from './theme';
import { nameFromEmail, teamName } from './text';

// ---- who an item waits for
// Names of the people, teams and roles, with "you" first.
export function waitingOnNames(item: Item, me: string): string[] {
	const people = item.users
		.map((email) => (email.toLowerCase() === me.toLowerCase() ? 'you' : nameFromEmail(email)))
		.sort((one, other) => Number(other === 'you') - Number(one === 'you'));
	const roles = item.roles.map((role) => `the ${role} role`);
	return [...new Set([...people, ...item.teams.map(teamName), ...roles])];
}

// The words after "waiting for": the names, or what has to happen when nobody is named.
export function waitingOnText(item: Item, me: string): string {
	const names = waitingOnNames(item, me).join(', ');
	if (names) return names;
	if (item.state === 'queued') return 'its turn';
	if (/review/i.test(item.progress)) return 'a pull request review';
	if (/merge/i.test(item.progress + item.stageTitle)) return 'the merge';
	return item.stageTitle.toLowerCase() || 'the next step';
}

// who: what did this run, as Port calls it. Everything but "none" and "human" is an agent.
export const isAgentRun = (run: { who: string } | undefined) => !!run?.who && !/^(none|human)$/.test(run.who);

// The stage that a run was for. Its line can have lost that stage since, and Port may not name one.
export function runStageTitle(line: Line | undefined, run: Run): string {
	if (!run.stage) return 'Unknown stage';
	return line?.stages.find((stage) => stage.id === run.stage)?.title ?? run.stage.replace(/_/g, ' ');
}

// ---- what an order is tied to
// The list (port-lists.ts), the details (read-item.ts) and the last read before an action (send.ts) come from different
// answers of Port, and their versions are compared. So all three are made here. Without a stage or a run, that part is
// empty.
export const itemVersion = (state: unknown, stage: unknown, lastRunId: unknown) =>
	`${state}/${stage ?? ''}/${lastRunId ?? ''}`;
// The try that waits for a person when one does, and the last one otherwise.
export const currentRunId = (
	pending: { stageRun?: unknown } | undefined | null,
	lastRun: { identifier: unknown } | undefined,
) => String((pending ? pending.stageRun : lastRun?.identifier) ?? '');

// ---- where an item is
export const lineName = (data: Data, item: Item) =>
	data.lines.find((line) => line.id === item.line)?.title ?? (item.line || 'No line');

export function nextStage(line: Line | undefined, item: Item): Stage | undefined {
	if (!line) return undefined;
	const index = line.stages.findIndex((stage) => stage.id === item.stage);
	return index < 0 ? undefined : line.stages[index + 1];
}

// The item's stage, or '' when its line has no such stage. Queued work has none yet: it stands at the start of its line.
export function currentStageId(item: Item, lines: Line[]): string {
	const line = lines.find((candidate) => candidate.id === item.line);
	return line?.stages.some((stage) => stage.id === item.stage) ? item.stage : '';
}

// Why queued work has not started. An item keeps its slot until it is done or cancelled, also while it waits or has failed.
// isPartlyRead: Port has more open items than were read, so the line may hold more than we counted.
export function whyQueued(line: Line | undefined, isPartlyRead = false): { headline: string; reason: string } {
	if (!line)
		return {
			headline: 'No factory line yet',
			reason: 'It starts once someone puts it on a line in Port.',
		};
	if (line.status === 'paused')
		return { headline: `${line.title} is paused`, reason: 'It starts when the line is resumed.' };
	if (line.max && line.held >= line.max) {
		const heldByFailed = line.stuck ? `, ${line.stuck} by failed items` : '';
		return {
			headline: `Waiting for a slot on ${line.title}`,
			reason: `${line.held} of ${line.max} slots are held${heldByFailed}. A slot frees up when an item is done or cancelled.`,
		};
	}
	if (isPartlyRead)
		return {
			headline: `Queued on ${line.title}`,
			reason: `At least ${line.held} of ${line.max} slots are held. Open the line in Port to see if one is free.`,
		};
	return {
		headline: 'Queued, though its line has free slots',
		reason: `${line.held} of ${line.max} slots are held. It should start within minutes. If it does not, open it in Port.`,
	};
}

// ---- groups of items
export type Group = { title: string; items: Item[] };

// Longest wait first, in every list: the order never changes between two screens.
function byLongestWait(one: Item, other: Item): number {
	if (one.since !== other.since) return one.since < other.since ? -1 : 1;
	return one.id < other.id ? -1 : 1;
}

// What waits for this person or their team: decisions, and their own failed items.
export const needsMe = (items: Item[]) => ({
	toDecide: items.filter((item) => item.state === 'ask' && (item.forMe || item.forTeam)).sort(byLongestWait),
	toFix: items.filter((item) => item.state === 'failed' && item.forMe).sort(byLongestWait),
});

// "For you" is sorted by what a person can do about it, not by Port's state names.
export function groupsForYou(items: Item[]): Group[] {
	const { toDecide, toFix } = needsMe(items);
	const forTeam = items.filter((item) => item.state === 'failed' && item.forTeam && !item.forMe);
	const listed = new Set([...toDecide, ...toFix, ...forTeam]);
	const others = items.filter((item) => item.active && !listed.has(item));
	const inProgress = others.filter((item) => item.state !== 'queued');
	const queued = others.filter((item) => item.state === 'queued');
	const groups = [
		{ title: 'Your decision', items: toDecide },
		{ title: 'Yours to fix', items: toFix },
		{ title: 'Yours, in progress', items: inProgress.sort(byLongestWait) },
		{ title: 'Yours, queued', items: queued.sort(byLongestWait) },
		{ title: 'Your team can pick up', items: forTeam.sort(byLongestWait) },
	];
	return groups.filter((group) => group.items.length);
}

// "All work", by state. only: one stage of one line. waitingSinceBefore: only items that have waited since before this date.
export function groupsOfAllWork(
	items: Item[],
	search: string,
	only: { line: string; stage: string } | null,
	lines: Line[],
	waitingSinceBefore = '',
): Group[] {
	const lineTitles = new Map(lines.map((line) => [line.id, line.title]));
	const isShown = (item: Item) => {
		if (waitingSinceBefore && item.since >= waitingSinceBefore) return false;
		if (only && (item.line !== only.line || currentStageId(item, lines) !== only.stage)) return false;
		return hasAllWords(searchableText(item, lineTitles.get(item.line)), search);
	};
	const shown = items.filter(isShown);
	const groups = STATE_ORDER.map((state) => ({
		title: STATE[state]!.label,
		items: shown.filter((item) => item.state === state).sort(byLongestWait),
	}));
	return groups.filter((group) => group.items.length);
}

export const findLines = (lines: Line[], search: string) =>
	search.trim() ? lines.filter((line) => hasAllWords(`${line.title} ${line.id}`, search)) : [];

function searchableText(item: Item, lineTitle: string | undefined): string {
	// A team is found by Port's own name and by the name on screen.
	const teams = item.teams.map((team) => team + ' ' + teamName(team));
	return [
		item.title,
		item.id,
		`${lineTitle}`,
		item.stageTitle,
		item.users.join(' '),
		teams.join(' '),
		item.roles.join(' '),
		item.owner,
		item.by,
		`${STATE[item.state]?.label}`,
	].join(' ');
}

function hasAllWords(text: string, search: string): boolean {
	const searched = text.toLowerCase().replace(/\u200b/g, '');
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	return words.every((word) => searched.includes(word));
}

// ---- lanes: a line with the work on it, each item at its stage
export type Lane = { line: Line; items: Item[]; stages: { id: string; title: string; items: Item[] }[] };

// sortIndex: a place in LANE_SORTS. It may be past the end, and then starts over.
export function buildLanes(items: Item[], lines: Line[], sortIndex = 0): Lane[] {
	const { score } = LANE_SORTS[sortIndex % LANE_SORTS.length]!;
	const lanes = lines.map((line) => buildLane(line, items, lines));
	return lanes.sort(
		(one, other) =>
			score(other) - score(one) || other.items.length - one.items.length || (one.line.title < other.line.title ? -1 : 1),
	);
}

function buildLane(line: Line, allItems: Item[], lines: Line[]): Lane {
	const items = allItems.filter((item) => item.line === line.id).sort(byLongestWait);
	const notStarted = items.filter((item) => currentStageId(item, lines) === '');
	const stages = line.stages.map((stage) => ({ ...stage, items: items.filter((item) => item.stage === stage.id) }));
	return {
		line,
		items,
		stages: notStarted.length ? [{ id: '', title: 'Not started', items: notStarted }, ...stages] : stages,
	};
}

// Since when something on this line has stood still for a person: a question, or a failure. Empty when nothing does.
export function waitingSince(lane: Lane): string {
	const waiting = lane.items.filter((item) => item.state === 'ask' || item.state === 'failed');
	return waiting.map((item) => item.since).sort()[0] ?? '';
}

export const averageCost = (line: Line) => (line.done ? line.doneCost / line.done : 0);

const DAY = 24 * 60 * 60 * 1000;

function longestWait(lane: Lane): number {
	const since = waitingSince(lane);
	return since ? Date.now() - Date.parse(since) : 0;
}

// Paused with work on it comes first, then failures, how long people have been waited for, and full lines that keep work out.
function urgency(lane: Lane): number {
	const { line } = lane;
	const isPausedWithWork = line.status === 'paused' && lane.items.length > 0;
	const keepsWorkOut = line.max > 0 && line.held >= line.max && line.queued > 0;
	return (isPausedWithWork ? 100 : 0) + line.stuck + Math.min(10, longestWait(lane) / DAY) + (keepsWorkOut ? 5 : 0);
}

// The orders a person can choose for the lines. The highest score comes first.
export const LANE_SORTS: { name: string; score: (lane: Lane) => number }[] = [
	{ name: 'most urgent', score: urgency },
	{ name: 'longest wait', score: longestWait },
	{ name: 'fullest', score: ({ line }) => (line.max ? line.held / line.max : 0) },
	{ name: 'average cost', score: ({ line }) => averageCost(line) },
];

// ---- numbers. One that Port cut off is never shown as if it were exact: it gets a +.
// How many items wait for this person. With a +, when newer items could not all be checked for their role.
export function needsMeCount(data: Data): string {
	const { toDecide, toFix } = needsMe(data.items);
	const count = toDecide.length + toFix.length;
	if (!count) return '';
	return data.more.roles ? `${count}+` : `${count}`;
}

export const openItemCount = (data: Data) => `${data.items.length + data.hidden}${data.more.items ? '+' : ''}`;

// All open items in this state, with those that did not fit in the panel.
export function openCountInState(data: Data, state: string): string {
	const shown = data.items.filter((item) => item.state === state).length;
	return `${shown + (data.away[state] ?? 0)}${data.more.items ? '+' : ''}`;
}

// How many of a line's items are in this state, with those that did not fit in the panel.
export const countInState = (lane: Lane, state: string) =>
	lane.items.filter((item) => item.state === state).length + (lane.line.away[state] ?? 0);

// How many of a line's open items did not fit in the panel.
export const notShownCount = (line: Line) => Object.values(line.away).reduce((sum, count) => sum + count, 0);

// How full a line is: "3 of 10". Without the items only its size is known.
export function slotsHeld(data: Data, line: Line): string {
	if (data.missing.includes('items')) return `${line.max}`;
	return `${line.held}${data.more.items ? '+' : ''} of ${line.max}`;
}

// A line with work on it, or paused. Without the right to read items, no line can be called idle.
export const isLiveLane = (lane: Lane, data: Data) =>
	data.missing.includes('items') || lane.items.length > 0 || notShownCount(lane.line) > 0 || lane.line.status === 'paused';

// ---- what is not here
const PART_NAMES: Record<string, string> = {
	items: 'work items',
	lines: 'factory lines',
	stages: 'stage names',
	runs: 'stage runs',
};
// What Port did not let this person read, in words.
export const missingPartNames = (data: Data) => data.missing.map((part) => PART_NAMES[part]).join(' and ');

// Only when everything was read can the panel say that nothing waits for this person.
export const isEverythingRead = (data: Data) => !data.more.items && !data.more.roles;
export const MAYBE_MORE_FOR_YOU = 'None of the items checked here needs you. Others may wait for you or your role.';

// What a very large factory leaves out, in a few sentences. Empty when everything is here.
export function leftOutNotice(data: Data): string {
	const { hidden, more } = data;
	const sentences: string[] = [];
	if (hidden || more.items) {
		const total = `${more.items ? 'more than ' : ''}${data.items.length + hidden}`;
		sentences.push(`Showing ${data.items.length} of ${total} open items, yours first. The rest are in Port.`);
	}
	if (more.lines) sentences.push(`Only the first ${data.lines.length} lines are shown.`);
	if (more.stages && !more.lines) sentences.push('Some stage names could not be loaded.');
	if (more.roles) sentences.push('Some waiting items were not checked for your role.');
	return sentences.join(' ');
}
