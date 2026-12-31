// Changing something in Port: once, for exactly what the person saw, and never saying more than Port showed.
import { describe, expect, test } from 'bun:test';
import { NOW, org } from './port';
import type { Verb } from '../types';
import { readItem } from '../hooks/read-item';
import { loadAll, onlyReads } from '../hooks/read-port';
import { WRITES, complete, onlyWrites, request, send } from '../hooks/send';
import { fieldsOf } from '../hooks/step';

const on = { server: 'port', region: 'eu' as const };
async function start(id: string, verb: Verb, more: any = {}, lag = 1) {
	const o = org('typical', { writes: true, lag }),
		d = ((await loadAll(o.call, on, NOW, new Map())) as any).data,
		i = d.items.find((i: any) => i.id === id),
		l = d.lines.find((l: any) => l.id === id),
		x = i && (await readItem(o.call, d, i));
	const order = {
		verb,
		id,
		key: d.key,
		ver: x ? x.ver : l.status,
		run: x?.run ?? '',
		cp: x?.ask?.cp ?? '',
		seen: x?.ask?.seen ?? '',
		words: '',
		fields: {},
		...more,
	};
	const wrote: any[] = [],
		waits: number[] = [],
		t: any = {
			read: onlyReads(o.call),
			write: onlyWrites(async (tool, args) => {
				wrote.push([tool, args]);
				return o.call(tool, args);
			}, true),
			wait: async (ms: number) => {
				waits.push(ms);
			},
			live: async () => true,
		};
	return { o, d, x, order, t, wrote, waits, go: () => send(order, t) };
}
const http = (code: number, error: string, message = '') =>
	new Error(
		`Error deciding the work item: Request failed with status code ${code}\n${JSON.stringify({ ok: false, error, message })}`,
	);

describe('each action goes out once, with these inputs and no others', () => {
	const answers = { 'Question 1': 'Admins', 'Choice 2': 'Other', 'Other 2': '10 days' };
	const cases: [string, Verb, any, string, any, string][] = [
		[
			'ACME-102',
			'approve',
			{},
			'decide_work_item',
			{ work_item: 'ACME-102', checkpoint: 'plan-approval', stage_run: 'ACME-102.plan.1', decision: 'approve' },
			'Approved.',
		],
		[
			'ACME-102',
			'reject',
			{ words: ' Use the queue. ' },
			'decide_work_item',
			{
				work_item: 'ACME-102',
				checkpoint: 'plan-approval',
				stage_run: 'ACME-102.plan.1',
				decision: 'reject',
				notes: 'Use the queue.',
			},
			'Rejected, with your reason.',
		],
		[
			'ACME-103',
			'answer',
			{ fields: answers },
			'decide_work_item',
			{ work_item: 'ACME-103', checkpoint: 'ask', stage_run: 'ACME-103.scope.1', decision: 'answer', fields: answers },
			'Your answers were sent.',
		],
		[
			'ACME-103',
			'continue',
			{},
			'decide_work_item',
			{ work_item: 'ACME-103', checkpoint: 'ask', stage_run: 'ACME-103.scope.1', decision: 'continue' },
			'It goes on without an answer.',
		],
		['ACME-104', 'retry', {}, 'retry_work_item', { work_item: 'ACME-104' }, 'A new try has started.'],
		[
			'ACME-104',
			'retry',
			{ words: 'Access is fixed' },
			'retry_work_item',
			{ work_item: 'ACME-104', guidance: 'Access is fixed' },
			'A new try has started.',
		],
		[
			'bug-fixes',
			'pause',
			{ words: 'Holiday' },
			'upsert_factory_line',
			{ identifier: 'bug-fixes', status: 'paused', status_reason: 'Holiday' },
			'The line is paused.',
		],
		[
			'docs-refresh',
			'resume',
			{},
			'upsert_factory_line',
			{ identifier: 'docs-refresh', status: 'active' },
			'The line is running again.',
		],
	];
	for (const [id, verb, more, tool, args, say] of cases)
		test(`${verb} ${Object.keys(more)}`, async () => {
			const s = await start(id, verb, more);
			expect(await s.go()).toEqual({ state: 'done', say });
			expect(s.wrote).toEqual([[tool, args]]);
		});
});
test('nothing else can be called, and no other input can be sent', async () => {
	let n = 0;
	const w = onlyWrites(async () => {
		n++;
	});
	for (const [tool, args] of [
		['cancel_work_item', {}],
		['delete_work_item', {}],
		['toString', {}],
		['upsert_factory_line', { identifier: 'a', title: 'New' }],
		['decide_work_item', { work_item: 'a', force: true }],
	] as const)
		await expect(w(tool, args)).rejects.toThrow('not an action');
	for (const args of [{ identifier: 'a', status: 'deleting' }, { identifier: 'a' }])
		await expect(w('upsert_factory_line', args)).rejects.toThrow('not an action');
	await expect(w('decide_work_item', { work_item: 'a', decision: 'approve' })).rejects.toThrow('not an action'); // as released
	expect(n).toBe(0);
	expect(Object.keys(WRITES).length).toBe(3);
});
test('a rejection needs a reason, an answer needs every answer', async () => {
	for (const [id, verb, more] of [
		['ACME-102', 'reject', { words: ' \n ' }],
		['ACME-103', 'answer', {}],
		['ACME-103', 'answer', { fields: { 'Question 1': 'x', 'Choice 2': ' ' } }],
	] as const) {
		const s = await start(id, verb, more);
		expect((await s.go()).state).toBe('refused');
		expect(s.wrote).toEqual([]);
	}
});
describe('it changed since it was read: nothing is sent', () => {
	const x = {
		ver: 'running/plan/other',
		run: 'ACME-102.plan.2',
		cp: 'security-approval',
		seen: '1.1.1',
		key: 'port|org_acmeExample01|sam@acme.example',
	};
	for (const [k, v] of Object.entries(x))
		test(k, async () => {
			const s = await start('ACME-102', 'approve', { [k]: v });
			expect(await s.go()).toMatchObject({ state: 'refused', say: expect.stringContaining('Nothing was sent') });
			expect(s.wrote).toEqual([]);
		});
	test('a line', async () => {
		const s = await start('bug-fixes', 'resume', { ver: 'paused' });
		expect((await s.go()).state).toBe('refused');
		expect(s.wrote).toEqual([]);
	});
	test('one word of the text', async () => {
		const s = await start('ACME-102', 'approve'),
			read = s.t.read;
		s.t.read = async (t: string, a: any) => {
			const r = await read(t, a);
			if (r.pendingInput) r.pendingInput.review = r.pendingInput.review.replace('email', 'link');
			return r;
		};
		expect((await s.go()).state).toBe('refused');
		expect(s.wrote).toEqual([]);
	});
	test('Port can not be read', async () => {
		const s = await start('ACME-102', 'approve');
		s.t.read = async () => {
			throw new Error('timeout');
		};
		expect((await s.go()).say).toBe('Port did not answer. Nothing was sent.');
		expect(s.wrote).toEqual([]);
	});
	test('signed out just before', async () => {
		const s = await start('ACME-102', 'approve');
		s.t.live = async () => false;
		expect((await s.go()).state).toBe('refused');
		expect(s.wrote).toEqual([]);
	});
});
describe('what Port says, and what the person is told', () => {
	const cases: [string, any, string, RegExp][] = [
		['not waiting any more', http(409, 'not_awaiting_input'), 'refused', /changed in Port.*Nothing was changed/],
		['gone', http(404, 'work_item_not_found'), 'refused', /Nothing was changed/],
		['the wrong kind', http(422, 'wrong_decision'), 'refused', /did not accept.*Nothing was changed/],
		['not allowed', http(403, 'forbidden'), 'refused', /does not let you/],
		['signed out', http(401, 'unauthorized'), 'refused', /not signed in/],
		['spend limit', http(409, 'spend_limit_reached'), 'refused', /spend limit/],
		['not ready', http(425, 'form_not_ready'), 'refused', /not ready.*Nothing was changed/],
		['a server error', http(502, 'bad_gateway'), 'unsure', /may have gone through/],
		['silence', new Error('Port took too long'), 'unsure', /may have gone through/],
		['a proxy', new Error('Request failed with status code 403\n<html>'), 'unsure', /may have gone through/],
		[
			'an error that repeats what was written',
			new Error('socket closed after: Error x: Request failed with status code 404 {"ok":false,"error":"not_found"}'),
			'unsure',
			/may have gone through/,
		],
	];
	for (const [name, err, state, say] of cases)
		test(name, async () => {
			const s = await start('ACME-102', 'approve');
			let n = 0;
			s.t.write = async () => {
				n++;
				throw err;
			};
			const r = await s.go();
			expect(r.state).toBe(state as any);
			expect(r.say).toMatch(say);
			expect(n).toBe(1);
		});
	test('the answer got lost, but it went through', async () => {
		const s = await start('ACME-102', 'approve'),
			w = s.t.write;
		s.t.write = async (t: string, a: any) => {
			await w(t, a);
			throw new Error('timeout');
		};
		expect(await s.go()).toEqual({ state: 'done', say: 'Approved.' });
		expect(s.wrote.length).toBe(1);
	});
	test('ok, but it never shows', async () => {
		const s = await start('ACME-102', 'approve', {}, 99),
			r = await s.go();
		expect(r.state).toBe('unsure');
		expect(r.say).toContain('Check it in Port');
		expect(s.wrote.length).toBe(1);
		expect(s.waits.reduce((a, b) => a + b)).toBeLessThan(20000);
	});
	test('ok, and it shows only after a while', async () =>
		expect((await (await start('ACME-102', 'approve', {}, 4)).go()).state).toBe('done'));
	test('someone else was first', async () => {
		const s = await start('ACME-102', 'approve'),
			read = s.t.read;
		s.t.write = async () => {
			throw http(425, 'form_not_ready');
		};
		await s.o.call('decide_work_item', { work_item: 'ACME-102', decision: 'reject', notes: 'No' });
		s.t.read = async (t: string, a: any) => {
			const r = await read(t, a);
			for (const run of r.stageRuns ?? []) for (const c of run.checkpoints) if (c.by.length) c.by = ['sam@acme.example'];
			return r;
		};
		expect(await s.go()).toEqual({ state: 'refused', say: 'Someone else was first: rejected. Yours did not count.' });
	});
	test('something was made instead of changed', async () => {
		const s = await start('bug-fixes', 'pause');
		s.t.write = async () => ({ ok: true, created: true });
		expect((await s.go()).state).toBe('unsure');
	});
});
test('the form: every question, under the names Port gave them', async () => {
	const { x } = await start('ACME-103', 'answer'),
		f = x!.ask!.form!;
	expect(f).toEqual([
		{ n: 1, ask: 'Who should get the reminder?', options: [] },
		{ n: 2, ask: 'How long before the end?', options: ['3 days', '7 days (recommended)', '14 days'] },
	]);
	expect(
		fieldsOf(f, [
			{ text: 'Admins', own: true },
			{ text: '7 days (recommended)', own: false },
		]),
	).toEqual({ 'Question 1': 'Admins', 'Choice 2': '7 days (recommended)' });
	expect(
		fieldsOf(f, [
			{ text: 'Admins', own: true },
			{ text: '10', own: true },
		]),
	).toEqual({ 'Question 1': 'Admins', 'Choice 2': 'Other', 'Other 2': '10' });
});
test('a missing word is caught before anything is asked of Port', () => {
	const o: any = { verb: 'reject', words: '', fields: {} };
	expect(complete(o)).toBe(false);
	expect(request({ ...o, id: 'a', cp: 'b', run: 'c', words: 'x' })[1]).toEqual({
		work_item: 'a',
		checkpoint: 'b',
		stage_run: 'c',
		decision: 'reject',
		notes: 'x',
	});
});
