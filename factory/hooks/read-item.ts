// Turns Port's answer about one item into what the panel shows of it. It only reads, as read-port.ts does.
import type { Ask, Data, Detail, Item, Line, Question, Run } from '../types';
import { isSafeId, isSameText, longText, plainText, readableLabel, shortName, tidy, url } from './port-text';
import { hasAnyRole } from './read-port';
import type { Call } from './read-port';
import { hashText, nameFromEmail, teamName } from './text';
import { currentRunId, isAgentRun, itemVersion } from './work';

// ---- what is read of Port's answer
type Checkpoint = {
	identifier: string;
	type: string;
	kind?: string;
	title?: string;
	on?: string;
	when?: unknown;
	rejectTo?: string;
	reject_to?: string;
};
type Artifact = { key: string; value: any; exposure?: string };
type StageRun = {
	identifier: string;
	stage?: string;
	try?: number;
	executor?: string;
	workedBy?: string;
	outcome?: string;
	outcomeReason?: string;
	costUsd?: number;
	workSeconds?: number;
	humanInterventions?: number;
	checkpoints?: { type: string; result?: string }[];
	questions?: unknown;
};
// What waits for a person: an approval or questions. schema: the form that Port shows for it.
type PendingInput = {
	stageRun?: string;
	checkpoint?: string;
	kind?: string;
	title?: string;
	review?: unknown;
	reviewArtifacts?: { key: string }[];
	questions?: any;
	schema?: { properties?: Record<string, any> };
	responders?: { users?: string[]; teams?: string[]; roles?: string[] };
};

// At most this many characters of what a person has to decide on.
const REVIEW_LENGTH = 20000;

// ---- one item
export async function readItem(call: Call, data: Data, item: Item): Promise<Detail> {
	const [answer, permission] = await Promise.all([
		call('get_work_item', { work_item: item.id }),
		call('simulate_blueprint_permissions', {
			userIdentifier: data.me,
			operation: 'update',
			blueprintIdentifier: '_factory_work_item',
			entityIdentifier: item.id,
		}).catch(() => null),
	]);
	const workItem = answer.workItem ?? {};
	const pending: PendingInput | undefined = answer.pendingInput;
	const artifacts: Artifact[] = answer.artifacts ?? [];
	const shownArtifacts = artifacts.filter(isShown);
	const runs: StageRun[] = (answer.stageRuns ?? []).filter((run: StageRun) => !run.stage || isSafeId(run.stage));
	const lastRun = runs[runs.length - 1];
	const rejectedRun = lastRejectedRun(runs, item.stage);
	const helpedInRuns = sumOver(runs, (run) => run.humanInterventions);
	// isAgentRun takes the panel's own Run, where the executor is called who.
	const agentRuns = runs.filter((run) => isAgentRun({ who: run.executor ?? '' }));
	return {
		run: currentRunId(pending, lastRun),
		id: item.id,
		at: item.updated,
		ver: itemVersion(workItem.state, workItem.stage, lastRun?.identifier),
		error: '',
		exec: answer.stage?.executor ?? '',
		work: workPerStage(runs),
		made: workItem.createdAt ?? '',
		owner: shortName(workItem.assignee),
		team: (workItem.team ?? []).map(shortName),
		helped: Math.max(workItem.humanInterventions ?? 0, helpedInRuns),
		source: url(workItem.source?.url),
		ask: pending
			? {
					...readAsk(data, pending, artifacts, lastRun),
					...whatFollows(data, item, answer.stage?.checkpoints ?? [], pending),
				}
			: null,
		...pickLinks(shownArtifacts),
		texts: handedOverTexts(shownArtifacts, pending),
		request: longText(workItem.description, 4000).text,
		failed: longText(workItem.outcomeReason, 4000).text,
		runs: runs.slice(-12).map((run) => toRun(run, run === rejectedRun)),
		ran: runs.length,
		agentSecs: sumOver(agentRuns, (run) => run.workSeconds),
		passed: [...new Set(runs.filter((run) => run.outcome === 'success').map((run) => run.stage ?? ''))],
		tryMax: answer.stage?.maxTries ?? 0,
		spent: !!answer.spendLimit && (answer.spendLimit.remainingUsd ?? 1) <= 0,
		canAnswer: pending ? canAnswer(data, pending) : null,
		canUpdate: permission ? !!permission.hasAccess : null,
	};
}

// null: they may be able to, but Port did not say which roles they have.
function canAnswer(data: Data, pending: PendingInput): boolean | null {
	const { users, teams, roles } = respondersOf(pending);
	if (users.some((user) => isSameText(user, data.me))) return true;
	if (teams.some((team) => data.teams.includes(team))) return true;
	if (hasAnyRole(data.roles, roles)) return true;
	return roles.length && !data.roles ? null : false;
}

const respondersOf = ({ responders }: PendingInput) => ({
	users: responders?.users ?? [],
	teams: responders?.teams ?? [],
	roles: responders?.roles ?? [],
});

// ---- its runs
const sumOver = (runs: StageRun[], amountOf: (run: StageRun) => number | undefined) =>
	runs.reduce((sum, run) => sum + (amountOf(run) ?? 0), 0);

function workPerStage(runs: StageRun[]): Detail['work'] {
	const work: Detail['work'] = {};
	for (const run of runs) {
		const stage = run.stage ?? '';
		const [tries, cost, seconds] = work[stage] ?? [0, 0, 0];
		work[stage] = [tries + 1, cost + (run.costUsd ?? 0), seconds + (run.workSeconds ?? 0)];
	}
	return work;
}

// The last time a person rejected what this stage made. The next try works from their words, so they are shown whole.
const lastRejectedRun = (runs: StageRun[], stage: string) =>
	[...runs]
		.reverse()
		.find(
			(run) =>
				run.stage === stage &&
				run.outcome === 'rejected' &&
				(run.checkpoints ?? []).some((checkpoint) => checkpoint.type === 'human_input' && checkpoint.result === 'rejected'),
		);

function toRun(run: StageRun, isLastRejected: boolean): Run {
	const didNotPass = !!run.outcome && run.outcome !== 'success';
	return {
		stage: run.stage ?? '',
		n: run.try ?? 1,
		outcome: tidy(run.outcome, 40),
		why: isLastRejected ? rejectionWords(run.outcomeReason) : '',
		note: didNotPass && !isLastRejected ? tidy(String(run.outcomeReason ?? '').replace(/\s+/g, ' '), 160) : '',
		secs: run.workSeconds ?? 0,
		cost: run.costUsd ?? 0,
		who: run.executor ?? '',
		by: shortName(run.workedBy),
	};
}

function rejectionWords(reason: string | undefined): string {
	// What Port writes itself when the person gave no reason.
	const isPortsOwnText = !reason || /^["“].*["”] was rejected\.?$/.test(reason);
	return isPortsOwnText ? 'It was rejected without a note.' : longText(reason, 4000).text;
}

// ---- what it hands over
const isShown = ({ exposure, value }: Artifact) =>
	exposure !== 'internal' && value !== null && value !== undefined && value !== '';

const PULL_REQUEST_URL = /\/(?:pull|pulls|pull-requests|pullrequest|merge_requests)\/\d+/;
const PULL_REQUEST_KEY = /pr_url|pull_request|merge_request/i;

// The pull request, and the first link that goes somewhere else.
function pickLinks(artifacts: Artifact[]): Pick<Detail, 'pr' | 'link'> {
	const links = artifacts.filter((artifact) => url(artifact.value));
	const pullRequest =
		links.find((artifact) => PULL_REQUEST_URL.test(artifact.value)) ??
		links.find((artifact) => PULL_REQUEST_KEY.test(artifact.key));
	const pr = url(pullRequest?.value);
	const other = links.find((artifact) => url(artifact.value) !== pr);
	return {
		pr,
		link: other ? { name: readableLabel(other.key).replace(/ ?url$/i, '') || 'Link', url: url(other.value) } : null,
	};
}

function handedOverTexts(artifacts: Artifact[], pending: PendingInput | undefined): Detail['texts'] {
	// A review already holds what the stage hands over: do not show it twice.
	if (pending && longText(pending.review, REVIEW_LENGTH).text.length > 600) return [];
	return artifacts
		.filter(({ value }) => !url(value) && !(typeof value === 'string' && isInReview(pending, value)))
		.slice(-4)
		.map(({ key, value }) => ({ name: readableLabel(key), text: artifactText(value) }));
}

const isInReview = (pending: PendingInput | undefined, text: string) => String(pending?.review ?? '').includes(text.trim());

function artifactText(value: unknown): string {
	if (typeof value !== 'object') return longText(value, 12000).text;
	return '```json\n' + longText(JSON.stringify(value, null, 2), 4000).text + '\n```';
}

// ---- what waits for an answer
function readAsk(
	data: Data,
	pending: PendingInput,
	artifacts: Artifact[],
	lastRun: StageRun | undefined,
): Omit<Ask, 'yes' | 'no'> {
	const review = longText(pending.review, REVIEW_LENGTH);
	const questions = pending.questions ?? (pending.kind === 'question' ? lastRun?.questions : '');
	const { users, teams, roles } = respondersOf(pending);
	return {
		cp: String(pending.checkpoint ?? ''),
		form: form(pending),
		seen: mark(pending),
		title: tidy(pending.title, 160),
		review: review.text,
		short: review.leftOut,
		whole: !review.leftOut && !isPartMissing(pending, artifacts) && !!review.text.trim(),
		kind: pending.kind ?? 'approval',
		questions: longText(questionsAsText(questions), 6000).text,
		responders: [
			...users.map((user) => (isSameText(user, data.me) ? 'you' : nameFromEmail(shortName(user)))),
			...teams.map((team) => teamName(shortName(team))),
			...roles.map((role) => `the ${shortName(role)} role`),
		],
	};
}

// Port cuts a long form at its end without saying so. What it should hold, and does not, counts as not shown.
function isPartMissing(pending: PendingInput, artifacts: Artifact[]): boolean {
	if (asksForMore(pending)) return true;
	return (pending.reviewArtifacts ?? []).some((expected) => {
		const artifact = artifacts.find((candidate) => candidate.key === expected?.key);
		if (!artifact) return true;
		return typeof artifact.value === 'string' && !isInReview(pending, artifact.value);
	});
}

function questionsAsText(questions: unknown): string {
	if (!Array.isArray(questions)) return String(questions ?? '');
	return questions
		.map((question, index) => {
			const number = index + 1;
			if (typeof question === 'string') return `${number}. ${question}`;
			const choices = question?.options?.length ? `\n   Choices: ${question.options.join(' | ')}` : '';
			const recommended = question?.recommended ? `\n   Recommended: ${question.recommended}` : '';
			return `${number}. ${question?.question ?? ''}${choices}${recommended}`;
		})
		.join('\n');
}

// What a person is shown to decide on, as Port sent it. The same mark twice means the same text and the same form.
export function mark(pending: any): string {
	const { kind, title, review, reviewMessage, questions, schema } = pending ?? {};
	const text = JSON.stringify([kind, title, review, reviewMessage, questions, schema]);
	const backwards = [...text].reverse().join('');
	return `${hashText(text)}.${hashText(backwards)}.${text.length}`;
}

// ---- the questions, to answer them here
// A form that asks for more than this panel knows is only answered in Port.
const KNOWN_FIELD = /^(notes|(Question|Choice|Other) [1-6])$/;
const asksForMore = (pending: PendingInput | undefined) =>
	Object.entries(pending?.schema?.properties ?? {}).some(([name, field]) => !field?.readOnly && !KNOWN_FIELD.test(name));

// The questions as Port's own form has them. null when one of them can't be answered here: then the person answers all of
// them in Port.
export function form(pending: any): Question[] | null {
	const rawQuestions: any[] = Array.isArray(pending?.questions) ? pending.questions : [];
	if (pending?.kind !== 'question' || !rawQuestions.length || rawQuestions.length > 6 || asksForMore(pending)) return null;
	const fields = pending.schema?.properties ?? {};
	const questions: Question[] = [];
	for (const [index, rawQuestion] of rawQuestions.entries()) {
		const question = toQuestion(rawQuestion, index + 1, fields);
		if (!question) return null;
		questions.push(question);
	}
	return questions;
}

// fields: those of Port's form. "Question 1" is for free text, "Choice 1" for one of the options, "Other 1" for own words
// instead.
function toQuestion(rawQuestion: any, number: number, fields: Record<string, any>): Question | null {
	const ask = plainText(rawQuestion?.question).trim();
	if (!ask || ask.length > 4000) return null;
	if (!rawQuestion.options?.length) return fields[`Question ${number}`] ? { n: number, ask, options: [] } : null;

	const choices = fields[`Choice ${number}`]?.enum;
	if (!Array.isArray(choices) || !choices.includes('Other') || !fields[`Other ${number}`]) return null;
	if (choices.length > 21 || !choices.every(isPlainChoice) || hasLookalikes(choices)) return null;
	return { n: number, ask, options: choices.filter((choice) => choice !== 'Other') };
}

// The panel can show it exactly as it is sent, on one line.
const isPlainChoice = (choice: unknown) =>
	typeof choice === 'string' && !!choice && choice.length <= 300 && plainText(choice) === choice && !choice.includes('\n');

// Two that look the same, or one that looks like the panel's own "Something else".
function hasLookalikes(choices: string[]): boolean {
	const looks = choices.map((choice) =>
		choice
			.normalize('NFKC')
			.toLowerCase()
			.replace(/[^\p{L}\p{N}\p{S}]/gu, ''),
	);
	return new Set([...looks, 'somethingelse']).size !== looks.length + 1;
}

// ---- what follows an answer
// What an approval or a rejection does next, from the stage's own checkpoints.
function whatFollows(data: Data, item: Item, checkpoints: Checkpoint[], pending: PendingInput): Pick<Ask, 'yes' | 'no'> {
	const line = data.lines.find((candidate) => candidate.id === item.line);
	const checkpointIndex = checkpoints.findIndex((checkpoint) => checkpoint.identifier === pending.checkpoint);
	const current = checkpoints[checkpointIndex];
	const later = current ? checkpoints.slice(checkpointIndex + 1) : [];
	const backTo = current?.rejectTo ?? current?.reject_to;
	return {
		yes: afterApproval(item, line, current, later),
		no:
			backTo === 'cancel'
				? 'The work item is cancelled.'
				: `Goes back to “${stageTitle(item, line, backTo ?? item.stage)}”, with your note.`,
	};
}

// later: the checkpoints of the same stage that come after the current one.
function afterApproval(item: Item, line: Line | undefined, current: Checkpoint | undefined, later: Checkpoint[]): string {
	const stageIndex = line?.stages.findIndex((stage) => stage.id === item.stage) ?? -1;
	const stage = line?.stages[stageIndex];

	const nextApproval = later.find(
		(checkpoint) => checkpoint.type === 'human_input' && checkpoint.kind !== 'question' && checkpoint.on === current?.on,
	);
	if (nextApproval) {
		const hasRule = nextApproval.when || stage?.ruled?.includes(nextApproval.identifier);
		const title = tidy(nextApproval.title ?? nextApproval.identifier, 60);
		return `Opens the next approval, “${title}”${hasRule ? ', if it is needed' : ''}.`;
	}
	if (current?.on === 'input') return `“${item.stageTitle || stageTitle(item, line, item.stage)}” starts.`;
	if (!stage) return 'Moves on.';

	const next = line?.stages[stageIndex + 1];
	if (!next) return 'The work item is finished.';
	const otherwise = next.else ? `, or to “${stageTitle(item, line, next.else)}” if the entry check there says so` : '';
	return `Moves on to “${next.title}”${otherwise}.`;
}

function stageTitle(item: Item, line: Line | undefined, id: string): string {
	const stage = line?.stages.find((candidate) => candidate.id === id);
	if (stage) return stage.title;
	return id === item.stage && item.stageTitle ? item.stageTitle : id.replace(/_/g, ' ');
}

// ---- when it cannot be read, or does not fit
export const unread = (item: Item, error: string): Detail => ({
	run: '',
	id: item.id,
	at: item.updated,
	ver: item.ver,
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
export function squeeze(detail: Detail, room: number): Detail {
	const isTooLong = (candidate: Detail) => JSON.stringify(candidate).length > room;
	if (!isTooLong(detail)) return detail;

	const tooLongNotice = 'They are too long to show here. Open the item in Port to read them.';
	const squeezed: Detail = {
		...detail,
		texts: detail.texts.length ? [{ name: 'Results', text: tooLongNotice }] : [],
		runs: detail.runs.slice(-4),
	};
	const { ask } = detail;
	if (!ask) return squeezed;
	for (let maxLength = 12000; isTooLong(squeezed) && maxLength > 100; maxLength = Math.floor(maxLength / 2)) {
		const { text, leftOut } = longText(ask.review, maxLength);
		squeezed.ask = { ...ask, review: text, short: ask.short + leftOut, whole: ask.whole && !leftOut };
	}
	return squeezed;
}
