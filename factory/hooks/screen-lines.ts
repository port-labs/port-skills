// The terminal: the factory lines. A table with all of them, and under it more about the selected one.
import type { Item } from '../types';
import { ACTION_LABEL, ACTIONS_OFF, lineOffers } from './actions';
import type { DrawContext } from './item-summary';
import { prose, titleRow } from './prose';
import { buttonRow, makeClickable, wrapButtons } from './rows';
import type { Row } from './rows';
import { laneRows, stateCounts, tableHeader } from './screen-lines-table';
import { countLabel, formatAge, formatDollars, padToWidth, shorten } from './text';
import { STATE, STATE_ORDER } from './theme';
import { isLiveLane, notShownCount, slotsHeld, waitingOnNames, waitingOnText, whyQueued } from './work';
import type { Lane } from './work';

const INDENT = '  ';
const indented = (rows: Row[]): Row[] => rows.map((row) => [{ text: INDENT }, ...row]);

// ---- how the rows are shared
// The header of the table, the blank row under it, and the blank row above the buttons.
const TABLE_FRAME_ROWS = 3;
// The stages under a narrow table leave at least this many rows to the lines.
const MIN_LIST_ROWS = 5;
// From this many rows for the lines on, a wide table has blank rows between them.
const AIRY_LIST_ROWS = 20;
// A narrow table has them only when all lines fit that way, and this many rows are left over.
const AIRY_SPARE_ROWS = 8;
// Idle lines take a blank row and up to two of text, the legend a blank row and one. Each needs a little more than that.
const SPARE_ROWS_FOR_IDLE_LINES = 4;
const SPARE_ROWS_FOR_LEGEND = { wide: 3, narrow: 5 };
// The five marks of the legend need about this much to fit on one row.
const MIN_LEGEND_WIDTH = 66;

// The buttons are placed first and never leave the screen; the table and the details share what is left.
export function linesRows(context: DrawContext, width: number, height: number): Row[] {
	const { place, isWide } = context;
	const { lane } = place;
	if (!lane) return noLinesRows(context, width);

	const detailWidth = width - 4;
	const buttons = lineButtons(context, lane, detailWidth);
	const about = aboutLine(context, lane, detailWidth);
	const room = height - buttons.length - about.length;
	// In the narrow layout the track is not drawn, so the stages with work are listed here.
	const roomForStages = Math.max(0, room - TABLE_FRAME_ROWS - MIN_LIST_ROWS);
	const stages = isWide ? [] : stagesWithWork(context, lane, detailWidth).slice(0, roomForStages);

	const table = tableRows(context, lane, width, room, stages.length);
	const details = [...about, ...stages, ...(stages.length ? [[]] : [])];
	details.push(...stageItems(context, detailWidth, height - table.length - details.length - buttons.length - 1));

	const aboveButtons = [...table, ...indented(details)].slice(0, Math.max(0, height - buttons.length - 1));
	return [...aboveButtons, [], ...indented(buttons)].slice(-height);
}

function noLinesRows({ palette, data }: DrawContext, width: number): Row[] {
	const message = (title: string, text: string) => [
		titleRow(title, palette),
		...prose(text, width - 2, palette, palette.muted),
	];
	const rows = data.missing.includes('lines')
		? [
				...message(
					'You can’t see factory lines here',
					'Your Port role does not let you read them. A Port admin can allow it.',
				),
				[],
				buttonRow(palette, 'm', 'Copy a message for your admin', 'primary'),
			]
		: message('No factory lines yet', 'Create your first line in Port and it shows up here.');
	return rows.map((row) => [{ text: ' ' }, ...row]);
}

function lineButtons(context: DrawContext, lane: Lane, width: number): Row[] {
	const { palette, data, place, view } = context;
	const { stage } = place;
	const buttons: Row[] = [];
	if (stage) {
		const count = stage.items.length;
		const label = count === 1 ? 'See this item' : `See these ${count} items`;
		buttons.push(buttonRow(palette, 'return', label, 'primary'));
	}
	buttons.push(buttonRow(palette, 'o', 'Open line in Port', stage ? 'secondary' : 'primary'));
	const pauseOrResume = lineOffers(data, lane.line, view ?? ACTIONS_OFF)[0];
	if (pauseOrResume) buttons.push(buttonRow(palette, 'p', ACTION_LABEL[pauseOrResume]));
	buttons.push(buttonRow(palette, 'y', 'Copy link'));
	return wrapButtons(buttons, width);
}

// ---- the table
// room: the rows without the buttons and the text about the line. stageRowCount: how many rows of stages come under it.
function tableRows(context: DrawContext, selected: Lane, width: number, room: number, stageRowCount: number): Row[] {
	const { palette, data, place, isWide } = context;
	const liveLanes = place.lanes.filter((lane) => isLiveLane(lane, data));
	const idleLanes = place.lanes.filter((lane) => !liveLanes.includes(lane));
	// Lines without work are only named under the table, except the selected one.
	const listed = liveLanes.includes(selected) ? liveLanes : [...liveLanes, selected];
	const blocks = listed.map((lane) => laneRows(context, lane, width));

	const listRoom = room - TABLE_FRAME_ROWS;
	const itemCount = place.stage?.items.length ?? 0;
	// A blank row between lines, as soon as there is room.
	const rowsWhenAiry = blocks.length * 2 + stageRowCount + AIRY_SPARE_ROWS;
	const isAiry = isWide ? listRoom >= AIRY_LIST_ROWS : rowsWhenAiry <= listRoom;
	const heights = blocks.map((block) => block.length + (isAiry ? 1 : 0));
	// At least two items of the selected stage stay in view, with a row that counts the others.
	const rowsForItems = itemCount ? Math.min(2, itemCount) + 1 : 0;
	// One row is for the count of the lines that do not fit. Three rows are enough for the selected line at its highest.
	const maxRows = Math.max(3, listRoom - 1 - stageRowCount - rowsForItems);
	const { from, to } = blocksThatFit(heights, listed.indexOf(selected), maxRows);

	const rows: Row[] = [tableHeader(context, width)];
	for (const block of blocks.slice(from, to)) {
		if (isAiry) rows.push([]);
		rows.push(...block);
	}
	const notListed = blocks.length - (to - from);
	if (notListed) rows.push([{ text: `  ${countLabel(notListed, 'more line')}, ↑↓ to reach them`, colour: palette.muted }]);

	// What may be left out comes last, and only where the details do not need the room.
	// The items want up to four rows, and one row above the buttons is blank.
	const rowsItemsWant = itemCount ? Math.min(4, itemCount + 1) : 0;
	const spareRows = () => room - 1 - rows.length - stageRowCount - rowsItemsWant;
	if (idleLanes.length && spareRows() > SPARE_ROWS_FOR_IDLE_LINES)
		rows.push([], ...idleLanesRows(context, idleLanes, width));
	const rowsForLegend = isWide ? SPARE_ROWS_FOR_LEGEND.wide : SPARE_ROWS_FOR_LEGEND.narrow;
	if (spareRows() > rowsForLegend && width >= MIN_LEGEND_WIDTH) rows.push([], legendRow(context));
	return [...rows, []];
}

// Which blocks to show: the selected one, and then its neighbours below and above in turn, as long as they fit.
function blocksThatFit(heights: number[], selected: number, maxRows: number): { from: number; to: number } {
	let from = selected;
	let to = selected + 1;
	let used = heights[selected]!;
	let hasGrown = true;
	while (hasGrown) {
		hasGrown = false;
		if (to < heights.length && used + heights[to]! <= maxRows) {
			used += heights[to]!;
			to++;
			hasGrown = true;
		}
		if (from > 0 && used + heights[from - 1]! <= maxRows) {
			from--;
			used += heights[from]!;
			hasGrown = true;
		}
	}
	return { from, to };
}

function idleLanesRows({ palette }: DrawContext, idleLanes: Lane[], width: number): Row[] {
	const names = idleLanes.map((lane) => lane.line.title).join(', ');
	const text = `${countLabel(idleLanes.length, 'line')} with no open work: ${names}`;
	const textWidth = width - 4;
	// Cut to what fits on two rows. They break between words, which can leave up to about 24 cells of them empty.
	const shortText = shorten(text, textWidth * 2 - 24);
	return indented(prose(shortText, textWidth, palette, palette.muted).slice(0, 2));
}

// What each mark means.
function legendRow({ palette, isWide }: DrawContext): Row {
	const marks = STATE_ORDER.flatMap((state): Row => {
		const { mark, label, colour } = STATE[state]!;
		return [
			{ text: `${mark} `, colour: palette[colour] },
			{ text: `${label}${isWide ? '   ' : '  '}`, colour: palette.muted },
		];
	});
	return [{ text: INDENT }, ...marks];
}

// ---- the selected line
function aboutLine(context: DrawContext, lane: Lane, width: number): Row[] {
	const { palette, place } = context;
	const { line } = lane;
	const title = titleRow(line.title, palette);
	// A span of its own: a row that is too long is cut span by span.
	if (place.stage) title.push(...titleRow(`, ${place.stage.title}`, palette));
	const rows = [title];
	if (line.status === 'paused') {
		const text = `‖ Paused. ${line.why || 'Nothing new starts until it is resumed.'}`;
		rows.push(...prose(text, width, palette, palette.warning).slice(0, 2));
	} else if (line.queued) {
		const text = `${line.queued} queued. ${whyItWaits(context, lane)}`;
		rows.push(...prose(text, width, palette, palette.warning).slice(0, 3));
	}
	return [...rows, ...prose(lineNumbers(context, lane), width, palette, palette.muted).slice(0, 2)];
}

function whyItWaits({ data }: DrawContext, { line }: Lane): string {
	const isFull = line.max !== 0 && line.held >= line.max;
	if (data.more.items || isFull) return whyQueued(line, data.more.items).reason;
	return `${line.max - line.held} slots are free, so they should start soon. If not, open one in Port.`;
}

// "3 of 10 slots held. 12 finished, $4.10 average per item. No monthly limit."
function lineNumbers({ data }: DrawContext, { line }: Lane): string {
	const canSeeItems = !data.missing.includes('items');
	const slots = `${slotsHeld(data, line)} slots${canSeeItems ? ' held' : ''}`;
	const limit = line.cap ? `${formatDollars(line.cap)} monthly limit` : 'No monthly limit';
	const notShown = notShownCount(line);
	const more = notShown ? ` ${countLabel(notShown, 'more item')} on this line only in Port.` : '';
	let finished = canSeeItems ? 'Nothing finished yet' : 'You can’t see its work items';
	if (line.done) {
		const count = `${line.done}${data.more.done ? ' or more' : ''}`;
		finished = `${count} finished, ${formatDollars(line.doneCost / line.done)} average per item`;
	}
	return `${slots}. ${finished}. ${limit}.${more}`;
}

function stagesWithWork({ palette, place }: DrawContext, lane: Lane, width: number): Row[] {
	const stages = lane.stages.filter((stage) => stage.items.length);
	return stages.map((stage) => {
		const isSelected = stage === place.stage;
		const key = `at:${lane.line.id}:${stage.id}`;
		return [
			{ text: isSelected ? '▌' : ' ', colour: palette.primary, key },
			{ text: padToWidth(stage.title, width - 20), colour: palette.text, bold: isSelected, key },
			...stateCounts(stage.items, palette),
		];
	});
}

// ---- the items of the selected stage
function stageItems(context: DrawContext, width: number, room: number): Row[] {
	const items = context.place.stage?.items ?? [];
	if (!items.length || room <= 0) return [];
	if (items.length <= room) return items.flatMap((item) => stageItemRow(context, item, width));
	// The last row counts the others.
	const shown = items.slice(0, room - 1);
	const rows = shown.flatMap((item) => stageItemRow(context, item, width));
	if (!shown.length) return rows;
	return [...rows, [{ text: `  and ${items.length - shown.length} more`, colour: context.palette.muted }]];
}

function stageItemRow(context: DrawContext, item: Item, width: number): Row[] {
	const { palette, isWide, now } = context;
	const { mark, colour } = STATE[item.state]!;
	const titleWidth = Math.max(12, Math.min(90, width - (isWide ? 44 : 8)));
	const row: Row = [
		{ text: `${mark} `, colour: palette[colour] },
		{ text: padToWidth(item.title, titleWidth), colour: palette.softText },
		{ text: ` ${formatAge(item.since, now).padStart(4)}`, colour: palette.muted },
	];
	if (isWide) row.push({ text: `  ${whatNext(context, item)}`, colour: palette.muted });
	return makeClickable([row], `go:${item.id}`);
}

function whatNext({ data }: DrawContext, item: Item): string {
	if (item.state === 'running') return 'running';
	if (item.state === 'failed') return `${waitingOnNames(item, data.me)[0] ?? 'an admin'} can fix it`;
	return `waiting for ${waitingOnText(item, data.me)}`;
}
