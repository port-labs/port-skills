// The one file that changes something in Port. An action goes out once, for what the person saw (see Hold in the types), and
// is never repeated: read it again, compare, send, then read until Port shows what came of it. Nothing here knows about
// Claude Code.
// While DECIDES is false, only retry, pause and resume get here. The rest is for approve, reject, answer and continue: their
// cases in request(), complete() and shownResult(), and decisionResult().
import type { Job, Order, Verb } from '../types';
import { DECIDES } from './actions';
import { mark } from './read-item';
import type { Call } from './read-port';
import { currentRunId, itemVersion } from './work';

// ---- what may be sent
// Every tool that may change Port, with the only inputs it may get. A line is only ever paused or resumed: this tool can
// also create one.
export const WRITES: Record<string, readonly string[]> = {
	decide_work_item: ['work_item', 'checkpoint', 'stage_run', 'decision', 'notes', 'fields'],
	retry_work_item: ['work_item', 'guidance'],
	upsert_factory_line: ['identifier', 'status', 'status_reason'],
};

// The same call to Port, but it throws, before anything goes out, for everything that is not an action of this panel.
export function onlyWrites(call: Call, decides = DECIDES): Call {
	return async (tool, args) => {
		const notAllowed = `${tool} is not an action of this panel`;

		const isKnownTool = Object.hasOwn(WRITES, tool);
		if (!isKnownTool) throw new Error(notAllowed);

		const hasOtherInput = Object.keys(args).some((name) => !WRITES[tool]!.includes(name));
		if (hasOtherInput) throw new Error(notAllowed);

		const isDecisionSwitchedOff = tool === 'decide_work_item' && !decides;
		if (isDecisionSwitchedOff) throw new Error(notAllowed);

		const isOtherLineChange = tool === 'upsert_factory_line' && args.status !== 'paused' && args.status !== 'active';
		if (isOtherLineChange) throw new Error(notAllowed);

		return call(tool, args);
	};
}

// The tool and the inputs for an order. What the person may leave empty is left out when it is empty.
export function request(order: Order): [tool: string, args: Record<string, unknown>] {
	const words = order.words.trim();
	const decision = { work_item: order.id, checkpoint: order.cp, stage_run: order.run, decision: order.verb };
	switch (order.verb) {
		case 'pause':
			return ['upsert_factory_line', { identifier: order.id, status: 'paused', ...(words ? { status_reason: words } : {}) }];
		case 'resume':
			return ['upsert_factory_line', { identifier: order.id, status: 'active' }];
		case 'retry':
			return ['retry_work_item', { work_item: order.id, ...(words ? { guidance: words } : {}) }];
		case 'approve':
		case 'continue':
			return ['decide_work_item', decision];
		case 'reject':
			return ['decide_work_item', { ...decision, notes: words }];
		case 'answer':
			return ['decide_work_item', { ...decision, fields: order.fields }];
	}
}

// Port takes a rejection without a reason, and an empty answer as "go on without me". Neither is what a person means.
export function complete(order: Order): boolean {
	if (order.verb === 'reject') return order.words.trim() !== '';
	if (order.verb === 'answer') {
		const answers = Object.values(order.fields);
		return answers.length > 0 && answers.every((text) => text.trim() !== '');
	}
	return true;
}

// ---- sending
// live: still the same person, with actions on.
type Port = { read: Call; write: Call; wait: (ms: number) => Promise<unknown>; live: () => Promise<boolean> };
// What the person is told at the end.
type End = { state: Job['state']; say: string };
// What Port said to the action itself. unclear: no answer, or one that does not tell whether it went through.
type Reply = 'accepted' | 'not ready' | 'unclear';

export async function send(order: Order, port: Port): Promise<End> {
	if (!complete(order)) {
		return notSent(order.verb === 'reject' ? 'A rejection needs a reason.' : 'Every question needs an answer.');
	}
	const [server, orgId, email] = order.key.split('|');
	if (!server || !orgId || !email) return notSent('It is not clear who is signed in.');

	// Read it again, and compare.
	try {
		const [user, now] = await Promise.all([port.read('describe_user_details', {}), readNow(port.read, order)]);
		const isSamePerson = user.connectedUser?.email === email && user.organization?.id === orgId;
		if (!isSamePerson) return notSent('Someone else is signed in to Port now.');
		if (!now || !isWhatWasSeen(order, now)) return notSent('It changed in Port since you read it.');
	} catch {
		return notSent('Port did not answer.');
	}
	if (!(await port.live())) return notSent('The connection to Port changed.');

	// Send. This is the only write, and it is not in a loop: whatever comes back, it is not sent again.
	// dispatch() let this order through only because its verb is offered now, so request() has a case for it.
	const [tool, args] = request(order);
	let reply: Reply;
	try {
		const answer = await port.write(tool, args);
		if (answer?.created === true) {
			return {
				state: 'unsure',
				say: 'Port made something new instead of changing the line. Open Port and check your lines.',
			};
		}
		reply = answer?.ok === true ? 'accepted' : 'unclear';
	} catch (error) {
		if (isNotReadyError(error)) {
			// Not refused at once: someone else may have decided first, and Port is still working on that. The reads below show it.
			reply = 'not ready';
		} else {
			const refusal = refusalReason(error);
			if (refusal) return { state: 'refused', say: `${refusal} Nothing was changed.` };
			reply = 'unclear';
		}
	}

	// Read until Port shows what came of it.
	return waitForResult(order, port, email, reply);
}

const notSent = (reason: string): End => ({ state: 'refused', say: `${reason} Nothing was sent.` });

// In milliseconds, one before each time it is read.
const WAITS = [700, 1000, 1500, 2000, 3000, 4000, 5000];

// Port says ok before the change shows. Only what it shows afterwards counts.
async function waitForResult(order: Order, port: Port, email: string, reply: Reply): Promise<End> {
	let wasRead = false;
	for (const pause of WAITS) {
		await port.wait(pause);
		if (!(await port.live())) break;
		let now: Now | null;
		try {
			now = await readNow(port.read, order);
		} catch {
			continue;
		}
		if (!now) continue;
		wasRead = true;
		const result = shownResult(order, now, email);
		if (result) return result;
	}

	// "Nothing was changed" needs both: Port said it was not ready, and it was read afterwards without a result.
	if (reply === 'not ready' && wasRead) {
		return { state: 'refused', say: 'Port was not ready for a decision yet. Nothing was changed. Try again in a minute.' };
	}
	if (reply === 'accepted') {
		return { state: 'unsure', say: 'Port took it, but does not show the result yet. Check it in Port.' };
	}
	return {
		state: 'unsure',
		say: 'Port did not confirm this. It may have gone through: check it in Port before you try again.',
	};
}

// ---- what Port shows now
// ver, run, cp and seen are the same as in an order. result and decidedBy: what came of the checkpoint that the order is about.
type Now = { ver: string; run: string; cp: string; seen: string; result: string; decidedBy: string[] };

const isWhatWasSeen = (order: Order, now: Now) =>
	now.ver === order.ver && now.run === order.run && now.cp === order.cp && now.seen === order.seen;

const isLineAction = (verb: Verb) => verb === 'pause' || verb === 'resume';

// null: Port does not show it.
const readNow = (read: Call, order: Order): Promise<Now | null> =>
	isLineAction(order.verb) ? readLineNow(read, order) : readItemNow(read, order);

async function readLineNow(read: Call, order: Order): Promise<Now | null> {
	const answer = await read('list_entities', {
		blueprintIdentifier: '_factory_line',
		identifiers: [order.id],
		limit: 1,
		include: ['$identifier', 'status'],
	});
	// any: a raw answer from Port
	const line = answer.entities?.find((entity: any) => entity.identifier === order.id);
	if (!line) return null;
	return { ver: line.properties?.status ?? 'active', run: '', cp: '', seen: '', result: '', decidedBy: [] };
}

async function readItemNow(read: Call, order: Order): Promise<Now | null> {
	const answer = await read('get_work_item', { work_item: order.id });
	const item = answer.workItem;
	if (item?.identifier !== order.id) return null;

	// any: raw answers from Port
	const runs: any[] = answer.stageRuns ?? [];
	// The last of all runs. readItem() leaves out runs whose stage has an unsafe id: if the last one is such a run, the two
	// do not match, and nothing is sent.
	const lastRun = runs[runs.length - 1];
	const orderedRun = runs.find((run) => run.identifier === order.run);
	const checkpoint = orderedRun?.checkpoints?.find((candidate: any) => candidate.identifier === order.cp);
	// What waits for a person now, if something does.
	const pending = answer.pendingInput;
	return {
		ver: itemVersion(item.state, item.stage, lastRun?.identifier),
		run: currentRunId(pending, lastRun),
		cp: pending ? String(pending.checkpoint ?? '') : '',
		seen: pending ? mark(pending) : '',
		result: checkpoint?.result ?? '',
		decidedBy: (checkpoint?.by ?? []).map(String),
	};
}

// ---- what came of it
// What Port calls the result of each decision.
const EXPECTED_RESULT: Partial<Record<Verb, string>> = {
	approve: 'approved',
	reject: 'rejected',
	answer: 'answered',
	continue: 'not_answered',
};
const DONE: Record<Verb, string> = {
	approve: 'Approved.',
	reject: 'Rejected, with your reason.',
	answer: 'Your answers were sent.',
	continue: 'It goes on without an answer.',
	retry: 'A new try has started.',
	pause: 'The line is paused.',
	resume: 'The line is running again.',
};

const done = (verb: Verb): End => ({ state: 'done', say: DONE[verb] });

// null: Port does not show a result yet.
function shownResult(order: Order, now: Now, email: string): End | null {
	switch (order.verb) {
		case 'pause':
			return now.ver === 'paused' ? done(order.verb) : null;
		case 'resume':
			return now.ver === 'active' ? done(order.verb) : null;
		case 'retry':
			// A new try is a new stage run.
			return now.run && now.run !== order.run ? done(order.verb) : null;
		case 'approve':
		case 'reject':
		case 'answer':
		case 'continue':
			return decisionResult(order, now, email);
	}
}

// Someone else can decide at the same moment. The person is only told "done" when the result is theirs.
function decisionResult(order: Order, now: Now, email: string): End | null {
	if (!now.result || now.result === 'pending') return null;
	// Port does not always say who decided. Then only the result counts.
	const isOwnDecision = !now.decidedBy.length || now.decidedBy.some((name) => name.toLowerCase() === email.toLowerCase());
	if (isOwnDecision && now.result === EXPECTED_RESULT[order.verb]) return done(order.verb);
	const who = isOwnDecision ? 'It was already decided' : 'Someone else was first';
	const result = now.result.replace(/_/g, ' ').slice(0, 40);
	return { state: 'refused', say: `${who}: ${result}. Yours did not count.` };
}

// ---- when Port says no
// Port's own words, at the very start only: further on, an error can repeat what the person wrote.
const PORT_REFUSAL =
	/^(?:Error: )?Error [\w ]{1,60}: Request failed with status code (\d{3})\s*\{"ok":\s*false,\s*"error":\s*"([a-z_]{1,60})"/;

// Only an answer from Port itself that says no means that nothing changed. Silence, a broken connection or a server error can
// hide a yes: for those this returns ''.
function refusalReason(error: unknown): string {
	const match = PORT_REFUSAL.exec(String(error));
	if (!match) return '';
	const status = Number(match[1]);
	const code = match[2]!;

	const isClearNo = status >= 400 && status < 500 && status !== 408; // 408: Port gave up waiting
	if (!isClearNo) return '';

	if (code === 'spend_limit_reached') return 'Its spend limit is reached. It can start again when the limit is raised.';
	if (status === 401) return 'You are not signed in to Port any more.';
	if (status === 403 || /responder|not_allowed|forbidden/.test(code)) return 'Port does not let you do this.';
	if (status === 404 || status === 409) return 'It changed in Port.';
	return 'Port did not accept it.';
}

// The item waits for a person, but Port can not take the decision yet. Only looked for near the start, for the same reason.
const isNotReadyError = (error: unknown) =>
	/status code 425\s*\{"ok":\s*false,\s*"error":\s*"form_not_ready"/.test(String(error).slice(0, 200));
