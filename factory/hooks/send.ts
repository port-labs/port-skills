// The one file that changes something in Port. An action goes out once, for exactly what the person saw, and is never repeated:
// read it again, compare, send, then read until Port shows what came of it. Nothing here knows about Claude Code.
import type { Job, Order, Verb } from '../types';
import { DECIDES } from './actions';
import { mark } from './read-item';
import type { Call } from './read-port';

// Every tool that may change Port, with the only inputs it may get. A line is only ever paused or resumed: this tool can also create one.
export const WRITES: Record<string, readonly string[]> = {
	decide_work_item: ['work_item', 'checkpoint', 'stage_run', 'decision', 'notes', 'fields'],
	retry_work_item: ['work_item', 'guidance'],
	upsert_factory_line: ['identifier', 'status', 'status_reason'],
};
export const onlyWrites =
	(call: Call, decides = DECIDES): Call =>
	async (tool, args) => {
		if (
			!Object.hasOwn(WRITES, tool) ||
			Object.keys(args).some((k) => !WRITES[tool]!.includes(k)) ||
			(tool === 'decide_work_item' && !decides) ||
			(tool === 'upsert_factory_line' && args.status !== 'paused' && args.status !== 'active')
		)
			throw new Error(`${tool} is not an action of this panel`);
		return call(tool, args);
	};

export const request = (o: Order): [string, Record<string, unknown>] => {
	const words = o.words.trim();
	if (o.verb === 'pause')
		return ['upsert_factory_line', { identifier: o.id, status: 'paused', ...(words ? { status_reason: words } : {}) }];
	if (o.verb === 'resume') return ['upsert_factory_line', { identifier: o.id, status: 'active' }];
	if (o.verb === 'retry') return ['retry_work_item', { work_item: o.id, ...(words ? { guidance: words } : {}) }];
	return [
		'decide_work_item',
		{
			work_item: o.id,
			checkpoint: o.cp,
			stage_run: o.run,
			decision: o.verb,
			...(o.verb === 'reject' ? { notes: words } : {}),
			...(o.verb === 'answer' ? { fields: o.fields } : {}),
		},
	];
};
// Port takes a rejection without a reason, and an empty answer as "go on without me". Neither is what a person means.
export const complete = (o: Order) =>
	o.verb === 'reject'
		? !!o.words.trim()
		: o.verb === 'answer'
			? Object.keys(o.fields).length > 0 && Object.values(o.fields).every((t) => t.trim())
			: true;

type Now = { ver: string; run: string; cp: string; seen: string; result: string; by: string[] };
const isLine = (v: Verb) => v === 'pause' || v === 'resume';
async function look(read: Call, o: Order): Promise<Now | null> {
	if (isLine(o.verb)) {
		const r = await read('list_entities', {
				blueprintIdentifier: '_factory_line',
				identifiers: [o.id],
				limit: 1,
				include: ['$identifier', 'status'],
			}),
			l = r.entities?.find((x: any) => x.identifier === o.id);
		return l ? { ver: l.properties?.status ?? 'active', run: '', cp: '', seen: '', result: '', by: [] } : null;
	}
	const j = await read('get_work_item', { work_item: o.id }),
		w = j.workItem,
		runs: any[] = j.stageRuns ?? [],
		last = runs[runs.length - 1],
		p = j.pendingInput;
	if (w?.identifier !== o.id) return null;
	const c = runs.find((r) => r.identifier === o.run)?.checkpoints?.find((c: any) => c.identifier === o.cp);
	return {
		ver: `${w.state}/${w.stage ?? ''}/${last?.identifier ?? ''}`,
		run: String((p ? p.stageRun : last?.identifier) ?? ''),
		cp: p ? String(p.checkpoint ?? '') : '',
		seen: p ? mark(p) : '',
		result: c?.result ?? '',
		by: (c?.by ?? []).map(String),
	};
}
const same = (o: Order, n: Now) => n.ver === o.ver && n.run === o.run && n.cp === o.cp && n.seen === o.seen;

const WANT: Partial<Record<Verb, string>> = {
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
type End = { state: Job['state']; say: string };
const no = (say: string): End => ({ state: 'refused', say: `${say} Nothing was sent.` });
// Only an answer from Port itself that says no means that nothing changed. Silence, a broken connection or a server error can hide a yes.
function refusal(err: unknown): string {
	// Only Port's own words at the very start count: further on, an error can repeat what the person wrote.
	const m =
			/^(?:Error: )?Error [\w ]{1,60}: Request failed with status code (\d{3})\s*\{"ok":\s*false,\s*"error":\s*"([a-z_]{1,60})"/.exec(
				String(err),
			),
		code = Number(m?.[1] ?? 0),
		why = m?.[2] ?? '';
	if (code < 400 || code >= 500 || code === 408 || !why) return '';
	if (why === 'spend_limit_reached') return 'Its spend limit is reached. It can start again when the limit is raised.';
	if (code === 401) return 'You are not signed in to Port any more.';
	if (code === 403 || /responder|not_allowed|forbidden/.test(why)) return 'Port does not let you do this.';
	if (code === 404 || code === 409) return 'It changed in Port.';
	return 'Port did not accept it.';
}
const WAITS = [700, 1000, 1500, 2000, 3000, 4000, 5000];
export async function send(
	o: Order,
	t: { read: Call; write: Call; wait: (ms: number) => Promise<unknown>; live: () => Promise<boolean> },
): Promise<End> {
	if (!complete(o)) return no(o.verb === 'reject' ? 'A rejection needs a reason.' : 'Every question needs an answer.');
	const [server, org, me] = o.key.split('|');
	if (!server || !org || !me) return no('It is not clear who is signed in.');
	try {
		const [who, now] = await Promise.all([t.read('describe_user_details', {}), look(t.read, o)]);
		if (who.connectedUser?.email !== me || who.organization?.id !== org) return no('Someone else is signed in to Port now.');
		if (!now || !same(o, now)) return no('It changed in Port since you read it.');
	} catch {
		return no('Port did not answer.');
	}
	if (!(await t.live())) return no('The connection to Port changed.');
	const [tool, args] = request(o);
	let taken = false,
		early = false,
		seen = false;
	try {
		const r = await t.write(tool, args);
		taken = r?.ok === true;
		if (r?.created === true)
			return {
				state: 'unsure',
				say: 'Port made something new instead of changing the line. Open Port and check your lines.',
			};
	} catch (err) {
		const why = refusal(err);
		early = /status code 425\s*\{"ok":\s*false,\s*"error":\s*"form_not_ready"/.test(String(err).slice(0, 200));
		if (why && !early) return { state: 'refused', say: `${why} Nothing was changed.` };
	}
	// Port says ok before the change shows. Only what it shows afterwards counts.
	for (const ms of WAITS) {
		await t.wait(ms);
		if (!(await t.live())) break;
		let n: Now | null;
		try {
			n = await look(t.read, o);
		} catch {
			continue;
		}
		if (!n) continue;
		seen = true;
		const want = WANT[o.verb];
		if (want && n.result && n.result !== 'pending') {
			const mine = !n.by.length || n.by.some((b) => b.toLowerCase() === me.toLowerCase());
			return n.result === want && mine
				? { state: 'done', say: DONE[o.verb] }
				: {
						state: 'refused',
						say: `${mine ? 'It was already decided' : 'Someone else was first'}: ${n.result.replace(/_/g, ' ').slice(0, 40)}. Yours did not count.`,
					};
		}
		if (o.verb === 'retry' && n.run && n.run !== o.run) return { state: 'done', say: DONE.retry };
		if (isLine(o.verb) && n.ver === (o.verb === 'pause' ? 'paused' : 'active')) return { state: 'done', say: DONE[o.verb] };
	}
	if (early && seen)
		return { state: 'refused', say: 'Port was not ready for a decision yet. Nothing was changed. Try again in a minute.' };
	return {
		state: 'unsure',
		say: taken
			? 'Port took it, but does not show the result yet. Check it in Port.'
			: 'Port did not confirm this. It may have gone through: check it in Port before you try again.',
	};
}
