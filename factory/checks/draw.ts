// Draws both layouts without Claude Code, and checks the rules every screen has to keep.
import type { Data, Detail, Gate, Nav } from '../types';
import { NOW, org } from './port';
import type { Scenario } from './port';
const flat = (kids: any[]) => kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false && x !== '');
(globalThis as any).h = (n: any, p: any, ...kids: any[]) =>
	typeof n === 'function' ? n({ ...p, children: flat(kids) }) : { n, ...p, children: flat(kids) };
const NAMES = ['Box', 'Text', 'Button', 'Svg', 'Input', 'Markdown', 'Link'];
export const El: any = Object.fromEntries(NAMES.map((n) => [n, (p: any) => ({ n, ...p })]));
const { default: Screen } = await import('../hooks/screen'),
	{ App } = await import('../hooks/app'),
	{ Setup } = await import('../hooks/setup');
const { START, click, step } = await import('../hooks/step'),
	{ fillRoles, loadAll } = await import('../hooks/read-port'),
	{ readItem, squeeze } = await import('../hooks/read-item');
Date.now = () => NOW + 1000;
export type Full = { data: Data; details: Record<string, Detail> };
const VIEW = { light: false, full: false, shown: true, tips: false, note: '', acts: false, jobs: [] };
export async function full(name: Scenario): Promise<Full> {
	const { call } = org(name),
		cache = new Map(),
		got: any = await loadAll(call, { server: 'port', region: name === 'us' ? 'us' : 'eu' }, NOW, cache);
	if (!got.data) throw new Error(name + ' has nothing to draw');
	const data: Data = (await fillRoles(call, got.data, cache)) ?? got.data,
		details: Record<string, Detail> = {};
	for (const i of data.items.slice(0, 60)) details[i.id] = await readItem(call, data, i);
	return { data, details };
}
const text = (x: any): string =>
	typeof x === 'object' ? (x.children ?? []).map(text).join('') || x.text || x.label || '' : String(x);
const bad = /undefined|NaN|\[object/;

// ---- terminal: rows of text, each exactly as wide as the pane
export function terminal(W: number, H: number, f: Full, nav: Partial<Nav> = {}, view: any = {}) {
	const S: any = {
		columns: W,
		rows: H,
		state: undefined,
		posts: [],
		elements: El,
		setState(s: any) {
			S.state = s;
		},
		post(x: any) {
			S.posts.push(x);
		},
		onKey(q: any) {
			S.key = q;
		},
		onPointer(q: any) {
			S.ptr = q;
		},
	};
	const draw = () => {
		const at: Nav = { ...START, ...nav, ...(S.state ?? {}) },
			near: Record<string, Detail> = {};
		let room = 92000 - JSON.stringify(f.data).length; // as register.tsx does it
		for (const q of Object.keys(f.details)) {
			const n = JSON.stringify(f.details[q]).length;
			if (n < room) {
				near[q] = f.details[q]!;
				room -= n;
			}
		}
		if (at.sel && f.details[at.sel] && !near[at.sel]) near[at.sel] = squeeze(f.details[at.sel]!, 20000);
		const t: any = Screen(
			{
				data: f.data,
				details: near,
				view: { ...VIEW, ...view },
				nav: { ...START, ...nav },
				press: { n: 0, keys: [] },
			} as any,
			S,
		);
		const rows: string[] = t.children.map(text),
			size = JSON.stringify(t).length;
		if (rows.length !== H) throw new Error(`${rows.length} rows of ${H}`);
		for (const [n, r] of rows.entries()) {
			if (Bun.stringWidth(r) !== W && !/[⚡️]/u.test(r) && !/[\u0590-\u08ff]/.test(r))
				throw new Error(`row ${n} is ${Bun.stringWidth(r)} of ${W}: ${r}`);
			if (bad.test(r)) throw new Error('bad text: ' + r);
		}
		if (size > 98000 && H < 1000) throw new Error('drawing of ' + size);
		return { rows, text: rows.join('\n'), size, tree: t };
	};
	return {
		S,
		draw,
		tree: () => draw().tree,
		press(k: string) {
			S.key({ key: k });
			return draw();
		},
		click(x: number, y: number) {
			S.ptr({ type: 'up', button: 'left', x, y });
			return draw();
		},
	};
}
// ---- app: a tree of elements
export type Tree = {
	tree: any;
	text: string;
	press: Record<string, () => void>;
	links: { href: string; label: string }[];
	labels: string[];
	size: number;
};
export function walk(tree: any): Tree {
	const press: Tree['press'] = {},
		links: Tree['links'] = [],
		labels: string[] = [],
		hot = new Set<string>(),
		keys = new Set<string>(),
		said: string[] = [];
	let nodes = 0;
	const go = (x: any) => {
		nodes++;
		if (typeof x !== 'object') {
			if (bad.test(String(x))) throw new Error('bad text: ' + x);
			said.push(String(x));
			return;
		}
		if (!NAMES.includes(x.n)) throw new Error('unknown element ' + JSON.stringify(x).slice(0, 200));
		if (x.key && x.n !== 'Box') {
			if (keys.has(x.key)) throw new Error('key twice: ' + x.key);
			keys.add(x.key);
		}
		if (x.hotkey) {
			if (hot.has(x.hotkey)) throw new Error('hotkey twice: ' + x.hotkey);
			hot.add(x.hotkey);
		}
		if (x.n === 'Button') {
			if (!x.label || !x.key) throw new Error('a button without a name');
			press[x.key] = x.onPress;
			labels.push(x.label);
		}
		if (x.n === 'Link') {
			if (!/^https:\/\//.test(x.href) && !/^http:\/\//.test(x.href)) throw new Error('link to ' + x.href);
			links.push({ href: x.href, label: text(x) });
			labels.push(text(x));
		}
		if (x.n === 'Svg' && (!x.alt || bad.test(x.source))) throw new Error('picture');
		if (x.n === 'Markdown') {
			if (typeof x.text !== 'string' || bad.test(x.text)) throw new Error('markdown');
			said.push(x.text);
		}
		for (const k of x.children ?? []) go(k);
	};
	go(tree);
	const size = JSON.stringify(tree).length;
	if (nodes > 18000 || size > 98000) throw new Error(`${nodes} elements, ${size} characters`);
	return { tree, text: said.join('\n'), press, links, labels, size };
}
export function app(cols: number, f: Full, view: any = {}) {
	let s: Nav = { ...START };
	const acts: any[] = [];
	const draw = () =>
		walk(
			App(
				El,
				{ d: f.data, det: f.details, nav: s, view: { ...VIEW, ...view }, cols, now: NOW + 30000 },
				{
					go: async (k) => {
						const r = step(click(s, k), k, f.data, f.details, 0, { ...VIEW, ...view });
						s = r.s;
						if (r.act) acts.push(r.act);
					},
					find: async (q) => {
						s = { ...s, tab: 1, q, sel: '', read: false };
					},
					type: async (t) => {
						s = { ...s, note: t };
					},
				},
			),
		);
	return {
		draw,
		acts,
		get s() {
			return s;
		},
		click(k: string) {
			const p = draw().press[k];
			if (!p) throw new Error(`no button ${k} in ${Object.keys(draw().press).slice(0, 30)}`);
			p();
			return draw();
		},
	};
}
export const setup = (g: Gate, inApp: boolean, pressed: string[] = [], light = false) =>
	walk(
		Setup(El, g, {
			inApp,
			light,
			note: '',
			press: (k: string) => {
				pressed.push(k);
			},
		}),
	);
