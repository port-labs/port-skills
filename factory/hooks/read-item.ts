// Turns Port's answer about one item into what the panel shows of it. It only reads, as read-port.ts does.
import type { Data, Detail, Item, Question } from '../types';
import { isSafeId, isSameText, longText, plainText, shortName, tidy, url } from './port-text';
import { hasAnyRole } from './read-port';
import type { Call } from './read-port';
import { hashText, nameFromEmail, teamName } from './text';

// What an approval or a rejection does next, from the stage's own checkpoints.
function outcome(d: Data, i: Item, j: any, p: any): { yes: string; no: string } {
	const line = d.lines.find((l) => l.id === i.line),
		stageName = (id: string) =>
			line?.stages.find((s) => s.id === id)?.title ??
			(id === i.stage && i.stageTitle ? i.stageTitle : id.replace(/_/g, ' ')),
		cps: any[] = j.stage?.checkpoints ?? [];
	const at = cps.findIndex((c) => c.identifier === p.checkpoint),
		me = cps[at],
		here = i.stageTitle || stageName(i.stage),
		n = line?.stages.findIndex((s) => s.id === i.stage) ?? -1,
		next = n < 0 ? undefined : line!.stages[n + 1];
	const more =
		at < 0 ? undefined : cps.slice(at + 1).find((c) => c.type === 'human_input' && c.kind !== 'question' && c.on === me?.on);
	const yes = more
		? `Opens the next approval, “${tidy(more.title ?? more.identifier, 60)}”${more.when || line?.stages[n]?.ruled?.includes(more.identifier) ? ', if it is needed' : ''}.`
		: me?.on === 'input'
			? `“${here}” starts.`
			: next
				? `Moves on to “${next.title}”${next.else ? `, or to “${stageName(next.else)}” if the entry check there says so` : ''}.`
				: n < 0
					? 'Moves on.'
					: 'The work item is finished.';
	const back = me?.rejectTo ?? me?.reject_to;
	return {
		yes,
		no: back === 'cancel' ? 'The work item is cancelled.' : `Goes back to “${stageName(back ?? i.stage)}”, with your note.`,
	};
}
// What a person is shown to decide on, as Port sent it. The same mark twice means the same text and the same form.
export const mark = (p: any) => {
	const t = JSON.stringify([p?.kind, p?.title, p?.review, p?.reviewMessage, p?.questions, p?.schema]);
	return `${hashText(t)}.${hashText([...t].reverse().join(''))}.${t.length}`;
};
// A form that asks for more than this panel knows is only answered in Port.
const extra = (p: any) =>
	Object.entries(p?.schema?.properties ?? {}).some(
		([k, q]: [string, any]) => !q?.readOnly && !/^(notes|(Question|Choice|Other) [1-6])$/.test(k),
	);
// The questions as Port's own form has them. null when one of them can't be answered here: then the person answers all of them in Port.
export function form(p: any): Question[] | null {
	const qs: any[] = Array.isArray(p?.questions) ? p.questions : [],
		has = p?.schema?.properties ?? {};
	if (p?.kind !== 'question' || !qs.length || qs.length > 6 || extra(p)) return null;
	const out = qs.map((q, i): Question | null => {
		const n = i + 1,
			ask = plainText(q?.question).trim(),
			all = has[`Choice ${n}`]?.enum;
		if (!ask || ask.length > 4000) return null;
		if (!q.options?.length) return has[`Question ${n}`] ? { n, ask, options: [] } : null;
		if (
			!Array.isArray(all) ||
			!all.includes('Other') ||
			!has[`Other ${n}`] ||
			all.length > 21 ||
			all.some((o: unknown) => typeof o !== 'string' || !o || o.length > 300 || plainText(o) !== o || o.includes('\n'))
		)
			return null;
		const looks = all.map((o: string) =>
			o
				.normalize('NFKC')
				.toLowerCase()
				.replace(/[^\p{L}\p{N}\p{S}]/gu, ''),
		);
		if (new Set([...looks, 'somethingelse']).size !== looks.length + 1) return null; // two that look the same, or like the panel's own
		return { n, ask, options: all.filter((o: string) => o !== 'Other') };
	});
	return out.every(Boolean) ? (out as Question[]) : null;
}
const asked = (q: unknown): string =>
	Array.isArray(q)
		? q
				.map((x, n) =>
					typeof x === 'string'
						? `${n + 1}. ${x}`
						: `${n + 1}. ${x?.question ?? ''}${x?.options?.length ? `\n   Choices: ${x.options.join(' | ')}` : ''}${x?.recommended ? `\n   Recommended: ${x.recommended}` : ''}`,
				)
				.join('\n')
		: String(q ?? '');
const label = (key: string) => {
	const t = tidy(key, 40).replace(/[_-]+/g, ' ').trim();
	return t ? t[0]!.toUpperCase() + t.slice(1) : 'Result';
};
const PULL = /\/(?:pull|pulls|pull-requests|pullrequest|merge_requests)\/\d+/;

export async function readItem(call: Call, d: Data, i: Item): Promise<Detail> {
	const [j, perm] = await Promise.all([
		call('get_work_item', { work_item: i.id }),
		call('simulate_blueprint_permissions', {
			userIdentifier: d.me,
			operation: 'update',
			blueprintIdentifier: '_factory_work_item',
			entityIdentifier: i.id,
		}).catch(() => null),
	]);
	const w = j.workItem ?? {},
		shown: any[] = (j.artifacts ?? []).filter(
			(a: any) => a.exposure !== 'internal' && a.value !== null && a.value !== undefined && a.value !== '',
		),
		links = shown.filter((a) => url(a.value)),
		all: any[] = (j.stageRuns ?? []).filter((q: any) => !q.stage || isSafeId(q.stage)),
		last = all[all.length - 1],
		p = j.pendingInput,
		r = p?.responders ?? {};
	const pull = links.find((a) => PULL.test(a.value)) ?? links.find((a) => /pr_url|pull_request|merge_request/i.test(a.key)),
		other = links.find((a) => a !== pull && url(a.value) !== url(pull?.value)),
		review = longText(p?.review, 20000);
	// Port cuts a long form at its end without saying so. What it should hold, and does not, counts as not shown.
	const lost =
		extra(p) ||
		(p?.reviewArtifacts ?? []).some((r: any) => {
			const a = (j.artifacts ?? []).find((a: any) => a.key === r?.key);
			return !a || (typeof a.value === 'string' && !String(p.review ?? '').includes(a.value.trim()));
		});
	const agent = (q: any) => !!q.executor && !/^(none|human)$/.test(q.executor),
		by =
			(r.users ?? []).some((u: string) => isSameText(u, d.me)) ||
			(r.teams ?? []).some((t: string) => d.teams.includes(t)) ||
			hasAnyRole(d.roles, r.roles ?? []);
	const told = [...all]
		.reverse()
		.find(
			(q) =>
				q.stage === i.stage &&
				q.outcome === 'rejected' &&
				(q.checkpoints ?? []).some((c: any) => c.type === 'human_input' && c.result === 'rejected'),
		);
	const work: Detail['work'] = {};
	for (const q of all) {
		const o = (work[q.stage] ??= [0, 0, 0]);
		o[0]++;
		o[1] += q.costUsd ?? 0;
		o[2] += q.workSeconds ?? 0;
	}
	// A review already holds what the stage hands over: do not show it twice.
	const texts =
		p && review.text.length > 600
			? []
			: shown
					.filter((a) => !url(a.value) && !(typeof a.value === 'string' && String(p?.review ?? '').includes(a.value.trim())))
					.slice(-4)
					.map((a) => ({
						name: label(a.key),
						text:
							typeof a.value === 'object'
								? '```json\n' + longText(JSON.stringify(a.value, null, 2), 4000).text + '\n```'
								: longText(a.value, 12000).text,
					}));
	return {
		run: String((p ? p.stageRun : last?.identifier) ?? ''),
		id: i.id,
		at: i.updated,
		ver: `${w.state}/${w.stage ?? ''}/${last?.identifier ?? ''}`,
		error: '',
		exec: j.stage?.executor ?? '',
		work,
		made: w.createdAt ?? '',
		owner: shortName(w.assignee),
		team: (w.team ?? []).map(shortName),
		helped: Math.max(
			w.humanInterventions ?? 0,
			all.reduce((n, q) => n + (q.humanInterventions ?? 0), 0),
		),
		source: url(w.source?.url),
		ask: p
			? {
					cp: String(p.checkpoint ?? ''),
					form: form(p),
					seen: mark(p),
					title: tidy(p.title, 160),
					review: review.text,
					short: review.leftOut,
					whole: !review.leftOut && !lost && !!review.text.trim(),
					kind: p.kind ?? 'approval',
					questions: longText(asked(p.questions ?? (p.kind === 'question' ? last?.questions : '')), 6000).text,
					responders: [
						...(r.users ?? []).map((u: string) => (isSameText(u, d.me) ? 'you' : nameFromEmail(shortName(u)))),
						...(r.teams ?? []).map((t: string) => teamName(shortName(t))),
						...(r.roles ?? []).map((x: string) => `the ${shortName(x)} role`),
					],
					...outcome(d, i, j, p),
				}
			: null,
		pr: url(pull?.value),
		link: other ? { name: label(other.key).replace(/ ?url$/i, '') || 'Link', url: url(other.value) } : null,
		texts,
		request: longText(w.description, 4000).text,
		failed: longText(w.outcomeReason, 4000).text,
		runs: all.slice(-12).map((q) => ({
			stage: q.stage,
			n: q.try ?? 1,
			outcome: tidy(q.outcome, 40),
			why:
				q === told
					? !q.outcomeReason || /^["“].*["”] was rejected\.?$/.test(q.outcomeReason)
						? 'It was rejected without a note.'
						: longText(q.outcomeReason, 4000).text
					: '',
			note:
				q.outcome && q.outcome !== 'success' && q !== told
					? tidy(String(q.outcomeReason ?? '').replace(/\s+/g, ' '), 160)
					: '',
			secs: q.workSeconds ?? 0,
			cost: q.costUsd ?? 0,
			who: q.executor ?? '',
			by: shortName(q.workedBy),
		})),
		ran: all.length,
		agentSecs: all.filter(agent).reduce((n, q) => n + (q.workSeconds ?? 0), 0),
		passed: [...new Set(all.filter((q) => q.outcome === 'success').map((q) => String(q.stage)))],
		tryMax: j.stage?.maxTries ?? 0,
		spent: !!j.spendLimit && (j.spendLimit.remainingUsd ?? 1) <= 0,
		canAnswer: !p ? null : by ? true : r.roles?.length && !d.roles ? null : false,
		canUpdate: perm ? !!perm.hasAccess : null,
	};
}
export const unread = (i: Item, error: string): Detail => ({
	run: '',
	id: i.id,
	at: i.updated,
	ver: i.ver,
	error: tidy(error, 200) || 'No answer',
	exec: '',
	work: {},
	made: '',
	owner: '',
	team: [],
	helped: 0,
	source: '',
	ask: null,
	pr: '',
	link: null,
	texts: [],
	request: '',
	failed: '',
	runs: [],
	ran: 0,
	agentSecs: 0,
	passed: [],
	tryMax: 0,
	spent: false,
	canAnswer: null,
	canUpdate: null,
});

// Details that do not fit lose what was handed over first, then the end of the question. The text says so.
export function squeeze(x: Detail, room: number): Detail {
	const size = (y: Detail) => JSON.stringify(y).length;
	if (size(x) <= room) return x;
	let y: Detail = {
		...x,
		texts: x.texts.length
			? [{ name: 'Results', text: 'They are too long to show here. Open the item in Port to read them.' }]
			: [],
		runs: x.runs.slice(-4),
	};
	for (let n = 12000; size(y) > room && n > 100 && y.ask; n = Math.floor(n / 2)) {
		const t = longText(x.ask!.review, n);
		y = { ...y, ask: { ...y.ask, review: t.text, short: x.ask!.short + t.leftOut, whole: x.ask!.whole && !t.leftOut } };
	}
	return y;
}
