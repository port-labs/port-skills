// Port's markdown as rows for the terminal. Only its marks are styled: globs, sums, code, link addresses and the spacing in
// code stay exactly as they were written.
import { rowWidth } from './rows';
import type { Row, Span } from './rows';
import { startThatFits } from './text';
import type { Palette } from './theme';

// A title of our own, above some text.
export const titleRow = (text: string, palette: Palette): Row => [{ text, colour: palette.text, bold: true }];

// ---- marks inside a line
type StyledText = { text: string; bold: boolean; isCode: boolean };

// While the marks are read, characters that no text may hold stand for something: where bold starts and ends, and from
// FIRST_CODE on, one for each piece of code. So no rule can change what is inside code.
const PRIVATE_CHARACTER = /[\ue000-\uf8ff]/g;
const BOLD_ON = '\uf8f0';
const BOLD_OFF = '\uf8f1';
const FIRST_CODE = 0xe000;
const PLACEHOLDER = /([\ue000-\uf8f1])/;

// The lengths in these patterns are limited, so that a text made to be slow cannot hold up the panel.
// `code`, or ``code``: as many backticks after it as before it.
const CODE = /(?<!`)(`{1,9})([^`]{1,999})\1(?!`)/g;
// [text](address) or [text](address "title"), and with ! in front a picture.
const LINK = /(!?)\[([^\]\[]{0,500})\]\(([^)\s]{1,999})(?:\s[^)]{0,300})?\)/g;
const LINE_BREAK = /<br\s*\/?>/gi;
// An HTML tag that only changes how text looks.
const LAYOUT_TAG = /<(\/?)(p|div|details|summary|sub|sup|b|i)>/gi;
// **words**, but not the stars of a glob or a sum, such as src/**/*.ts or 2 ** 3.
const BOLD = /(?<![\w*/.])\*\*(?=[^\s*/])(.{1,999}?)(?<=[^\s*])\*\*(?![\w*/])/g;
// *words*, with only letters, digits and light punctuation between the stars.
const ITALIC = /(?<![^\s(“"'])\*([\p{L}\p{N}](?:[\p{L}\p{N} ’',-]*[\p{L}\p{N}])?)\*(?![\p{L}\p{N}*/(]|\.\w)/gu;

// One line, cut where its style changes. wholeText: the text that the line is from.
export function styledParts(line: string, isBold = false, wholeText = line): StyledText[] {
	const codes: string[] = [];
	const withoutCode = line.replace(PRIVATE_CHARACTER, '□').replace(CODE, (_match, _backticks, code) => {
		codes.push(code);
		return String.fromCharCode(FIRST_CODE + codes.length - 1);
	});
	const marked = removeLayoutTags(withoutCode.replace(LINK, writeOutLink).replace(LINE_BREAK, ' '), wholeText)
		.replace(BOLD, `${BOLD_ON}$1${BOLD_OFF}`)
		.replace(ITALIC, '$1');

	const parts: StyledText[] = [];
	let bold = isBold;
	for (const piece of marked.split(PLACEHOLDER)) {
		if (piece === BOLD_ON || piece === BOLD_OFF) bold = isBold || piece === BOLD_ON;
		else if (PLACEHOLDER.test(piece)) parts.push({ text: codes[piece.charCodeAt(0) - FIRST_CODE]!, bold, isCode: true });
		else if (piece) parts.push({ text: piece, bold, isCode: false });
	}
	return parts;
}

// A person sees where a link goes before they open it.
function writeOutLink(_match: string, exclamation: string, text: string, address: string): string {
	if (exclamation) return `Image: ${text} (${address})`;
	return !text || text === address ? address : `${text} (${address})`;
}

// A tag goes only when its other half is somewhere in the text. Otherwise it may be something a person wrote about.
function removeLayoutTags(line: string, wholeText: string): string {
	const text = wholeText.toLowerCase();
	return line.replace(LAYOUT_TAG, (tag, slash, name) => {
		const otherHalf = `<${slash ? '' : '/'}${name.toLowerCase()}>`;
		return text.includes(otherHalf) ? '' : tag;
	});
}

// ---- a whole text
// ``` or ~~~, at least three, and what follows on the same line.
const FENCE_START = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const FENCE_END = /^\s*(`{3,}|~{3,})\s*$/;
// The name of a language after a fence, or nothing. Anything longer is text.
const LANGUAGE = /^$|^[a-z\d+#.-]{1,12}\s*$/;
const HASH_HEADING = /^#+\s+(.*)/;
// A line that is bold from start to end is a heading too.
const BOLD_HEADING = /^\*\*([^*]+)\*\*\s*$/;
const ANY_HEADING = /^(#+\s|\*\*[^*]+\*\*\s*$)/;
// "- text", "* text", "+ text", "1. text" or "1) text", with the spaces in front of it.
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)/;

export function prose(markdown: string, askedWidth: number, palette: Palette, colour = palette.softText): Row[] {
	const width = Math.max(6, askedWidth);
	const lines = markdown
		.replace(/\n{3,}/g, '\n\n')
		.replace(/^\n+|\s+$/g, '')
		.split('\n');
	const rows: Row[] = [];
	const addBlankRow = () => {
		const last = rows[rows.length - 1];
		if (last && rowWidth(last)) rows.push([]);
	};

	// The fence that started the code we are in. Empty outside code.
	let fence = '';
	lines.forEach((line, index) => {
		if (fence) {
			if (isEndOfCode(line, fence)) fence = '';
			else rows.push(...codeRows(line, width, palette));
			return;
		}
		const start = FENCE_START.exec(line);
		if (start) {
			fence = start[1]!;
			const afterFence = start[2]!;
			if (afterFence.startsWith('mermaid')) rows.push(diagramNotice(palette));
			// Words after the fence are text, not a language: they are shown, so nothing can hide there.
			if (!LANGUAGE.test(afterFence)) rows.push(...codeRows(afterFence, width, palette));
			return;
		}
		if (!line.trim()) {
			addBlankRow();
			return;
		}
		if (isRuleOfTable(lines, index)) return;
		const heading = (HASH_HEADING.exec(line) ?? BOLD_HEADING.exec(line))?.[1];
		if (heading === undefined) {
			rows.push(...paragraphRows(line, markdown, width, palette, colour));
			return;
		}
		addBlankRow();
		const nextText = lines.slice(index + 1).find((next) => next.trim()) ?? '';
		// A heading with only another heading under it is a label, not a second title.
		const isLabel = ANY_HEADING.test(nextText);
		rows.push(...headingRows(heading, isLabel, markdown, width, palette));
	});
	return rows;
}

// ---- code
// A fence ends with the same marks as it started with, and at least as many.
function isEndOfCode(line: string, fence: string): boolean {
	const end = FENCE_END.exec(line)?.[1];
	return !!end && end[0] === fence[0] && end.length >= fence.length;
}

const diagramNotice = (palette: Palette): Row => [
	{ text: 'Diagram, as its source text. Open the item in Port to see it drawn.', colour: palette.muted },
];

// Code is cut at the width, not between words: every space in it counts.
function codeRows(line: string, width: number, palette: Palette): Row[] {
	const rows: Row[] = [];
	let rest = line;
	do {
		const start = startThatFits(rest, width - 2) || rest.slice(0, 1);
		rows.push([
			{ text: '│ ', colour: palette.border },
			{ text: start, colour: palette.text },
		]);
		rest = rest.slice(start.length);
	} while (rest);
	return rows;
}

// ---- headings, lists and tables
function headingRows(heading: string, isLabel: boolean, markdown: string, width: number, palette: Palette): Row[] {
	const toSpan = ({ text }: StyledText): Span => ({ text, colour: palette.text, bold: !isLabel });
	const rows = wrapWords(splitWords(styledParts(heading, true, markdown), toSpan), [], 0, width);
	if (!isLabel) return rows;
	const lastRow = rows.pop()!;
	return [...rows, lastRow.map((span) => ({ ...span, colour: palette.muted }))];
}

// An item of a list, or any other line. A row that follows starts under the text, not under the mark.
function paragraphRows(line: string, markdown: string, width: number, palette: Palette, colour: string): Row[] {
	const { mark, text } = splitMark(line);
	const indent = Math.min(mark.length, Math.floor(width / 2));
	const toSpan = ({ text, bold, isCode }: StyledText): Span => ({
		text,
		colour: bold || isCode ? palette.text : colour,
		bold,
	});
	const firstRow: Row = mark ? [{ text: mark, colour: palette.muted }] : [];
	return wrapWords(splitWords(styledParts(text, false, markdown), toSpan), firstRow, indent, width);
}

// What stands in front of the text: spaces, and the bullet or number of a list.
function splitMark(line: string): { mark: string; text: string } {
	const listItem = LIST_ITEM.exec(line);
	if (!listItem) {
		const spaces = /^\s*/.exec(line)![0].length;
		return { mark: ' '.repeat(Math.min(12, spaces)), text: line.trim() };
	}
	const [, spaces, bullet, text] = listItem;
	const isNumber = /\d/.test(bullet!);
	return { mark: ' '.repeat(Math.min(6, spaces!.length)) + (isNumber ? `${bullet} ` : '• '), text: text! };
}

// The |---|---| under the first row of a table. The same marks anywhere else are text.
function isRuleOfTable(lines: string[], index: number): boolean {
	const line = lines[index]!;
	const looksLikeRule = /^[\s:|-]+$/.test(line) && line.includes('|') && line.includes('-');
	return looksLikeRule && !!lines[index - 1]?.includes('|') && !lines[index - 2]?.includes('|');
}

// ---- words
// A word can change style inside, so it can have several spans.
type Word = { spacesBefore: number; spans: Span[] };

function splitWords(parts: StyledText[], toSpan: (part: StyledText) => Span): Word[] {
	const words: Word[] = [];
	let word: Word = { spacesBefore: 0, spans: [] };
	for (const part of parts) {
		for (const piece of part.text.split(/(\s+)/)) {
			if (!piece) continue;
			if (piece.trim()) {
				word.spans.push(toSpan({ ...part, text: piece }));
				continue;
			}
			if (word.spans.length) words.push(word);
			// In code every space counts.
			word = { spacesBefore: part.isCode ? piece.length : 1, spans: [] };
		}
	}
	return word.spans.length ? [...words, word] : words;
}

// Rows of whole words. Only a word that is longer than a row is cut. firstRow: what the first row already holds.
function wrapWords(words: Word[], firstRow: Row, indent: number, width: number): Row[] {
	const rows: Row[] = [];
	let row = firstRow;
	let filled = rowWidth(firstRow);
	const startNextRow = () => {
		rows.push(row);
		row = indent ? [{ text: ' '.repeat(indent) }] : [];
		filled = indent;
	};

	for (const { spacesBefore, spans } of words) {
		if (filled > indent && filled + spacesBefore + rowWidth(spans) > width) startNextRow();
		if (spacesBefore && filled > indent) {
			row.push({ text: ' '.repeat(spacesBefore) });
			filled += spacesBefore;
		}
		for (const span of spans) {
			let rest = span.text;
			while (rest) {
				if (filled >= width) startNextRow();
				let start = startThatFits(rest, width - filled);
				if (!start && filled > indent) {
					startNextRow();
					continue;
				}
				// Even an empty row has no room for this double-width character. It is placed all the same, or this never ends.
				if (!start) start = rest.slice(0, 2);
				row.push({ ...span, text: start });
				filled += start.length;
				rest = rest.slice(start.length);
			}
		}
	}
	return [...rows, row];
}
