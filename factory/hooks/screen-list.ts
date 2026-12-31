// The terminal: the list of items, and what is said when it is empty.
import type { Item } from '../types';
import type { DrawContext } from './item-summary';
import { prose, titleRow } from './prose';
import { buttonRow, fitRow, makeClickable, spreadRow, wrapButtons } from './rows';
import type { Row } from './rows';
import { formatAge, shorten } from './text';
import { STATE } from './theme';
import {
	findLines,
	isEverythingRead,
	lineName,
	MAYBE_MORE_FOR_YOU,
	openCountInState,
	openItemCount,
	waitingOnNames,
} from './work';
import type { Group } from './work';

// ---- the list
export function listRows(context: DrawContext, width: number, height: number, background: string): Row[] {
	const { palette, place, isWide } = context;
	const rows: Row[] = [];
	let selectedRow = 0;
	// Two rows and a blank one for each item, when they all fit.
	const isAiry = isWide && place.flat.length * 3 + place.groups.length * 2 <= height;
	for (const group of place.groups) {
		if (rows.length) rows.push([]);
		rows.push([
			{ text: `  ${group.title}`, colour: palette.text, bold: true },
			{ text: ` ${group.items.length}`, colour: palette.muted },
		]);
		group.items.forEach((item, index) => {
			if (isAiry && index) rows.push([]);
			if (item === place.it) selectedRow = rows.length;
			rows.push(...listItemRows(context, group, item, width, background));
		});
	}
	return aroundSelected(context, rows, selectedRow, height);
}

function listItemRows(context: DrawContext, group: Group, item: Item, width: number, listBackground: string): Row[] {
	const { palette, data, place, isWide, now } = context;
	const isSelected = item === place.it;
	const background = isSelected ? palette.hover : listBackground;
	const { mark, colour } = STATE[item.state]!;
	const edge = { text: isSelected ? '▌' : ' ', colour: palette.primary };
	const title = {
		text: shorten(item.title, width - 10),
		colour: isSelected ? palette.primary : palette.text,
		bold: isSelected,
	};
	const age = { text: formatAge(item.since, now) + ' ', colour: palette.muted };
	const titleLine = spreadRow([edge, { text: `${mark} `, colour: palette[colour] }, title], [age], width);
	const rows: Row[] = [titleLine.map((span) => ({ ...span, background }))];
	if (isWide) {
		const team = group.title.startsWith('Your team') ? `, ${waitingOnNames(item, data.me)[0]}` : '';
		const where = `${item.stageTitle || 'Not started'}, ${lineName(data, item)}${team}`;
		rows.push(fitRow([edge, { text: `  ${shorten(where, width - 5)}`, colour: palette.muted }], width, background));
	}
	return makeClickable(rows, `sel:${item.id}`);
}

// The part of the list with the selected item in the middle, and how many items are above and below it.
function aroundSelected({ palette }: DrawContext, rows: Row[], selectedRow: number, height: number): Row[] {
	const from = Math.max(0, Math.min(rows.length - height, selectedRow - Math.floor(height / 2)));
	const shown = rows.slice(from, from + height);
	const total = countItems(rows);
	// Each notice takes the place of a row, so the item in that row counts as not shown.
	if (from > 0 && selectedRow !== from) {
		const above = total - countItems(rows.slice(from + 1));
		shown[0] = [{ text: `  ↑ ${above} more`, colour: palette.muted }];
	}
	if (from + height < rows.length) {
		const below = total - countItems(rows.slice(0, from + height - 1));
		shown[shown.length - 1] = [{ text: `  ↓ ${below} more`, colour: palette.muted }];
	}
	return shown;
}

// Only the rows of an item have a key, and both rows of one item have the same.
const countItems = (rows: Row[]) => new Set(rows.map((row) => row[0]?.key).filter(Boolean)).size;

// ---- nothing in the list
export function emptyListRows(context: DrawContext, width: number): Row[] {
	const { data, nav } = context;
	if (nav.tab === 1) {
		// What was searched for may be a line, also one without work.
		const line = findLines(data.lines, nav.q)[0];
		if (line) return lineFoundRows(context, line.title, width);
	}
	if (data.missing.includes('items')) return itemsNotAllowedRows(context, width);
	if (nav.tab === 1) {
		if (nav.q || nav.old || nav.only) return nothingMatchesRows(context, width);
		return nothingOpenRows(context, width);
	}
	return nothingForYouRows(context, width);
}

const MAX_MESSAGE_WIDTH = 80;

// A title, a sentence or two, and the buttons.
function messageRows({ palette }: DrawContext, title: string, text: string, buttons: Row[], width: number): Row[] {
	return [
		titleRow(title, palette),
		...prose(text, Math.min(width, MAX_MESSAGE_WIDTH), palette, palette.muted),
		[],
		...wrapButtons(buttons, width),
	];
}

function lineFoundRows(context: DrawContext, lineTitle: string, width: number): Row[] {
	const canSeeItems = !context.data.missing.includes('items');
	return messageRows(
		context,
		canSeeItems ? `${lineTitle} has no open work` : lineTitle,
		'It is one of your factory lines.',
		[buttonRow(context.palette, 'return', 'Open the line', 'primary')],
		width,
	);
}

function itemsNotAllowedRows(context: DrawContext, width: number): Row[] {
	const { palette } = context;
	return messageRows(
		context,
		'You can’t see work items here',
		'Your Port role does not let you read them. A Port admin can allow it.',
		[buttonRow(palette, 'm', 'Copy a message for your admin', 'primary'), buttonRow(palette, '3', 'See the lines')],
		width,
	);
}

function nothingOpenRows(context: DrawContext, width: number): Row[] {
	const { palette } = context;
	return messageRows(
		context,
		'Nothing is open in the factory',
		'New work shows up here as soon as someone files it in Port.',
		[buttonRow(palette, '3', 'See the lines', 'primary'), buttonRow(palette, '1', 'For you')],
		width,
	);
}

// A search, "over 2 days", or one stage of a line. The left arrow takes each of them away.
function nothingMatchesRows(context: DrawContext, width: number): Row[] {
	const { palette, data, nav } = context;
	const message = (title: string, text: string, wayBack: string) =>
		messageRows(context, title, text, [buttonRow(palette, '←', wayBack, 'secondary', 'left')], width);
	if (nav.q) {
		const isPartlyRead = data.hidden || data.more.items;
		const advice = isPartlyRead
			? `Only the ${data.items.length} items loaded here were searched. Port may have more.`
			: 'Try a title, a person, a line or a stage.';
		return message(`Nothing matches “${nav.q}”`, advice, 'Clear the search');
	}
	if (nav.old)
		return message('Nothing has waited over 2 days', 'Everything open moved in the last two days.', 'Show all work');
	return message('No open work here', 'Everything on this stage has moved on.', 'Back to Lines');
}

function nothingForYouRows(context: DrawContext, width: number): Row[] {
	const { palette, data } = context;
	const seeLines = (kind: 'primary' | 'secondary') => buttonRow(palette, '3', 'See the lines', kind);
	if (!data.items.length)
		return messageRows(
			context,
			'No open work in the factory',
			'New work shows up here when someone adds it in Port.',
			[seeLines('primary')],
			width,
		);
	const open = openItemCount(data);
	const waiting = openCountInState(data, 'ask');
	const isAllClear = isEverythingRead(data);
	const numbers = `${open} ${open === '1' ? 'item is' : 'items are'} open, and ${waiting} ${waiting === '1' ? 'waits' : 'wait'} for someone else’s answer.`;
	return messageRows(
		context,
		isAllClear ? 'You’re all clear' : 'Nothing found for you',
		`${isAllClear ? 'Nothing in the factory needs you.' : MAYBE_MORE_FOR_YOU} ${numbers}`,
		[buttonRow(palette, '2', 'See all work', 'primary'), seeLines('secondary')],
		width,
	);
}
