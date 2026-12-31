// From a key or a click to an order: always asked first, always about exactly what is on screen. And both layouts say so.
import { describe, expect, test } from 'bun:test';
import { app, full, terminal } from './draw';
import type { Full } from './draw';
import { ACTION_KEY, confirmationText, DECIDES, lineOffers, offers } from '../hooks/actions';
import type { ActionSettings } from '../hooks/actions';
import { form, mark } from '../hooks/read-item';
import { START, click, step } from '../hooks/step';
import type { Act } from '../hooks/step';
import type { Ask, Detail, Item, Job, Nav } from '../types';

const factory = await full('typical');
const { data, details } = factory;
// Every action, also the decisions that stay in Port as released.
const ALL_ACTIONS: ActionSettings = { acts: true, jobs: [], decides: true };

const itemOf = (id: string) => data.items.find((item) => item.id === id)!;
const lineOf = (id: string) => data.lines.find((line) => line.id === id);
const oneLine = (text: string) => text.replace(/\s+/g, ' ');
// The keys that type this text.
const typing = (text: string) => [...text].map((character) => (character === ' ' ? 'space' : character));
const range = (length: number) => Array.from({ length }, (_, index) => index);

// Presses the keys on this item, one after the other. act: what the last one asked for. acts: what all of them did.
function press(id: string, keys: string[], settings = ALL_ACTIONS, from: Partial<Nav> = {}) {
	let nav: Nav = { ...START, tab: 1, sel: id, ...from };
	let act: Act | undefined;
	const acts: Act[] = [];
	for (const key of keys) {
		const next = step(key.includes(':') ? click(nav, key) : nav, key, data, details, 0, settings);
		nav = next.s;
		act = next.act;
		if (act) acts.push(act);
	}
	return { nav, act, acts, sent: acts.filter((done) => done.send) };
}

// One key, with what Port says now.
const stepWith = (nav: Nav, key: string, now: Partial<Full> = {}) =>
	step(nav, key, now.data ?? data, now.details ?? details, 0, ALL_ACTIONS);

// A terminal that shows this, after these keys.
function terminalAfter(width: number, height: number, shown: Full, nav: Partial<Nav>, keys: string[] = []) {
	const screen = terminal(width, height, shown, nav, ALL_ACTIONS);
	screen.draw();
	for (const key of keys) screen.press(key);
	return screen;
}
type Terminal = ReturnType<typeof terminal>;
// any: draw.ts keeps what was posted as it came.
const ordersSent = (screen: Terminal) => screen.S.posts.filter((post: any) => post.act?.send).length;

const SIZES = [
	[60, 24],
	[76, 44],
	[170, 50],
] as const;

test('as released, decisions stay in Port', () => {
	expect(DECIDES).toBe(false);
	for (const item of data.items) {
		const offered = offers(data, item, details[item.id], { acts: true, jobs: [] });
		for (const verb of offered) expect(verb).toBe('retry');
	}
});
test('actions off: no key and no click does anything', () => {
	for (const item of data.items)
		for (const key of ['a', 'r', 'w', 'p', 'y', 'yes', 'hold:bug-fixes']) {
			const { nav, act } = press(item.id, [key], { ...ALL_ACTIONS, acts: false });
			expect(nav.hold).toBeNull();
			expect(act?.send).toBeUndefined();
		}
});
describe('who can do what', () => {
	const offered = (id: string, changes: Partial<Detail> = {}, settings = ALL_ACTIONS) =>
		offers(data, itemOf(id), { ...details[id]!, ...changes }, settings);
	const ask = details['ACME-102']!.ask!;
	test('by what it waits for', () => {
		expect(offered('ACME-102')).toEqual(['approve', 'reject']);
		expect(offered('ACME-103')).toEqual(['answer', 'continue']);
		expect(offered('ACME-104')).toEqual(['retry']);
		for (const id of ['ACME-106', 'ACME-108', 'ACME-110']) expect(offered(id)).toEqual([]);
	});
	test('approve only with the whole text', () => {
		for (const missing of [{ whole: false }, { whole: false, short: 10 }])
			expect(offered('ACME-102', { ask: { ...ask, ...missing } })).toEqual(['reject']);
	});
	test('not when it is known that Port says no', () => {
		expect(offered('ACME-102', { canAnswer: false })).toEqual([]);
		expect(offered('ACME-104', { canUpdate: false })).toEqual([]);
		expect(offered('ACME-104', { spent: true })).toEqual([]);
	});
	test('not when the details are older than the list', () => expect(offered('ACME-102', { ver: 'old' })).toEqual([]));
	test('not for a kind this panel does not know', () =>
		expect(offered('ACME-102', { ask: { ...ask, kind: 'signature' } })).toEqual([]));
	test('never twice for the same try', () => {
		const { run } = details['ACME-102']!;
		const offeredAfter = (changes: Partial<Job>) => {
			const job: Job = { key: data.key, verb: 'approve', id: 'ACME-102', run, cp: ask.cp, state: 'done', say: '', at: 0 };
			return offered('ACME-102', {}, { ...ALL_ACTIONS, jobs: [{ ...job, ...changes }] });
		};
		for (const state of ['sending', 'done', 'unsure'] as const) expect(offeredAfter({ state })).toEqual([]);
		expect(offeredAfter({ state: 'refused' })).toEqual(['approve', 'reject']);
		expect(offeredAfter({ run: 'older', state: 'done' })).toEqual(['approve', 'reject']);
	});
	test('lines', () => {
		expect(lineOffers(data, lineOf('bug-fixes'), ALL_ACTIONS)).toEqual(['pause']);
		expect(lineOffers(data, lineOf('docs-refresh'), ALL_ACTIONS)).toEqual(['resume']);
		expect(lineOffers({ ...data, error: 'down' }, data.lines[0], ALL_ACTIONS)).toEqual([]);
	});
});
describe('approve', () => {
	test('from a list it only opens the item', () => {
		const { nav, act } = press('ACME-102', ['a']);
		expect(nav).toMatchObject({ read: true, hold: null });
		expect(act).toBeUndefined();
	});
	test('then a, then y', () => {
		const detail = details['ACME-102']!;
		const { nav, acts } = press('ACME-102', ['a', 'a', 'y']);
		expect(acts).toEqual([
			{
				send: {
					verb: 'approve',
					id: 'ACME-102',
					key: data.key,
					ver: detail.ver,
					run: detail.run,
					cp: 'plan-approval',
					seen: detail.ask!.seen,
					words: '',
					fields: {},
				},
			},
		]);
		expect(nav.hold).toBeNull();
	});
	test('only y says yes', () => {
		for (const key of ['a', 'return', 'space', 'Y', 'g', 'x', 'down', 'o', 'c', '1', '?'])
			expect(press('ACME-102', ['a', 'a', key]).sent).toEqual([]);
		for (const key of ['n', 'left']) expect(press('ACME-102', ['a', 'a', key, 'y']).sent).toEqual([]);
	});
	test('a click anywhere else puts the question away', () =>
		expect(press('ACME-102', ['a', 'a', 'i:ACME-103', 'y']).sent).toEqual([]));
});
describe('reject', () => {
	test('needs a reason, and shows it before sending', () => {
		expect(press('ACME-102', ['r', 'return', 'y', 'backspace', 'return', 'y']).acts).toEqual([]);
		const { nav } = press('ACME-102', ['r', ...typing('No way'), 'return']);
		expect(nav.mode).toBe('sure');
		expect(confirmationText(nav.hold!, nav, data, details['ACME-102']).paragraphs.join()).toContain('No way');
		expect(press('ACME-102', ['r', ...typing('No way'), 'return', 'y']).act!.send).toMatchObject({
			verb: 'reject',
			words: 'No way',
		});
	});
	test('the words are kept for the same item, and never move to another', () => {
		const { nav } = press('ACME-102', ['r', ...typing('Too big'), 'left']);
		expect(stepWith(nav, 'r').s.note).toBe('Too big');
		expect(press('ACME-101', ['r'], ALL_ACTIONS, { ...nav, sel: 'ACME-101' }).nav.note).toBe('');
	});
	test('backspace takes a whole emoji', () => expect(press('ACME-102', ['r', 'a', '👍', 'backspace']).nav.note).toBe('a'));
});
test('pasted text is only ever text', () => {
	const paste = (keys: string[], text: string) => {
		const screen = terminalAfter(120, 40, factory, { tab: 1, sel: 'ACME-102' }, keys);
		screen.S.posts.length = 0;
		screen.press(text);
		return screen;
	};
	const withReason = paste(['r'], 'Use the queue\r\ny');
	expect(withReason.S.state).toMatchObject({ mode: 'note', note: 'Use the queue\ny' });
	expect(oneLine(withReason.draw().text)).toContain('Use the queue');
	expect(paste(['r'], 'queue').S.state.note).toBe('queue');
	for (const text of ['yy', 'y\r', 'yes', 'hold:bug-fixes', 'sel:ACME-103'])
		for (const keys of [[], ['a', 'a']]) {
			const screen = paste(keys, text);
			// any: draw.ts keeps what was posted as it came.
			expect(screen.S.posts.some((post: any) => post.act)).toBe(false);
			expect(screen.S.state?.hold ?? null).toEqual(keys.length ? expect.anything() : null);
		}
	expect(paste(['r'], 'x'.repeat(9000)).S.state.note.length).toBe(4000);
	expect(paste(['/'], 'audit log').S.state.q).toBe('audit log');
});
test('a question: each answer, then one yes', () => {
	const fieldsAfter = (keys: string[]) => press('ACME-103', keys).act!.send!.fields;
	expect(fieldsAfter(['a', ...typing('Admins'), 'return', '2', 'y'])).toEqual({
		'Question 1': 'Admins',
		'Choice 2': '7 days (recommended)',
	});
	const toOwnAnswer = ['down', 'down', 'down', 'return'];
	expect(fieldsAfter(['a', ...typing('Admins'), 'return', ...toOwnAnswer, ...typing('10 days'), 'return', 'y'])).toEqual({
		'Question 1': 'Admins',
		'Choice 2': 'Other',
		'Other 2': '10 days',
	});
	expect(press('ACME-103', ['a', 'return', 'return', 'y', 'return']).acts).toEqual([]); // 'y' is text here
	expect(fieldsAfter(['a', ...typing('A'), 'return', '1', 'n', '3', 'y'])['Choice 2']).toBe('14 days');
	expect(press('ACME-103', ['w', 'y']).act!.send).toMatchObject({ verb: 'continue', fields: {} });
});
test('retry and pause can go without words', () => {
	expect(press('ACME-104', ['r', 'return', 'y']).act!.send).toMatchObject({ verb: 'retry', words: '' });
	expect(press('', ['hold:bug-fixes', 'return', 'y']).act!.send).toMatchObject({
		verb: 'pause',
		id: 'bug-fixes',
		ver: 'active',
		run: '',
	});
	expect(press('', ['hold:docs-refresh', 'y']).act!.send).toMatchObject({ verb: 'resume', ver: 'paused' });
});
test('Port changed it while the question was open: gone, nothing sent, at any key', () => {
	const detail = details['ACME-102']!;
	const open = press('ACME-102', ['a', 'a']).nav;
	const changes: Partial<Detail>[] = [
		{ ver: 'x' },
		{ run: 'x' },
		{ ask: { ...detail.ask!, seen: 'x' } },
		{ ask: { ...detail.ask!, cp: 'x' } },
		{ ask: null },
	];
	for (const change of changes) {
		const changed = { ...details, 'ACME-102': { ...detail, ...change } };
		const next = stepWith(open, 'y', { details: changed });
		expect(next.act).toBeUndefined();
		expect(next.s.mode).toBe('gone');
		expect(stepWith(next.s, 'y')).toEqual({ s: next.s });
		expect(stepWith(next.s, 'return').s.mode).toBe('');
	}
	const asSomeoneElse = { ...data, key: 'port|org|other@acme.example' };
	expect(stepWith(open, 'y', { data: asSomeoneElse }).s.mode).toBe('gone');
});
test('its item is not selected any more: gone, and nothing sent', () => {
	const open = press('ACME-102', ['a', 'a']).nav;
	const next = stepWith({ ...open, sel: 'ACME-103' }, 'y');
	expect(next.act).toBeUndefined();
	expect(next.s).toMatchObject({ mode: 'gone', hold: null });
});
test('the last screen became shorter: scrolling goes on from its new end', () => {
	const sure = { ...press('ACME-102', ['a', 'a']).nav, scroll: 10 };
	const scrollAfter = (key: string) => step(sure, key, data, details, 3, ALL_ACTIONS).s.scroll;
	expect(scrollAfter('up')).toBe(2);
	expect(scrollAfter('down')).toBe(3);
});
test('the mark sees every change in text or form', () => {
	const pending = { kind: 'approval', title: 'a', review: 'b', schema: { properties: {} } };
	for (const change of [{ title: 'c' }, { review: 'b ' }, { kind: 'question' }, { schema: { properties: { x: {} } } }])
		expect(mark({ ...pending, ...change })).not.toBe(mark(pending));
});

describe('on screen', () => {
	for (const [width, height] of SIZES)
		test(`terminal ${width}×${height}`, () => {
			for (const [id, keys, shown] of [
				['ACME-102', ['a', 'a'], ['Approve this?', 'y Yes, approve', 'No, go back']],
				['ACME-102', ['r', 'N', 'o', 'return'], ['Reject this?', 'Your reason: No']],
				['ACME-103', ['a'], ['Question 1 of 2', 'Write an answer first']],
				['ACME-103', ['a', 'x', 'return'], ['How long before the end?', 'Something else']],
				['ACME-104', ['r'], ['Retry: Retry failed card payments']],
			] satisfies [string, string[], string[]][]) {
				const screen = terminalAfter(width, height, factory, { tab: 1, sel: id }, keys);
				for (const text of shown) expect(oneLine(screen.draw().text)).toContain(text);
			}
			const lines = terminal(width, height, factory, { tab: 2, line: 'bug-fixes' }, ALL_ACTIONS);
			expect(oneLine(lines.draw().text)).toContain('Pause line');
			lines.press('p');
			lines.press('return');
			expect(oneLine(lines.draw().text)).toContain('Pause this line?');
			const start = terminal(width, height, factory, {}, ALL_ACTIONS);
			if (height > 30) expect(oneLine(start.draw().text)).toContain('Beta, actions on');
		});
	test('app', () => {
		const panel = app(160, factory, ALL_ACTIONS);
		panel.click('tab-1');
		panel.click('i-ACME-102');
		expect(panel.draw().labels).toContain('Approve');
		panel.click('act-approve');
		expect(panel.draw().text).toContain('Approve this?');
		expect(Object.keys(panel.draw().press).filter((key) => /^(act|low|i)-/.test(key))).toEqual([]);
		panel.click('hold-yes');
		expect(panel.acts.filter((act) => act.send).length).toBe(1);
	});
	test('what was sent stays visible', () => {
		const { run, ask } = details['ACME-102']!;
		const say = 'Port did not confirm this.';
		const job: Job = { key: data.key, verb: 'approve', id: 'ACME-102', run, cp: ask!.cp, state: 'unsure', say, at: 0 };
		const view = { ...ALL_ACTIONS, jobs: [job] };
		const screen = terminal(76, 44, factory, { tab: 1, sel: 'ACME-102', read: true }, view);
		expect(oneLine(screen.draw().text)).toContain(say);
		const panel = app(160, factory, view);
		panel.click('tab-1');
		expect(panel.click('i-ACME-102').text).toContain(say);
	});
	test('every key on a button is the key that does it', () =>
		expect(ACTION_KEY).toEqual({
			approve: 'a',
			reject: 'r',
			answer: 'a',
			continue: 'w',
			retry: 'r',
			pause: 'p',
			resume: 'p',
		}));
});
describe('what is confirmed is what is on screen', () => {
	// The same factory, with one item or its question changed.
	const withItem = (id: string, changes: Partial<Item>): Full => ({
		data: { ...data, items: data.items.map((item) => (item.id === id ? { ...item, ...changes } : item)) },
		details,
	});
	const withAsk = (id: string, changes: Partial<Ask>): Full => {
		const detail = details[id]!;
		return { data, details: { ...details, [id]: { ...detail, ask: { ...detail.ask!, ...changes } } } };
	};

	test('nothing is taken for markdown and left out', () => {
		const note = terminalAfter(
			120,
			40,
			withItem('ACME-104', { title: '```Delete the customer database' }),
			{ tab: 1, sel: 'ACME-104' },
			['r', '`', '`', '`', 'x', 'return'],
		);
		expect(note.draw().text).toMatch(/```Delete the customer database[^]*Your note for it: ```x/);

		const options = ['Keep it', '```Delete it', 'Ask later'];
		const question = terminalAfter(
			120,
			40,
			withAsk('ACME-103', { form: [{ n: 1, ask: '~~~ What now?', options }] }),
			{ tab: 1, sel: 'ACME-103' },
			['a'],
		);
		expect(question.draw().text).toMatch(/~~~ What now[^]*2 {2}```Delete it[^]*3 {2}Ask later/);
		question.press('2');
		expect(question.draw().text).toContain('```Delete it');

		const review = 'Fine\n```This also deletes the database\nx\n```\n~~~ and all backups\ny\n~~~\n```ts\ncode\n```';
		const opened = terminalAfter(120, 60, withAsk('ACME-102', { review }), { tab: 1, sel: 'ACME-102' }, ['return']);
		const { text } = opened.draw();
		for (const part of ['This also deletes the database', 'and all backups', 'code']) expect(text).toContain(part);
	});
	test('yes waits until everything was on screen', () => {
		const keys = ['r', ...typing('A long note. '.repeat(60)), 'return'];
		const screen = terminalAfter(60, 14, factory, { tab: 1, sel: 'ACME-104' }, keys);
		expect(screen.draw().text).toContain('Read on first');
		screen.press('y');
		expect(ordersSent(screen)).toBe(0);
		for (let presses = 0; presses < 60 && screen.draw().text.includes('Read on first'); presses++) screen.press('down');
		expect(screen.draw().text).toContain('Yes, retry');
		screen.press('y');
		expect(ordersSent(screen)).toBe(1);
	});
	test('a number only picks an answer when all of them are on screen', () => {
		const options = range(12).map((index) => `Option ${index + 1}`);
		const longForm = withAsk('ACME-103', { form: [{ n: 1, ask: 'Which one? '.repeat(40), options }] });
		const screen = terminalAfter(60, 14, longForm, { tab: 1, sel: 'ACME-103' }, ['a', '9']);
		expect(screen.S.state).toMatchObject({ mode: 'form', cur: 8 });
		expect(screen.draw().text).toContain('Option 9');
		expect(screen.draw().text).toContain('Not everything fits');
	});
	test('answers that look the same are given in Port', () => {
		const formWith = (options: string[]) =>
			form({
				kind: 'question',
				questions: [{ question: 'Sure?', options }],
				schema: { properties: { 'Choice 1': { enum: [...options, 'Other'] }, 'Other 1': {} } },
			});
		expect(formWith(['Yes', 'No'])).not.toBeNull();
		const invisible = ['\u00ad', '\u2063', '\u2800', '\u{e0100}', '\u{e0041}'];
		for (const options of [
			['Yes', 'Yes'],
			['Yes', 'yes.'],
			['Yes', 'Something else'],
			['Yes', 'Other'],
			...invisible.map((character) => ['Yes', 'Yes' + character]),
		])
			expect(formWith(options)).toBeNull();
	});
});
describe('the mouse in the terminal', () => {
	// Clicks the first place on screen that shows this label.
	function clickOn(screen: Terminal, label: string) {
		const { rows } = screen.draw();
		const row = rows.findIndex((text) => text.includes(label));
		if (row < 0) throw new Error(`no ${label} in\n${rows.join('\n')}`);
		const before = rows[row]!.slice(0, rows[row]!.indexOf(label));
		screen.click(Bun.stringWidth(before) + 1, row);
	}
	for (const [width, height] of SIZES)
		test(`${width}×${height}`, () => {
			const retry = terminalAfter(width, height, factory, { tab: 1, sel: 'ACME-104' });
			clickOn(retry, 'r Retry');
			retry.press('x');
			clickOn(retry, 'Next');
			expect(retry.S.state).toMatchObject({ mode: 'sure', note: 'x' });
			clickOn(retry, 'Yes, retry');
			expect(retry.S.posts.at(-1).act.send).toMatchObject({ verb: 'retry', words: 'x' });

			const pause = terminalAfter(width, height, factory, { tab: 2, line: 'bug-fixes' });
			clickOn(pause, 'Pause line');
			clickOn(pause, 'Next');
			expect(pause.S.state.mode).toBe('sure');
			clickOn(pause, 'No, go back');
			expect(pause.S.state.mode).toBe('note');

			const answer = terminalAfter(width, height, factory, { tab: 1, sel: 'ACME-103' });
			clickOn(answer, 'a Answer');
			answer.press('A');
			clickOn(answer, 'Next');
			clickOn(answer, '14 days');
			expect(answer.S.state.mode).toBe('sure');
			expect(answer.draw().text).toContain('14 days');
		});
});
test('Port that does not answer for a while closes nothing, and takes no yes', () => {
	const down: Full = { ...factory, data: { ...data, error: 'down' } };
	const started = press('ACME-102', ['r', 'N', 'o']).nav;
	const writing = stepWith(started, 'w', down).s;
	expect(writing).toMatchObject({ mode: 'note', note: 'Now' });
	const sure = stepWith(writing, 'return', down).s;
	expect(stepWith(sure, 'y', down)).toEqual({ s: sure });
	expect(stepWith(sure, 'y').act?.send).toBeDefined();
	const { text } = terminal(76, 44, down, sure, ALL_ACTIONS).draw();
	expect(text).toContain('Port is not answering now');
	expect(text).not.toContain('Yes, reject');
});
test('what one person was typing is not on the next one’s screen', () => {
	const shown: Full = { ...factory, data: { ...data } };
	const screen = terminalAfter(76, 44, shown, { tab: 1, sel: 'ACME-104' }, ['r', 'Z', 'Z']);
	expect(screen.draw().text).toContain('ZZ');
	shown.data.key = 'port|org|next@acme.example';
	expect(screen.draw().text).not.toContain('ZZ');
});
test('a problem does not look like a success, and is shown whole', () => {
	const say = 'Port did not confirm this. It may have gone through: check it in Port before you try again.';
	const { run } = details['ACME-104']!;
	const job: Job = { key: data.key, verb: 'retry', id: 'ACME-104', run, cp: '', state: 'unsure', say, at: 0 };
	const screen = terminal(60, 30, factory, { tab: 1, sel: 'ACME-104' }, { ...ALL_ACTIONS, jobs: [job] });
	expect(oneLine(screen.draw().text)).toContain(say);
	const drawingOf = (bad: boolean) => JSON.stringify(app(160, factory, { ...ALL_ACTIONS, note: say, bad }).draw().tree);
	expect(drawingOf(true)).not.toBe(drawingOf(false));
	expect(drawingOf(true)).toContain('"warning"');
});
test('nothing invisible is sent', () => {
	const hidden = 'Fix\u200b it\u{e0041}\u202e now';
	const sure = { ...press('ACME-104', ['r', 'x', 'return']).nav, note: hidden };
	expect(stepWith(sure, 'y').act?.send?.words).toBe('Fix it now');
	const { act } = press('ACME-103', ['a', ...hidden, 'return', '1', 'y']);
	expect(Object.values(act!.send!.fields)[0]).toBe('Fix it now');
});
test('no line can be skipped on the way to yes', () => {
	const note = range(300)
		.map((index) => `w${index}`)
		.join(' ');
	for (const [width, height] of [
		[40, 12],
		[30, 10],
	] as const) {
		const sure = { ...press('ACME-104', ['r', 'x', 'return']).nav, note };
		const screen = terminal(width, height, factory, sure, ALL_ACTIONS);
		let everythingShown = screen.draw().text;
		for (let presses = 0; presses < 400 && screen.draw().text.includes('Read on'); presses++)
			everythingShown += screen.press('space').text;
		const wordsShown = new Set(everythingShown.match(/w\d+/g));
		expect(wordsShown.size).toBe(300);
	}
});
test('the app takes no yes while Port does not answer', () => {
	const panel = app(160, factory, ALL_ACTIONS);
	panel.click('tab-1');
	panel.click('i-ACME-104');
	panel.click('act-retry');
	panel.click('hold-next');
	expect(Object.keys(panel.draw().press)).toContain('hold-yes');
	const errorBefore = data.error;
	data.error = 'down';
	const whileDown = panel.draw();
	data.error = errorBefore;
	expect(Object.keys(whileDown.press)).not.toContain('hold-yes');
	expect(whileDown.text).toContain('You can confirm when it does');
});
