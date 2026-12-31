// The terminal: one item. A summary beside or under the list, and the whole text on a screen of its own.
import type { Detail, Item, Line } from '../types';
import { ACTION_KEY, ACTION_LABEL, ACTIONS_OFF, offers, portButtonLabel } from './actions';
import { itemCost, itemFacts, itemSituation } from './item-summary';
import type { DrawContext, Situation } from './item-summary';
import { prose, titleRow } from './prose';
import { buttonRow, fitRow, fitRows, rowWidth, spreadRow, wrapButtons } from './rows';
import type { Row } from './rows';
import { readingRows, stagesRows } from './screen-reading';
import { countLabel, formatAge, formatDollars, linkName, nameFromEmail, shorten, startThatFits, wrapText } from './text';
import { STATE } from './theme';
import { lineName, nextStage } from './work';

// ---- one or two columns
const SIDE_WIDTH = 36;
const DIVIDER = ' │ ';
// Longer lines are hard to read.
const MAX_READING_WIDTH = 104;

// An item, and the room to draw it in. With enough room, the stages and the facts stand beside the text.
type ItemView = {
	item: Item;
	detail: Detail | undefined;
	hasSideColumn: boolean;
	textWidth: number;
	height: number;
};

function viewOf({ details }: DrawContext, item: Item, width: number, height: number): ItemView {
	const hasSideColumn = width >= 100;
	const room = hasSideColumn ? width - SIDE_WIDTH - DIVIDER.length : width;
	return { item, detail: details[item.id], hasSideColumn, textWidth: Math.min(room, MAX_READING_WIDTH), height };
}

function addSideColumn(context: DrawContext, view: ItemView, main: Row[]): Row[] {
	if (!view.hasSideColumn) return main;
	const { palette } = context;
	const side = sideColumn(context, view);
	return Array.from({ length: Math.max(main.length, side.length) }, (_, index) => [
		...fitRow(main[index] ?? [], view.textWidth, palette.background),
		{ text: DIVIDER, colour: palette.border },
		...(side[index] ?? []),
	]);
}

function sideColumn(context: DrawContext, { item, detail, height }: ItemView): Row[] {
	const { palette } = context;
	const facts = itemFacts(context, item, detail, SIDE_WIDTH);
	// The stages get the rows that the facts leave, without the two titles, a blank row and one to spare. They always get
	// four, so on a low screen the facts are shown only as far as they fit.
	const stages = stagesRows(context, item, detail, SIDE_WIDTH, Math.max(4, height - facts.length - 4));
	const rows: Row[] = stages.length ? [titleRow('Stages', palette), ...stages, []] : [];
	return [...rows, titleRow('Facts', palette), ...facts].slice(0, height);
}

// ---- the buttons
function itemButtons(context: DrawContext, item: Item, detail: Detail | undefined, width: number): Row[] {
	const { palette, data, view, nav } = context;
	const verbs = offers(data, item, detail, view ?? ACTIONS_OFF);
	const buttons = verbs.map((verb, index) => {
		// Approving starts with the whole text on screen.
		const label = verb === 'approve' && !nav.read ? 'Read and approve' : ACTION_LABEL[verb];
		return buttonRow(palette, ACTION_KEY[verb], label, index ? 'secondary' : 'primary');
	});
	if (verbs.length) buttons.push(buttonRow(palette, 'o', 'Open in Port'));
	else buttons.push(buttonRow(palette, 'o', portButtonLabel(item, detail), 'primary'));
	buttons.push(buttonRow(palette, 'c', 'Ask Claude'));
	if (detail?.pr) buttons.push(buttonRow(palette, 'v', linkName(detail.pr).split(', ')[0]!));
	if (detail?.link) buttons.push(buttonRow(palette, 'l', linkName(detail.link.url, detail.link.name)));
	buttons.push(buttonRow(palette, 'y', 'Copy link'));
	return wrapButtons(buttons, width);
}

// ---- the summary, beside or under the list
export function itemRows(context: DrawContext, item: Item, width: number, height: number): Row[] {
	const view = viewOf(context, item, width, height);
	const { detail, hasSideColumn, textWidth } = view;
	const buttons = itemButtons(context, item, detail, textWidth);
	const summary = summaryRows(context, view, buttons.length);
	// The buttons never leave the screen.
	const top = [...summary.slice(0, Math.max(1, height - buttons.length)), ...buttons];
	const text = readingRows(context, item, detail, textWidth, hasSideColumn);

	return addSideColumn(context, view, [...top, ...startOfText(context, text, height - top.length - 1)]);
}

// The text under the buttons, as far as there is room, and how to read the rest.
function startOfText({ palette }: DrawContext, text: Row[], room: number): Row[] {
	if (text.length <= room) return [[], ...text];
	if (room < 3) return [];
	const shown = text.slice(0, room - 2);
	const more = countLabel(text.length - (room - 2), 'more line');
	return [
		[],
		...shown,
		[],
		[
			{ text: 'enter', colour: palette.text, key: 'return' },
			{ text: ` to read all, ${more}`, colour: palette.muted, key: 'return' },
		],
	];
}

// The rows of the summary besides the name, the situation and the blank row under the name: about this many.
const OTHER_SUMMARY_ROWS = 5;
// With fewer rows than this under the buttons, the text there says too little.
const MIN_TEXT_ROWS = 5;

function summaryRows(context: DrawContext, view: ItemView, buttonRowCount: number): Row[] {
	const { palette, data } = context;
	const { item, detail, textWidth: width, height } = view;
	const isLow = height < 24;
	const line = data.lines.find((candidate) => candidate.id === item.line);
	const name = nameRows(context, item.title, width);
	const situation = itemSituation(context, item, detail);
	const situationRows = situationLines(context, situation, width, isLow ? 2 : 4);

	// When there is no room for the text under the buttons, the start of the reason goes above them.
	const reason = startOfReason(context, item, detail, width);
	const blankRows = isLow ? 0 : 1;
	const summaryRowCount = name.length + blankRows + situationRows.length + OTHER_SUMMARY_ROWS;
	const showsReason = reason.length > 0 && height - buttonRowCount - summaryRowCount < MIN_TEXT_ROWS;

	return [
		stateRow(context, item),
		...name,
		...(isLow ? [] : [[]]),
		...(line?.stages.length ? [progressBar(context, item, detail, line, width)] : []),
		positionRow(context, view, line),
		[],
		...wrapText(situation.headline, width).map((text) => titleRow(text, palette)),
		...(showsReason ? [...situationRows.slice(0, 2), ...reason] : situationRows),
		[],
	];
}

// "◆ Needs an answer for 3h, requested by you"
function stateRow({ palette, data, now }: DrawContext, item: Item): Row {
	const { mark, label, colour } = STATE[item.state]!;
	const row: Row = [
		{ text: `${mark} ${label}`, colour: palette[colour], bold: true },
		{ text: ` for ${formatAge(item.since, now)}`, colour: palette.muted },
	];
	if (item.by) {
		const isMe = item.by.toLowerCase() === data.me.toLowerCase();
		row.push({ text: `, requested by ${isMe ? 'you' : nameFromEmail(item.by)}`, colour: palette.muted });
	}
	return row;
}

// The title of the item, on two rows at most.
function nameRows({ palette }: DrawContext, title: string, width: number): Row[] {
	if (!title) return [];
	let first = startThatFits(title, width);
	// Break after a word, unless that leaves half of the row empty.
	const lastSpace = first.lastIndexOf(' ');
	if (title.length > width && lastSpace > width / 2) first = first.slice(0, lastSpace);
	const rest = title.slice(first.length).trimStart();
	const texts = rest ? [first, shorten(rest, width)] : [first];
	return texts.map((text) => titleRow(text, palette));
}

// One piece for each stage: what has passed, where the item stands, and what is left.
function progressBar({ palette }: DrawContext, item: Item, detail: Detail | undefined, line: Line, width: number): Row {
	const pieceWidth = Math.max(2, Math.min(16, Math.floor(width / line.stages.length)));
	const current = line.stages.findIndex((stage) => stage.id === item.stage);
	const piece = (mark: string) => mark.repeat(pieceWidth - 1) + ' ';
	return line.stages.map((stage, index) => {
		if (index === current) return { text: piece('━'), colour: palette[STATE[item.state]!.colour] };
		if (detail?.passed.includes(stage.id)) return { text: piece('━'), colour: palette.success };
		return { text: piece('─'), colour: palette.border };
	});
}

// "Feature delivery: Plan, stage 2 of 5, then Build". In one column, "$3.20 so far" takes the place of "then Build".
function positionRow({ palette, data }: DrawContext, view: ItemView, line: Line | undefined): Row {
	const { item, detail, hasSideColumn } = view;
	const row: Row = [
		{ text: `${lineName(data, item)}: `, colour: palette.muted },
		{ text: item.stageTitle || 'not started', colour: palette.softText },
	];
	const current = line?.stages.findIndex((stage) => stage.id === item.stage) ?? -1;
	if (!line || current < 0) return row;

	const cost = detail ? itemCost(item, detail) : 0;
	const next = nextStage(line, item);
	let progress = `, stage ${current + 1} of ${line.stages.length}`;
	// The side column shows the cost already. Without it, the row has room for one of the two.
	if (next && (hasSideColumn || !cost)) progress += `, then ${next.title}`;
	if (cost && !hasSideColumn) progress += `, ${formatDollars(cost)} so far`;
	return [...row, { text: progress, colour: palette.muted }];
}

// The width of the label in "Approve    Opens the next approval". It has to be the width that choiceRow() of
// item-summary.ts gives that label: only by it can a choice be told from another line.
const CHOICE_LABEL_WIDTH = 11;

// The lines about the situation, each one on maxRows rows at most.
function situationLines({ palette }: DrawContext, { lines }: Situation, width: number, maxRows: number): Row[] {
	return lines.flatMap((line): Row[] => {
		if (rowWidth(line) <= width) return [line];
		const [label, result] = line;
		// What a choice does goes on under itself, not under the name of the choice.
		if (label && result && line.length === 2 && label.text.length === CHOICE_LABEL_WIDTH) {
			const rows = prose(result.text, width - CHOICE_LABEL_WIDTH, palette, result.colour).slice(0, maxRows);
			const noLabel = { text: ' '.repeat(CHOICE_LABEL_WIDTH) };
			return rows.map((row, index) => [index ? noLabel : label, ...row]);
		}
		const text = line.map((span) => span.text).join('');
		return prose(text, width, palette, label?.colour ?? palette.muted).slice(0, maxRows);
	});
}

function startOfReason({ palette }: DrawContext, item: Item, detail: Detail | undefined, width: number): Row[] {
	if (!detail || detail.error || item.state !== 'failed') return [];
	const rows = prose(detail.failed || item.reason, width, palette);
	return rows.filter((row) => rowWidth(row)).slice(0, 2);
}

// ---- the whole text, on a screen of its own
export function readerRows(context: DrawContext, item: Item, width: number, height: number): Row[] {
	const { palette, nav } = context;
	const view = viewOf(context, item, width, height);
	const { detail, hasSideColumn, textWidth } = view;
	const text = readingRows(context, item, detail, textWidth, hasSideColumn);
	const buttons = itemButtons(context, item, detail, textWidth);
	// Two rows above the text and two under it, besides the buttons.
	const room = Math.max(1, height - 4 - buttons.length);
	context.mostRows = Math.max(0, text.length - room);
	const from = Math.min(nav.scroll, context.mostRows);
	const position = context.mostRows ? `${Math.min(text.length, from + room)} of ${text.length} lines` : '';

	const main = [
		spreadRow(
			[
				{ text: '← ', colour: palette.text, key: 'left' },
				{ text: shorten(item.title, textWidth - 24), colour: palette.text, bold: true, key: 'left' },
			],
			[{ text: position, colour: palette.muted }],
			textWidth,
		),
		[],
		...fitRows(text.slice(from, from + room), textWidth, room, palette.background),
		[{ text: '─'.repeat(textWidth), colour: palette.border }],
		titleRow(itemSituation(context, item, detail).headline, palette),
		...buttons,
	];
	return addSideColumn(context, view, main);
}
