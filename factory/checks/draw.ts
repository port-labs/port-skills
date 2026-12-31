// Draws both layouts without Claude Code, and checks the rules that every screen has to keep.
import type { Data, Detail, Gate, Nav } from '../types';
import { NOW, org } from './port';
import type { Scenario } from './port';

// ---- what Claude Code gives to the code that draws
// any: an element here is a plain object. n: its name. children: what is in it. The rest are its props.
type Element = any;

const withoutEmpty = (children: Element[]) =>
	children.flat(9).filter((child) => child !== null && child !== undefined && child !== false && child !== '');

// Bun turns the JSX of the panel's files into calls of h().
(globalThis as any).h = (type: string | ((props: object) => Element), props: object | null, ...children: Element[]) => {
	const allProps = { ...props, children: withoutEmpty(children) };
	return typeof type === 'function' ? type(allProps) : { n: type, ...allProps };
};

const ELEMENT_NAMES = ['Box', 'Text', 'Button', 'Svg', 'Input', 'Markdown', 'Link'];
export const El: Element = Object.fromEntries(
	ELEMENT_NAMES.map((name) => [name, (props: object) => ({ n: name, ...props })]),
);

// Imported only now, because they need h().
const { default: Screen } = await import('../hooks/screen');
const { App } = await import('../hooks/app');
const { Setup } = await import('../hooks/setup');
const { START, click, step } = await import('../hooks/step');
const { fillRoles, loadAll } = await import('../hooks/read-port');
const { readItem, squeeze } = await import('../hooks/read-item');

// ---- what there is to draw
Date.now = () => NOW + 1000;

const VIEW = { light: false, full: false, shown: true, tips: false, note: '', acts: false, jobs: [] };

export type Full = { data: Data; details: Record<string, Detail> };

// Everything the panel knows about a made-up organization, with the details of its first 60 items.
export async function full(name: Scenario): Promise<Full> {
	const { call } = org(name);
	const rolesByItem = new Map();
	const loaded = await loadAll(call, { server: 'port', region: name === 'us' ? 'us' : 'eu' }, NOW, rolesByItem);
	if (!('data' in loaded)) throw new Error(name + ' has nothing to draw');
	const data = (await fillRoles(call, loaded.data, rolesByItem)) ?? loaded.data;
	const details: Record<string, Detail> = {};
	for (const item of data.items.slice(0, 60)) details[item.id] = await readItem(call, data, item);
	return { data, details };
}

// ---- rules for every drawing
// Claude Code takes 100,000 characters of JSON for one drawing. This is a little less, to be safe.
const MAX_SIZE = 98000;
const MAX_ELEMENTS = 18000;

// What shows up when a value is missing.
const BAD_TEXT = /undefined|NaN|\[object/;

function textOf(element: Element): string {
	if (typeof element !== 'object') return String(element);
	const inside = (element.children ?? []).map(textOf).join('');
	return inside || element.text || element.label || '';
}

// ---- the terminal: rows of text, each exactly as wide as the pane
// view: what differs from VIEW.
export function terminal(width: number, height: number, factory: Full, nav: Partial<Nav> = {}, view: object = {}) {
	const surface = createSurface(width, height);
	const draw = () => {
		const selectedId = { ...START, ...nav, ...surface.state }.sel;
		const props = {
			data: factory.data,
			details: detailsNear(factory, selectedId),
			view: { ...VIEW, ...view },
			nav: { ...START, ...nav },
			press: { n: 0, keys: [] },
		};
		const tree: Element = Screen(props, surface);
		const rows: string[] = tree.children.map(textOf);
		const size = JSON.stringify(tree).length;
		checkRows(rows, width, height);
		// A very high terminal is only used to see a whole text.
		if (size > MAX_SIZE && height < 1000) throw new Error('drawing of ' + size);
		return { rows, text: rows.join('\n'), size, tree };
	};
	return {
		S: surface,
		draw,
		tree: () => draw().tree,
		press(key: string) {
			surface.key({ key });
			return draw();
		},
		click(column: number, row: number) {
			surface.ptr({ type: 'up', button: 'left', x: column, y: row });
			return draw();
		},
	};
}

// What Screen gets from Claude Code. posts: what it sent to the panel. key and ptr: its own handlers, there after a drawing.
// any: a test reads and presses whatever it needs.
function createSurface(width: number, height: number): any {
	const surface: any = {
		columns: width,
		rows: height,
		state: undefined,
		posts: [],
		elements: El,
		setState(state: unknown) {
			surface.state = state;
		},
		post(message: unknown) {
			surface.posts.push(message);
		},
		onKey(handler: unknown) {
			surface.key = handler;
		},
		onPointer(handler: unknown) {
			surface.ptr = handler;
		},
	};
	return surface;
}

// Like detailsThatFit() in pane.ts, but the first details go first here, and the item on screen is squeezed only when it
// did not fit.
function detailsNear({ data, details }: Full, selectedId: string): Record<string, Detail> {
	const near: Record<string, Detail> = {};
	let room = 92000 - JSON.stringify(data).length;
	for (const [id, detail] of Object.entries(details)) {
		const size = JSON.stringify(detail).length;
		if (size >= room) continue;
		near[id] = detail;
		room -= size;
	}
	const selected = details[selectedId];
	if (selected && !near[selectedId]) near[selectedId] = squeeze(selected, 20000);
	return near;
}

// Bun and the panel do not agree on the width of these, so a row that holds one is not measured.
const EMOJI_OF_UNCLEAR_WIDTH = /[⚡️]/u;
const RIGHT_TO_LEFT = /[\u0590-\u08ff]/;

function checkRows(rows: string[], width: number, height: number) {
	if (rows.length !== height) throw new Error(`${rows.length} rows of ${height}`);
	for (const [index, row] of rows.entries()) {
		const rowWidth = Bun.stringWidth(row);
		const canBeMeasured = !EMOJI_OF_UNCLEAR_WIDTH.test(row) && !RIGHT_TO_LEFT.test(row);
		if (rowWidth !== width && canBeMeasured) throw new Error(`row ${index} is ${rowWidth} of ${width}: ${row}`);
		if (BAD_TEXT.test(row)) throw new Error('bad text: ' + row);
	}
}

// ---- the app: a tree of elements
// press: what each button does, by its key. labels: of the buttons and links.
export type Tree = {
	tree: Element;
	text: string;
	press: Record<string, () => void>;
	links: { href: string; label: string }[];
	labels: string[];
	size: number;
};

// Checks every element of a drawing, and collects what a person can read and press in it.
export function walk(tree: Element): Tree {
	const press: Tree['press'] = {};
	const links: Tree['links'] = [];
	const labels: string[] = [];
	const texts: string[] = [];
	const keys = new Set<string>();
	const hotkeys = new Set<string>();
	let elementCount = 0;

	const visit = (element: Element) => {
		elementCount++;
		if (typeof element !== 'object') {
			if (BAD_TEXT.test(String(element))) throw new Error('bad text: ' + element);
			texts.push(String(element));
			return;
		}
		checkElement(element);
		// A box has the key of the button around it.
		if (element.key && element.n !== 'Box') addOnce(keys, element.key, 'key');
		if (element.hotkey) addOnce(hotkeys, element.hotkey, 'hotkey');
		if (element.n === 'Button') {
			press[element.key] = element.onPress;
			labels.push(element.label);
		}
		if (element.n === 'Link') {
			links.push({ href: element.href, label: textOf(element) });
			labels.push(textOf(element));
		}
		if (element.n === 'Markdown') texts.push(element.text);
		for (const child of element.children ?? []) visit(child);
	};
	visit(tree);

	const size = JSON.stringify(tree).length;
	if (elementCount > MAX_ELEMENTS || size > MAX_SIZE) throw new Error(`${elementCount} elements, ${size} characters`);
	return { tree, text: texts.join('\n'), press, links, labels, size };
}

function addOnce(seen: Set<string>, value: string, what: string) {
	if (seen.has(value)) throw new Error(`${what} twice: ${value}`);
	seen.add(value);
}

function checkElement(element: Element) {
	if (!ELEMENT_NAMES.includes(element.n)) throw new Error('unknown element ' + JSON.stringify(element).slice(0, 200));
	switch (element.n) {
		case 'Button':
			if (!element.label || !element.key) throw new Error('a button without a name');
			break;
		case 'Link':
			if (!/^https?:\/\//.test(element.href)) throw new Error('link to ' + element.href);
			break;
		case 'Svg':
			if (!element.alt || BAD_TEXT.test(element.source)) throw new Error('picture');
			break;
		case 'Markdown':
			if (typeof element.text !== 'string' || BAD_TEXT.test(element.text)) throw new Error('markdown');
			break;
	}
}

// The app as a person uses it, from START on. view: what differs from VIEW.
// In the answer, s is where the person is now, and acts is what step() asked to do.
export function app(cols: number, factory: Full, view: object = {}) {
	const { data, details } = factory;
	const shownView = { ...VIEW, ...view };
	const tools = {
		go: async (key: string) => {
			const next = step(click(screen.s, key), key, data, details, 0, shownView);
			screen.s = next.s;
			if (next.act) screen.acts.push(next.act);
		},
		find: async (words: string) => {
			screen.s = { ...screen.s, tab: 1, q: words, sel: '', read: false };
		},
		type: async (text: string) => {
			screen.s = { ...screen.s, note: text };
		},
	};
	const screen = {
		s: { ...START } as Nav,
		// any: a test compares each one with what it expects.
		acts: [] as any[],
		draw: () => {
			const input = { d: data, det: details, nav: screen.s, view: shownView, cols, now: NOW + 30000 };
			return walk(App(El, input, tools));
		},
		click: (key: string): Tree => {
			const { press } = screen.draw();
			if (!press[key]) throw new Error(`no button ${key} in ${Object.keys(press).slice(0, 30)}`);
			press[key]();
			return screen.draw();
		},
	};
	return screen;
}

// ---- the screens before the factory
// pressed: gets the key of each button that is pressed.
export const setup = (gate: Gate, inApp: boolean, pressed: string[] = [], light = false) =>
	walk(
		Setup(El, gate, {
			inApp,
			light,
			note: '',
			press: (key: string) => {
				pressed.push(key);
			},
		}),
	);
