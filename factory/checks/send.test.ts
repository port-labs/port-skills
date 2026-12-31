// Changing something in Port: once, for exactly what the person saw, and never saying more than Port showed.
import { describe, expect, test } from 'bun:test';
import { NOW, org } from './port';
import type { Data, Hold, Job, Order, Verb } from '../types';
import { readItem } from '../hooks/read-item';
import { loadAll, onlyReads } from '../hooks/read-port';
import type { Call } from '../hooks/read-port';
import { WRITES, complete, onlyWrites, request, send } from '../hooks/send';
import { fieldsOf } from '../hooks/step';

type Inputs = Record<string, unknown>;

const connection = { server: 'port', region: 'eu' as const };

// An order for what a person sees in the made-up Port, and that Port to send it to. changes: what is different in the order.
// lag: how many more times an item is read before a change shows. A test can replace the functions of `port` before it sends.
async function start(id: string, verb: Verb, changes: Partial<Order> = {}, lag = 1) {
	const madeUpPort = org('typical', { writes: true, lag });
	const loaded = await loadAll(madeUpPort.call, connection, NOW, new Map());
	const data = (loaded as { data: Data }).data;
	const item = data.items.find((candidate) => candidate.id === id);
	const line = data.lines.find((candidate) => candidate.id === id);
	const detail = item && (await readItem(madeUpPort.call, data, item));
	const order: Order = {
		verb,
		id,
		key: data.key,
		ver: detail ? detail.ver : line!.status,
		run: detail?.run ?? '',
		cp: detail?.ask?.cp ?? '',
		seen: detail?.ask?.seen ?? '',
		words: '',
		fields: {},
		...changes,
	};

	const written: [tool: string, args: Inputs][] = [];
	const waits: number[] = [];
	const recordAndCall: Call = async (tool, args) => {
		written.push([tool, args]);
		return madeUpPort.call(tool, args);
	};
	const port = {
		read: onlyReads(madeUpPort.call),
		write: onlyWrites(recordAndCall, true),
		wait: async (ms: number) => {
			waits.push(ms);
		},
		live: async () => true,
	};
	return { madeUpPort, detail, order, port, written, waits, send: () => send(order, port) };
}

// An error as Claude Code passes it on from Port.
function portError(status: number, error: string) {
	const body = JSON.stringify({ ok: false, error, message: '' });
	return new Error(`Error deciding the work item: Request failed with status code ${status}\n${body}`);
}

describe('each action goes out once, with these inputs and no others', () => {
	const planApproval = { work_item: 'ACME-102', checkpoint: 'plan-approval', stage_run: 'ACME-102.plan.1' };
	const question = { work_item: 'ACME-103', checkpoint: 'ask', stage_run: 'ACME-103.scope.1' };
	const answers = { 'Question 1': 'Admins', 'Choice 2': 'Other', 'Other 2': '10 days' };
	const cases: { id: string; verb: Verb; changes: Partial<Order>; tool: string; args: Inputs; say: string }[] = [
		{
			id: 'ACME-102',
			verb: 'approve',
			changes: {},
			tool: 'decide_work_item',
			args: { ...planApproval, decision: 'approve' },
			say: 'Approved.',
		},
		{
			id: 'ACME-102',
			verb: 'reject',
			changes: { words: ' Use the queue. ' },
			tool: 'decide_work_item',
			args: { ...planApproval, decision: 'reject', notes: 'Use the queue.' },
			say: 'Rejected, with your reason.',
		},
		{
			id: 'ACME-103',
			verb: 'answer',
			changes: { fields: answers },
			tool: 'decide_work_item',
			args: { ...question, decision: 'answer', fields: answers },
			say: 'Your answers were sent.',
		},
		{
			id: 'ACME-103',
			verb: 'continue',
			changes: {},
			tool: 'decide_work_item',
			args: { ...question, decision: 'continue' },
			say: 'It goes on without an answer.',
		},
		{
			id: 'ACME-104',
			verb: 'retry',
			changes: {},
			tool: 'retry_work_item',
			args: { work_item: 'ACME-104' },
			say: 'A new try has started.',
		},
		{
			id: 'ACME-104',
			verb: 'retry',
			changes: { words: 'Access is fixed' },
			tool: 'retry_work_item',
			args: { work_item: 'ACME-104', guidance: 'Access is fixed' },
			say: 'A new try has started.',
		},
		{
			id: 'bug-fixes',
			verb: 'pause',
			changes: { words: 'Holiday' },
			tool: 'upsert_factory_line',
			args: { identifier: 'bug-fixes', status: 'paused', status_reason: 'Holiday' },
			say: 'The line is paused.',
		},
		{
			id: 'docs-refresh',
			verb: 'resume',
			changes: {},
			tool: 'upsert_factory_line',
			args: { identifier: 'docs-refresh', status: 'active' },
			say: 'The line is running again.',
		},
	];
	for (const { id, verb, changes, tool, args, say } of cases) {
		test(`${verb} ${Object.keys(changes)}`, async () => {
			const started = await start(id, verb, changes);
			const end = await started.send();
			expect(end).toEqual({ state: 'done', say });
			expect(started.written).toEqual([[tool, args]]);
		});
	}
});

test('nothing else can be called, and no other input can be sent', async () => {
	let calls = 0;
	// Without a second argument: as released, so decisions are switched off.
	const write = onlyWrites(async () => {
		calls++;
	});
	const notAllowed: [tool: string, args: Inputs][] = [
		['cancel_work_item', {}],
		['delete_work_item', {}],
		['toString', {}],
		['upsert_factory_line', { identifier: 'a', title: 'New' }],
		['decide_work_item', { work_item: 'a', force: true }],
		['upsert_factory_line', { identifier: 'a', status: 'deleting' }],
		['upsert_factory_line', { identifier: 'a' }],
		['decide_work_item', { work_item: 'a', decision: 'approve' }],
	];
	for (const [tool, args] of notAllowed) {
		await expect(write(tool, args)).rejects.toThrow('not an action');
	}
	expect(calls).toBe(0);
	expect(Object.keys(WRITES).length).toBe(3);
});

test('a rejection needs a reason, an answer needs every answer', async () => {
	const incomplete: [id: string, verb: Verb, changes: Partial<Order>][] = [
		['ACME-102', 'reject', { words: ' \n ' }],
		['ACME-103', 'answer', {}],
		['ACME-103', 'answer', { fields: { 'Question 1': 'x', 'Choice 2': ' ' } }],
	];
	for (const [id, verb, changes] of incomplete) {
		const started = await start(id, verb, changes);
		const end = await started.send();
		expect(end.state).toBe('refused');
		expect(started.written).toEqual([]);
	}
});

describe('it changed since it was read: nothing is sent', () => {
	const seenBefore: Partial<Hold> = {
		ver: 'running/plan/other',
		run: 'ACME-102.plan.2',
		cp: 'security-approval',
		seen: '1.1.1',
		key: 'port|org_acmeExample01|sam@acme.example',
	};
	for (const [field, value] of Object.entries(seenBefore)) {
		test(field, async () => {
			const started = await start('ACME-102', 'approve', { [field]: value });
			const end = await started.send();
			expect(end).toMatchObject({ state: 'refused', say: expect.stringContaining('Nothing was sent') });
			expect(started.written).toEqual([]);
		});
	}
	test('a line', async () => {
		const started = await start('bug-fixes', 'resume', { ver: 'paused' });
		const end = await started.send();
		expect(end.state).toBe('refused');
		expect(started.written).toEqual([]);
	});
	test('one word of the text', async () => {
		const started = await start('ACME-102', 'approve');
		const read = started.port.read;
		started.port.read = async (tool, args) => {
			const answer = await read(tool, args);
			const pending = answer.pendingInput;
			if (pending) pending.review = pending.review.replace('email', 'link');
			return answer;
		};
		const end = await started.send();
		expect(end.state).toBe('refused');
		expect(started.written).toEqual([]);
	});
	test('Port can not be read', async () => {
		const started = await start('ACME-102', 'approve');
		started.port.read = async () => {
			throw new Error('timeout');
		};
		const end = await started.send();
		expect(end.say).toBe('Port did not answer. Nothing was sent.');
		expect(started.written).toEqual([]);
	});
	test('signed out just before', async () => {
		const started = await start('ACME-102', 'approve');
		started.port.live = async () => false;
		const end = await started.send();
		expect(end.state).toBe('refused');
		expect(started.written).toEqual([]);
	});
});

describe('what Port says, and what the person is told', () => {
	const repeatsWhatWasWritten =
		'socket closed after: Error x: Request failed with status code 404 {"ok":false,"error":"not_found"}';
	const cases: [name: string, error: Error, state: Job['state'], say: RegExp][] = [
		['not waiting any more', portError(409, 'not_awaiting_input'), 'refused', /changed in Port.*Nothing was changed/],
		['gone', portError(404, 'work_item_not_found'), 'refused', /Nothing was changed/],
		['the wrong kind', portError(422, 'wrong_decision'), 'refused', /did not accept.*Nothing was changed/],
		['not allowed', portError(403, 'forbidden'), 'refused', /does not let you/],
		['signed out', portError(401, 'unauthorized'), 'refused', /not signed in/],
		['spend limit', portError(409, 'spend_limit_reached'), 'refused', /spend limit/],
		['not ready', portError(425, 'form_not_ready'), 'refused', /not ready.*Nothing was changed/],
		['a server error', portError(502, 'bad_gateway'), 'unsure', /may have gone through/],
		['silence', new Error('Port took too long'), 'unsure', /may have gone through/],
		['a proxy', new Error('Request failed with status code 403\n<html>'), 'unsure', /may have gone through/],
		['an error that repeats what was written', new Error(repeatsWhatWasWritten), 'unsure', /may have gone through/],
	];
	for (const [name, error, state, say] of cases) {
		test(name, async () => {
			const started = await start('ACME-102', 'approve');
			let writes = 0;
			started.port.write = async () => {
				writes++;
				throw error;
			};
			const end = await started.send();
			expect(end.state).toBe(state);
			expect(end.say).toMatch(say);
			expect(writes).toBe(1);
		});
	}
	test('the answer got lost, but it went through', async () => {
		const started = await start('ACME-102', 'approve');
		const write = started.port.write;
		started.port.write = async (tool, args) => {
			await write(tool, args);
			throw new Error('timeout');
		};
		const end = await started.send();
		expect(end).toEqual({ state: 'done', say: 'Approved.' });
		expect(started.written.length).toBe(1);
	});
	test('ok, but it never shows', async () => {
		const started = await start('ACME-102', 'approve', {}, 99);
		const end = await started.send();
		expect(end.state).toBe('unsure');
		expect(end.say).toContain('Check it in Port');
		expect(started.written.length).toBe(1);
		const waited = started.waits.reduce((sum, ms) => sum + ms);
		expect(waited).toBeLessThan(20000);
	});
	test('ok, and it shows only after a while', async () => {
		const started = await start('ACME-102', 'approve', {}, 4);
		const end = await started.send();
		expect(end.state).toBe('done');
	});
	test('someone else was first', async () => {
		const started = await start('ACME-102', 'approve');
		started.port.write = async () => {
			throw portError(425, 'form_not_ready');
		};
		await started.madeUpPort.call('decide_work_item', { work_item: 'ACME-102', decision: 'reject', notes: 'No' });
		// The made-up Port knows one person, so the name of the other one is put in here.
		const read = started.port.read;
		started.port.read = async (tool, args) => {
			const answer = await read(tool, args);
			for (const run of answer.stageRuns ?? []) {
				for (const checkpoint of run.checkpoints) {
					if (checkpoint.by.length) checkpoint.by = ['sam@acme.example'];
				}
			}
			return answer;
		};
		const end = await started.send();
		expect(end).toEqual({ state: 'refused', say: 'Someone else was first: rejected. Yours did not count.' });
	});
	test('something was made instead of changed', async () => {
		const started = await start('bug-fixes', 'pause');
		started.port.write = async () => ({ ok: true, created: true });
		const end = await started.send();
		expect(end.state).toBe('unsure');
	});
});

test('the form: every question, under the names Port gave them', async () => {
	const { detail } = await start('ACME-103', 'answer');
	const form = detail!.ask!.form!;
	expect(form).toEqual([
		{ n: 1, ask: 'Who should get the reminder?', options: [] },
		{ n: 2, ask: 'How long before the end?', options: ['3 days', '7 days (recommended)', '14 days'] },
	]);

	const withAnOption = fieldsOf(form, [
		{ text: 'Admins', own: true },
		{ text: '7 days (recommended)', own: false },
	]);
	expect(withAnOption).toEqual({ 'Question 1': 'Admins', 'Choice 2': '7 days (recommended)' });

	const withOwnWords = fieldsOf(form, [
		{ text: 'Admins', own: true },
		{ text: '10', own: true },
	]);
	expect(withOwnWords).toEqual({ 'Question 1': 'Admins', 'Choice 2': 'Other', 'Other 2': '10' });
});

test('a missing word is caught before anything is asked of Port', () => {
	const order: Order = { verb: 'reject', id: 'a', key: '', ver: '', run: 'c', cp: 'b', seen: '', words: '', fields: {} };
	expect(complete(order)).toBe(false);

	const [, args] = request({ ...order, words: 'x' });
	expect(args).toEqual({ work_item: 'a', checkpoint: 'b', stage_run: 'c', decision: 'reject', notes: 'x' });
});
