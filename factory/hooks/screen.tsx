// The terminal layout: where keys and clicks come in, and the frame around each screen. One layout serves the side panel and
// the full window: with enough width the list stands beside the item, otherwise above it.
// The screen is built as rows of coloured text, so every click lands on exactly what is drawn.
import type { Data, Detail, Nav, Press, View } from '../types';
import { betaBadge, firstTimeTips } from './actions';
import type { DrawContext } from './item-summary';
import { prose, titleRow } from './prose';
import { buttonRow, fitRow, fitRows, makeClickable, mergeSpans, spreadRow } from './rows';
import type { Row } from './rows';
import { decisionRows } from './screen-decision';
import { helpRows } from './screen-help';
import { itemRows, readerRows } from './screen-item';
import { linesRows } from './screen-lines';
import { emptyListRows, listRows } from './screen-list';
import { START, click, place, step } from './step';
import type { Act } from './step';
import { countLabel, formatAge, nameFromEmail, shorten, startThatFits } from './text';
import { DARK, LIGHT } from './theme';
import type { Palette } from './theme';
import { leftOutNotice, missingPartNames, needsMeCount, openItemCount } from './work';

// This file is a module of its own: Claude Code runs it apart from the rest of the panel. Props come in, and surface.post()
// is the only way back: pressTerminal() in presses.ts gets what is posted.
type Props = { data: Data; details: Record<string, Detail>; view: View; nav: Nav; press: Press };

// surface is any: Claude Code's types do not describe what it gives to a module that draws.
export default function Screen({ data, details, view, nav: sharedNav, press }: Props, surface: any) {
	const palette = view.light ? LIGHT : DARK;
	const width: number = surface.columns || 100;
	const height: number = surface.rows || 40;
	const clock = typeof Date !== 'undefined' && Date.now ? Date.now() : data.at;
	// There are two copies of nav. The drawing's own is in surface.state: a key changes it at once. The shared one is in the
	// panel's state, and follows when the post has been handled. The own copy wins, so quick keys do not wait for that. The
	// shared one counts when this drawing has none yet, or when its own is of someone else: what they were typing is not for
	// the next person.
	let nav: Nav = surface.state?.who === data.key ? surface.state : sharedNav;

	const draw = () => {
		const context: DrawContext = {
			palette,
			data,
			details,
			nav,
			place: place(nav, data),
			width,
			height,
			view,
			isWide: width >= 100,
			mostRows: 0,
			now: Math.max(data.at, clock),
		};
		// Drawing also sets mostRows, so it comes first.
		const rows = screenRows(context);
		return { rows, mostRows: context.mostRows };
	};
	let drawn = draw();

	// The last thing that the keys of this frame asked for. Of all posts of one frame only the last arrives, so a key that
	// asks for nothing passes on what an earlier one asked.
	let act: Act | null = null;
	// seen: how many keys of the side panel are taken in after this press.
	const pressKey = (key: string, seen = nav.seen, isClick = false) => {
		const from = isClick ? click(nav, key) : nav;
		const next = step(from, key, data, details, drawn.mostRows, view);
		const doesNothing = next.s === nav && !next.act;
		// A key from the side panel is counted even when it does nothing. If not, the next drawing would press it again.
		const isFromSidePanel = seen !== nav.seen;
		if (doesNothing && !isFromSidePanel) return;
		nav = { ...next.s, seen, who: data.key };
		surface.setState(nav);
		act = next.act ?? act;
		const selected = nav.tab === 2 ? undefined : place(nav, data).it;
		surface.post({ nav, sel: selected?.id ?? '', act });
	};

	// Beside the chat, register.tsx hears the keys and passes them on in press. Here each one is pressed once. If more came
	// than were kept, the whole burst is dropped: half of it could mean something else.
	const missed = press.n - nav.seen;
	if (missed > press.keys.length) {
		nav = { ...nav, seen: press.n, who: data.key };
		surface.setState(nav);
	} else if (missed > 0) {
		for (const key of press.keys.slice(-missed)) {
			pressKey(key, nav.seen + 1);
			drawn = draw();
		}
	}

	surface.onKey((event: { key: string; ctrl?: true; meta?: true }) => {
		if (event.ctrl || event.meta) return;
		pressKey(isPastedText(event.key) ? `text:${event.key}` : event.key);
	});
	surface.onPointer((event: { type: string; x: number; y: number; button?: string }) => {
		if (event.type !== 'up' || (event.button && event.button !== 'left')) return;
		const key = keyAt(drawn.rows[event.y] ?? [], event.x);
		if (!key) return;
		// A click ends the search first, as enter does.
		if (nav.mode === 'search') {
			pressKey('return');
			drawn = draw();
		}
		pressKey(key, nav.seen, true);
	});

	return drawRows(drawn.rows, palette, width, height, surface.elements);
}

// elements is any for the same reason as surface.
function drawRows(rows: Row[], palette: Palette, width: number, height: number, elements: any) {
	const { Box, Text } = elements;
	return (
		<Box flexDirection="column" width={width} height={height} backgroundColor={palette.background}>
			{rows.map((row) => (
				<Text wrap="clip">
					{mergeSpans(row, palette).map((span) => (
						<Text
							color={span.colour ?? palette.text}
							{...(span.background === palette.background ? {} : { backgroundColor: span.background })}
							{...(span.bold ? { weight: 'bold' } : {})}
							{...(span.underline ? { underline: true } : {})}
						>
							{span.text.replace(/\u200b/g, '')}
						</Text>
					))}
				</Text>
			))}
		</Box>
	);
}

// ---- keys and clicks
const NAMED_KEY =
	/^(up|down|left|right|return|enter|tab|backspace|delete|insert|home|end|page ?up|page ?down|space|escape|clear|wheel ?up|wheel ?down|f\d{1,2})$/;

// A paste, or keys typed very fast, comes as one key with all of the text. It is only ever text: no part of it works as a key.
const isPastedText = (key: string) => [...key].length > 1 && !NAMED_KEY.test(key);

// The key that a click at this place in the row presses.
function keyAt(row: Row, column: number): string | undefined {
	let end = 0;
	for (const span of row) {
		end += span.text.length;
		if (column < end) return span.key;
	}
	return undefined;
}

// ---- the frame: tabs, notices, one screen, and the last row
function screenRows(context: DrawContext): Row[] {
	const { palette, width, height } = context;
	// Without the tabs, the blank row under them, and the last row.
	const middle = height - 3;
	const notices = noticeRows(context);
	const main = mainRows(context, Math.max(1, middle - notices.length));
	return [
		fitRow(topRow(context), width, palette.background),
		fitRow([], width, palette.background),
		...fitRows([...notices, ...main], width, middle, palette.background),
		fitRow(bottomRow(context), width, palette.background),
	];
}

// The screen for where the person is. room: how many rows it can have.
function mainRows(context: DrawContext, room: number): Row[] {
	const { palette, nav, place, width, isWide } = context;
	const inset = (rows: Row[], margin: number, insetWidth = width) =>
		rows.map((row) => fitRow([{ text: ' '.repeat(margin) }, ...row], insetWidth, palette.background));

	if (nav.hold || nav.mode === 'gone') return inset(decisionRows(context, Math.min(width - 6, 100), room), 3);
	if (nav.mode === 'help') return inset(helpRows(context, width - 6, room), 3);
	if (nav.tab === 2) return inset(linesRows(context, width - 2, room), 1);
	if (!place.it) return inset(emptyListRows(context, width - 6), 3);
	if (nav.read) return inset(readerRows(context, place.it, width - 4, room), 2);

	if (isWide) {
		const listWidth = Math.min(56, Math.floor(width * 0.36));
		const itemWidth = width - listWidth;
		const list = fitRows(listRows(context, listWidth, room, palette.raised), listWidth, room, palette.raised);
		const item = inset(itemRows(context, place.it, itemWidth - 6, room), 3, itemWidth);
		const right = fitRows(item, itemWidth, room, palette.background);
		return list.map((row, index) => [...row, ...right[index]!]);
	}

	// Each item has one row here. Each group has a title, and a blank row between it and the next.
	const wholeList = place.flat.length + place.groups.length * 2 - 1;
	const listHeight = Math.min(wholeList, room < 28 ? 4 : Math.floor(room * 0.3));
	const list = listRows(context, width, listHeight, palette.raised);
	return [
		...fitRows(list, width, listHeight, palette.raised),
		fitRow([], width, palette.background),
		...inset(itemRows(context, place.it, width - 4, room - listHeight - 1), 2),
	];
}

// ---- the first row: the tabs, and whose factory this is
function topRow(context: DrawContext): Row {
	const { data, width } = context;
	const isCountKnown = data.items.length > 0 && !data.missing.includes('items');
	const tabs = [
		...tab(context, 0, 'For you', needsMeCount(data)),
		...tab(context, 1, width < 46 ? 'All' : 'All work', isCountKnown ? openItemCount(data) : ''),
		...tab(context, 2, 'Lines', ''),
	];
	return spreadRow(tabs, whoseFactory(context), width);
}

function tab({ palette, nav }: DrawContext, index: number, title: string, count: string): Row {
	// One stage of a line shows a list of items, but it belongs to Lines.
	const isOpen = index === (nav.only ? 2 : nav.tab);
	const background = isOpen ? palette.primary : undefined;
	const key = String(index + 1);
	const colourOr = (colour: string) => (isOpen ? palette.onPrimary : colour);
	const row: Row = [
		{ text: ` ${key} `, colour: colourOr(palette.muted), background, key },
		{ text: `${title} `, colour: colourOr(palette.softText), background, bold: isOpen, key },
	];
	if (count) {
		// What waits for this person stands out.
		const colour = colourOr(index === 0 ? palette.warning : palette.muted);
		row.push({ text: `(${count}) `, colour, background, bold: isOpen, key });
	}
	return [...row, { text: ' ' }];
}

function whoseFactory(context: DrawContext): Row {
	const { palette, data, view, width, isWide } = context;
	const badge = betaBadge(!!view?.acts);
	if (isWide) {
		const updated = ageOfData(context) < 60000 ? 'just now' : `${formattedAgeOfData(context)} ago`;
		const text = `${shorten(data.org, 28)}, ${nameFromEmail(data.me)}, updated ${updated}   ${badge} `;
		return [{ text, colour: palette.muted, key: 'g' }];
	}
	return width >= 72 ? [{ text: `${badge} `, colour: palette.muted }] : [];
}

// In milliseconds.
const ageOfData = ({ data, now }: DrawContext) => now - data.at;
const formattedAgeOfData = ({ data, now }: DrawContext) => formatAge(new Date(data.at).toISOString(), now);

// ---- the last row: a short message, or the keys that work here
function bottomRow(context: DrawContext): Row {
	const { palette, nav, view, width } = context;
	if (view?.note && !isLongMessage(context)) return [{ text: ` ${view.note}`, colour: messageColour(context) }];
	const help: Row = nav.mode ? [] : [{ text: '? help ', colour: palette.muted, key: '?' }];
	return spreadRow([{ text: ` ${keysThatWork(context)}`, colour: palette.muted }], help, width);
}

const isLongMessage = ({ view, width }: DrawContext) => (view?.note ?? '').length > width - 2;
const messageColour = ({ view, palette }: DrawContext) => (view?.bad ? palette.warning : palette.success);

function keysThatWork({ nav, width, isWide }: DrawContext): string {
	const isNarrow = width < 60;
	if (nav.hold || nav.mode === 'gone' || nav.mode === 'help') return '';
	if (nav.mode === 'search') return 'enter keep   ← clear';
	if (nav.read) return '↑↓ scroll   space next page   ← back';
	if (nav.tab === 2 && !nav.only)
		return `↑↓ line   ←→ stage   ${isWide ? 'enter see the work   ' : ''}s sort${isNarrow ? '' : '   / search'}`;

	let more = '';
	if (nav.only || nav.q) more = '   ← back';
	else if (nav.tab === 1) more = `   d ${nav.old ? 'all' : 'over 2 days'}`;
	return `${isNarrow ? '' : '↑↓ move   '}enter read${more}   / search`;
}

// ---- notices, between the tabs and the screen
function noticeRows(context: DrawContext): Row[] {
	const { palette, data, nav, view, width, height } = context;
	const textWidth = width - 2;
	const rows: Row[] = [];
	const addNotice = (notice: Row[]) => rows.push(...notice.map((row): Row => [{ text: ' ' }, ...row]), []);

	if (isLongMessage(context)) rows.push(...wholeMessage(context), []);
	const isOld = ageOfData(context) > 4 * 60 * 1000;
	if (data.error || isOld) {
		// Old numbers are never shown as if they were new, at any width.
		const reason = data.error ? 'Port is not answering.' : 'Not refreshed lately.';
		const text = `${reason} This is from ${formattedAgeOfData(context)} ago. Press g to try again.`;
		addNotice(makeClickable(prose(text, textWidth, palette, palette.danger), 'g'));
	}
	// Without the items the list says so itself, but Lines does not.
	if (data.missing.some((part) => part !== 'items') || (data.missing.length && nav.tab === 2)) {
		const text = `You can’t see ${missingPartNames(data)}, so some names and progress are missing. A Port admin can allow it. Press m to copy a message for them.`;
		addNotice(makeClickable(prose(text, textWidth, palette, palette.warning), 'm'));
	}
	const leftOut = leftOutNotice(data);
	if (leftOut && nav.tab > 0) addNotice(prose(leftOut, textWidth, palette, palette.muted).slice(0, height < 30 ? 1 : 3));
	if (view?.tips && !nav.mode && height >= 24) {
		const tips = firstTimeTips(false, view.acts).map((tip, index) => `${index + 1}. ${tip}`);
		const tipRows = tips.flatMap((tip) => prose(tip, width - 3, palette, palette.softText));
		rows.push(titleRow(' New here?', palette));
		addNotice([...tipRows, buttonRow(palette, 'x', 'Got it')]);
	}
	const filter = filterRow(context);
	return filter ? [...rows, filter, []] : rows;
}

// A message that does not fit on the last row, such as a link to copy by hand, is shown whole.
function wholeMessage(context: DrawContext): Row[] {
	const rows: Row[] = [];
	let rest = context.view?.note ?? '';
	while (rest) {
		const start = startThatFits(rest, context.width - 2);
		rows.push([{ text: ` ${start}`, colour: messageColour(context) }]);
		rest = rest.slice(start.length);
	}
	return rows;
}

// What the list is limited to: a search, one stage of a line, or what has waited for long.
function filterRow({ palette, nav, place }: DrawContext): Row | undefined {
	if (nav.tab === 1 && (nav.mode === 'search' || nav.q))
		return [
			{ text: ' / ', colour: palette.muted, key: '/' },
			{ text: nav.q, colour: palette.text, bold: true, key: '/' },
			{ text: nav.mode === 'search' ? '▏' : '', colour: palette.primary },
			{ text: `  ${countLabel(place.flat.length, 'match', 'matches')}`, colour: palette.muted },
		];
	if (nav.only) {
		const { line, stage } = nav.only;
		const lane = place.lanes.find((candidate) => candidate.line.id === line);
		const stageTitle = lane?.stages.find((candidate) => candidate.id === stage)?.title ?? 'not started';
		return [
			{ text: ' ← Lines ', colour: palette.text, key: 'left' },
			{ text: ` ${lane?.line.title}, ${stageTitle}`, colour: palette.muted },
		];
	}
	if (nav.old && nav.tab === 1)
		return [
			{ text: ` Waiting over 2 days: ${place.flat.length} `, colour: palette.warning, bold: true },
			{ text: ' d shows all', colour: palette.muted, key: 'd' },
		];
	return undefined;
}
