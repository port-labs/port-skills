// The terminal: everything there is to read about one item, and the stages it goes through.
import type { Detail, Item, Run, Stage } from '../types';
import { itemCost, itemFacts } from './item-summary';
import type { DrawContext } from './item-summary';
import { prose, titleRow } from './prose';
import { buttonRow, rowWidth, spreadRow } from './rows';
import type { Row, Span } from './rows';
import { countLabel, formatDollars, formatDuration, padToWidth, shorten } from './text';
import { STATE } from './theme';
import type { Palette } from './theme';
import { isAgentRun } from './work';

// ---- the text about an item
// The rows of one subject, with its title.
type Section = Row[];

// Most useful first for what this person has to do. hasSideColumn: the stages and facts already stand beside the text.
export function readingRows(
	context: DrawContext,
	item: Item,
	detail: Detail | undefined,
	width: number,
	hasSideColumn: boolean,
): Row[] {
	const { palette } = context;
	if (!detail) return [[{ text: 'Reading the details from Port…', colour: palette.muted }]];
	if (detail.error)
		return [
			titleRow('Port did not return the details', palette),
			...prose(detail.error, width, palette, palette.muted),
			[],
			buttonRow(palette, 'g', 'Try again'),
		];

	const now = whatIsNeededNow(item, detail, width, palette);
	const past = whatHappened(context, item, detail, width, hasSideColumn);
	const texts = detail.texts.flatMap(({ name, text }) => section(name, prose(text, width, palette), palette));
	if (detail.request)
		texts.push(...section('Original request', prose(detail.request, width, palette, palette.muted), palette));
	// To decide, a person needs the texts first. In every other state, what happened matters more.
	return joinSections(item.state === 'ask' ? [...now, ...texts, ...past] : [...now, ...past, ...texts]);
}

// No section at all when there is nothing to put under the title.
const section = (title: string, rows: Row[], palette: Palette): Section[] =>
	rows.length ? [[titleRow(title, palette), ...rows]] : [];

function joinSections(sections: Section[]): Row[] {
	const rows: Row[] = [];
	for (const next of sections) {
		if (rows.length) rows.push([]);
		rows.push(...next);
	}
	return rows;
}

function whatIsNeededNow(item: Item, detail: Detail, width: number, palette: Palette): Section[] {
	const { ask } = detail;
	const sections: Section[] = [];
	if (item.state === 'ask') {
		const lastRejected = [...detail.runs].reverse().find((run) => run.why);
		if (lastRejected) {
			const words = prose(lastRejected.why, width - 2, palette, palette.text);
			const quoted = words.map((row): Row => [{ text: '▎ ', colour: palette.warning }, ...row]);
			sections.push(...section('What was asked for last time', quoted, palette));
		}
	}
	if (item.state === 'failed') {
		const reason = detail.failed || item.reason || 'It left no reason.';
		sections.push(...section('Why it stopped', prose(reason, width, palette), palette));
	}
	if (ask?.kind === 'question') {
		const questions = ask.questions || 'Port did not return the questions. Open the item in Port.';
		sections.push(...section('Questions', prose(questions, width, palette, palette.text), palette));
	}
	// The text to decide on comes with headings of its own.
	if (item.state === 'ask' && ask?.review) sections.push(prose(ask.review, width, palette));
	return sections;
}

// ---- what happened so far
const MOST_RUNS = 8;
const MOST_NOTE_ROWS = 2;
// Rows with something at both ends are hard to read when they are wide.
const MAX_TABLE_WIDTH = 60;

function whatHappened(context: DrawContext, item: Item, detail: Detail, width: number, hasSideColumn: boolean): Section[] {
	const { palette } = context;
	const agentWork = detail.agentSecs ? `, ${formatDuration(detail.agentSecs)} of agent work` : '';
	const cost = formatDollars(itemCost(item, detail));
	const work = section(
		`Work so far: ${countLabel(detail.ran, 'stage run')}${agentWork}, ${cost}`,
		runsRows(context, item, detail, width),
		palette,
	);
	if (hasSideColumn) return work;
	const tableWidth = Math.min(width, MAX_TABLE_WIDTH);
	return [
		...section('Stages', stagesRows(context, item, detail, tableWidth), palette),
		...work,
		...section('Facts', itemFacts(context, item, detail, tableWidth), palette),
	];
}

// The last tries, and why each one did not pass.
function runsRows(context: DrawContext, item: Item, detail: Detail, width: number): Row[] {
	const { palette } = context;
	const runs = detail.runs.slice(-MOST_RUNS);
	const rows = runs.flatMap((run, index): Row[] => {
		// Why the item stopped is a section of its own already.
		const isToldAbove = item.state === 'failed' && index === runs.length - 1;
		const note = run.note && !isToldAbove ? noteRows(run.note, width, palette) : [];
		return [runRow(context, item, run, width), ...note];
	});
	const earlier = detail.ran - runs.length;
	if (earlier <= 0) return rows;
	return [[{ text: `  ${countLabel(earlier, 'earlier try', 'earlier tries')}`, colour: palette.muted }], ...rows];
}

function runRow({ data, palette }: DrawContext, item: Item, run: Run, width: number): Row {
	const line = data.lines.find((candidate) => candidate.id === item.line);
	const stageTitle = line?.stages.find((stage) => stage.id === run.stage)?.title ?? run.stage.replace(/_/g, ' ');
	const title = stageTitle + (run.n > 1 ? `, try ${run.n}` : '');
	return [
		runMark(item, run, palette),
		{ text: padToWidth(title, Math.max(8, Math.min(26, width - 30))), colour: palette.softText },
		{ text: padToWidth(` ${runOutcome(item, run)}`, 15), colour: palette.muted },
		{ text: isAgentRun(run) && run.secs ? formatDuration(run.secs).padStart(5) : '     ', colour: palette.muted },
		{ text: run.cost ? formatDollars(run.cost).padStart(8) : '', colour: palette.muted },
	];
}

function runMark(item: Item, run: Run, palette: Palette): Span {
	if (run.outcome === 'success') return { text: '✓ ', colour: palette.success };
	if (run.outcome) return { text: '✕ ', colour: palette.danger };
	// A try without an outcome is the one the item is in now.
	const { mark, colour } = STATE[item.state]!;
	return { text: `${mark} `, colour: palette[colour] };
}

function runOutcome(item: Item, run: Run): string {
	if (run.outcome) return run.outcome.replace(/_/g, ' ');
	return item.state === 'ask' ? 'needs answer' : 'open now';
}

// The start of the reason, with … when there is more of it.
function noteRows(note: string, width: number, palette: Palette): Row[] {
	const rows = prose(note, width - 2, palette, palette.muted).filter((row) => rowWidth(row));
	const shown = rows.slice(0, MOST_NOTE_ROWS);
	if (rows.length > MOST_NOTE_ROWS) shown.push(endWithEllipsis(shown.pop()!));
	return shown.map((row): Row => [{ text: '  ' }, ...row]);
}

function endWithEllipsis(row: Row): Row {
	const last = row[row.length - 1]!;
	// The spaces make it too long for its own width, so shorten() cuts it and adds the ….
	return [...row.slice(0, -1), { ...last, text: shorten(last.text + '  ', last.text.length) }];
}

// ---- the stages
// Where nothing else limits it, a very long line still ends somewhere.
const MAX_STAGE_ROWS = 99;

// The line's stages with what each one took: tries, and cost. maxRows: how many rows there is room for.
export function stagesRows(
	context: DrawContext,
	item: Item,
	detail: Detail | undefined,
	width: number,
	maxRows = MAX_STAGE_ROWS,
): Row[] {
	const { palette, data } = context;
	const line = data.lines.find((candidate) => candidate.id === item.line);
	if (!line?.stages.length) return [];
	const current = line.stages.findIndex((stage) => stage.id === item.stage);
	const rows = line.stages.map((stage, index) => stageRow(item, detail, stage, index === current, width, palette));

	// Tries on stages that were since taken off the line still count.
	const removed = Object.entries(detail?.work ?? {}).filter(([id]) => !line.stages.some((stage) => stage.id === id));
	if (removed.length) {
		const tries = removed.reduce((sum, [, work]) => sum + work[0], 0);
		const cost = removed.reduce((sum, [, work]) => sum + work[1], 0);
		const triesSpan = { text: countLabel(tries, 'try', 'tries'), colour: palette.muted };
		const title = { text: '  Earlier stages', colour: palette.muted };
		rows.push(spreadRow([title], [triesSpan, costSpan(cost, palette.muted)], width));
	}

	if (rows.length <= maxRows) return rows;
	// The stage it stands on stays in view, with the one before it.
	const from = Math.max(0, Math.min(current - 1, rows.length - maxRows + 1));
	const shown = rows.slice(from, from + maxRows - 1);
	const notShown = countLabel(rows.length - shown.length, 'other stage');
	return [...shown, [{ text: `  and ${notShown}`, colour: palette.muted }]];
}

function stageRow(
	item: Item,
	detail: Detail | undefined,
	stage: Stage,
	isCurrent: boolean,
	width: number,
	palette: Palette,
): Row {
	const [tries, cost] = detail?.work[stage.id] ?? [0, 0];
	const hasPassed = !!detail?.passed.includes(stage.id);
	const right: Row = [];
	if (tries) {
		// One try is what everyone expects, so only more than one is said.
		right.push({ text: tries > 1 ? countLabel(tries, 'try', 'tries') : '', colour: palette.muted });
		right.push(costSpan(cost, isCurrent ? palette.text : palette.muted));
	}
	const title = shorten(stage.title, Math.max(6, width - 3 - rowWidth(right)));
	if (isCurrent) {
		const { mark, colour } = STATE[item.state]!;
		const left = [
			{ text: `${mark} `, colour: palette[colour] },
			{ text: title, colour: palette.primary, bold: true },
		];
		return spreadRow(left, right, width);
	}
	const titleColour = hasPassed || tries ? palette.softText : palette.muted;
	return spreadRow([stageMark(hasPassed, tries > 0, palette), { text: title, colour: titleColour }], right, width);
}

function stageMark(hasPassed: boolean, wasTried: boolean, palette: Palette): Span {
	if (hasPassed) return { text: '✓ ', colour: palette.success };
	if (wasTried) return { text: '✕ ', colour: palette.danger };
	return { text: '○ ', colour: palette.border };
}

const costSpan = (cost: number, colour: string): Span => ({
	text: (cost ? formatDollars(cost) : '-').padStart(9),
	colour,
});
