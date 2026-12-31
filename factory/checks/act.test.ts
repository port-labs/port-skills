// From a key or a click to an order: always asked first, always about exactly what is on screen. And both layouts say so.
import { describe, expect, test } from 'bun:test';
import { app, full, terminal } from './draw';
import { ACTION_KEY, confirmationText, DECIDES, lineOffers, offers } from '../hooks/actions';
import { form, mark } from '../hooks/read-item';
import { START, click, step } from '../hooks/step';
import type { Detail } from '../types';

const F = await full('typical'),
	d = F.data,
	ALL: any = { acts: true, jobs: [], decides: true };
const V = { acts: true, jobs: [], decides: true },
	squash = (t: string) => t.replace(/\s+/g, ' ');
const run = (id: string, keys: string[], may: any = ALL, from: any = {}, det: Record<string, Detail> = F.details) => {
	let s: any = { ...START, tab: 1, sel: id, ...from },
		act: any;
	const acts: any[] = [];
	for (const k of keys) {
		const r = step(k.includes(':') ? click(s, k) : s, k, d, det, 0, may);
		s = r.s;
		act = r.act;
		if (act) acts.push(act);
	}
	return { s, act, acts };
};
const it = (id: string) => d.items.find((i) => i.id === id)!,
	words = (t: string) => [...t].map((c) => (c === ' ' ? 'space' : c));

test('as released, decisions stay in Port', () => {
	expect(DECIDES).toBe(false);
	for (const i of d.items) for (const v of offers(d, i, F.details[i.id], { acts: true, jobs: [] })) expect(v).toBe('retry');
});
test('actions off: no key and no click does anything', () => {
	for (const i of d.items)
		for (const k of ['a', 'r', 'w', 'p', 'y', 'yes', 'hold:bug-fixes']) {
			const r = run(i.id, [k], { acts: false, jobs: [], decides: true });
			expect(r.s.hold).toBeNull();
			expect(r.act?.send).toBeUndefined();
		}
});
describe('who can do what', () => {
	const can = (id: string, more: any = {}, may: any = ALL) =>
		offers(d, { ...it(id), ...more.i }, { ...F.details[id]!, ...more.x }, may);
	const ask = F.details['ACME-102']!.ask!;
	test('by what it waits for', () => {
		expect(can('ACME-102')).toEqual(['approve', 'reject']);
		expect(can('ACME-103')).toEqual(['answer', 'continue']);
		expect(can('ACME-104')).toEqual(['retry']);
		for (const id of ['ACME-106', 'ACME-108', 'ACME-110']) expect(can(id)).toEqual([]);
	});
	test('approve only with the whole text', () => {
		for (const a of [{ whole: false }, { whole: false, short: 10 }])
			expect(can('ACME-102', { x: { ask: { ...ask, ...a } } })).toEqual(['reject']);
	});
	test('not when it is known that Port says no', () => {
		expect(can('ACME-102', { x: { canAnswer: false } })).toEqual([]);
		expect(can('ACME-104', { x: { canUpdate: false } })).toEqual([]);
		expect(can('ACME-104', { x: { spent: true } })).toEqual([]);
	});
	test('not when the details are older than the list', () => expect(can('ACME-102', { x: { ver: 'old' } })).toEqual([]));
	test('not for a kind this panel does not know', () =>
		expect(can('ACME-102', { x: { ask: { ...ask, kind: 'signature' } } })).toEqual([]));
	test('never twice for the same try', () => {
		const x = F.details['ACME-102']!,
			job = { key: d.key, verb: 'approve', id: 'ACME-102', run: x.run, cp: ask.cp, say: '', at: 0 };
		for (const state of ['sending', 'done', 'unsure'])
			expect(can('ACME-102', {}, { ...ALL, jobs: [{ ...job, state }] })).toEqual([]);
		expect(can('ACME-102', {}, { ...ALL, jobs: [{ ...job, state: 'refused' }] })).toEqual(['approve', 'reject']);
		expect(can('ACME-102', {}, { ...ALL, jobs: [{ ...job, run: 'older', state: 'done' }] })).toEqual(['approve', 'reject']);
	});
	test('lines', () => {
		const l = (id: string) =>
			lineOffers(
				d,
				d.lines.find((l) => l.id === id),
				ALL,
			);
		expect(l('bug-fixes')).toEqual(['pause']);
		expect(l('docs-refresh')).toEqual(['resume']);
		expect(lineOffers({ ...d, error: 'down' }, d.lines[0], ALL)).toEqual([]);
	});
});
describe('approve', () => {
	test('from a list it only opens the item', () => {
		const r = run('ACME-102', ['a']);
		expect(r.s).toMatchObject({ read: true, hold: null });
		expect(r.act).toBeUndefined();
	});
	test('then a, then y', () => {
		const x = F.details['ACME-102']!,
			r = run('ACME-102', ['a', 'a', 'y']);
		expect(r.acts).toEqual([
			{
				send: {
					verb: 'approve',
					id: 'ACME-102',
					key: d.key,
					ver: x.ver,
					run: x.run,
					cp: 'plan-approval',
					seen: x.ask!.seen,
					words: '',
					fields: {},
				},
			},
		]);
		expect(r.s.hold).toBeNull();
	});
	test('only y says yes', () => {
		for (const k of ['a', 'return', 'space', 'Y', 'g', 'x', 'down', 'o', 'c', '1', '?']) {
			const r = run('ACME-102', ['a', 'a', k]);
			expect(r.acts.filter((a) => a.send)).toEqual([]);
		}
		for (const k of ['n', 'left']) expect(run('ACME-102', ['a', 'a', k, 'y']).acts.filter((a) => a.send)).toEqual([]);
	});
	test('a click anywhere else puts the question away', () =>
		expect(run('ACME-102', ['a', 'a', 'i:ACME-103', 'y']).acts.filter((a) => a.send)).toEqual([]));
});
describe('reject', () => {
	test('needs a reason, and shows it before sending', () => {
		expect(run('ACME-102', ['r', 'return', 'y', 'backspace', 'return', 'y']).acts).toEqual([]);
		const r = run('ACME-102', ['r', ...words('No way'), 'return']);
		expect(r.s.mode).toBe('sure');
		expect(confirmationText(r.s.hold, r.s, d, F.details['ACME-102']).paragraphs.join()).toContain('No way');
		expect(run('ACME-102', ['r', ...words('No way'), 'return', 'y']).act.send).toMatchObject({
			verb: 'reject',
			words: 'No way',
		});
	});
	test('the words are kept for the same item, and never move to another', () => {
		const a = run('ACME-102', ['r', ...words('Too big'), 'left']).s;
		expect(step(a, 'r', d, F.details, 0, ALL).s.note).toBe('Too big');
		expect(run('ACME-101', ['r'], ALL, { ...a, sel: 'ACME-101' }).s.note).toBe('');
	});
	test('backspace takes a whole emoji', () => expect(run('ACME-102', ['r', 'a', '👍', 'backspace']).s.note).toBe('a'));
});
test('pasted text is only ever text', () => {
	const paste = (keys: string[], text: string) => {
		const t = terminal(120, 40, F, { tab: 1, sel: 'ACME-102' }, V);
		t.draw();
		for (const k of keys) t.press(k);
		t.S.posts.length = 0;
		t.press(text);
		return t;
	};
	const t = paste(['r'], 'Use the queue\r\ny');
	expect(t.S.state).toMatchObject({ mode: 'note', note: 'Use the queue\ny' });
	expect(squash(t.draw().text)).toContain('Use the queue');
	expect(paste(['r'], 'queue').S.state.note).toBe('queue');
	for (const text of ['yy', 'y\r', 'yes', 'hold:bug-fixes', 'sel:ACME-103'])
		for (const keys of [[], ['a', 'a']]) {
			const t = paste(keys, text);
			expect(t.S.posts.some((p: any) => p.act)).toBe(false);
			expect(t.S.state?.hold ?? null).toEqual(keys.length ? expect.anything() : null);
		}
	expect(paste(['r'], 'x'.repeat(9000)).S.state.note.length).toBe(4000);
	expect(paste(['/'], 'audit log').S.state.q).toBe('audit log');
});
test('a question: each answer, then one yes', () => {
	expect(run('ACME-103', ['a', ...words('Admins'), 'return', '2', 'y']).act.send.fields).toEqual({
		'Question 1': 'Admins',
		'Choice 2': '7 days (recommended)',
	});
	expect(
		run('ACME-103', [
			'a',
			...words('Admins'),
			'return',
			'down',
			'down',
			'down',
			'return',
			...words('10 days'),
			'return',
			'y',
		]).act.send.fields,
	).toEqual({ 'Question 1': 'Admins', 'Choice 2': 'Other', 'Other 2': '10 days' });
	expect(run('ACME-103', ['a', 'return', 'return', 'y', 'return']).acts).toEqual([]); // 'y' is text here
	expect(run('ACME-103', ['a', ...words('A'), 'return', '1', 'n', '3', 'y']).act.send.fields['Choice 2']).toBe('14 days');
	expect(run('ACME-103', ['w', 'y']).act.send).toMatchObject({ verb: 'continue', fields: {} });
});
test('retry and pause can go without words', () => {
	expect(run('ACME-104', ['r', 'return', 'y']).act.send).toMatchObject({ verb: 'retry', words: '' });
	expect(run('', ['hold:bug-fixes', 'return', 'y']).act.send).toMatchObject({
		verb: 'pause',
		id: 'bug-fixes',
		ver: 'active',
		run: '',
	});
	expect(run('', ['hold:docs-refresh', 'y']).act.send).toMatchObject({ verb: 'resume', ver: 'paused' });
});
test('Port changed it while the question was open: gone, nothing sent, at any key', () => {
	const x = F.details['ACME-102']!,
		open = run('ACME-102', ['a', 'a']).s;
	for (const more of [
		{ ver: 'x' },
		{ run: 'x' },
		{ ask: { ...x.ask!, seen: 'x' } },
		{ ask: { ...x.ask!, cp: 'x' } },
		{ ask: null },
	]) {
		const r = step(open, 'y', d, { ...F.details, 'ACME-102': { ...x, ...more } as Detail }, 0, ALL);
		expect(r.act).toBeUndefined();
		expect(r.s.mode).toBe('gone');
		expect(step(r.s, 'y', d, F.details, 0, ALL)).toEqual({ s: r.s });
		expect(step(r.s, 'return', d, F.details, 0, ALL).s.mode).toBe('');
	}
	expect(step(open, 'y', { ...d, key: 'port|org|other@acme.example' }, F.details, 0, ALL).s.mode).toBe('gone');
});
test('the mark sees every change in text or form', () => {
	const p = { kind: 'approval', title: 'a', review: 'b', schema: { properties: {} } };
	for (const q of [{ title: 'c' }, { review: 'b ' }, { kind: 'question' }, { schema: { properties: { x: {} } } }])
		expect(mark({ ...p, ...q })).not.toBe(mark(p));
});

describe('on screen', () => {
	for (const [W, H] of [
		[60, 24],
		[76, 44],
		[170, 50],
	] as const)
		test(`terminal ${W}×${H}`, () => {
			for (const [id, keys, says] of [
				['ACME-102', ['a', 'a'], ['Approve this?', 'y Yes, approve', 'No, go back']],
				['ACME-102', ['r', 'N', 'o', 'return'], ['Reject this?', 'Your reason: No']],
				['ACME-103', ['a'], ['Question 1 of 2', 'Write an answer first']],
				['ACME-103', ['a', 'x', 'return'], ['How long before the end?', 'Something else']],
				['ACME-104', ['r'], ['Retry: Retry failed card payments']],
			] as const) {
				const t = terminal(W, H, F, { tab: 1, sel: id }, V);
				t.draw();
				for (const k of keys) t.press(k);
				for (const s of says) expect(squash(t.draw().text)).toContain(s);
			}
			const t = terminal(W, H, F, { tab: 2, line: 'bug-fixes' }, V);
			expect(squash(t.draw().text)).toContain('Pause line');
			t.press('p');
			t.press('return');
			expect(squash(t.draw().text)).toContain('Pause this line?');
			if (H > 30) expect(squash(terminal(W, H, F, {}, V).draw().text)).toContain('Beta, actions on');
		});
	test('app', () => {
		const a = app(160, F, V);
		a.click('tab-1');
		a.click('i-ACME-102');
		expect(a.draw().labels).toContain('Approve');
		a.click('act-approve');
		expect(a.draw().text).toContain('Approve this?');
		expect(Object.keys(a.draw().press).filter((k) => /^(act|low|i)-/.test(k))).toEqual([]);
		a.click('hold-yes');
		expect(a.acts.filter((x: any) => x.send).length).toBe(1);
	});
	test('what was sent stays visible', () => {
		const x = F.details['ACME-102']!,
			jobs = [
				{
					key: d.key,
					verb: 'approve',
					id: 'ACME-102',
					run: x.run,
					cp: x.ask!.cp,
					state: 'unsure',
					say: 'Port did not confirm this.',
					at: 0,
				},
			];
		expect(squash(terminal(76, 44, F, { tab: 1, sel: 'ACME-102', read: true }, { ...V, jobs }).draw().text)).toContain(
			'Port did not confirm this.',
		);
		const a = app(160, F, { ...V, jobs });
		a.click('tab-1');
		expect(a.click('i-ACME-102').text).toContain('Port did not confirm this.');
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
	const alter = (id: string, item: any, ask?: any) => ({
		data: { ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...item } : i)) },
		details: { ...F.details, [id]: { ...F.details[id]!, ...(ask ? { ask: { ...F.details[id]!.ask!, ...ask } } : {}) } },
	});
	const at = (W: number, H: number, f: any, id: string, keys: string[]) => {
			const t = terminal(W, H, f, { tab: 1, sel: id }, V);
			t.draw();
			for (const k of keys) t.press(k);
			return t;
		},
		sent = (t: any) => t.S.posts.filter((p: any) => p.act?.send).length;
	test('nothing is taken for markdown and left out', () => {
		expect(
			at(120, 40, alter('ACME-104', { title: '```Delete the customer database' }), 'ACME-104', [
				'r',
				'`',
				'`',
				'`',
				'x',
				'return',
			]).draw().text,
		).toMatch(/```Delete the customer database[^]*Your note for it: ```x/);
		const t = at(
			120,
			40,
			alter('ACME-103', {}, { form: [{ n: 1, ask: '~~~ What now?', options: ['Keep it', '```Delete it', 'Ask later'] }] }),
			'ACME-103',
			['a'],
		);
		expect(t.draw().text).toMatch(/~~~ What now[^]*2 {2}```Delete it[^]*3 {2}Ask later/);
		t.press('2');
		expect(t.draw().text).toContain('```Delete it');
		const r = at(
			120,
			60,
			alter(
				'ACME-102',
				{},
				{ review: 'Fine\n```This also deletes the database\nx\n```\n~~~ and all backups\ny\n~~~\n```ts\ncode\n```' },
			),
			'ACME-102',
			['return'],
		).draw().text;
		for (const s of ['This also deletes the database', 'and all backups', 'code']) expect(r).toContain(s);
	});
	test('yes waits until everything was on screen', () => {
		const t = at(60, 14, F, 'ACME-104', ['r', ...words('A long note. '.repeat(60)), 'return']);
		expect(t.draw().text).toContain('Read on first');
		t.press('y');
		expect(sent(t)).toBe(0);
		let n = 0;
		while (t.draw().text.includes('Read on first') && n++ < 60) t.press('down');
		expect(t.draw().text).toContain('Yes, retry');
		t.press('y');
		expect(sent(t)).toBe(1);
	});
	test('a number only picks an answer when all of them are on screen', () => {
		const f = alter(
				'ACME-103',
				{},
				{
					form: [{ n: 1, ask: 'Which one? '.repeat(40), options: Array.from({ length: 12 }, (_, i) => `Option ${i + 1}`) }],
				},
			),
			t = at(60, 14, f, 'ACME-103', ['a', '9']);
		expect(t.S.state).toMatchObject({ mode: 'form', cur: 8 });
		expect(t.draw().text).toContain('Option 9');
		expect(t.draw().text).toContain('Not everything fits');
	});
	test('answers that look the same are given in Port', () => {
		const q = (options: string[]) =>
			form({
				kind: 'question',
				questions: [{ question: 'Sure?', options }],
				schema: { properties: { 'Choice 1': { enum: [...options, 'Other'] }, 'Other 1': {} } },
			});
		expect(q(['Yes', 'No'])).not.toBeNull();
		for (const o of [
			['Yes', 'Yes'],
			['Yes', 'yes.'],
			['Yes', 'Something else'],
			['Yes', 'Other'],
			...['\u00ad', '\u2063', '\u2800', '\u{e0100}', '\u{e0041}'].map((c) => ['Yes', 'Yes' + c]),
		])
			expect(q(o)).toBeNull();
	});
});
describe('the mouse in the terminal', () => {
	for (const [W, H] of [
		[60, 24],
		[76, 44],
		[170, 50],
	] as const)
		test(`${W}×${H}`, () => {
			const go = (id: string, tab = 1, f: any = F) => {
				const t = terminal(W, H, f, { tab, ...(tab === 2 ? { line: id } : { sel: id }) }, V);
				t.draw();
				return {
					t,
					on(label: string) {
						const rows = t.draw().rows,
							y = rows.findIndex((r) => r.includes(label));
						if (y < 0) throw new Error(`no ${label} in\n${rows.join('\n')}`);
						t.click(Bun.stringWidth(rows[y]!.slice(0, rows[y]!.indexOf(label))) + 1, y);
						return this;
					},
				};
			};
			const a = go('ACME-104').on('r Retry');
			a.t.press('x');
			a.on('Next');
			expect(a.t.S.state).toMatchObject({ mode: 'sure', note: 'x' });
			a.on('Yes, retry');
			expect(a.t.S.posts.at(-1).act.send).toMatchObject({ verb: 'retry', words: 'x' });
			const b = go('bug-fixes', 2).on('Pause line').on('Next');
			expect(b.t.S.state.mode).toBe('sure');
			b.on('No, go back');
			expect(b.t.S.state.mode).toBe('note');
			const c = go('ACME-103').on('a Answer');
			c.t.press('A');
			c.on('Next').on('14 days');
			expect(c.t.S.state.mode).toBe('sure');
			expect(c.t.draw().text).toContain('14 days');
		});
});
test('Port that does not answer for a while closes nothing, and takes no yes', () => {
	const down = { ...F, data: { ...d, error: 'down' } },
		s = run('ACME-102', ['r', 'N', 'o']).s,
		a = step(s, 'w', down.data as any, F.details, 0, ALL).s;
	expect(a).toMatchObject({ mode: 'note', note: 'Now' });
	const sure = step(a, 'return', down.data as any, F.details, 0, ALL).s;
	expect(step(sure, 'y', down.data as any, F.details, 0, ALL)).toEqual({ s: sure });
	expect(step(sure, 'y', d, F.details, 0, ALL).act?.send).toBeDefined();
	const t = terminal(76, 44, down as any, sure, V).draw().text;
	expect(t).toContain('Port is not answering now');
	expect(t).not.toContain('Yes, reject');
});
test('what one person was typing is not on the next one’s screen', () => {
	const f: any = { ...F, data: { ...d } },
		t = terminal(76, 44, f, { tab: 1, sel: 'ACME-104' }, V);
	t.draw();
	for (const k of ['r', 'Z', 'Z']) t.press(k);
	expect(t.draw().text).toContain('ZZ');
	f.data.key = 'port|org|next@acme.example';
	expect(t.draw().text).not.toContain('ZZ');
});
test('a problem does not look like a success, and is shown whole', () => {
	const say = 'Port did not confirm this. It may have gone through: check it in Port before you try again.',
		x = F.details['ACME-104']!,
		jobs = [{ key: d.key, verb: 'retry', id: 'ACME-104', run: x.run, cp: '', state: 'unsure', say, at: 0 }];
	expect(squash(terminal(60, 30, F, { tab: 1, sel: 'ACME-104' }, { ...V, jobs }).draw().text)).toContain(say);
	const look = (bad: boolean) => JSON.stringify(app(160, F, { ...V, note: say, bad }).draw().tree);
	expect(look(true)).not.toBe(look(false));
	expect(look(true)).toContain('"warning"');
});
test('nothing invisible is sent', () => {
	const hid = 'Fix\u200b it\u{e0041}\u202e now',
		s = { ...run('ACME-104', ['r', 'x', 'return']).s, note: hid };
	expect(step(s, 'y', d, F.details, 0, ALL).act?.send?.words).toBe('Fix it now');
	expect(Object.values(run('ACME-103', ['a', ...[...hid], 'return', '1', 'y']).act.send.fields)[0]).toBe('Fix it now');
});
test('no line can be skipped on the way to yes', () => {
	const note = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
	for (const [W, H] of [
		[40, 12],
		[30, 10],
	] as const) {
		const t = terminal(W, H, F, { ...run('ACME-104', ['r', 'x', 'return']).s, note }, V);
		let all = t.draw().text;
		for (let n = 0; n < 400 && t.draw().text.includes('Read on'); n++) all += t.press('space').text;
		const has = new Set(all.match(/w\d+/g));
		expect(has.size).toBe(300);
	}
});
test('the app takes no yes while Port does not answer', () => {
	const a = app(160, F, V);
	a.click('tab-1');
	a.click('i-ACME-104');
	a.click('act-retry');
	a.click('hold-next');
	expect(Object.keys(a.draw().press)).toContain('hold-yes');
	const old = F.data.error;
	F.data.error = 'down';
	const r = a.draw();
	F.data.error = old;
	expect(Object.keys(r.press)).not.toContain('hold-yes');
	expect(r.text).toContain('You can confirm when it does');
});
