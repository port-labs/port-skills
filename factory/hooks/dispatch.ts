// Everything between a person's yes and Port. dispatch() is the only way an action leaves the panel.
// The drawing only asks. Everything it says is checked again here, with what this side knows.
//
// How a yes arrives:
// - In the app, pressApp() runs step() here, on the panel's own state.
// - In the terminal, the drawing (screen.tsx) runs step() itself and posts the result. So this side does not know what was
//   drawn. It knows that a question was posted, and then a yes to it, at least half a second later.
// What protects beyond that: the mark, so the yes is to that question and those words; offers(), so the action is still
// offered on what the panel has now; and send(), which reads the item or line again just before it changes something.
import type { EngineInterface } from 'claude-code';
import type { Data, Detail, Job, Nav, Order } from '../types';
import { ACTION_NOTE, lineOffers, offers } from './actions';
import type { ActionSettings } from './actions';
import { savedChoice } from './connection';
import { memory } from './memory';
import { showNotice } from './notices';
import { callPort, withTimeLimit } from './port-call';
import { onlyReads } from './read-port';
import type { Call } from './read-port';
import { copyActionsToView, forgetItem, refresh } from './refresh';
import { complete, onlyWrites, send } from './send';
import { readData, readDetails, readView } from './state';
import { orderOf } from './step';

// mark: which question waits for a yes, and with which words. Empty when none does. at: when the press that led to it was
// handled here.
export type Confirmation = typeof memory.confirmation;

// ---- the question
// A yes counts only when it comes this long after its question, in milliseconds: pasted text and keys typed ahead can hold a
// y.
const MIN_QUESTION_TIME = 500;

// Called after a press: remembers which question waits for a yes now, and since when.
export async function noteConfirmation($: EngineInterface, nav: Nav) {
	const detail = nav.hold ? (await readDetails($))[nav.hold.id] : undefined;
	const mark = confirmationMark(orderOf(nav, detail));
	if (mark === memory.confirmation.mark) return;
	const at = await $.clock.now();
	memory.confirmation = { mark, at };
}

function confirmationMark(order: Order | null): string {
	if (!order) return '';
	const { verb, id, key, ver, run, cp, seen, words, fields } = order;
	return JSON.stringify([verb, id, key, ver, run, cp, seen, words, Object.entries(fields)]);
}

// ---- the checks
// confirmation: the question that was open when the yes came. The caller copied it before the press changed anything, because
// a new question can be on screen by now.
export async function dispatch($: EngineInterface, order: Order, confirmation: Confirmation) {
	const now = await $.clock.now();
	if ((await savedChoice($, 'actions')) === false && memory.actionsOn) {
		memory.actionsOn = false;
		memory.actionsChosen++;
		await copyActionsToView($);
		return showProblem($, 'Actions were turned off in another window. Nothing was sent.');
	}

	const data = await readData($);
	const detail = (await readDetails($))[order.id];
	const refuse = (reason: string) => showProblem($, `${reason} Nothing was sent.`);
	// No await from here until sendOnce() has set isSending: another yes could pass the same checks in between.
	if (!memory.actionsOn || !data || order.key !== data.key) return;
	if (data.error) return refuse('Port is not answering.');
	if (isOnItsWay(order)) return; // the same yes, pressed twice
	if (memory.isSending) return refuse('The last action is not finished yet.');
	if (confirmation.mark !== confirmationMark(order)) return refuse('That was not confirmed.');
	if (now - confirmation.at < MIN_QUESTION_TIME) return refuse('That yes came too fast to be sure it was meant.');
	if (!isStillOffered(order, data, detail)) return refuse('It changed in Port since you read it.');
	if (!isFilledIn(order)) return refuse('Something is missing.');

	const server = data.key.split('|')[0]!;
	const call = callPort($, server);
	const timeLimited =
		(anyCall: Call): Call =>
		(tool, args) =>
			withTimeLimit($, 30000, anyCall(tool, args));
	await sendOnce($, order, now, { read: timeLimited(onlyReads(call)), write: timeLimited(onlyWrites(call)) });
}

function showProblem($: EngineInterface, text: string) {
	return showNotice($, text, { stay: true, isProblem: true });
}

const isLineOrder = (order: Order) => order.verb === 'pause' || order.verb === 'resume';

function isOnItsWay(order: Order): boolean {
	return memory.sentActions.some(
		(job) =>
			job.state === 'sending' &&
			job.key === order.key &&
			job.id === order.id &&
			job.run === order.run &&
			job.verb === order.verb,
	);
}

// The panel still offers this action, on exactly what the person saw.
function isStillOffered(order: Order, data: Data, detail: Detail | undefined): boolean {
	const settings: ActionSettings = {
		acts: memory.actionsOn,
		jobs: memory.sentActions.filter((job) => job.key === data.key),
	};
	if (isLineOrder(order)) {
		const line = data.lines.find((candidate) => candidate.id === order.id);
		return line?.status === order.ver && lineOffers(data, line, settings).includes(order.verb);
	}
	const item = data.items.find((candidate) => candidate.id === order.id);
	return (
		!!detail &&
		offers(data, item, detail, settings).includes(order.verb) &&
		detail.ver === order.ver &&
		detail.run === order.run &&
		(detail.ask?.cp ?? '') === order.cp &&
		(detail.ask?.seen ?? '') === order.seen
	);
}

function isFilledIn(order: Order): boolean {
	const maxLength = ACTION_NOTE[order.verb]?.maxLength ?? 0;
	return order.words.length <= maxLength && complete(order);
}

// ---- sending
async function sendOnce($: EngineInterface, order: Order, now: number, port: { read: Call; write: Call }) {
	memory.isSending = true;
	const { key, verb, id, run, cp } = order;
	const personNumber = memory.personNumber;
	const job: Job = { key, verb, id, run, cp, state: 'sending', say: 'Sending…', at: now };
	memory.sentActions = [...memory.sentActions, job].slice(-200);

	let end: Pick<Job, 'state' | 'say'>;
	try {
		await copyActionsToView($);
		await showNotice($, 'Sending to Port…', { stay: true });
		end = await send(order, {
			...port,
			wait: (ms) =>
				new Promise<void>((resolve) => {
					$.clock.after(ms, () => resolve());
				}),
			// Asked just before the action goes out, and again while Port is asked what came of it.
			live: async () => personNumber === memory.personNumber && memory.actionsOn,
		});
	} catch {
		end = { state: 'unsure', say: 'Something went wrong. Check it in Port before you try again.' };
	} finally {
		memory.isSending = false;
	}
	memory.sentActions = memory.sentActions.map((sent) => (sent === job ? { ...job, ...end } : sent));

	if ((await readData($))?.key !== key) return; // someone else is on screen now
	await copyActionsToView($);
	if (!isLineOrder(order)) await forgetItem($, id);
	const isProblem = end.state !== 'done';
	await showNotice($, end.say, { stay: isProblem, isProblem });
	await refresh($, true);
}

// ---- after a reload
// A reload empties sentActions, not the panel's state. What was on its way then may have gone through.
export async function restoreSentActions($: EngineInterface) {
	if (memory.sentActions.length) return;
	const data = await readData($);
	const jobs = (await readView($)).jobs ?? [];
	memory.sentActions = jobs.filter((job) => data && job.key === data.key).map(unsureIfSending);
}

function unsureIfSending(job: Job): Job {
	if (job.state !== 'sending') return job;
	return {
		...job,
		state: 'unsure',
		say: 'Port did not confirm this. It may have gone through: check it in Port before you try again.',
	};
}
