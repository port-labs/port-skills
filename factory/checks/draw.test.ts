// Every screen, in both layouts.
import { describe, expect, test } from 'bun:test';
import { app, full, setup, terminal } from './draw';
import type { Scenario } from './port';
import type { Gate } from '../types';
import { portButtonLabel } from '../hooks/actions';
import { whyQueued } from '../hooks/work';

const F = Object.fromEntries(
	await Promise.all(
		(
			[
				'typical',
				'noitems',
				'oneline',
				'long30',
				'huge',
				'names',
				'hostile',
				'roles',
				'nolines',
				'nostages',
				'noruns',
				'noitemsread',
				'bare',
				'us',
				'other',
			] as Scenario[]
		).map(async (s) => [s, await full(s)] as const),
	),
);
const T = F.typical!,
	SIZES = [
		[24, 12],
		[40, 20],
		[60, 30],
		[76, 44],
		[100, 30],
		[120, 32],
		[170, 44],
		[240, 70],
	] as const;
const ACTS = /^\s*\S?\s*(Approve|Reject|Retry|Take over|Skip|Pause( line)?|Resume( line)?|New work item|File)\s*$/i,
	squash = (s: string) => s.replace(/\s+/g, ' ');

describe('before the factory', () => {
	const gates: [string, Gate, RegExp, string[]][] = [
		['which Port', { kind: 'region' }, /Which Port do you use\?/, ['app.port.io', 'app.us.port.io']],
		['both', { kind: 'choose' }, /Which Port do you want to see\?/, ['app.port.io', 'app.us.port.io']],
		[
			'sign in',
			{ kind: 'signin', region: 'us', server: 'plugin:port-skills:port-us' },
			/plugin:port-skills:port-us/,
			['I have signed in'],
		],
		[
			'sign in, other is ready',
			{ kind: 'signin', region: 'us', server: 'x', other: 'eu' },
			/Sign in to app\.us\.port\.io/,
			['Use app.port.io instead'],
		],
		['slow', { kind: 'loading', slow: true }, /slow to answer/, ['Try again']],
		[
			'off',
			{ kind: 'off', org: 'Acme', me: 'dana@acme.example' },
			/can’t see factory lines in Acme[^]*closed beta[^]*Port role[^]*dana@acme\.example/,
			['Ask Port for access', 'What are factory lines?'],
		],
		['none', { kind: 'none', org: 'Acme' }, /No factory lines in Acme yet/, ['How to create a line']],
		[
			'no permission',
			{ kind: 'denied', org: 'Acme' },
			/can’t read factory data/,
			['Copy a message for your admin', 'Try again'],
		],
		['blocked', { kind: 'blocked', region: 'eu', server: 'port-eu' }, /connection is off/, ['Try again']],
		['down', { kind: 'down', message: 'status code 503' }, /not answering[^]*503/, ['Try again']],
	];
	for (const [name, g, says, buttons] of gates)
		for (const inApp of [false, true])
			test(`${name}, ${inApp ? 'app' : 'terminal'}`, () => {
				const t = setup(g, inApp);
				expect(t.text).toMatch(says);
				for (const b of buttons) expect(t.labels.some((l) => l.includes(b))).toBe(true);
				expect(/\/mcp/.test(t.text)).toBe(!inApp && (g.kind === 'signin' || g.kind === 'blocked'));
			});
	test('loading asks for nothing', () => {
		for (const a of [true, false]) expect(setup({ kind: 'loading' }, a).labels).toEqual([]);
	});
});

describe('nothing pretends to act', () => {
	for (const [name, f] of Object.entries(F))
		test(name, () => {
			for (const i of f.data.items.slice(0, 25)) {
				const a = app(160, f);
				a.click('tab-1');
				if (!a.draw().press[`i-${i.id}`]) continue;
				const t = a.click(`i-${i.id}`);
				expect(t.labels.filter((l) => ACTS.test(l))).toEqual([]);
				expect(t.labels.some((l) => l.trim() === `${portButtonLabel(i, f.details[i.id])} ↗`)).toBe(true);
				const w = terminal(120, 40, f, { tab: 1, sel: i.id }).draw();
				expect(w.text).toContain(`o ${portButtonLabel(i, f.details[i.id])}`);
				expect(w.text.match(/ [artpn] {1,2}(Approve|Reject|Retry|Take over|Pause|New work).*/)?.[0] ?? '').toBe('');
			}
		});
});
test('every link goes to the right Port', () => {
	const us = app(160, F.us!);
	us.click('tab-1');
	const id = F.us!.data.items[0]!.id;
	const l = us.click(`i-${id}`).links.filter((l) => /port\.io/.test(l.href));
	expect(l.length).toBeGreaterThan(0);
	for (const x of l) expect(x.href).toStartWith('https://app.us.port.io/');
	us.click('b-left');
	for (const x of us.click('tab-2').links) expect(x.href).toStartWith('https://app.us.port.io/');
});
test('it says it is a read-only beta', () => {
	expect(app(160, T).draw().text).toContain('Read-only beta');
	expect(app(60, T).draw().text).toContain('Read-only beta');
	for (const w of [76, 170]) expect(terminal(w, 44, T).draw().text).toContain('Read-only beta');
});
test('tips', () => {
	for (const t of [app(160, T, { tips: true }).draw().text, squash(terminal(76, 44, T, {}, { tips: true }).draw().text)])
		expect(t).toMatch(/New here\?[^]*waits on you[^]*what is being asked[^]*question in the chat/);
	expect(terminal(76, 44, T).draw().text).not.toContain('New here?');
	const a = app(160, T, { tips: true });
	a.click('b-x');
	expect(a.acts).toEqual([{ tips: true }]);
});
test('what is hidden is named, and there is a way out', () => {
	for (const [s, what] of [
		['nolines', 'factory lines'],
		['nostages', 'stage names'],
		['noruns', 'stage runs'],
	] as const) {
		expect(app(160, F[s]!).draw().text).toContain(`You can’t see ${what}`);
		expect(squash(terminal(76, 44, F[s]!).draw().text)).toContain(`You can’t see ${what}`);
		const r = terminal(76, 44, F[s]!);
		r.draw();
		r.press('m');
		expect(r.S.posts.at(-1).act).toEqual({ admin: true });
	}
	for (const tab of [0, 1]) {
		expect(terminal(76, 44, F.noitemsread!, { tab }).draw().text).toContain('can’t see work items');
		const a = app(160, F.noitemsread!);
		expect(a.click(`tab-${tab}`).text).toContain('can’t see work items');
	}
	expect(terminal(170, 44, F.noitemsread!, { tab: 2 }).draw().text).not.toMatch(/0 of \d|0\/\d/);
	expect(terminal(76, 44, F.nolines!, { tab: 2 }).draw().text).toContain('can’t see factory lines');
});
test('no exact number that is not known', () => {
	expect(app(160, F.huge!).draw().text).toMatch(/All work {2}1000\+/);
	const t = squash(terminal(170, 44, F.huge!, { tab: 1 }).draw().text);
	expect(t).toMatch(/1000\+/);
	expect(t).toMatch(/Showing \d+ of more than 1000 open items, yours first/);
});
test('a role you hold is your decision', () => {
	expect(app(160, F.roles!).draw().text).toMatch(/For you {2}2\+[^]*2 decisions need you/);
	expect(terminal(170, 44, F.roles!).draw().text).toMatch(/Your decision 2/);
	expect(F.roles!.data.items.filter((i) => i.forMe).length).toBe(2);
});
test('nothing to do reads as good news', () => {
	const f = { ...T, data: { ...T.data, items: T.data.items.filter((i) => !i.forMe && !i.forTeam && !i.active) } };
	for (const [x, says] of [
		[f, 'You’re all clear'],
		[F.noitems!, 'No open work in the factory'],
	] as const) {
		expect(app(160, x).draw().text).toContain(says);
		expect(terminal(76, 44, x).draw().text).toContain(says);
	}
});
test('old numbers say so', () => {
	const f = { ...T, data: { ...T.data, error: '503', at: T.data.at - 6e5 } };
	expect(app(160, f).draw().text).toMatch(/not answering[^]*last numbers/);
	expect(terminal(76, 44, f).draw().text).toMatch(/Port is not answering/);
});
test('who can answer is always there', () => {
	const i = T.data.items.find((i) => i.id === 'ACME-102')!;
	expect(terminal(170, 44, T, { sel: i.id }).draw().text).toMatch(/Can answer: /);
	const a = app(160, T);
	expect(a.click('i-ACME-102').text).toMatch(/Can answer: /);
});
test('every word of a review is on some row', () => {
	const lost: string[] = [],
		sq = (s: string) => s.replace(/[\s*`#|│•▎()!\u200b\[\]-]+/g, '');
	for (const f of [T, F.names!])
		for (const i of f.data.items)
			for (const src of [f.details[i.id]?.ask?.review, f.details[i.id]?.request, f.details[i.id]?.failed]) {
				if (!src || src.includes('```mermaid')) continue;
				const x = { ...f, data: { ...f.data, items: [i] }, details: { [i.id]: f.details[i.id]! } },
					got = sq(terminal(99, 1500, x, { tab: 1, sel: i.id, read: true }).draw().text);
				for (const w of src.replace(/<\/?[a-z][^>\n]*>/gi, ' ').split(/\s+/)) {
					const q = sq(w);
					if (q && !/^(`{3}|~{3})/.test(w) && !/^:?-+:?$/.test(w) && !got.includes(q)) lost.push(w);
				}
			}
	expect([...new Set(lost)]).toEqual([]);
});
test('keys of the side panel arrive once, in order, or not at all', async () => {
	const { default: Screen } = await import('../hooks/screen'),
		{ START } = await import('../hooks/step'),
		{ El } = await import('./draw');
	const S: any = {
			columns: 72,
			rows: 40,
			state: undefined,
			elements: El,
			setState(s: any) {
				S.state = s;
			},
			post() {},
			onKey() {},
			onPointer() {},
		},
		go = (n: number, keys: string[]) =>
			Screen({ data: T.data, details: T.details, view: {}, nav: { ...START, seen: 4 }, press: { n, keys } } as any, S);
	go(4, ['x', 'x', 'x', 'x']);
	expect(S.state).toBeUndefined();
	go(5, ['x', 'x', 'x', 'x', '3']);
	expect(S.state.tab).toBe(2);
	go(8, ['3', '2', 'down', '?']);
	expect(S.state).toMatchObject({ tab: 1, mode: 'help' });
	const { sel } = S.state;
	go(60, Array(30).fill('down'));
	expect(S.state).toMatchObject({ sel, seen: 60 });
});
describe('random keys and clicks', () => {
	const K = [
		'up',
		'down',
		'down',
		'left',
		'right',
		'return',
		'return',
		'space',
		'backspace',
		'1',
		'2',
		'3',
		'/',
		'?',
		'a',
		'r',
		't',
		'p',
		'y',
		'n',
		'm',
		'c',
		'o',
		'v',
		'l',
		'd',
		's',
		'g',
		'x',
		'k',
		'4',
		'pagedown',
		'pageup',
	];
	for (const [name, f] of Object.entries(F))
		test(
			name,
			() => {
				let seed = 7;
				const rnd = (m: number) => (seed = (seed * 48271) % 2147483647) % m;
				for (const [W, H] of SIZES)
					for (const tab of [0, 1, 2]) {
						const r = terminal(W, H, f, { tab }, { tips: tab === 0, note: tab === 1 ? 'Link copied.' : '' });
						r.draw();
						for (let i = 0; i < (name === 'huge' ? 15 : 50); i++)
							i % 4 === 3 ? r.click(rnd(W), rnd(H)) : r.press(K[rnd(K.length)]!);
					}
				for (const cols of [40, 62, 110, 160]) {
					const a = app(cols, f, { tips: cols === 62 });
					for (let i = 0; i < 40; i++) {
						const o = a.draw(),
							k = Object.keys(o.press);
						o.press[k[rnd(k.length)]!]!();
					}
				}
			},
			60000,
		);
});
test('a long decision keeps its columns, and names are quoted', () => {
	const t = terminal(76, 44, T, { sel: 'ACME-101' }).draw().text;
	expect(t).toMatch(/Approve {4}Opens the next approval, “Security sign-off”/);
	expect(t).toMatch(/Reject {5}Goes back to “2\. Plan: how to build it”/);
});
test('without the lines, an item still says its stage', () => {
	const t = squash(terminal(76, 44, F.nolines!, { tab: 1, sel: 'ACME-101' }).draw().text);
	expect(t).toContain('Plan: how to build it');
	expect(t).not.toMatch(/feature-delivery: not started/);
});
test('a search that finds nothing says what it looked at', () => {
	expect(squash(terminal(76, 44, F.huge!, { tab: 1, q: 'zzzz' }).draw().text)).toMatch(
		/Only the \d+ items loaded here were searched/,
	);
	expect(squash(terminal(76, 44, T, { tab: 1, q: 'zzzz' }).draw().text)).not.toContain('loaded here');
});
const none = (f: any, more: any) => ({
	...f,
	data: {
		...f.data,
		items: f.data.items.filter((i: any) => !i.forMe && !i.forTeam && !i.active),
		more: { ...f.data.more, ...more },
	},
});
test('all clear is only said when everything was read', () => {
	for (const more of [{ items: true }, { roles: true }])
		for (const t of [app(160, none(T, more)).draw().text, terminal(76, 44, none(T, more)).draw().text]) {
			expect(t).toContain('Nothing found for you');
			expect(t).not.toContain('all clear');
		}
	const t = squash(app(160, { ...T, data: { ...none(T, { items: true }).data, away: { failed: 40 } } }).draw().text),
		n = T.data.items.filter((i) => !i.forMe && !i.forTeam && !i.active && i.state === 'failed').length;
	expect(t).toContain(`${n + 40}+`);
});
test('items that may not be read are never called no work', () => {
	for (const tab of [0, 1, 2])
		for (const [cols, x] of [
			[76, terminal(76, 44, F.noitemsread!, { tab })],
			[160, terminal(160, 44, F.noitemsread!, { tab })],
			[160, app(160, F.noitemsread!, { tab } as any)],
		] as const) {
			const t = squash(x.draw().text);
			expect([cols, tab, /no open work|Nothing finished|All work \(?0/.exec(t)?.[0]]).toEqual([cols, tab, undefined]);
		}
});
test('hidden lines are named, also when nothing is open', () => {
	const f = { ...F.nolines!, data: { ...F.nolines!.data, items: [] } };
	expect(squash(terminal(76, 44, f).draw().text)).toContain('You can’t see factory lines');
});
test('a line that was only partly read promises nothing', () => {
	const l = { ...T.data.lines[0]!, status: 'active', held: 1, max: 15 };
	expect(whyQueued(l, true).reason).not.toMatch(/within minutes/);
	expect(whyQueued(l).reason).toMatch(/within minutes/);
});
test('a link to copy by hand is shown whole', () => {
	const url = 'https://app.port.io/org_1/_factory_work_itemEntity?identifier=' + 'ACME-'.repeat(20);
	expect(
		terminal(76, 44, T, {}, { note: `Copy this yourself: ${url}` } as any)
			.draw()
			.text.replace(/\s+/g, ''),
	).toContain(url);
});
