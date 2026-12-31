// One item in the app: what is going on and what can be done, the texts to read, the work so far, and the facts beside it.
import type { Detail, Item, Line, Run, Stage } from '../types';
import { ACTION_KEY, ACTION_LABEL, offers, portButtonLabel } from './actions';
import { stateColour, withoutZeroWidth } from './app-parts';
import type { AppContext, Drawing, Parts } from './app-parts';
import { CHOICE_LABEL_WIDTH, itemCost, itemFacts, itemSituation } from './item-summary';
import type { DrawContext, Situation } from './item-summary';
import { webLink } from './port-text';
import type { Row } from './rows';
import { countLabel, formatAge, formatDollars, formatDuration, linkName, nameFromEmail, shorten } from './text';
import { DARK, STATE } from './theme';
import { isAgentRun, lineName } from './work';

// The item on screen, with what every part of the page needs to know about it.
type OpenItem = {
	item: Item;
	// Not here while it is read from Port.
	detail: Detail | undefined;
	line: Line | undefined;
	// The place of the item's stage on its line, or -1.
	stageIndex: number;
	situation: Situation;
};

export function itemScreen(parts: Parts, context: AppContext, item: Item): Drawing {
	const { Box, buttonRow, mutedText, pageTitle, quietButton } = parts;
	const { data, details, isWide } = context;
	const detail = details[item.id];
	const line = data.lines.find((candidate) => candidate.id === item.line);
	const stageIndex = line?.stages.findIndex((stage) => stage.id === item.stage) ?? -1;
	const open: OpenItem = { item, detail, line, stageIndex, situation: itemSituation(summaryContext(context), item, detail) };

	const stagePosition = line && stageIndex >= 0 ? `, stage ${stageIndex + 1} of ${line.stages.length}` : '';
	const sideColumn = (
		<Box flexDirection="column" gap="lg" {...(isWide ? { width: '30%', flexShrink: 0 } : {})}>
			{stagesCard(parts, open)}
			{factsCard(parts, context, open)}
		</Box>
	);
	const mainColumn = (
		<Box flexDirection="column" gap="lg" flexGrow={1} flexShrink={1} minWidth={0}>
			{situationCard(parts, context, open)}
			{detailTexts(parts, context, open)}
			{isWide ? null : sideColumn}
		</Box>
	);
	return (
		<Box flexDirection="column" gap="md">
			{buttonRow(quietButton('left', '← Back'))}
			{stateLine(parts, context, item)}
			{pageTitle(item.title)}
			{mutedText(`${lineName(data, item)}${stagePosition}`)}
			{stageTrack(parts, context, open)}
			{isWide ? (
				<Box flexDirection="row" gap="lg" alignItems="flex-start" width="100%">
					{mainColumn}
					{sideColumn}
				</Box>
			) : (
				mainColumn
			)}
		</Box>
	);
}

// The words about an item come from the same functions as in the terminal, which write rows for a screen of some size. This
// one is wide enough for the longest form of each text. The app shows the words in colours of its own.
function summaryContext({ data, details, nav, place, now, view }: AppContext): DrawContext {
	return { palette: DARK, data, details, nav, place, width: 200, height: 60, isWide: true, mostRows: 0, now, view };
}

const wordsOf = (row: Row) => row.map((span) => span.text).join('');

// ---- above the columns
function stateLine({ Box, mutedText, statePill }: Parts, { data, now }: AppContext, item: Item): Drawing {
	const { label } = STATE[item.state]!;
	const requestedBy = item.by ? `, requested by ${requesterName(item.by, data.me)}` : '';
	return (
		<Box flexDirection="row" gap="sm" alignItems="center">
			{statePill(item.state, label, label)}
			{mutedText(`for ${formatAge(item.since, now)}${requestedBy}`)}
		</Box>
	);
}

const requesterName = (email: string, me: string) =>
	email.toLowerCase() === me.toLowerCase() ? 'you' : nameFromEmail(email);

// A bar for each stage of the line, with its name when there is room.
function stageTrack(parts: Parts, { isWide }: AppContext, open: OpenItem): Drawing {
	const { Box } = parts;
	const { line, stageIndex } = open;
	if (!line?.stages.length) return null;
	const hasNames = isWide && line.stages.length <= 7;
	return (
		<Box flexDirection="row" gap="xs" width="100%">
			{line.stages.map((stage, index) => {
				const isCurrent = index === stageIndex;
				return (
					<Box flexGrow={1} flexShrink={1} minWidth={0} width="1%" flexDirection="column" gap="xs">
						<Box height={0.25} width="100%" backgroundColor={trackColour(open, stage, isCurrent)} />
						{hasNames ? trackName(parts, stage, isCurrent) : null}
					</Box>
				);
			})}
		</Box>
	);
}

const trackName = ({ Text }: Parts, stage: Stage, isCurrent: boolean): Drawing => (
	<Text size="caption" wrap="end" color={isCurrent ? 'text' : 'inactive'} weight={isCurrent ? 'semibold' : 'regular'}>
		{withoutZeroWidth(stage.title)}
	</Text>
);

function trackColour({ item, detail }: OpenItem, stage: Stage, isCurrent: boolean): string {
	if (isCurrent) return stateColour(item.state);
	return detail?.passed.includes(stage.id) ? DARK.success : 'promptBorder';
}

// ---- what is going on, and what can be done
function situationCard(parts: Parts, context: AppContext, open: OpenItem): Drawing {
	const { buttonRow, card, heading, quietButton, webLinkButton } = parts;
	const { item, detail, situation } = open;
	const needsPort = portButtonLabel(item, detail) !== 'Open in Port';
	return card(
		[
			heading(situation.headline),
			...situation.lines.map((row) => situationLine(parts, row)),
			buttonRow(
				...itemButtons(parts, context, open, 'act'),
				detail?.pr ? webLinkButton(detail.pr, linkName(detail.pr).split(', ')[0]!) : null,
				detail?.link ? webLinkButton(detail.link.url, linkName(detail.link.url, detail.link.name)) : null,
				quietButton('y', 'Copy link', { hotkey: 'y', id: 'act-y' }),
			),
		],
		needsPort ? 'text' : 'promptBorder',
	);
}

// One button does the job, in Port or here. The rest help to decide.
// position: "act" at the top of the page, "low" under a long text. Hotkeys work once on a screen, so only the top has them.
function itemButtons(parts: Parts, context: AppContext, { item, detail }: OpenItem, position: 'act' | 'low'): Drawing[] {
	const { primaryButton, secondaryButton, webLinkButton } = parts;
	const { data, view } = context;
	const actions = offers(data, item, detail, view);
	const portPage = webLink(data.region, data.orgId, 'item', item.id);
	return [
		...actions.map((verb, index) => {
			const actionButton = index === 0 ? primaryButton : secondaryButton;
			return actionButton(ACTION_KEY[verb], ACTION_LABEL[verb], { id: `${position}-${verb}` });
		}),
		actions.length
			? webLinkButton(portPage, 'Open in Port')
			: webLinkButton(portPage, portButtonLabel(item, detail), 'primary'),
		secondaryButton('c', 'Ask Claude', { id: `${position}-c`, hotkey: position === 'act' ? 'c' : undefined }),
	];
}

// A choice with what follows from it ("Approve", "“Build” starts."), or a sentence.
function situationLine({ Box, mutedText, plainText, styledText }: Parts, row: Row): Drawing {
	const [first, ...rest] = row;
	if (!rest.length) return first!.colour === DARK.text ? plainText(first!.text) : mutedText(first!.text);
	return (
		<Box flexDirection="row" gap="sm">
			<Box width={CHOICE_LABEL_WIDTH}>{styledText(first!.text.trim(), { weight: 'medium', color: 'text' })}</Box>
			<Box flexShrink={1}>{plainText(wordsOf(rest))}</Box>
		</Box>
	);
}

// ---- what there is to read
// From this many lines on, the buttons are repeated under the text to review.
const LONG_REVIEW_LINES = 25;

function detailTexts(parts: Parts, context: AppContext, open: OpenItem): Drawing {
	const { Box, buttonRow, card, markdown, mutedText, secondaryButton, smallHeading } = parts;
	const { item, detail, situation } = open;
	if (!detail) return mutedText('Reading the details from Port…');
	if (detail.error)
		return card([
			smallHeading('Port did not return the details'),
			mutedText(detail.error),
			buttonRow(secondaryButton('g', 'Try again', { id: 'again' })),
		]);

	const { ask } = detail;
	const isAsking = item.state === 'ask';
	const review = isAsking ? ask?.review : '';
	const isLongReview = !!review && detail.canAnswer !== false && review.split('\n').length >= LONG_REVIEW_LINES;
	const questions = ask?.questions || 'Port did not return the questions. Open the item in Port.';
	const workSoFar = runsSection(parts, open, detail);
	return (
		<Box flexDirection="column" gap="lg">
			{isAsking ? lastRejection(parts, detail.runs) : null}
			{item.state === 'failed'
				? section(parts, 'Why it stopped', markdown(detail.failed || item.reason || 'It left no reason.'))
				: null}
			{ask?.kind === 'question' ? section(parts, 'Questions', markdown(questions)) : null}
			{review ? section(parts, 'To review', markdown(review)) : null}
			{isLongReview
				? card([smallHeading(situation.headline), buttonRow(...itemButtons(parts, context, open, 'low'))])
				: null}
			{/* Who has to decide reads the texts first. */}
			{isAsking ? null : workSoFar}
			{detail.texts.map(({ name, text }) => section(parts, name, markdown(text)))}
			{detail.request ? section(parts, 'Original request', markdown(detail.request)) : null}
			{isAsking ? workSoFar : null}
		</Box>
	);
}

function section({ Box, heading }: Parts, title: string, ...content: Drawing[]): Drawing {
	return (
		<Box flexDirection="column" gap="sm">
			{heading(title)}
			{content}
		</Box>
	);
}

function lastRejection(parts: Parts, runs: Run[]): Drawing {
	const { Box, plainText } = parts;
	const rejected = [...runs].reverse().find((run) => run.why);
	if (!rejected) return null;
	return section(
		parts,
		'What was asked for last time',
		<Box flexDirection="row" gap="sm">
			<Box width={0.3} backgroundColor={DARK.warning} />
			<Box flexShrink={1}>{plainText(rejected.why)}</Box>
		</Box>,
	);
}

// ---- the work so far
const MOST_RUNS = 8;

function runsSection(parts: Parts, open: OpenItem, detail: Detail): Drawing {
	if (!detail.runs.length) return null;
	const { item } = open;
	const agentWork = detail.agentSecs ? `, ${formatDuration(detail.agentSecs)} of agent work` : '';
	const summary = `${countLabel(detail.ran, 'stage run')}${agentWork}, ${formatDollars(itemCost(item, detail))}`;
	const lastRun = detail.runs[detail.runs.length - 1];
	return section(
		parts,
		'Work so far',
		parts.mutedText(summary),
		...detail.runs.slice(-MOST_RUNS).map((run) => {
			// Why the last run failed is already under "Why it stopped".
			const isNoteShownAbove = item.state === 'failed' && run === lastRun;
			return runEntry(parts, open, run, isNoteShownAbove ? '' : run.note);
		}),
	);
}

function runEntry(parts: Parts, { item, line }: OpenItem, run: Run, note: string): Drawing {
	const { Box, Text, mutedText, plainText, stateIcon, styledText } = parts;
	const stageTitle = line?.stages.find((stage) => stage.id === run.stage)?.title ?? run.stage.replace(/_/g, ' ');
	const tryNumber = run.n > 1 ? `, try ${run.n}` : '';
	return (
		<Box flexDirection="column">
			<Box flexDirection="row" gap="sm" alignItems="center">
				{stateIcon(runState(run, item), 12)}
				<Box flexGrow={1} flexShrink={1}>
					{plainText(stageTitle + tryNumber)}
				</Box>
				{mutedText(runOutcome(run, item))}
				{isAgentRun(run) && run.secs ? mutedText(formatDuration(run.secs)) : null}
				<Text color="inactive" tabular>
					{run.cost ? formatDollars(run.cost) : ''}
				</Text>
			</Box>
			{note ? (
				<Box paddingLeft="lg">
					{styledText(shorten(note.replace(/\s+/g, ' '), 240), { color: 'inactive', size: 'footnote', maxLines: 2 })}
				</Box>
			) : null}
		</Box>
	);
}

// A run without an outcome is still open, and looks like the item does.
function runState(run: Run, item: Item): string {
	if (run.outcome) return run.outcome === 'success' ? 'done' : 'failed';
	return item.state === 'ask' || item.state === 'waiting' ? item.state : 'running';
}

function runOutcome(run: Run, item: Item): string {
	if (run.outcome) return run.outcome.replace(/_/g, ' ');
	return item.state === 'ask' ? 'waiting for an answer' : 'open now';
}

// ---- beside the texts: the stages
const MOST_STAGES = 10;
const STAGES_AROUND_CURRENT = 8;

function stagesCard(parts: Parts, open: OpenItem): Drawing {
	const { card, smallHeading, smallMutedText } = parts;
	const { detail, line, stageIndex } = open;
	if (!line?.stages.length) return null;
	const entries = line.stages.map((stage, index) => stageEntry(parts, open, stage, index === stageIndex));
	const shown = entries.length > MOST_STAGES ? aroundCurrent(entries, stageIndex) : entries;
	const notShown = entries.length - shown.length;
	const earlier = workOnOtherStages(detail, line);
	return card([
		smallHeading('Stages'),
		...shown,
		notShown ? smallMutedText(`and ${countLabel(notShown, 'other stage')}`) : null,
		earlier.tries
			? smallMutedText(`Earlier stages: ${countLabel(earlier.tries, 'try', 'tries')}, ${formatDollars(earlier.cost)}`)
			: null,
	]);
}

// Starts two stages before the current one, or earlier near the end of the line.
function aroundCurrent(entries: Drawing[], stageIndex: number): Drawing[] {
	const start = Math.max(0, Math.min(stageIndex - 2, entries.length - STAGES_AROUND_CURRENT));
	return entries.slice(start, start + STAGES_AROUND_CURRENT);
}

function stageEntry(parts: Parts, { item, detail }: OpenItem, stage: Stage, isCurrent: boolean): Drawing {
	const { Box, Text, smallMutedText, stateIcon } = parts;
	const [tries, cost] = detail?.work[stage.id] ?? [0, 0];
	const isPassed = !isCurrent && !!detail?.passed.includes(stage.id);
	const stateOfOther = isPassed ? 'done' : 'queued';
	return (
		<Box flexDirection="row" gap="sm" alignItems="center" width="100%">
			{stateIcon(isCurrent ? item.state : stateOfOther, 12)}
			<Box flexGrow={1} flexShrink={1} minWidth={0}>
				<Text wrap="end" color={isCurrent || isPassed ? 'text' : 'inactive'} weight={isCurrent ? 'semibold' : 'regular'}>
					{withoutZeroWidth(stage.title)}
				</Text>
			</Box>
			{tries > 1 ? smallMutedText(countLabel(tries, 'try', 'tries')) : null}
			<Text color="inactive" tabular>
				{cost ? formatDollars(cost) : ''}
			</Text>
		</Box>
	);
}

// What was done at stages that the line does not have now.
function workOnOtherStages(detail: Detail | undefined, line: Line): { tries: number; cost: number } {
	const total = { tries: 0, cost: 0 };
	for (const [stageId, [tries, cost]] of Object.entries(detail?.work ?? {})) {
		if (line.stages.some((stage) => stage.id === stageId)) continue;
		total.tries += tries;
		total.cost += cost;
	}
	return total;
}

// ---- beside the texts: the facts
function factsCard(parts: Parts, context: AppContext, { item, detail }: OpenItem): Drawing {
	const { Box, Link, Text, card, mutedText, plainText, smallHeading } = parts;
	return card([
		smallHeading('Details'),
		...itemFacts(summaryContext(context), item, detail, 400).map(([label, ...rest]) => {
			const value = wordsOf(rest);
			const page = pageOfFact(rest[0]?.key, detail);
			return (
				<Box flexDirection="row" gap="sm">
					<Box width={15} flexShrink={0}>
						{mutedText(label!.text.trim())}
					</Box>
					<Box flexShrink={1}>
						{page ? (
							<Link href={page}>
								<Text color="text" underline>
									{withoutZeroWidth(value)}
								</Text>
							</Link>
						) : (
							plainText(value)
						)}
					</Box>
				</Box>
			);
		}),
	]);
}

// Only a fact with a page behind it has a key: v for the pull request, u for where the item came from.
function pageOfFact(key: string | undefined, detail: Detail | undefined): string {
	if (!key || !detail) return '';
	return key === 'v' ? detail.pr : detail.source;
}
