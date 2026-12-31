// The terminal: the question before something is sent. A person writes a reason, answers, or says yes. It has the whole
// screen, so nothing else can be pressed by mistake.
import type { Hold, Nav, Question } from '../types';
import { ACTION_LABEL, ACTION_NOTE, confirmationText } from './actions';
import type { DrawContext } from './item-summary';
import { titleRow } from './prose';
import { buttonRow, makeClickable, wrapButtons } from './rows';
import type { Row } from './rows';
import { wrapText } from './text';

type Step = { body: Row[]; buttons: Row[] };

export function decisionRows(context: DrawContext, width: number, height: number): Row[] {
	const { nav, details } = context;
	context.mostRows = 0;
	if (nav.mode === 'gone' || !nav.hold) return changedInPortRows(context, width);
	const question = details[nav.hold.id]?.ask?.form?.[nav.picks.length];

	if (nav.mode === 'note' && ACTION_NOTE[nav.hold.verb])
		return fitStep(context, noteStep(context, nav.hold, width, height), width, height);
	if (nav.mode === 'form' && question)
		return fitStep(context, questionStep(context, nav.hold, question, width, height), width, height);
	// Also for a note or a form that has nothing to ask.
	return fitStep(context, lastStep(context, nav.hold, width), width, height);
}

// Text that must be shown exactly as it is: no markdown, nothing left out.
const plainRows = (text: string, width: number, colour: string): Row[] =>
	wrapText(text, width).map((line): Row => [{ text: line, colour }]);

function changedInPortRows({ palette }: DrawContext, width: number): Row[] {
	return [
		titleRow('This changed in Port', palette),
		...plainRows('It is not the same any more as what you read. Nothing was sent.', width, palette.softText),
		[],
		buttonRow(palette, 'return', 'Look again', 'primary'),
	];
}

// ---- the steps
// Writing a reason or a note.
function noteStep(context: DrawContext, hold: Hold, width: number, height: number): Step {
	const { palette, nav } = context;
	const { question, isRequired } = ACTION_NOTE[hold.verb]!;
	const isMissing = isRequired && !nav.note.trim();
	return {
		body: [
			...plainRows(`${ACTION_LABEL[hold.verb]}: ${confirmationFor(context, hold).name}`, width, palette.text),
			...plainRows(question, width, palette.muted),
			...plainRows('Type it here: a paste goes to the chat.', width, palette.muted),
			[],
			...typedRows(context, width, height),
		],
		buttons: nextAndBack(context, isMissing ? 'Write a reason first' : 'Next', width),
	};
}

// Answering one question of the form: by choosing, or in one's own words.
function questionStep(context: DrawContext, hold: Hold, question: Question, width: number, height: number): Step {
	const { palette, nav, details } = context;
	const questionCount = details[hold.id]!.ask!.form!.length;
	const inOwnWords = nav.own || !question.options.length;
	const answerFirst = nav.note.trim() ? 'Next' : 'Write an answer first';
	return {
		body: [
			...plainRows(confirmationFor(context, hold).name, width, palette.text),
			[{ text: `Question ${nav.picks.length + 1} of ${questionCount}`, colour: palette.muted }],
			[],
			...plainRows(question.ask, width, palette.text),
			[],
			...(inOwnWords ? typedRows(context, width, height) : optionsRows(context, question.options, width)),
		],
		buttons: nextAndBack(context, inOwnWords ? answerFirst : 'Choose', width),
	};
}

// What will be sent and what follows, and the one yes that sends it. The mode is normally 'sure', but this is also the
// fallback for a note or a form without a question.
function lastStep(context: DrawContext, hold: Hold, width: number): Step {
	const { palette, nav, data } = context;
	const { title, name, paragraphs, yesLabel } = confirmationFor(context, hold);
	const body = [
		titleRow(title, palette),
		...plainRows(name, width, palette.text),
		[],
		...paragraphs.flatMap((paragraph) => [...plainRows(paragraph, width, palette.softText), []]),
	];
	const no = noButton(context);
	if (nav.mode === 'sure' && data.error) {
		const notice = 'Port is not answering now. You can confirm when it does.';
		return { body: [...plainRows(notice, width, palette.warning), [], ...body], buttons: [no] };
	}
	return { body, buttons: wrapButtons([buttonRow(palette, 'y', yesLabel, 'primary', 'yes'), no], width) };
}

const confirmationFor = ({ nav, data, details }: DrawContext, hold: Hold) =>
	confirmationText(hold, nav, data, details[hold.id]);

const noButton = ({ palette }: DrawContext) => buttonRow(palette, 'n', 'No, go back', 'secondary', 'no');

const nextAndBack = ({ palette }: DrawContext, nextLabel: string, width: number) =>
	wrapButtons(
		[buttonRow(palette, 'return', nextLabel, 'primary'), buttonRow(palette, '←', 'Back', 'secondary', 'left')],
		width,
	);

// ---- what is written or chosen
// What is being written keeps its end in view.
function typedRows({ palette, nav }: DrawContext, width: number, height: number): Row[] {
	const room = Math.max(1, Math.min(8, height - 8));
	const rows = plainRows(nav.note, width, palette.text).slice(-room);
	rows[rows.length - 1]!.push({ text: '▏', colour: palette.primary });
	return rows.map((row): Row => [{ text: '▎ ', colour: palette.info }, ...row]);
}

// In front of the option that enter chooses. fitStep() finds that option by it.
const CHOSEN_MARK = '▌ ';

function optionsRows({ palette, nav }: DrawContext, options: string[], width: number): Row[] {
	return [...options, 'Something else'].flatMap((option, index) => {
		const isCurrent = index === nav.cur;
		// Only the keys 1 to 9 choose.
		const number = index < 9 ? index + 1 : ' ';
		const rows = plainRows(option, width - 5, isCurrent ? palette.primary : palette.softText);
		const withNumber = rows.map((row, rowIndex): Row => [
			{ text: isCurrent && rowIndex === 0 ? CHOSEN_MARK : '  ', colour: palette.primary },
			{ text: rowIndex === 0 ? `${number}  ` : '   ', colour: palette.muted },
			...row,
		]);
		return makeClickable(withNumber, `pick:${index}`);
	});
}

// ---- fitting it on the screen
// Nothing is confirmed that was not on screen: when it does not fit, yes waits until the end was reached.
function fitStep(context: DrawContext, { body, buttons }: Step, width: number, height: number): Row[] {
	const { palette, nav, data } = context;
	const room = Math.max(1, height - buttons.length - 1);
	if (body.length <= room) return [...body, [], ...buttons];

	// One row says that there is more.
	const shownCount = Math.max(1, room - 1);
	const mostRows = body.length - shownCount;
	context.mostRows = mostRows;
	const from = firstRowShown(nav, body, shownCount, mostRows);
	const shown = body.slice(from, from + shownCount);
	if (nav.mode !== 'sure') {
		const notice = 'Not everything fits. Make the panel larger to read it all.';
		return [...shown, [{ text: notice, colour: palette.warning }], [], ...buttons];
	}

	const position = `↑↓ ${from + 1} to ${Math.min(body.length, from + shownCount)} of ${body.length} lines`;
	const isEndReached = from >= mostRows;
	const readOn = [buttonRow(palette, '↓', 'Read on first', 'primary', 'down'), noButton(context)];
	return [
		...shown,
		[{ text: position, colour: palette.warning }],
		[],
		...(isEndReached || data.error ? buttons : wrapButtons(readOn, width)),
	];
}

// mostRows: how far the body can scroll. The last yes scrolls. While choosing, the current option stays in the middle, and
// while writing, the end stays in view.
function firstRowShown(nav: Nav, body: Row[], shownCount: number, mostRows: number): number {
	if (nav.mode === 'sure') return Math.min(nav.scroll, mostRows);
	const chosenRow = body.findIndex((row) => row[0]?.text === CHOSEN_MARK);
	if (chosenRow < 0) return mostRows;
	return Math.max(0, Math.min(mostRows, chosenRow - Math.floor(shownCount / 2)));
}
