// The terminal: the table of factory lines. Each line is a track, and the work on it stands at the stage where it is now.
import type { Item } from '../types';
import type { DrawContext } from './item-summary';
import { fitRow, rowWidth, spreadRow } from './rows';
import type { Row, Span } from './rows';
import { formatAge, formatDollars, padToWidth, shorten, startThatFits } from './text';
import { STATE, STATE_ORDER } from './theme';
import type { Palette } from './theme';
import { averageCost, countInState, LANE_SORTS, slotsHeld, waitingSince } from './work';
import type { Lane } from './work';

// ---- the columns
// A width of 0: no room for this column.
type Columns = { width: number; name: number; track: number; slots: number; cost: number; limit: number };

function tableColumns(width: number): Columns {
	const name = Math.max(24, Math.min(34, Math.floor(width * 0.22)));
	const slots = 11;
	const cost = width >= 110 ? 11 : 0;
	const limit = width >= 116 ? 12 : 0;
	return { width, name, slots, cost, limit, track: width - name - slots - cost - limit - 1 };
}

// Under this width, the narrow table has one column besides the name.
const TWO_COLUMNS_WIDTH = 58;

const sortName = ({ nav }: DrawContext) => LANE_SORTS[nav.sort % LANE_SORTS.length]!.name;

export function tableHeader(context: DrawContext, width: number): Row {
	const { palette, isWide } = context;
	const sort: Span = { text: `  Sort: ${sortName(context)}`, colour: palette.muted, key: 's' };
	if (!isWide) return spreadRow([sort], narrowHeader(context, width), width);

	const columns = tableColumns(width);
	const row: Row = [
		{ ...sort, text: padToWidth(sort.text, columns.name) },
		{ text: padToWidth('Where the work is', columns.track + 1), colour: palette.muted },
		{ text: padToWidth('Slots held', columns.slots), colour: palette.muted },
	];
	if (columns.cost) row.push({ text: padToWidth('Avg cost', columns.cost), colour: palette.muted });
	if (columns.limit) row.push({ text: 'Month limit', colour: palette.muted });
	return row;
}

function narrowHeader(context: DrawContext, width: number): Row {
	const { muted } = context.palette;
	const sort = sortName(context);
	const waitOrCost = sort === 'average cost' ? 'Avg cost' : 'Waited';
	if (width >= TWO_COLUMNS_WIDTH)
		return [
			{ text: 'Slots'.padStart(9), colour: muted },
			{ text: waitOrCost.padStart(9), colour: muted },
		];
	const isSortedByWaitOrCost = sort === 'average cost' || sort === 'longest wait';
	return [{ text: isSortedByWaitOrCost ? waitOrCost : 'Slots', colour: muted }];
}

// ---- one line in the table
export function laneRows(context: DrawContext, lane: Lane, width: number): Row[] {
	const { palette, place, isWide } = context;
	const isSelected = lane === place.lane;
	const background = isSelected ? palette.hover : palette.background;
	if (!isWide) return [fitRow(narrowLane(context, lane, isSelected, width), width, background)];

	const columns = tableColumns(width);
	const rows = [fitRow(wideLane(context, lane, isSelected, columns, background), width, background)];
	// The selected line names its stages.
	if (isSelected && lane.stages.length) rows.push(fitRow(stageNames(context, lane, columns), width, background));
	return rows;
}

function laneName({ palette }: DrawContext, lane: Lane, title: string, isSelected: boolean): Row {
	const key = `at:${lane.line.id}`;
	return [
		{ text: isSelected ? '▌ ' : '  ', colour: palette.primary, key },
		{ text: title, colour: isSelected ? palette.primary : palette.text, bold: isSelected, key },
	];
}

function wideLane(context: DrawContext, lane: Lane, isSelected: boolean, columns: Columns, background: string): Row {
	const { palette } = context;
	const { line } = lane;
	const slots = slotsSpan(context, lane);
	const track = trackRow(context, lane, columns.track, isSelected);
	const row: Row = [
		...laneName(context, lane, padToWidth(line.title, columns.name - 3) + ' ', isSelected),
		...fitRow(track, columns.track + 1, background),
		{ ...slots, text: padToWidth(slots.text, columns.slots) },
	];
	if (columns.cost) row.push({ text: padToWidth(costText(lane), columns.cost), colour: palette.muted });
	if (columns.limit) row.push({ text: line.cap ? formatDollars(line.cap) : 'none', colour: palette.muted });
	return row;
}

// Beside the chat: the slots, and the wait or the cost, whichever the list is sorted by. With little room, one of the two.
function narrowLane(context: DrawContext, lane: Lane, isSelected: boolean, width: number): Row {
	const { palette } = context;
	const sort = sortName(context);
	const slots = slotsSpan(context, lane);
	const shortSlots = { ...slots, text: slots.text.replace(' of ', '/').padStart(9) };
	const waitOrCost = sort === 'average cost' ? costText(lane) : waitText(context, lane);
	const last = { text: waitOrCost.padStart(8), colour: palette.muted };

	let numbers: Row = [shortSlots, last];
	if (width < TWO_COLUMNS_WIDTH) numbers = [sort === 'most urgent' || sort === 'fullest' ? shortSlots : last];
	const right = [...laneStateCounts(lane, palette), ...numbers];
	const title = shorten(lane.line.title, width - 3 - rowWidth(right));
	return spreadRow(laneName(context, lane, title, isSelected), right, width);
}

function slotsSpan({ palette, data }: DrawContext, lane: Lane): Span {
	const { line } = lane;
	if (line.status === 'paused') return { text: '‖ paused', colour: palette.warning };
	const isFull = line.max > 0 && line.held >= line.max;
	const keepsWorkOut = isFull && lane.items.some((item) => item.state === 'queued');
	return { text: slotsHeld(data, line), colour: keepsWorkOut ? palette.warning : palette.muted };
}

const costText = ({ line }: Lane) => (line.done ? formatDollars(averageCost(line)) : '-');

function waitText({ now }: DrawContext, lane: Lane): string {
	const since = waitingSince(lane);
	return since ? formatAge(since, now) : '-';
}

// ---- how many items in each state, such as "◆2 ●1"
export const stateCounts = (items: Item[], palette: Palette): Row =>
	countSpans((state) => items.filter((item) => item.state === state).length, '  ', palette);

// Of a whole line, also the items that did not fit in the panel are counted.
const laneStateCounts = (lane: Lane, palette: Palette): Row =>
	countSpans((state) => countInState(lane, state), ' ', palette);

function countSpans(countOf: (state: string) => number, gap: string, palette: Palette): Row {
	return STATE_ORDER.flatMap((state) => {
		const count = countOf(state);
		const { mark, colour } = STATE[state]!;
		return count ? [{ text: `${mark}${count}${gap}`, colour: palette[colour] }] : [];
	});
}

// ---- the track
const stageWidthOn = (lane: Lane, trackWidth: number) =>
	Math.max(2, Math.floor(trackWidth / Math.max(1, lane.stages.length)));

function trackRow(context: DrawContext, lane: Lane, trackWidth: number, isSelectedLane: boolean): Row {
	const { palette, place } = context;
	const width = stageWidthOn(lane, trackWidth);
	return lane.stages.flatMap((stage): Row => {
		if (!stage.items.length) return [{ text: '─'.repeat(width), colour: palette.border }];
		const isSelected = isSelectedLane && stage.id === place.stage?.id;
		const tiles = stageTiles(context, stage.items, width, isSelected, `at:${lane.line.id}:${stage.id}`);
		return [...tiles, { text: '─'.repeat(Math.max(0, width - rowWidth(tiles))), colour: palette.border }];
	});
}

// One tile for each state. A tile keeps its mark, so colour is never the only sign.
function stageTiles(context: DrawContext, items: Item[], width: number, isSelected: boolean, key: string): Row {
	const { palette, now } = context;
	const groups = STATE_ORDER.map((state) => ({ state, items: items.filter((item) => item.state === state) }));
	const present = groups.filter((group) => group.items.length);
	const tile = (state: string, text: string): Span => ({
		text,
		background: palette[STATE[state]!.colour],
		colour: palette.onStatus,
		bold: true,
		key,
	});
	const tileText = (group: { state: string; items: Item[] }, withAge: boolean) => {
		const isForPerson = group.state === 'ask' || group.state === 'failed';
		const age = withAge && isForPerson ? ` ${formatAge(group.items[0]!.since, now)}` : '';
		return ` ${STATE[group.state]!.mark}${group.items.length}${age} `;
	};

	// With how long people have been waited for when that fits, or else without.
	const room = width - 1 - (isSelected ? 2 : 0);
	for (const withAge of [true, false]) {
		const tiles = present.map((group) => tile(group.state, tileText(group, withAge)));
		if (rowWidth(tiles) > room) continue;
		if (!isSelected) return tiles;
		return [{ text: '▐', colour: palette.primary }, ...tiles, { text: '▌', colour: palette.primary }];
	}

	// Too narrow: only the most urgent state, and a + when there are more. Selected, it is underlined: edges do not fit.
	const { state, items: first } = present[0]!;
	const text = `${STATE[state]!.mark}${first.length}${present.length > 1 ? '+' : ''}`;
	return [{ ...tile(state, startThatFits(text, width)), underline: isSelected }];
}

// Each name under its stage. When the stages are too narrow for that, only the name of the selected one.
function stageNames({ palette, place }: DrawContext, lane: Lane, columns: Columns): Row {
	const width = stageWidthOn(lane, columns.track);
	const margin = { text: ' '.repeat(columns.name) };
	const selected = place.stage;
	if (width >= 11) {
		const names = lane.stages.map((stage): Span => ({
			text: padToWidth(' ' + stage.title, width - 1) + ' ',
			colour: stage === selected ? palette.primary : palette.muted,
			bold: stage === selected,
			key: stage.items.length ? `at:${lane.line.id}:${stage.id}` : undefined,
		}));
		return [margin, ...names];
	}
	if (!selected) return [margin];
	const start = Math.min(lane.stages.indexOf(selected) * width, columns.track - selected.title.length - 2);
	return [
		margin,
		{ text: ' '.repeat(Math.max(0, start)) },
		{ text: '↑ ', colour: palette.muted },
		{ text: selected.title, colour: palette.primary, bold: true },
	];
}
