// What both drawings say about an item: what is going on, in one sentence, and the facts about it. As rows of the terminal;
// the app takes the words out of them.
import type { Data, Detail, Item, Nav, View } from '../types';
import { ACTIONS_OFF, offers, sentActionFor } from './actions';
import type { Row } from './rows';
import type { place } from './step';
import {
	countLabel,
	formatAge,
	formatDollars,
	linkName,
	nameFromEmail,
	padToWidth,
	shorten,
	teamName,
	wrapText,
} from './text';
import type { Palette } from './theme';
import { isAgentRun, waitingOnNames, waitingOnText, whyQueued } from './work';

// Everything a screen needs to draw itself.
export type DrawContext = {
	palette: Palette;
	data: Data;
	details: Record<string, Detail>;
	nav: Nav;
	// What the person looks at now: the list, the selected item or line.
	place: ReturnType<typeof place>;
	width: number;
	height: number;
	// The list stands beside the item, not above it.
	isWide: boolean;
	// How many rows can be scrolled. The screen that scrolls sets it while it is drawn.
	mostRows: number;
	now: number;
	view?: View;
};

// Port's own total can miss a run that was taken over, so an open item adds up its runs.
export function itemCost(item: Item, detail: Detail | undefined): number {
	if (!detail?.ran) return item.cost;
	return Object.values(detail.work).reduce((sum, [, cost]) => sum + cost, 0);
}

// ---- the facts
// key: what a click on the value presses, to open the link: v opens the pull request, u the page the item came from.
type Fact = { label: string; value: string; key?: string };
const FACT_LABEL_WIDTH = 14;

export function itemFacts(context: DrawContext, item: Item, detail: Detail | undefined, width: number): Row[] {
	const { palette } = context;
	return factsAbout(context, item, detail).flatMap(({ label, value, key }) =>
		wrapText(value, width - FACT_LABEL_WIDTH).map((line, index): Row => [
			{ text: padToWidth(index ? '' : label, FACT_LABEL_WIDTH), colour: palette.muted },
			{ text: line, colour: palette.softText, key, underline: !!key },
		]),
	);
}

function factsAbout({ data, now }: DrawContext, item: Item, detail: Detail | undefined): Fact[] {
	const isMine = item.owner.toLowerCase() === data.me.toLowerCase();
	const owner = isMine ? 'you' : nameFromEmail(item.owner);
	const cost = itemCost(item, detail);

	const facts: Fact[] = [{ label: 'Assigned to', value: item.owner ? owner : 'nobody' }];
	if (detail?.team.length) facts.push({ label: 'Team', value: detail.team.map(teamName).join(', ') });
	if (detail?.made) facts.push({ label: 'Created', value: `${formatAge(detail.made, now)} ago` });
	facts.push({ label: 'Cost so far', value: cost ? formatDollars(cost) : 'nothing yet' });
	if (!detail || detail.error) return facts;
	if (detail.helped) facts.push({ label: 'Human help', value: countLabel(detail.helped, 'time') });
	if (detail.pr) facts.push({ label: 'Pull request', value: linkName(detail.pr), key: 'v' });
	if (detail.source) {
		facts.push({ label: 'Came from', value: linkName(detail.source, 'item').replace(/^item on /, ''), key: 'u' });
	}
	return facts;
}

// ---- the situation
// headline: what is going on, in one sentence. lines: what each choice in Port does, or what happens next.
export type Situation = { headline: string; lines: Row[] };

export function itemSituation(context: DrawContext, item: Item, detail: Detail | undefined): Situation {
	const sent = detail && sentActionFor(context.view ?? ACTIONS_OFF, item.id, detail);
	if (sent && sent.state !== 'refused')
		return {
			headline: sent.state === 'sending' ? 'Sending to Port…' : sent.say,
			lines: sent.state === 'done' ? [mutedRow(context, 'Waiting for Port to show it.')] : [],
		};
	if (detail && !detail.error && detail.ver !== item.ver)
		return {
			headline: 'This item just changed in Port',
			lines: [mutedRow(context, 'Refresh to read it as it is now.')],
		};

	const loaded = detail?.error ? undefined : detail;
	if (item.state === 'ask') return askSituation(context, item, loaded);
	if (item.state === 'failed') return failedSituation(context, item, loaded);
	if (item.state === 'running') return runningSituation(context, item, loaded);
	if (item.state === 'waiting') return waitingSituation(context, item, detail);
	return queuedSituation(context, item, detail);
}

const mutedRow = ({ palette }: DrawContext, text: string): Row => [{ text, colour: palette.muted }];

// The width of the name of a choice, in cells. The terminal recognises the row of a choice by it: see situationLines() in
// screen-item.ts.
export const CHOICE_LABEL_WIDTH = 11;

// "Approve    “Build” starts."
function choiceRow({ palette, width }: DrawContext, choice: string, result: string): Row {
	const label = width < 60 ? `${choice}: ` : padToWidth(choice, CHOICE_LABEL_WIDTH);
	return [
		{ text: label, colour: palette.text, bold: true },
		{ text: result, colour: palette.softText },
	];
}

function askSituation(context: DrawContext, item: Item, detail: Detail | undefined): Situation {
	if (!detail) return { headline: 'An answer is needed', lines: [] };
	const { ask } = detail;
	const responders = ask?.responders.length ? ask.responders : waitingOnNames(item, context.data.me);
	const names = responders.join(', ');
	const canAnswer = detail.canAnswer !== false;
	const whoCanAnswer = canAnswer
		? `Can answer: ${names || 'see Port'}`
		: `Only ${names || 'the people named in Port'} can answer.`;

	const isQuestion = ask?.kind === 'question';
	const choices: Row[] = [];
	if (canAnswer && isQuestion)
		choices.push(
			choiceRow(context, 'Answer', `“${item.stageTitle}” starts again with your answers.`),
			choiceRow(context, 'Skip', 'The agent continues with its own assumptions.'),
		);
	else if (canAnswer && ask) choices.push(choiceRow(context, 'Approve', ask.yes), choiceRow(context, 'Reject', ask.no));

	const title = ask?.title ?? '';
	return {
		headline: isQuestion ? title || 'The agent has questions' : approvalHeadline(title),
		lines: [...choices, mutedRow(context, whoCanAnswer)],
	};
}

// Port's title of an approval, as a question: "Plan approved" becomes "Approve the plan?".
function approvalHeadline(title: string): string {
	if (!title) return 'An answer is needed';
	if (title.endsWith('?')) return title;
	if (/approved$/i.test(title)) return `Approve the ${title.replace(/\s*approved$/i, '').toLowerCase()}?`;
	return title + '?';
}

function failedSituation(context: DrawContext, item: Item, detail: Detail | undefined): Situation {
	const headline = failedHeadline(item, detail);
	if (!detail) return { headline, lines: [] };
	const { palette } = context;
	const lines: Row[] = [];
	const fix = suggestedFix(detail.failed);
	if (fix) {
		const sentence = fix.replace(/^[a-z]/, (letter) => letter.toUpperCase()).replace(/([.!?])\s.*$/, '$1');
		lines.push([{ text: shorten(`Suggested: ${sentence}`, suggestionWidth(context.width)), colour: palette.text }]);
	}
	if (isAccessProblem(detail.failed || item.reason))
		lines.push([
			{
				text: 'This looks like missing access. A retry may stop here again until that is fixed.',
				colour: palette.warning,
			},
		]);
	lines.push(mutedRow(context, whatToDoAboutFailure(context, item, detail)));
	return { headline, lines };
}

function failedHeadline(item: Item, detail: Detail | undefined): string {
	const what = item.stageTitle ? `“${item.stageTitle}”` : 'This item';
	const lastRun = detail?.runs[detail.runs.length - 1];
	if (!lastRun || lastRun.stage !== item.stage || lastRun.n <= 1) return `${what} failed`;
	const mostTries = detail?.tryMax ? ` of ${detail.tryMax}` : '';
	return `${what} failed on try ${lastRun.n}${mostTries}`;
}

function whatToDoAboutFailure({ data, view }: DrawContext, item: Item, detail: Detail): string {
	if (offers(data, item, detail, view ?? ACTIONS_OFF).length)
		return 'You can retry this stage here, or take it over in Port.';
	if (detail.canUpdate === false)
		return `Your Port role can’t change this item. Ask ${waitingOnNames(item, data.me).join(', ') || 'an admin'}.`;
	return 'In Port you can retry this stage or take it over.';
}

// About two lines of the text beside or under the list.
function suggestionWidth(screenWidth: number): number {
	if (screenWidth >= 100) return 140;
	return Math.max(40, (screenWidth - 6) * 2 - 14);
}

// The step an agent recommends, when its reason names one ("Fix: …", "To do: …").
function suggestedFix(reason: string): string {
	const named =
		/(?:^|\n)[\s>*_#-]*(?:suggested fix|recommended fix|fix|to do|next steps?|what to do|to unblock)\**\s*:\**\s*([^\n]+)/i;
	return named.exec(reason)?.[1]?.trim() ?? '';
}

// A failure about access will fail again however often it is retried.
const isAccessProblem = (reason: string) =>
	/\b(40[13]|denied|forbidden|unauthori[sz]ed|permissions?|credentials?|access token|not enabled)\b/i.test(
		reason.slice(0, 700),
	);

function runningSituation(context: DrawContext, item: Item, detail: Detail | undefined): Situation {
	const lines = item.progress ? [mutedRow(context, item.progress)] : [];
	const stage = `“${item.stageTitle}”`;
	if (!detail) return { headline: `${stage} is running`, lines };
	const lastRun = detail.runs[detail.runs.length - 1];
	if (isAgentRun(lastRun)) return { headline: `An agent is working on ${stage}`, lines };
	const person = lastRun?.by ? nameFromEmail(lastRun.by) : 'A person';
	return { headline: `${person} is working on ${stage}`, lines };
}

function waitingSituation(context: DrawContext, item: Item, detail: Detail | undefined): Situation {
	if (detail?.ask)
		return {
			headline: `Waiting for an answer from ${detail.ask.responders.join(', ') || 'someone in Port'}`,
			lines: [mutedRow(context, 'Open it in Port to answer.')],
		};
	return {
		headline: `Waiting for ${waitingOnText(item, context.data.me)}`,
		lines: [mutedRow(context, item.progress || 'Port moves it on by itself.')],
	};
}

function queuedSituation(context: DrawContext, item: Item, detail: Detail | undefined): Situation {
	if (detail?.spent)
		return {
			headline: 'Waiting: its spend limit is reached',
			lines: [mutedRow(context, 'It starts when the limit is raised, or when the month renews for a line limit.')],
		};
	const { data } = context;
	const line = data.lines.find((candidate) => candidate.id === item.line);
	const { headline, reason } = whyQueued(line, data.more.items);
	return { headline, lines: [mutedRow(context, reason)] };
}
