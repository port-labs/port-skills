// What the keys of every screen share: how the panel starts, what is on screen, and the answer that step() gives.
import type { Data, Detail, Nav, Order } from '../types';
import type { ActionSettings } from './actions';
import { buildLanes, groupsForYou, groupsOfAllWork } from './work';
import type { Group } from './work';

export const START: Nav = {
	tab: 0,
	sel: '',
	was: ['', ''],
	line: '',
	stage: '',
	only: null,
	old: false,
	read: false,
	scroll: 0,
	mode: '',
	q: '',
	seen: 0,
	sort: 0,
	hold: null,
	note: '',
	noteFor: '',
	picks: [],
	cur: 0,
	own: false,
};

// open: a page in the browser, or with copy its address on the clipboard. ask: words for the prompt, which the person sends
// or not. again: read Port again. tips: put the first-time tips away. admin: copy a message for the person's Port admin,
// about what they may not read. send: an action they said yes to.
export type Act = {
	open?: { kind: 'item' | 'line'; id: string } | { url: string };
	copy?: true;
	ask?: string;
	again?: true;
	tips?: true;
	admin?: true;
	send?: Order;
};

// Where the person is after a key, and what has to be done for them.
export type StepResult = { s: Nav; act?: Act };
// What step() was given. maxScroll: how far the text on screen can scroll.
export type Input = {
	nav: Nav;
	key: string;
	data: Data;
	details: Record<string, Detail>;
	maxScroll: number;
	settings: ActionSettings;
};

export const stay = (nav: Nav): StepResult => ({ s: nav });
export const goTo = (nav: Nav, changes: Partial<Nav>, act?: Act): StepResult => ({
	s: { ...nav, ...changes },
	...(act ? { act } : {}),
});

// ---- what is on screen
export const TAB = { forYou: 0, allWork: 1, lines: 2 };
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;

// The groups and lanes on screen, and what is selected in them: it, lane and stage. busy: the stages of the lane with work.
export const place = (nav: Nav, data: Data) => {
	const groups = groupsOnScreen(nav, data);
	const flat = groups.flatMap((group) => group.items);
	const lanes = buildLanes(data.items, data.lines, nav.sort);
	const lane = lanes.find((candidate) => candidate.line.id === nav.line) ?? lanes[0];
	const busy = lane?.stages.filter((stage) => stage.items.length) ?? [];
	const stage = busy.find((candidate) => candidate.id === nav.stage) ?? busy[0];
	return { groups, flat, it: flat.find((item) => item.id === nav.sel) ?? flat[0], lanes, lane, busy, stage };
};
export type Place = ReturnType<typeof place>;

function groupsOnScreen(nav: Nav, data: Data): Group[] {
	if (nav.tab === TAB.forYou) return groupsForYou(data.items);
	if (nav.tab !== TAB.allWork) return [];
	const waitingSinceBefore = nav.old && !nav.only ? new Date(data.at - TWO_DAYS).toISOString() : '';
	return groupsOfAllWork(data.items, nav.q, nav.only, data.lines, waitingSinceBefore);
}

// ---- small steps
// No question is open. The note stays, for when the person comes back to the same try.
export const CLOSED: Partial<Nav> = { mode: '', hold: null, picks: [], cur: 0, own: false };

// The character a key types, or '' when it types none.
export function typedCharacter(key: string): string {
	const character = key === 'space' ? ' ' : key;
	return [...character].length === 1 ? character : '';
}

// An emoji is two characters in JavaScript, and goes as one.
export const withoutLastCharacter = (text: string) => text.replace(/([\ud800-\udbff][\udc00-\udfff]|[^])$/, '');
