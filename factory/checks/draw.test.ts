// Every screen, in both layouts.
import { describe, expect, test } from 'bun:test';
import { app, El, full, setup, terminal } from './draw';
import type { Full } from './draw';
import { org } from './port';
import type { Scenario } from './port';
import type { Data, Gate } from '../types';
import { portButtonLabel } from '../hooks/actions';
import { readItem } from '../hooks/read-item';
import { whyQueued } from '../hooks/work';

const SCENARIOS = [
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
] as const satisfies Scenario[];

const loaded = await Promise.all(SCENARIOS.map(async (name) => [name, await full(name)] as const));
const factories = Object.fromEntries(loaded) as Record<(typeof SCENARIOS)[number], Full>;
const typical = factories.typical;

// Width and height.
const TERMINAL_SIZES = [
	[24, 12],
	[40, 20],
	[60, 30],
	[76, 44],
	[100, 30],
	[120, 32],
	[170, 44],
	[240, 70],
] as const;

// Text that is spread over several rows, as one line.
const squash = (text: string) => text.replace(/\s+/g, ' ');

const withData = (factory: Full, changes: Partial<Data>): Full => ({
	...factory,
	data: { ...factory.data, ...changes },
});

// The items that need nothing from this person.
const itemsOfOthers = ({ data }: Full) => data.items.filter((item) => !item.forMe && !item.forTeam && !item.active);

describe('before the factory', () => {
	const gates: { name: string; gate: Gate; says: RegExp; buttons: string[] }[] = [
		{
			name: 'which Port',
			gate: { kind: 'region' },
			says: /Which Port do you use\?/,
			buttons: ['app.port.io', 'app.us.port.io'],
		},
		{
			name: 'both',
			gate: { kind: 'choose' },
			says: /Which Port do you want to see\?/,
			buttons: ['app.port.io', 'app.us.port.io'],
		},
		{
			name: 'sign in',
			gate: { kind: 'signin', region: 'us', server: 'plugin:port-skills:port-us' },
			says: /plugin:port-skills:port-us/,
			buttons: ['I have signed in'],
		},
		{
			name: 'sign in, other is ready',
			gate: { kind: 'signin', region: 'us', server: 'x', other: 'eu' },
			says: /Sign in to app\.us\.port\.io/,
			buttons: ['Use app.port.io instead'],
		},
		{ name: 'slow', gate: { kind: 'loading', slow: true }, says: /slow to answer/, buttons: ['Try again'] },
		{
			name: 'off',
			gate: { kind: 'off', org: 'Acme', me: 'dana@acme.example' },
			says: /can’t see factory lines in Acme[^]*closed beta[^]*Port role[^]*dana@acme\.example/,
			buttons: ['Ask Port for access', 'What are factory lines?'],
		},
		{
			name: 'none',
			gate: { kind: 'none', org: 'Acme' },
			says: /No factory lines in Acme yet/,
			buttons: ['How to create a line'],
		},
		{
			name: 'no permission',
			gate: { kind: 'denied', org: 'Acme' },
			says: /can’t read factory data/,
			buttons: ['Copy a message for your admin', 'Try again'],
		},
		{
			name: 'blocked',
			gate: { kind: 'blocked', region: 'eu', server: 'port-eu' },
			says: /connection is off/,
			buttons: ['Try again'],
		},
		{
			name: 'down',
			gate: { kind: 'down', message: 'status code 503' },
			says: /not answering[^]*503/,
			buttons: ['Try again'],
		},
	];
	for (const { name, gate, says, buttons } of gates) {
		for (const inApp of [false, true]) {
			test(`${name}, ${inApp ? 'app' : 'terminal'}`, () => {
				const screen = setup(gate, inApp);
				expect(screen.text).toMatch(says);
				for (const button of buttons) expect(screen.labels.some((label) => label.includes(button))).toBe(true);
				// Only the terminal has the /mcp command.
				const needsConnection = gate.kind === 'signin' || gate.kind === 'blocked';
				expect(/\/mcp/.test(screen.text)).toBe(!inApp && needsConnection);
			});
		}
	}

	test('loading asks for nothing', () => {
		for (const inApp of [true, false]) expect(setup({ kind: 'loading' }, inApp).labels).toEqual([]);
	});
});

describe('nothing pretends to act', () => {
	const ACTION_LABELS =
		/^\s*\S?\s*(Approve|Reject|Retry|Take over|Skip|Pause( line)?|Resume( line)?|New work item|File)\s*$/i;
	const ACTION_BUTTONS = / [artpn] {1,2}(Approve|Reject|Retry|Take over|Pause|New work).*/;

	for (const [name, factory] of Object.entries(factories)) {
		test(name, () => {
			for (const item of factory.data.items.slice(0, 25)) {
				const portButton = portButtonLabel(item, factory.details[item.id]);
				const desktop = app(160, factory);
				desktop.click('tab-1');
				// A very long list does not show every item.
				if (!desktop.draw().press[`i-${item.id}`]) continue;
				const { labels } = desktop.click(`i-${item.id}`);
				expect(labels.filter((label) => ACTION_LABELS.test(label))).toEqual([]);
				expect(labels.some((label) => label.trim() === `${portButton} ↗`)).toBe(true);

				const { text } = terminal(120, 40, factory, { tab: 1, sel: item.id }).draw();
				expect(text).toContain(`o ${portButton}`);
				expect(text.match(ACTION_BUTTONS)?.[0] ?? '').toBe('');
			}
		});
	}
});

test('every link goes to the right Port', () => {
	const desktop = app(160, factories.us);
	desktop.click('tab-1');
	const { id } = factories.us.data.items[0]!;
	const links = desktop.click(`i-${id}`).links.filter((link) => /port\.io/.test(link.href));
	expect(links.length).toBeGreaterThan(0);
	for (const link of links) expect(link.href).toStartWith('https://app.us.port.io/');
	desktop.click('b-left');
	for (const link of desktop.click('tab-2').links) expect(link.href).toStartWith('https://app.us.port.io/');
});

test('it says it is a read-only beta', () => {
	for (const columns of [160, 60]) expect(app(columns, typical).draw().text).toContain('Read-only beta');
	for (const width of [76, 170]) expect(terminal(width, 44, typical).draw().text).toContain('Read-only beta');
});

test('tips', () => {
	const inApp = app(160, typical, { tips: true }).draw().text;
	const inTerminal = squash(terminal(76, 44, typical, {}, { tips: true }).draw().text);
	for (const text of [inApp, inTerminal])
		expect(text).toMatch(/New here\?[^]*waits on you[^]*what is being asked[^]*question in the chat/);
	expect(terminal(76, 44, typical).draw().text).not.toContain('New here?');

	const desktop = app(160, typical, { tips: true });
	desktop.click('b-x');
	expect(desktop.acts).toEqual([{ tips: true }]);
});

test('what is hidden is named, and there is a way out', () => {
	for (const [name, hidden] of [
		['nolines', 'factory lines'],
		['nostages', 'stage names'],
		['noruns', 'stage runs'],
	] as const) {
		expect(app(160, factories[name]).draw().text).toContain(`You can’t see ${hidden}`);
		const screen = terminal(76, 44, factories[name]);
		expect(squash(screen.draw().text)).toContain(`You can’t see ${hidden}`);
		screen.press('m');
		expect(screen.S.posts.at(-1).act).toEqual({ admin: true });
	}
	for (const tab of [0, 1]) {
		expect(terminal(76, 44, factories.noitemsread, { tab }).draw().text).toContain('can’t see work items');
		expect(app(160, factories.noitemsread).click(`tab-${tab}`).text).toContain('can’t see work items');
	}
	expect(terminal(170, 44, factories.noitemsread, { tab: 2 }).draw().text).not.toMatch(/0 of \d|0\/\d/);
	expect(terminal(76, 44, factories.nolines, { tab: 2 }).draw().text).toContain('can’t see factory lines');
});

test('no exact number that is not known', () => {
	expect(app(160, factories.huge).draw().text).toMatch(/All work {2}1000\+/);
	const text = squash(terminal(170, 44, factories.huge, { tab: 1 }).draw().text);
	expect(text).toMatch(/1000\+/);
	expect(text).toMatch(/Showing \d+ of more than 1000 open items, yours first/);
});

test('a role you hold is your decision', () => {
	expect(app(160, factories.roles).draw().text).toMatch(/For you {2}2\+[^]*2 decisions need you/);
	expect(terminal(170, 44, factories.roles).draw().text).toMatch(/Your decision 2/);
	expect(factories.roles.data.items.filter((item) => item.forMe).length).toBe(2);
});

test('nothing to do reads as good news', () => {
	for (const [factory, says] of [
		[withData(typical, { items: itemsOfOthers(typical) }), 'You’re all clear'],
		[factories.noitems, 'No open work in the factory'],
	] as const) {
		expect(app(160, factory).draw().text).toContain(says);
		expect(terminal(76, 44, factory).draw().text).toContain(says);
	}
});

test('old numbers say so', () => {
	const tenMinutesOld = withData(typical, { error: '503', at: typical.data.at - 10 * 60 * 1000 });
	expect(app(160, tenMinutesOld).draw().text).toMatch(/not answering[^]*last numbers/);
	expect(terminal(76, 44, tenMinutesOld).draw().text).toMatch(/Port is not answering/);
});

test('of a very long line, 98 stages are listed and the others are counted', () => {
	const item = typical.data.items.find((candidate) => candidate.id === 'ACME-102')!;
	const stages = Array.from({ length: 120 }, (_, index) => ({ id: `stage-${index}`, title: `Stage number ${index}` }));
	const lines = typical.data.lines.map((line) => (line.id === item.line ? { ...line, stages } : line));
	const nav = { tab: 1, sel: item.id, read: true };
	const { rows } = terminal(76, 1500, withData(typical, { lines }), nav).draw();
	expect(rows.filter((row) => row.includes('Stage number ')).length).toBe(98);
	// The item is on none of these stages, and what it did before counts as one more row, "Earlier stages".
	expect(rows.some((row) => row.includes('and 23 other stages'))).toBe(true);
});

test('who can answer is always there', () => {
	expect(typical.data.items.some((item) => item.id === 'ACME-102')).toBe(true);
	expect(terminal(170, 44, typical, { sel: 'ACME-102' }).draw().text).toMatch(/Can answer: /);
	expect(app(160, typical).click('i-ACME-102').text).toMatch(/Can answer: /);
});

test('every word of a review is on some row', () => {
	const withoutMarks = (text: string) => text.replace(/[\s*`#|│•▎()!\u200b\[\]-]+/g, '');
	const isMark = (word: string) => /^(`{3}|~{3})/.test(word) || /^:?-+:?$/.test(word);
	const lost: string[] = [];
	for (const factory of [typical, factories.names]) {
		for (const item of factory.data.items) {
			const detail = factory.details[item.id];
			for (const source of [detail?.ask?.review, detail?.request, detail?.failed]) {
				if (!source || source.includes('```mermaid')) continue;
				const onlyThis = { data: { ...factory.data, items: [item] }, details: { [item.id]: detail! } };
				const nav = { tab: 1, sel: item.id, read: true };
				const shown = withoutMarks(terminal(99, 1500, onlyThis, nav).draw().text);
				const words = source.replace(/<\/?[a-z][^>\n]*>/gi, ' ').split(/\s+/);
				lost.push(...words.filter((word) => !isMark(word) && !shown.includes(withoutMarks(word))));
			}
		}
	}
	expect([...new Set(lost)]).toEqual([]);
});

test('keys of the side panel arrive once, in order, or not at all', async () => {
	const { default: Screen } = await import('../hooks/screen');
	const { START } = await import('../hooks/step');
	// any: only what Screen uses of the surface that Claude Code gives it.
	const surface: any = {
		columns: 72,
		rows: 40,
		state: undefined,
		elements: El,
		setState(state: unknown) {
			surface.state = state;
		},
		post() {},
		onKey() {},
		onPointer() {},
	};
	// count: how many keys the side panel heard in all. keys: the last ones.
	const draw = (count: number, keys: string[]) => {
		const { data, details } = typical;
		const props = { data, details, view: {}, nav: { ...START, seen: 4 }, press: { n: count, keys } };
		// any: an empty view is enough here.
		return Screen(props as any, surface);
	};
	draw(4, ['x', 'x', 'x', 'x']);
	expect(surface.state).toBeUndefined();
	draw(5, ['x', 'x', 'x', 'x', '3']);
	expect(surface.state.tab).toBe(2);
	draw(8, ['3', '2', 'down', '?']);
	expect(surface.state).toMatchObject({ tab: 1, mode: 'help' });
	const { sel } = surface.state;
	draw(60, Array(30).fill('down'));
	expect(surface.state).toMatchObject({ sel, seen: 60 });
});

describe('random keys and clicks', () => {
	// down and return are there twice, to get further into the screens.
	const KEYS = [
		...['up', 'down', 'down', 'left', 'right', 'return', 'return', 'space', 'backspace'],
		...['1', '2', '3', '/', '?', 'a', 'r', 't', 'p', 'y', 'n', 'm', 'c', 'o', 'v', 'l', 'd', 's', 'g', 'x', 'k', '4'],
		...['pagedown', 'pageup'],
	];
	for (const [name, factory] of Object.entries(factories)) {
		const walk = () => {
			// The same numbers in every run.
			let seed = 7;
			const random = (below: number) => {
				seed = (seed * 48271) % 2147483647;
				return seed % below;
			};
			const steps = name === 'huge' ? 15 : 50;
			for (const [width, height] of TERMINAL_SIZES) {
				for (const tab of [0, 1, 2]) {
					const view = { tips: tab === 0, note: tab === 1 ? 'Link copied.' : '' };
					const screen = terminal(width, height, factory, { tab }, view);
					screen.draw();
					for (let index = 0; index < steps; index++) {
						if (index % 4 === 3) screen.click(random(width), random(height));
						else screen.press(KEYS[random(KEYS.length)]!);
					}
				}
			}
			for (const columns of [40, 62, 110, 160]) {
				const desktop = app(columns, factory, { tips: columns === 62 });
				for (let index = 0; index < 40; index++) {
					const { press } = desktop.draw();
					const buttons = Object.keys(press);
					press[buttons[random(buttons.length)]!]!();
				}
			}
		};
		// draw() itself checks the size of every screen and its text.
		test(name, walk, 60000);
	}
});

test('a long decision keeps its columns, and names are quoted', () => {
	const { text } = terminal(76, 44, typical, { sel: 'ACME-101' }).draw();
	expect(text).toMatch(/Approve {4}Opens the next approval, “Security sign-off”/);
	expect(text).toMatch(/Reject {5}Goes back to “2\. Plan: how to build it”/);
});

test('without the lines, an item still says its stage', () => {
	const text = squash(terminal(76, 44, factories.nolines, { tab: 1, sel: 'ACME-101' }).draw().text);
	expect(text).toContain('Plan: how to build it');
	expect(text).not.toMatch(/feature-delivery: not started/);
});

test('a search that finds nothing says what it looked at', () => {
	const search = (factory: Full) => squash(terminal(76, 44, factory, { tab: 1, q: 'zzzz' }).draw().text);
	expect(search(factories.huge)).toMatch(/Only the \d+ items loaded here were searched/);
	expect(search(typical)).not.toContain('loaded here');
});

// Nothing for this person, in a factory that was only partly read.
const nothingForYou = (more: Partial<Data['more']>, changes: Partial<Data> = {}) =>
	withData(typical, { items: itemsOfOthers(typical), more: { ...typical.data.more, ...more }, ...changes });

test('all clear is only said when everything was read', () => {
	for (const more of [{ items: true }, { roles: true }]) {
		const factory = nothingForYou(more);
		for (const { text } of [app(160, factory).draw(), terminal(76, 44, factory).draw()]) {
			expect(text).toContain('Nothing found for you');
			expect(text).not.toContain('all clear');
		}
	}
	const text = squash(app(160, nothingForYou({ items: true }, { away: { failed: 40 } })).draw().text);
	const failedCount = itemsOfOthers(typical).filter((item) => item.state === 'failed').length;
	expect(text).toContain(`${failedCount + 40}+`);
});

test('items that may not be read are never called no work', () => {
	const factory = factories.noitemsread;
	for (const tab of [0, 1, 2]) {
		for (const [layout, screen] of [
			['terminal 76', terminal(76, 44, factory, { tab })],
			['terminal 160', terminal(160, 44, factory, { tab })],
			['app 160', app(160, factory, { tab })],
		] as const) {
			const wrong = /no open work|Nothing finished|All work \(?0/.exec(squash(screen.draw().text))?.[0];
			// With the layout and the tab, a failure says where it is.
			expect([layout, tab, wrong]).toEqual([layout, tab, undefined]);
		}
	}
});

test('hidden lines are named, also when nothing is open', () => {
	const factory = withData(factories.nolines, { items: [] });
	expect(squash(terminal(76, 44, factory).draw().text)).toContain('You can’t see factory lines');
});

test('a line that was only partly read promises nothing', () => {
	const line = { ...typical.data.lines[0]!, status: 'active', held: 1, max: 15 };
	expect(whyQueued(line, true).reason).not.toMatch(/within minutes/);
	expect(whyQueued(line).reason).toMatch(/within minutes/);
});

test('a link to copy by hand is shown whole', () => {
	const url = 'https://app.port.io/org_1/_factory_work_itemEntity?identifier=' + 'ACME-'.repeat(20);
	const { text } = terminal(76, 44, typical, {}, { note: `Copy this yourself: ${url}` }).draw();
	expect(text.replace(/\s+/g, '')).toContain(url);
});

test('an item with a try that names no stage can still be read', async () => {
	const { call } = org('typical');
	const withoutStages = async (tool: string, args: any): Promise<any> => {
		const answer: any = structuredClone(await call(tool, args));
		for (const run of answer.stageRuns ?? []) delete run.stage;
		return answer;
	};
	// ACME-104 failed, and had more than one try.
	const item = typical.data.items.find(({ id }) => id === 'ACME-104')!;
	const detail = await readItem(withoutStages as typeof call, typical.data, item);
	expect(detail.runs.length).toBeGreaterThan(0);
	const factory: Full = { ...typical, details: { ...typical.details, [item.id]: detail } };
	expect(terminal(170, 1500, factory, { tab: 1, sel: item.id, read: true }).draw().text).toContain('Unknown stage');
	expect(app(160, factory).click(`i-${item.id}`).text).toContain('Unknown stage');
});
