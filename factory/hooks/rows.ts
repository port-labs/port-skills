// The terminal screen is built as rows of coloured text, so every click lands on exactly what is drawn.
// A width is a number of terminal cells.
import type { Palette } from './theme';
import { shorten } from './text';

// A piece of text in one style. key: the key that a click on it presses.
// Spans stay inside the drawing: screen.tsx turns them into <Text> elements, and only those go to Claude Code.
export type Span = {
	text: string;
	colour?: string;
	background?: string;
	bold?: boolean;
	underline?: boolean;
	key?: string;
};
export type Row = Span[];

export const rowWidth = (row: Row) => row.reduce((width, span) => width + span.text.length, 0);

// ---- fitting
// Exactly as wide as asked: cut, or filled up. Spans without a background get this one.
export function fitRow(row: Row, width: number, background: string): Row {
	const fitted: Row = [];
	let left = width;
	for (const span of row) {
		if (left <= 0) break;
		const text = span.text.length > left ? shorten(span.text, left).padEnd(left) : span.text;
		fitted.push({ ...span, text, background: span.background ?? background });
		left -= text.length;
	}
	if (left > 0) fitted.push({ text: ' '.repeat(left), background });
	return fitted;
}

// Exactly as many rows as asked, each one exactly as wide. A row that is filled up goes on in the background it starts with.
export const fitRows = (rows: Row[], width: number, height: number, background: string): Row[] =>
	Array.from({ length: height }, (_, index) => {
		const row = rows[index] ?? [];
		return fitRow(row, width, row[0]?.background ?? background);
	});

// One part at the left end of a row, the other at the right end.
export function spreadRow(left: Row, right: Row, width: number): Row {
	const space = Math.max(1, width - rowWidth(left) - rowWidth(right));
	return [...left, { text: ' '.repeat(space) }, ...right];
}

// Neighbours that look alike become one span: a drawing may hold 100,000 characters in all.
export function mergeSpans(row: Row, palette: Palette): Row {
	const merged: Row = [];
	for (const span of row) {
		const background = span.background ?? palette.background;
		const last = merged[merged.length - 1];
		if (last && last.background === background && looksLike(last, span)) last.text += span.text;
		else merged.push({ ...span, background, key: undefined });
	}
	return merged;
}

function looksLike(one: Span, next: Span): boolean {
	if (!!one.bold !== !!next.bold || !!one.underline !== !!next.underline) return false;
	// The colour of a space cannot be seen, unless it is underlined.
	const isInvisible = !next.text.trim() && !next.underline;
	return one.colour === next.colour || isInvisible;
}

// ---- what can be pressed
// A click anywhere on these rows presses the key, except on spans that have a key of their own.
export const makeClickable = (rows: Row[], key: string): Row[] =>
	rows.map((row) => row.map((span) => ({ ...span, key: span.key ?? key })));

const BUTTON_GAP = '  ';

// A button as a row of its own. shownKey: the key as written on it. pressedKey: what a click presses, when that is another one.
export function buttonRow(
	palette: Palette,
	shownKey: string,
	label: string,
	kind: 'primary' | 'secondary' = 'secondary',
	pressedKey = shownKey,
): Row {
	const isPrimary = kind === 'primary';
	const background = isPrimary ? palette.primary : palette.hover;
	return [
		{
			text: ` ${shownKey === 'return' ? 'enter' : shownKey} `,
			background,
			colour: isPrimary ? palette.onPrimary : palette.muted,
			key: pressedKey,
		},
		{
			text: `${label} `,
			background,
			colour: isPrimary ? palette.onPrimary : palette.text,
			bold: isPrimary,
			key: pressedKey,
		},
		{ text: BUTTON_GAP },
	];
}

// Buttons never clip: what does not fit goes to the next row.
export function wrapButtons(buttons: Row[], width: number): Row[] {
	const rows: Row[] = [];
	let current: Row = [];
	for (const button of buttons) {
		// The gap after the last button may stick out.
		const needed = rowWidth(current) + rowWidth(button) - BUTTON_GAP.length;
		if (current.length && needed > width) {
			rows.push(current);
			current = [];
		}
		current.push(...button);
	}
	return [...rows, current];
}
