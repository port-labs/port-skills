// "Lines" in the app: every stage has its name, and the work stands where it is.
import type { Item, Line } from '../types';
import { ACTION_LABEL, lineOffers } from './actions';
import { stateColour, withoutZeroWidth } from './app-parts';
import type { AppContext, Drawing, Parts } from './app-parts';
import { webLink } from './port-text';
import { countLabel, formatAge, formatDollars, shorten } from './text';
import { STATE, STATE_ORDER } from './theme';
import { averageCost, isLiveLane, LANE_SORTS, notShownCount, slotsHeld, waitingSince, whyQueued } from './work';
import type { Lane } from './work';

export function linesScreen(parts: Parts, context: AppContext): Drawing {
	const { Box, mutedText } = parts;
	const { data, place } = context;
	const liveLanes = place.lanes.filter((lane) => isLiveLane(lane, data));
	const idleLanes = place.lanes.filter((lane) => !liveLanes.includes(lane));
	const shownLanes = lanesThatFit(liveLanes);
	const notShown = liveLanes.length - shownLanes.length;
	const idleNames = idleLanes.map((lane) => lane.line.title).join(', ');
	return (
		<Box flexDirection="column" gap="md">
			{legendAndSort(parts, context)}
			{data.lines.length ? null : noLines(parts, context)}
			{shownLanes.map((lane) => laneCard(parts, context, lane))}
			{notShown > 0
				? mutedText(`${countLabel(notShown, 'more line')} with work. Change the sort, or search for one in All work.`)
				: null}
			{idleLanes.length
				? mutedText(`${countLabel(idleLanes.length, 'line')} with no open work: ${shorten(idleNames, 1500)}`)
				: null}
		</Box>
	);
}

// The first lanes, as many as one drawing takes. A card counts as its stages and about six more elements.
function lanesThatFit(lanes: Lane[]): Lane[] {
	const fitting: Lane[] = [];
	let size = 0;
	for (const lane of lanes) {
		size += lane.stages.length + 6;
		if (size >= 250) break;
		fitting.push(lane);
	}
	return fitting;
}

// ---- above the lines
// Where the legend says more than the name of the state.
const LEGEND: Record<string, string> = {
	waiting: 'Waiting for a review, check or merge',
	queued: 'Queued for a free slot',
};

function legendAndSort({ Box, secondaryButton, smallMutedText, stateIcon }: Parts, { nav }: AppContext): Drawing {
	const sort = LANE_SORTS[nav.sort % LANE_SORTS.length]!;
	return (
		<Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap="sm">
			<Box flexDirection="row" flexWrap="wrap" gap="md">
				{STATE_ORDER.map((state) => (
					<Box flexDirection="row" gap="xs" alignItems="center">
						{stateIcon(state, 12)}
						{smallMutedText(LEGEND[state] ?? STATE[state]!.label)}
					</Box>
				))}
			</Box>
			{secondaryButton('s', `Sort: ${sort.name}`, { hotkey: 's' })}
		</Box>
	);
}

function noLines({ card, mutedText, smallHeading }: Parts, { data }: AppContext): Drawing {
	if (data.missing.includes('lines'))
		return card([
			smallHeading('You can’t see factory lines here'),
			mutedText('Your Port role does not let you read them. A Port admin can allow it.'),
		]);
	return card([smallHeading('No factory lines yet'), mutedText('Create your first line in Port and it shows up here.')]);
}

// ---- one line
function laneCard(parts: Parts, context: AppContext, lane: Lane): Drawing {
	const { Box, card, smallMutedText, styledText } = parts;
	const { data, isWide } = context;
	const { line } = lane;
	const isFull = line.max > 0 && line.held >= line.max && line.queued > 0;
	// All stages next to each other when they fit. If not, only those with work, over several rows.
	const isOneRow = isWide && lane.stages.length <= 7;
	const shownStages = isOneRow ? lane.stages : lane.stages.filter((stage) => stage.items.length);
	const emptyStages = lane.stages.length - shownStages.length;
	const numbers = lineNumbers(context, lane);
	const stageRow = (
		<Box flexDirection="row" flexWrap={isOneRow ? 'nowrap' : 'wrap'} gap="sm" width="100%">
			{shownStages.map((stage) => stageCell(parts, context, line, stage, isOneRow))}
		</Box>
	);
	return card([
		lineHeader(parts, context, line, isFull),
		data.missing.includes('items') ? smallMutedText('You can’t see its work items.') : null,
		numbers ? smallMutedText(numbers) : null,
		shownStages.length ? stageRow : null,
		emptyStages && shownStages.length
			? smallMutedText(`${countLabel(emptyStages, 'stage has', 'stages have')} no work`)
			: null,
		line.status === 'paused' ? styledText(whyPaused(line), { color: 'warning', size: 'footnote' }) : null,
		isFull
			? styledText(`${line.queued} queued. ${whyQueued(line, data.more.items).reason}`, {
					color: 'warning',
					size: 'footnote',
				})
			: null,
	]);
}

function lineHeader(parts: Parts, context: AppContext, line: Line, isFull: boolean): Drawing {
	const { Box, Link, Text, heading, secondaryButton, styledText } = parts;
	const { data, view } = context;
	const slots = data.missing.includes('items') ? `${line.max} slots` : `${slotsHeld(data, line)} slots in use`;
	return (
		<Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap="sm">
			<Box flexDirection="row" gap="sm" alignItems="center">
				{heading(line.title)}
			</Box>
			<Box flexDirection="row" gap="sm" alignItems="center">
				{styledText(slots, { color: isFull ? 'warning' : 'inactive', weight: isFull ? 'semibold' : 'regular' })}
				{lineOffers(data, line, view).map((verb) =>
					secondaryButton(`hold:${line.id}`, ACTION_LABEL[verb], { id: `hold-${line.id}` }),
				)}
				<Link href={webLink(data.region, data.orgId, 'line', line.id)}>
					<Text color="text" weight="medium" underline>
						Open in Port ↗
					</Text>
				</Link>
			</Box>
		</Box>
	);
}

function lineNumbers({ now }: AppContext, lane: Lane): string {
	const { line } = lane;
	const waiting = waitingSince(lane);
	const notShown = notShownCount(line);
	const numbers: string[] = [];
	if (waiting) numbers.push(`Longest wait ${formatAge(waiting, now)}`);
	if (line.done) numbers.push(`${formatDollars(averageCost(line))} average per finished item`);
	if (line.cap) numbers.push(`${formatDollars(line.cap)} monthly limit`);
	if (notShown) numbers.push(`${countLabel(notShown, 'more item')} only in Port`);
	return numbers.join('  ·  ');
}

function whyPaused({ why }: Line): string {
	if (!why) return 'Paused. Nothing new starts until someone resumes it.';
	return /^paused/i.test(why) ? why : `Paused: ${why}`;
}

// ---- one stage of a line
// With work on it, a press opens that work.
function stageCell(
	parts: Parts,
	context: AppContext,
	line: Line,
	stage: Lane['stages'][number],
	isOneRow: boolean,
): Drawing {
	const { Box, Button } = parts;
	const counts = countsByState(stage.items);
	const key = `s-${line.id}-${stage.id}`;
	const content = stageContent(parts, key, stage.title, counts);
	const spokenCounts = counts.map(({ state, count }) => `${count} ${STATE[state]!.label.toLowerCase()}`).join(', ');
	return (
		<Box flexGrow={1} flexShrink={1} minWidth={isOneRow ? 0 : 20} width={isOneRow ? '1%' : undefined}>
			{counts.length ? (
				<Button
					key={key}
					plain
					label={`${withoutZeroWidth(line.title)}, ${withoutZeroWidth(stage.title)}: ${spokenCounts}`}
					onPress={() => context.tools.go(`in:${line.id}:${stage.id}`)}
				>
					{content}
				</Button>
			) : (
				content
			)}
		</Box>
	);
}

type StateCount = { state: string; count: number };

// Only the states that occur, in the order that is used everywhere.
function countsByState(items: Item[]): StateCount[] {
	const counts = STATE_ORDER.map((state) => ({ state, count: items.filter((item) => item.state === state).length }));
	return counts.filter(({ count }) => count > 0);
}

function stageContent({ Box, Text, statePill }: Parts, key: string, title: string, counts: StateCount[]): Drawing {
	const [mostPressing] = counts;
	return (
		<Box key={`${key}-box`} flexDirection="column" gap="xs" width="100%">
			<Box height={0.2} width="100%" backgroundColor={mostPressing ? stateColour(mostPressing.state) : 'promptBorder'} />
			<Text
				size="footnote"
				wrap="end"
				color={mostPressing ? 'text' : 'inactive'}
				{...(mostPressing ? { hover: { underline: true } } : {})}
			>
				{withoutZeroWidth(title)}
			</Text>
			<Box flexDirection="row" flexWrap="wrap" gap="xs">
				{counts.map(({ state, count }) => statePill(state, String(count), `${count} ${STATE[state]!.label.toLowerCase()}`))}
			</Box>
		</Box>
	);
}
