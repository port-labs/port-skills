// The terminal layout. One screen for the side panel and the full window: wide puts the list beside the item, narrow puts it above.
// The screen is built as rows of coloured text, so every click lands on exactly what is drawn.
import type { Data, Detail, Item, Nav, Press, View } from '../types';
import {
	ACTION_KEY,
	ACTION_LABEL,
	ACTION_NOTE,
	ACTIONS_OFF,
	betaBadge,
	confirmationText,
	DECIDES,
	firstTimeTips,
	lineOffers,
	offers,
	portButtonLabel,
} from './actions';
import { itemCost, itemFacts, itemSituation } from './item-summary';
import type { DrawContext } from './item-summary';
import { buttonRow, fitRow, fitRows, makeClickable, mergeSpans, rowWidth, spreadRow, wrapButtons } from './rows';
import type { Row, Span } from './rows';
import {
	countLabel,
	formatAge,
	formatDollars,
	formatDuration,
	linkName,
	nameFromEmail,
	padToWidth,
	shorten,
	startThatFits,
	wrapText,
} from './text';
import { DARK, LIGHT, STATE, STATE_ORDER } from './theme';
import type { Palette } from './theme';
import {
	averageCost,
	countInState,
	findLines,
	isAgentRun,
	isEverythingRead,
	isLiveLane,
	LANE_SORTS,
	leftOutNotice,
	lineName,
	MAYBE_MORE_FOR_YOU,
	missingPartNames,
	needsMeCount,
	nextStage,
	notShownCount,
	openCountInState,
	openItemCount,
	slotsHeld,
	waitingOnNames,
	waitingOnText,
	waitingSince,
	whyQueued,
} from './work';
import type { Lane } from './work';
import { START, click, place, step } from './step';
import type { Act } from './step';
type Props = { data: Data; details: Record<string, Detail>; view: View; nav: Nav; press: Press };
// Port's text is markdown. Only its marks are styled: globs, sums, code, link addresses and spacing in code stay exactly as written.
const ON = '\uf8f0',
	OFF = '\uf8f1';
type Bit = { t: string; w: boolean; code: boolean };
export function bits(line: string, bold = false, all = line): Bit[] {
	const code: string[] = [];
	const low = all.toLowerCase();
	let s = line.replace(/[\ue000-\uf8ff]/g, '□').replace(/(?<!`)(`{1,9})([^`]{1,999})\1(?!`)/g, (_, _q, c) => {
		code.push(c);
		return String.fromCharCode(0xe000 + code.length - 1);
	});
	s = s
		.replace(/(!?)\[([^\]\[]{0,500})\]\(([^)\s]{1,999})(?:\s[^)]{0,300})?\)/g, (_, pic, a, b) =>
			pic ? `Image: ${a} (${b})` : !a || a === b ? b : `${a} (${b})`,
		)
		.replace(/<br\s*\/?>/gi, ' ')
		.replace(/<(\/?)(p|div|details|summary|sub|sup|b|i)>/gi, (tag, shut, n) =>
			low.includes(`<${shut ? '' : '/'}${n.toLowerCase()}>`) ? '' : tag,
		)
		.replace(/(?<![\w*/.])\*\*(?=[^\s*/])(.{1,999}?)(?<=[^\s*])\*\*(?![\w*/])/g, `${ON}$1${OFF}`)
		.replace(/(?<![^\s(“"'])\*([\p{L}\p{N}](?:[\p{L}\p{N} ’',-]*[\p{L}\p{N}])?)\*(?![\p{L}\p{N}*/(]|\.\w)/gu, '$1');
	const out: Bit[] = [];
	let w = bold,
		t = '';
	const flush = () => {
		if (t) out.push({ t, w, code: false });
		t = '';
	};
	for (const c of s) {
		const n = c.charCodeAt(0);
		if (c === ON || c === OFF) {
			flush();
			w = bold || c === ON;
		} else if (n >= 0xe000 && n < 0xf8f0) {
			flush();
			out.push({ t: code[n - 0xe000]!, w, code: true });
		} else t += c;
	}
	flush();
	return out;
}
function prose(md: string, w0: number, p: Palette, c = p.softText): Row[] {
	const w = Math.max(6, w0),
		out: Row[] = [],
		lines = md
			.replace(/\n{3,}/g, '\n\n')
			.replace(/^\n+|\s+$/g, '')
			.split('\n'),
		gap = () => {
			if (out.length && rowWidth(out[out.length - 1]!)) out.push([]);
		};
	let code = '';
	lines.forEach((raw, at) => {
		const open = /^\s*(`{3,}|~{3,})\s*([^`]*)$/.exec(raw),
			shut = /^\s*(`{3,}|~{3,})\s*$/.exec(raw)?.[1];
		if (!code && open) {
			code = open[1]!;
			if (open[2]!.startsWith('mermaid'))
				out.push([{ text: 'Diagram, as its source text. Open the item in Port to see it drawn.', colour: p.muted }]);
			if (/^$|^[a-z\d+#.-]{1,12}\s*$|^mermaid\s*$/.test(open[2]!)) return;
			raw = open[2]!;
		} // words after the fence are text, not a language
		if (code && shut && shut[0] === code[0] && shut.length >= code.length) {
			code = '';
			return;
		}
		if (code) {
			let t = raw;
			do {
				const q = startThatFits(t, w - 2) || t.slice(0, 1);
				out.push([
					{ text: '│ ', colour: p.border },
					{ text: q, colour: p.text },
				]);
				t = t.slice(q.length);
			} while (t);
			return;
		}
		if (!raw.trim()) return gap();
		if (
			/^[\s:|-]+$/.test(raw) &&
			raw.includes('|') &&
			raw.includes('-') &&
			lines[at - 1]?.includes('|') &&
			!lines[at - 2]?.includes('|')
		)
			return; // only the rule under a table's first row
		const head = /^#+\s+(.*)/.exec(raw) ?? /^\*\*([^*]+)\*\*\s*$/.exec(raw),
			item = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(raw),
			lead = Math.min(12, /^\s*/.exec(raw)![0].length);
		if (head) gap();
		// A heading with only another heading under it is a label, not a second title.
		const label = !!head && /^(#+\s|\*\*[^*]+\*\*\s*$)/.test(lines.slice(at + 1).find((l) => l.trim()) ?? '');
		const mark = item
				? ' '.repeat(Math.min(6, lead)) + (/\d/.test(item[2]!) ? item[2] + ' ' : '• ')
				: head
					? ''
					: ' '.repeat(lead),
			hang = Math.min(mark.length, Math.floor(w / 2));
		let row: Row = mark ? [{ text: mark, colour: p.muted }] : [],
			n = mark.length,
			space = 0,
			group: Bit[] = [];
		const next = () => {
			out.push(row);
			row = hang ? [{ text: ' '.repeat(hang) }] : [];
			n = hang;
			space = 0;
		};
		const put = () => {
			// one word, which may change style inside
			const size = group.reduce((q, x) => q + x.t.length, 0);
			if (n > hang && n + space + size > w) next();
			if (space && n > hang) {
				row.push({ text: ' '.repeat(space) });
				n += space;
			}
			space = 0;
			for (const x of group)
				for (let t = x.t; t;) {
					if (n >= w) next();
					const q = startThatFits(t, w - n) || (n > hang ? '' : t.slice(0, 2));
					if (!q) {
						next();
						continue;
					}
					row.push({ text: q, colour: x.w || x.code ? p.text : c, bold: x.w && !label });
					n += q.length;
					t = t.slice(q.length);
				}
			group = [];
		};
		for (const x of bits(head ? head[1]! : item ? item[3]! : raw.trim(), !!head, md))
			for (const t of x.t.split(/(\s+)/)) {
				if (!t) continue;
				if (/^\s+$/.test(t)) {
					if (group.length) put();
					space = x.code ? t.length : 1;
				} else group.push({ ...x, t });
			}
		if (group.length) put();
		out.push(label ? row.map((x) => ({ ...x, colour: p.muted })) : row);
	});
	return out;
}
// The line's stages with what each one took: tries, and cost. The stage it stands on carries the item's own mark.
function stages(q: DrawContext, it: Item, x: Detail | undefined, w: number, most = 99): Row[] {
	const { palette: p, data: d } = q,
		line = d.lines.find((l) => l.id === it.line),
		at = line?.stages.findIndex((y) => y.id === it.stage) ?? -1;
	if (!line?.stages.length) return [];
	const rows = line.stages.map((y, n): Row => {
		const [tries, cost] = x?.work[y.id] ?? [0, 0],
			here = n === at,
			ok = !here && !!x?.passed.includes(y.id),
			{ mark: g, colour: c } = STATE[it.state]!;
		const right: Row = tries
			? [
					{ text: tries > 1 ? countLabel(tries, 'try', 'tries') : '', colour: p.muted },
					{ text: (cost ? formatDollars(cost) : '-').padStart(9), colour: here ? p.text : p.muted },
				]
			: [];
		return spreadRow(
			[
				{
					text: here ? `${g} ` : ok ? '✓ ' : tries ? '✕ ' : '○ ',
					colour: here ? p[c] : ok ? p.success : tries ? p.danger : p.border,
				},
				{
					text: shorten(y.title, Math.max(6, w - 3 - rowWidth(right))),
					colour: here ? p.primary : ok || tries ? p.softText : p.muted,
					bold: here,
				},
			],
			right,
			w,
		);
	});
	// Tries on stages that were since taken off the line still count.
	const gone = Object.entries(x?.work ?? {}).filter(([id]) => !line.stages.some((y) => y.id === id)),
		sum = (n: 0 | 1) => gone.reduce((t, [, y]) => t + y[n], 0);
	if (gone.length)
		rows.push(
			spreadRow(
				[{ text: '  Earlier stages', colour: p.muted }],
				[
					{ text: countLabel(sum(0), 'try', 'tries'), colour: p.muted },
					{ text: (sum(1) ? formatDollars(sum(1)) : '-').padStart(9), colour: p.muted },
				],
				w,
			),
		);
	if (rows.length <= most) return rows;
	const from = Math.max(0, Math.min(at - 1, rows.length - most + 1)),
		show = rows.slice(from, from + most - 1);
	return [...show, [{ text: `  and ${countLabel(rows.length - show.length, 'other stage')}`, colour: p.muted }]];
}
// The full window keeps both beside the text.
function side(q: DrawContext, it: Item, x: Detail | undefined, w: number, h: number): Row[] {
	const { palette: p } = q,
		t = (a: string): Row => [{ text: a, colour: p.text, bold: true }],
		f = itemFacts(q, it, x, w),
		st = stages(q, it, x, w, Math.max(4, h - f.length - 4));
	return [...(st.length ? [t('Stages'), ...st, []] : []), t('Facts'), ...f].slice(0, h);
}
const SIDE = 36;
// Two columns when there is room: the text at a readable width, then the stages and facts.
const beside = (main: Row[], right: Row[], w: number, p: Palette): Row[] =>
	Array.from({ length: Math.max(main.length, right.length) }, (_, n) => [
		...fitRow(main[n] ?? [], w, p.background),
		{ text: ' │ ', colour: p.border },
		...(right[n] ?? []),
	]);

// Everything there is to read about an item, most useful first for what this person has to do.
function reading(q: DrawContext, it: Item, x: Detail | undefined, w: number, wide = false): Row[] {
	const { palette: p } = q,
		h = (t: string): Row => [{ text: t, colour: p.text, bold: true }],
		out: Row[] = [];
	const add = (t: string, rows: Row[]) => {
		if (rows.length) out.push(...(out.length ? [[]] : []), h(t), ...rows);
	};
	if (!x) return [[{ text: 'Reading the details from Port…', colour: p.muted }]];
	if (x.error)
		return [h('Port did not return the details'), ...prose(x.error, w, p, p.muted), [], buttonRow(p, 'g', 'Try again')];
	const told = [...x.runs].reverse().find((r) => r.why);
	if (it.state === 'ask' && told)
		add(
			'What was asked for last time',
			prose(told.why, w - 2, p, p.text).map((r) => [{ text: '▎ ', colour: p.warning }, ...r]),
		);
	if (it.state === 'failed') add('Why it stopped', prose(x.failed || it.reason || 'It left no reason.', w, p));
	if (x.ask?.kind === 'question')
		add('Questions', prose(x.ask.questions || 'Port did not return the questions. Open the item in Port.', w, p, p.text));
	if (it.state === 'ask' && x.ask?.review) out.push(...(out.length ? [[]] : []), ...prose(x.ask.review, w, p));
	// Each try, and why it did not pass.
	const tries = x.runs.slice(-8),
		history = tries.flatMap((r): Row[] => {
			const ok = r.outcome === 'success',
				open = !r.outcome,
				title =
					q.data.lines.find((l) => l.id === it.line)?.stages.find((y) => y.id === r.stage)?.title ??
					r.stage.replace(/_/g, ' ');
			const now = open && it.state !== 'running' ? STATE[it.state]! : STATE.running!,
				top: Row = [
					{ text: open ? `${now.mark} ` : ok ? '✓ ' : '✕ ', colour: open ? p[now.colour] : ok ? p.success : p.danger },
					{
						text: padToWidth(title + (r.n > 1 ? `, try ${r.n}` : ''), Math.max(8, Math.min(26, w - 30))),
						colour: p.softText,
					},
					{
						text: padToWidth(
							open ? (it.state === 'ask' ? ' needs answer' : ' open now') : ' ' + r.outcome.replace(/_/g, ' '),
							15,
						),
						colour: p.muted,
					},
					{ text: isAgentRun(r) && r.secs ? formatDuration(r.secs).padStart(5) : '     ', colour: p.muted },
					{ text: r.cost ? formatDollars(r.cost).padStart(8) : '', colour: p.muted },
				];
			const why =
				r.note && !(it.state === 'failed' && r === tries[tries.length - 1])
					? prose(r.note, w - 2, p, p.muted).filter((y) => rowWidth(y))
					: [];
			return [
				top,
				...why
					.slice(0, 2)
					.map((y, n): Row => [
						{ text: '  ' },
						...(n === 1 && why.length > 2
							? [
									...y.slice(0, -1),
									{ ...y[y.length - 1]!, text: shorten(y[y.length - 1]!.text + '  ', y[y.length - 1]!.text.length) },
								]
							: y),
					]),
			];
		});
	if (x.ran > tries.length)
		history.unshift([{ text: `  ${countLabel(x.ran - tries.length, 'earlier try', 'earlier tries')}`, colour: p.muted }]);
	const past = () => {
		if (!wide) add('Stages', stages(q, it, x, Math.min(w, 60)));
		add(
			`Work so far: ${countLabel(x.ran, 'stage run')}${x.agentSecs ? `, ${formatDuration(x.agentSecs)} of agent work` : ''}, ${formatDollars(itemCost(it, x))}`,
			history,
		);
		if (!wide) add('Facts', itemFacts(q, it, x, Math.min(w, 60)));
	};
	if (it.state !== 'ask') past();
	for (const t of x.texts) add(t.name, prose(t.text, w, p));
	if (x.request) add('Original request', prose(x.request, w, p, p.muted));
	if (it.state === 'ask') past();
	return out;
}

// The question before something is sent: write a reason, answer, or say yes. It has the whole screen, so nothing else can be pressed by mistake.
function decision(q: DrawContext, w: number, h: number): Row[] {
	const { palette: p, nav: s, data: d, details: det } = q,
		t = (a: string): Row => [{ text: a, colour: p.text, bold: true }],
		say = (a: string, c = p.softText) => wrapText(a, w).map((r): Row => [{ text: r, colour: c }]);
	q.mostRows = 0;
	if (s.mode === 'gone' || !s.hold)
		return [
			t('This changed in Port'),
			...say('It is not the same any more as what you read. Nothing was sent.'),
			[],
			buttonRow(p, 'return', 'Look again', 'primary'),
		];
	const x = det[s.hold.id],
		to = confirmationText(s.hold, s, d, x),
		words = ACTION_NOTE[s.hold.verb],
		form = x?.ask?.form ?? [],
		ask = form[s.picks.length];
	// What is being written keeps its end in view.
	const typed = () => {
		const r = say(s.note, p.text),
			room = Math.max(1, Math.min(8, h - 8)),
			show = r.slice(-room),
			last = show.pop() ?? [];
		return [...show, [...last, { text: '▏', colour: p.primary }]].map((y): Row => [{ text: '▎ ', colour: p.info }, ...y]);
	};
	let body: Row[], act: Row[];
	if (s.mode === 'note' && words) {
		body = [
			...say(`${ACTION_LABEL[s.hold.verb]}: ${to.name}`, p.text),
			...say(words.question, p.muted),
			...say('Type it here: a paste goes to the chat.', p.muted),
			[],
			...typed(),
		];
		act = wrapButtons(
			[
				buttonRow(p, 'return', words.isRequired && !s.note.trim() ? 'Write a reason first' : 'Next', 'primary'),
				buttonRow(p, '←', 'Back', 'secondary', 'left'),
			],
			w,
		);
	} else if (s.mode === 'form' && ask) {
		const own = s.own || !ask.options.length;
		body = [
			...say(to.name, p.text),
			[{ text: `Question ${s.picks.length + 1} of ${form.length}`, colour: p.muted }],
			[],
			...say(ask.ask, p.text),
			[],
			...(own
				? typed()
				: [...ask.options, 'Something else'].flatMap((o, n): Row[] =>
						makeClickable(
							wrapText(o, w - 5)
								.map((r): Row => [{ text: r, colour: n === s.cur ? p.primary : p.softText }])
								.map((r, m): Row => [
									{ text: n === s.cur && !m ? '▌ ' : '  ', colour: p.primary },
									{ text: m ? '   ' : `${n < 9 ? n + 1 : ' '}  `, colour: p.muted },
									...r,
								]),
							`pick:${n}`,
						),
					)),
		];
		act = wrapButtons(
			[
				buttonRow(p, 'return', own ? (s.note.trim() ? 'Next' : 'Write an answer first') : 'Choose', 'primary'),
				buttonRow(p, '←', 'Back', 'secondary', 'left'),
			],
			w,
		);
	} else {
		body = [t(to.title), ...say(to.name, p.text), [], ...to.paragraphs.flatMap((a) => [...say(a), []])];
		act = wrapButtons(
			[buttonRow(p, 'y', to.yesLabel, 'primary', 'yes'), buttonRow(p, 'n', 'No, go back', 'secondary', 'no')],
			w,
		);
	}
	if (s.mode === 'sure' && d.error) {
		body.unshift(...say('Port is not answering now. You can confirm when it does.', p.warning), []);
		act = [buttonRow(p, 'n', 'No, go back', 'secondary', 'no')];
	}
	// Nothing is confirmed that was not on screen: when it does not fit, yes waits until the end was reached.
	const fits = Math.max(1, h - act.length - 1),
		over = body.length > fits,
		room = over ? Math.max(1, fits - 1) : fits,
		on = body.findIndex((r) => r[0]?.text === '▌ ');
	q.mostRows = over ? body.length - room : 0;
	const from = !over
		? 0
		: s.mode === 'sure'
			? Math.min(s.scroll, q.mostRows)
			: on < 0
				? q.mostRows
				: Math.max(0, Math.min(q.mostRows, on - Math.floor(room / 2)));
	if (s.mode === 'sure' && !d.error && from < q.mostRows)
		act = wrapButtons(
			[buttonRow(p, '↓', 'Read on first', 'primary', 'down'), buttonRow(p, 'n', 'No, go back', 'secondary', 'no')],
			w,
		);
	return [
		...body.slice(from, from + room),
		...(over
			? [
					[
						{
							text:
								s.mode === 'sure'
									? `↑↓ ${from + 1} to ${Math.min(body.length, from + room)} of ${body.length} lines`
									: 'Not everything fits. Make the panel larger to read it all.',
							colour: p.warning,
						},
					],
				]
			: []),
		[],
		...act,
	];
}
function choices(q: DrawContext, it: Item, x: Detail | undefined, w: number): Row[] {
	const { palette: p } = q;
	const can = offers(q.data, it, x, q.view ?? ACTIONS_OFF);
	return wrapButtons(
		[
			...can.map((y, n) =>
				buttonRow(
					p,
					ACTION_KEY[y],
					y === 'approve' && !q.nav.read ? 'Read and approve' : ACTION_LABEL[y],
					n ? 'secondary' : 'primary',
				),
			),
			buttonRow(p, 'o', can.length ? 'Open in Port' : portButtonLabel(it, x), can.length ? 'secondary' : 'primary'),
			buttonRow(p, 'c', 'Ask Claude'),
			...(x?.pr ? [buttonRow(p, 'v', linkName(x.pr).split(', ')[0]!)] : []),
			...(x?.link ? [buttonRow(p, 'l', linkName(x.link.url, x.link.name))] : []),
			buttonRow(p, 'y', 'Copy link'),
		],
		w,
	);
}

function item(q: DrawContext, it: Item, w0: number, h: number): Row[] {
	const { palette: p, data: d, details: det } = q,
		x = det[it.id],
		two = w0 >= 100,
		w = two ? Math.min(w0 - SIDE - 3, 104) : Math.min(w0, 104),
		line = d.lines.find((l) => l.id === it.line),
		{ mark: g, label: word, colour: c } = STATE[it.state]!,
		tight = h < 24;
	const at = line?.stages.findIndex((q) => q.id === it.stage) ?? -1,
		n = line?.stages.length ?? 0,
		seg = Math.max(2, Math.min(16, Math.floor(w / Math.max(1, n)))),
		next = nextStage(line, it);
	const passed = (id: string) => !!x?.passed.includes(id),
		name: Row[] = [];
	for (let t = it.title; t && name.length < 2;) {
		let c = name.length ? shorten(t, w) : startThatFits(t, w);
		if (!name.length && t.length > w && c.lastIndexOf(' ') > w / 2) c = c.slice(0, c.lastIndexOf(' '));
		name.push([{ text: c, colour: p.text, bold: true }]);
		t = t.slice(c.length).trimStart();
	}
	const sit = itemSituation(q, it, x),
		full = reading(q, it, x, w, two),
		act = choices(q, it, x, w),
		wrapped = sit.lines.flatMap((r): Row[] =>
			rowWidth(r) > w
				? r.length === 2 && r[0]!.text.length === 11
					? prose(r[1]!.text, w - 11, p, r[1]!.colour)
							.slice(0, tight ? 2 : 4)
							.map((y, m) => [m ? { text: ' '.repeat(11) } : r[0]!, ...y])
					: prose(r.map((y) => y.text).join(''), w, p, r[0]!.colour ?? p.muted).slice(0, tight ? 2 : 4)
				: [r],
		);
	// When there is no room for the text under the buttons, the start of the reason goes above them.
	const reason =
		x && !x.error && it.state === 'failed'
			? prose(x.failed || it.reason, w, p)
					.filter((r) => rowWidth(r))
					.slice(0, 2)
			: [];
	const spent = x && itemCost(it, x) ? `, ${formatDollars(itemCost(it, x))} so far` : '';
	const small = reason.length > 0 && h - act.length - wrapped.length - name.length - (tight ? 0 : 1) - 5 < 5;
	const head: Row[] = [
		[
			{ text: `${g} ${word}`, colour: p[c], bold: true },
			{ text: ` for ${formatAge(it.since, q.now)}`, colour: p.muted },
			...(it.by
				? [
						{
							text: `, requested by ${it.by.toLowerCase() === d.me.toLowerCase() ? 'you' : nameFromEmail(it.by)}`,
							colour: p.muted,
						},
					]
				: []),
		],
		...name,
		...(tight ? [] : [[]]),
		...(n
			? [
					(line?.stages ?? []).map((y, m) => ({
						text: (m === at || passed(y.id) ? '━' : '─').repeat(seg - 1) + ' ',
						colour: m === at ? p[c] : passed(y.id) ? p.success : p.border,
					})),
				]
			: []),
		[
			{ text: `${lineName(d, it)}: `, colour: p.muted },
			{ text: it.stageTitle || 'not started', colour: p.softText },
			{
				text:
					at < 0
						? ''
						: `, stage ${at + 1} of ${n}${next && (two || !spent) ? `, then ${next.title}` : ''}${two ? '' : spent}`,
				colour: p.muted,
			},
		],
		[],
		...wrapText(sit.headline, w).map((t): Row => [{ text: t, colour: p.text, bold: true }]),
		...(small ? [...wrapped.slice(0, 2), ...reason] : wrapped),
		[],
	];
	const top = [...head.slice(0, Math.max(1, h - act.length)), ...act],
		room = h - top.length - 1;
	const out = (rows: Row[]) => (two ? beside(rows, side(q, it, x, SIDE, h), w, p) : rows);
	if (full.length <= room) return out([...top, [], ...full]);
	if (room < 3) return out(top);
	const rest = full.length - (room - 2);
	return out([
		...top,
		[],
		...full.slice(0, room - 2),
		[],
		[
			{ text: 'enter', colour: p.text, key: 'return' },
			{ text: ` to read all, ${countLabel(rest, 'more line')}`, colour: p.muted, key: 'return' },
		],
	]);
}

function reader(q: DrawContext, it: Item, w0: number, h: number): Row[] {
	const { palette: p, nav: s, details: det } = q,
		two = w0 >= 100,
		w = two ? Math.min(w0 - SIDE - 3, 104) : Math.min(w0, 104),
		x = det[it.id],
		rows = reading(q, it, x, w, two),
		act = choices(q, it, x, w),
		sit = itemSituation(q, it, x),
		room = Math.max(1, h - 4 - act.length);
	q.mostRows = Math.max(0, rows.length - room);
	const from = Math.min(s.scroll, q.mostRows),
		pct = q.mostRows ? `${Math.min(rows.length, from + room)} of ${rows.length} lines` : '';
	const main = [
		spreadRow(
			[
				{ text: '← ', colour: p.text, key: 'left' },
				{ text: shorten(it.title, w - 24), colour: p.text, bold: true, key: 'left' },
			],
			[{ text: pct, colour: p.muted }],
			w,
		),
		[],
		...fitRows(rows.slice(from, from + room), w, room, p.background),
		[{ text: '─'.repeat(w), colour: p.border }],
		[{ text: sit.headline, colour: p.text, bold: true }],
		...act,
	];
	return two ? beside(main, side(q, it, x, SIDE, h), w, p) : main;
}

function list(q: DrawContext, w: number, h: number, bg: string): Row[] {
	const { palette: p, data: d, place: v, isWide: wide, nav: s } = q,
		rows: Row[] = [],
		name = (i: Item) => lineName(d, i);
	let on = 0;
	const airy = wide && v.flat.length * 3 + v.groups.length * 2 <= h; // a blank row between items when they all fit
	for (const g of v.groups) {
		if (rows.length) rows.push([]);
		rows.push([
			{ text: `  ${g.title}`, colour: p.text, bold: true },
			{ text: ` ${g.items.length}`, colour: p.muted },
		]);
		for (const i of g.items) {
			const me = i === v.it,
				b = me ? p.hover : bg,
				{ mark: glyph, colour: c } = STATE[i.state]!;
			if (airy && i !== g.items[0]) rows.push([]);
			if (me) on = rows.length;
			const team = g.title.startsWith('Your team') ? `, ${waitingOnNames(i, d.me)[0]}` : '';
			rows.push(
				...makeClickable(
					[
						spreadRow(
							[
								{ text: me ? '▌' : ' ', colour: p.primary, background: b },
								{ text: `${glyph} `, colour: p[c], background: b },
								{ text: shorten(i.title, w - 10), colour: me ? p.primary : p.text, bold: me, background: b },
							],
							[{ text: formatAge(i.since, q.now) + ' ', colour: p.muted, background: b }],
							w,
						).map((y) => ({ ...y, background: b })),
					],
					`sel:${i.id}`,
				),
			);
			if (wide)
				rows.push(
					...makeClickable(
						[
							fitRow(
								[
									{ text: me ? '▌' : ' ', colour: p.primary, background: b },
									{
										text: `  ${shorten(`${i.stageTitle || 'Not started'}, ${name(i)}${team}`, w - 5)}`,
										colour: p.muted,
										background: b,
									},
								],
								w,
								b,
							),
						],
						`sel:${i.id}`,
					),
				);
		}
	}
	const from = Math.max(0, Math.min(rows.length - h, on - Math.floor(h / 2))),
		out = rows.slice(from, from + h);
	const firsts = (r: Row[]) => new Set(r.map((y) => y[0]?.key).filter(Boolean));
	if (from > 0 && on !== from)
		out[0] = [{ text: `  ↑ ${firsts(rows).size - firsts(rows.slice(from + 1)).size} more`, colour: p.muted }];
	if (from + h < rows.length)
		out[out.length - 1] = [
			{ text: `  ↓ ${firsts(rows).size - firsts(rows.slice(0, from + h - 1)).size} more`, colour: p.muted },
		];
	return out;
}

function empty(q: DrawContext, w: number): Row[] {
	const { palette: p, data: d, nav: s } = q,
		title = (t: string): Row => [{ text: t, colour: p.text, bold: true }],
		say = (t: string) => prose(t, Math.min(w, 80), p, p.muted);
	const at = findLines(d.lines, s.q)[0];
	if (s.tab === 1 && at)
		return [
			title(d.missing.includes('items') ? at.title : `${at.title} has no open work`),
			...say('It is one of your factory lines.'),
			[],
			buttonRow(p, 'return', 'Open the line', 'primary'),
		];
	if (s.tab === 1 && !s.q && !s.old && !s.only && !d.missing.includes('items'))
		return [
			title('Nothing is open in the factory'),
			...say('New work shows up here as soon as someone files it in Port.'),
			[],
			...wrapButtons([buttonRow(p, '3', 'See the lines', 'primary'), buttonRow(p, '1', 'For you')], w),
		];
	if (s.tab === 1 && !d.missing.includes('items'))
		return [
			title(s.q ? `Nothing matches “${s.q}”` : s.old ? 'Nothing has waited over 2 days' : 'No open work here'),
			...say(
				s.q
					? d.hidden || d.more.items
						? `Only the ${d.items.length} items loaded here were searched. Port may have more.`
						: 'Try a title, a person, a line or a stage.'
					: s.old
						? 'Everything open moved in the last two days.'
						: 'Everything on this stage has moved on.',
			),
			[],
			buttonRow(p, '←', s.q ? 'Clear the search' : s.old ? 'Show all work' : 'Back to Lines', 'secondary', 'left'),
		];
	if (d.missing.includes('items'))
		return [
			title('You can’t see work items here'),
			...say('Your Port role does not let you read them. A Port admin can allow it.'),
			[],
			...wrapButtons([buttonRow(p, 'm', 'Copy a message for your admin', 'primary'), buttonRow(p, '3', 'See the lines')], w),
		];
	if (!d.items.length)
		return [
			title('No open work in the factory'),
			...say('New work shows up here when someone adds it in Port.'),
			[],
			buttonRow(p, '3', 'See the lines', 'primary'),
		];
	const ask = openCountInState(d, 'ask');
	return [
		title(isEverythingRead(d) ? 'You’re all clear' : 'Nothing found for you'),
		...say(
			`${isEverythingRead(d) ? 'Nothing in the factory needs you.' : MAYBE_MORE_FOR_YOU} ${openItemCount(d)} ${openItemCount(d) === '1' ? 'item is' : 'items are'} open, and ${ask} ${ask === '1' ? 'waits' : 'wait'} for someone else’s answer.`,
		),
		[],
		...wrapButtons([buttonRow(p, '2', 'See all work', 'primary'), buttonRow(p, '3', 'See the lines')], w),
	];
}

const tally = (p: Palette, items: Item[], gap = '  ', lane?: Lane): Row =>
	STATE_ORDER.flatMap((s) => {
		const n = lane ? countInState(lane, s) : items.filter((i) => i.state === s).length;
		return n ? [{ text: `${STATE[s]!.mark}${n}${gap}`, colour: p[STATE[s]!.colour] }] : [];
	});
// A line is a track; the work stands at the stage where it is now. Each tile keeps its mark, so colour is never the only sign.
function track(q: DrawContext, l: Lane, w: number, on: boolean): Row {
	const { palette: p, place: v } = q,
		sw = Math.max(2, Math.floor(w / Math.max(1, l.stages.length)));
	return l.stages.flatMap((a): Row => {
		if (!a.items.length) return [{ text: '─'.repeat(sw), colour: p.border }];
		const by = STATE_ORDER.map((s) => [s, a.items.filter((i) => i.state === s)] as const).filter((y) => y[1].length),
			me = on && a.id === v.stage?.id,
			k = `at:${l.line.id}:${a.id}`,
			room = sw - 1 - (me ? 2 : 0);
		const face = (age: boolean) =>
				by.map(
					([s, i]) =>
						` ${STATE[s]!.mark}${i.length}${age && (s === 'ask' || s === 'failed') ? ' ' + formatAge(i[0]!.since, q.now) : ''} `,
				),
			fits = (f: string[]) => f.join('').length <= room;
		const long = [face(true), face(false)].find(fits),
			tile = (t: string, s: string): Span => ({
				text: t,
				background: p[STATE[s]!.colour],
				colour: p.onStatus,
				bold: true,
				key: k,
			});
		const tiles: Row = long
			? long.map((t, n) => tile(t, by[n]![0]))
			: [
					{
						...tile(startThatFits(`${STATE[by[0]![0]]!.mark}${by[0]![1].length}${by.length > 1 ? '+' : ''}`, sw), by[0]![0]),
						underline: me,
					},
				];
		const edge = (t: string): Row => (me && long ? [{ text: t, colour: p.primary }] : []),
			r = [...edge('▐'), ...tiles, ...edge('▌')];
		return [...r, { text: '─'.repeat(Math.max(0, sw - rowWidth(r))), colour: p.border }];
	});
}
function linesTab(q: DrawContext, w: number, h: number): Row[] {
	const { palette: p, place: v, isWide: wide, data: d, nav: s } = q,
		lane = v.lane;
	if (!lane)
		return (
			d.missing.includes('lines')
				? [
						[{ text: 'You can’t see factory lines here', colour: p.text, bold: true }],
						...prose('Your Port role does not let you read them. A Port admin can allow it.', w - 2, p, p.muted),
						[],
						buttonRow(p, 'm', 'Copy a message for your admin', 'primary'),
					]
				: [
						[{ text: 'No factory lines yet', colour: p.text, bold: true }],
						...prose('Create your first line in Port and it shows up here.', w - 2, p, p.muted),
					]
		).map((r): Row => [{ text: ' ' }, ...r]);
	const live = v.lanes.filter((l) => isLiveLane(l, d)),
		idle = v.lanes.filter((l) => !live.includes(l)),
		l = lane.line,
		st = v.stage,
		cw = w - 4,
		paused = l.status === 'paused';
	const slotW = 11,
		costW = w >= 110 ? 11 : 0,
		capW = w >= 116 ? 12 : 0,
		nameW = wide ? Math.max(24, Math.min(34, Math.floor(w * 0.22))) : w - 24,
		sort = LANE_SORTS[s.sort % LANE_SORTS.length]!.name,
		by = `Sort: ${sort}`,
		tw = w - nameW - slotW - costW - capW - 1;
	const full = (l: Lane) => l.line.max > 0 && l.line.held >= l.line.max,
		slots = (l: Lane): Span =>
			l.line.status === 'paused'
				? { text: '‖ paused', colour: p.warning }
				: { text: slotsHeld(d, l.line), colour: full(l) && l.items.some((i) => i.state === 'queued') ? p.warning : p.muted };
	const row = (l: Lane): Row[] => {
		const on = l === lane,
			b = on ? p.hover : p.background,
			k = `at:${l.line.id}`,
			name: Row = [
				{ text: on ? '▌ ' : '  ', colour: p.primary, key: k },
				{ text: padToWidth(l.line.title, nameW - 3) + ' ', colour: on ? p.primary : p.text, bold: on, key: k },
			],
			cost = l.line.done ? formatDollars(averageCost(l.line)) : '-',
			wait = waitingSince(l) ? formatAge(waitingSince(l), q.now) : '-',
			now: Span = l.line.status === 'paused' ? slots(l) : { ...slots(l), text: slotsHeld(d, l.line).replace(' of ', '/') };
		if (!wide) {
			// beside the chat: slots, and the wait or the cost, whichever the list is sorted by
			const last: Span = { text: (sort === 'average cost' ? cost : wait).padStart(8), colour: p.muted },
				cols: Row =
					w < 58
						? [sort === 'most urgent' || sort === 'fullest' ? { ...now, text: now.text.padStart(9) } : last]
						: [{ ...now, text: now.text.padStart(9) }, last],
				marks = tally(p, l.items, ' ', l);
			return [
				fitRow(
					spreadRow(
						[name[0]!, { ...name[1]!, text: shorten(l.line.title, w - 3 - rowWidth(marks) - rowWidth(cols)) }],
						[...marks, ...cols],
						w,
					),
					w,
					b,
				),
			];
		}
		const out = [
			fitRow(
				[
					...name,
					...fitRow(track(q, l, tw, on), tw + 1, b),
					{ ...slots(l), text: padToWidth(slots(l).text, slotW) },
					...(costW ? [{ text: padToWidth(cost, costW), colour: p.muted }] : []),
					...(capW ? [{ text: l.line.cap ? formatDollars(l.line.cap) : 'none', colour: p.muted }] : []),
				],
				w,
				b,
			),
		];
		if (!on || !l.stages.length) return out;
		const sw = Math.max(2, Math.floor(tw / l.stages.length)),
			n = l.stages.indexOf(st!); // the selected line names its stages
		out.push(
			fitRow(
				[
					{ text: ' '.repeat(nameW) },
					...(sw >= 11
						? l.stages.map((a): Span => ({
								text: padToWidth(' ' + a.title, sw - 1) + ' ',
								colour: a === st ? p.primary : p.muted,
								bold: a === st,
								key: a.items.length ? `${k}:${a.id}` : undefined,
							}))
						: st
							? [
									{ text: ' '.repeat(Math.max(0, Math.min(n * sw, tw - st.title.length - 2))) },
									{ text: '↑ ', colour: p.muted },
									{ text: st.title, colour: p.primary, bold: true },
								]
							: []),
				],
				w,
				b,
			),
		);
		return out;
	};
	// The buttons are placed first and never leave the screen; the list and the details share what is left.
	const pause = lineOffers(d, l, q.view ?? ACTIONS_OFF)[0],
		act: Row[] = wrapButtons(
			[
				...(st
					? [
							buttonRow(
								p,
								'return',
								st.items.length === 1 ? 'See this item' : `See these ${st.items.length} items`,
								'primary',
							),
						]
					: []),
				buttonRow(p, 'o', 'Open line in Port', st ? 'secondary' : 'primary'),
				...(pause ? [buttonRow(p, 'p', ACTION_LABEL[pause])] : []),
				buttonRow(p, 'y', 'Copy link'),
			],
			cw,
		);
	const queued = l.queued,
		why = queued ? whyQueued(l, d.more.items) : null;
	const inn: Row[] = [
		[
			{ text: l.title, colour: p.text, bold: true },
			{ text: st ? `, ${st.title}` : '', colour: p.text, bold: true },
		],
	];
	if (paused)
		inn.push(...prose(`‖ Paused. ${l.why || 'Nothing new starts until it is resumed.'}`, cw, p, p.warning).slice(0, 2));
	else if (why)
		inn.push(
			...prose(
				`${queued} queued. ${d.more.items || (l.max && l.held >= l.max) ? why.reason : `${l.max - l.held} slots are free, so they should start soon. If not, open one in Port.`}`,
				cw,
				p,
				p.warning,
			).slice(0, 3),
		);
	inn.push(
		...[
			{
				text: `${slotsHeld(d, l)} slots${d.missing.includes('items') ? '' : ' held'}. ${l.done ? `${l.done}${d.more.done ? ' or more' : ''} finished, ${formatDollars(l.doneCost / l.done)} average per item` : d.missing.includes('items') ? 'You can’t see its work items' : 'Nothing finished yet'}. ${l.cap ? `${formatDollars(l.cap)} monthly limit` : 'No monthly limit'}.${notShownCount(l) ? ` ${countLabel(notShownCount(l), 'more item')} on this line only in Port.` : ''}`,
				colour: p.muted,
			},
		]
			.flatMap((x) => prose(x.text, cw, p, p.muted))
			.slice(0, 2),
	);
	const stages: Row[] = wide
		? []
		: lane.stages
				.filter((a) => a.items.length)
				.map((a) => [
					{ text: a === st ? '▌' : ' ', colour: p.primary, key: `at:${l.id}:${a.id}` },
					{ text: padToWidth(a.title, cw - 20), colour: p.text, bold: a === st, key: `at:${l.id}:${a.id}` },
					...tally(p, a.items),
				]);
	const rest = h - act.length - inn.length - 3,
		blocks = [...live, ...(idle.includes(lane) ? [lane] : [])].map(row),
		at = Math.max(0, live.includes(lane) ? live.indexOf(lane) : live.length);
	const stageRows = Math.min(stages.length, Math.max(0, rest - 5)),
		airy = wide ? rest >= 20 : blocks.length * 2 + stageRows + 8 <= rest,
		tall = (b: Row[]) => b.length + (airy ? 1 : 0); // a blank row between lines, as soon as there is room
	let lo = at,
		hi = at + 1,
		used = blocks[at] ? tall(blocks[at]!) : 0;
	const most = Math.max(3, rest - 1 - stageRows - (st ? Math.min(2, st.items.length) + 1 : 0));
	for (let more = true; more;) {
		more = false;
		if (blocks[hi] && used + tall(blocks[hi]!) <= most) {
			used += tall(blocks[hi++]!);
			more = true;
		}
		if (lo && used + tall(blocks[lo - 1]!) <= most) {
			used += tall(blocks[--lo]!);
			more = true;
		}
	}
	const rows: Row[] = wide
		? [
				[
					{ text: padToWidth(`  ${by}`, nameW), colour: p.muted, key: 's' },
					{ text: padToWidth('Where the work is', tw + 1), colour: p.muted },
					{ text: padToWidth('Slots held', slotW), colour: p.muted },
					...(costW ? [{ text: padToWidth('Avg cost', costW), colour: p.muted }] : []),
					...(capW ? [{ text: 'Month limit', colour: p.muted }] : []),
				],
			]
		: [
				spreadRow(
					[{ text: `  ${by}`, colour: p.muted, key: 's' }],
					w < 58
						? [
								{
									text: sort === 'average cost' ? 'Avg cost' : sort === 'longest wait' ? 'Waited' : 'Slots',
									colour: p.muted,
								},
							]
						: [
								{ text: 'Slots'.padStart(9), colour: p.muted },
								{ text: (sort === 'average cost' ? 'Avg cost' : 'Waited').padStart(9), colour: p.muted },
							],
					w,
				),
			];
	blocks.slice(lo, hi).forEach((b) => {
		if (airy) rows.push([]);
		rows.push(...b);
	});
	if (hi - lo < blocks.length)
		rows.push([{ text: `  ${countLabel(blocks.length - (hi - lo), 'more line')}, ↑↓ to reach them`, colour: p.muted }]);
	const spare = () =>
		h - act.length - inn.length - 1 - rows.length - stageRows - (st ? Math.min(4, st.items.length + 1) : 0);
	if (idle.length && spare() > 4)
		rows.push(
			[],
			...prose(
				shorten(
					`${countLabel(idle.length, 'line')} with no open work: ${idle.map((l) => l.line.title).join(', ')}`,
					(w - 4) * 2 - 24,
				),
				w - 4,
				p,
				p.muted,
			)
				.slice(0, 2)
				.map((r) => [{ text: '  ' }, ...r]),
		);
	if (spare() > (wide ? 3 : 5) && w >= 66)
		rows.push(
			[],
			[
				{ text: '  ' },
				...STATE_ORDER.flatMap((x): Row => [
					{ text: `${STATE[x]!.mark} `, colour: p[STATE[x]!.colour] },
					{ text: `${STATE[x]!.label}${wide ? '   ' : '  '}`, colour: p.muted },
				]),
			],
		);
	rows.push([]);
	inn.push(...stages.slice(0, stageRows), ...(stageRows ? [[]] : []));
	const left = h - rows.length - inn.length - act.length - 1;
	if (st && left > 0) {
		const show = st.items.slice(0, st.items.length > left ? left - 1 : left);
		inn.push(
			...show.flatMap((i) =>
				makeClickable(
					[
						[
							{ text: `${STATE[i.state]!.mark} `, colour: p[STATE[i.state]!.colour] },
							{ text: padToWidth(i.title, Math.max(12, Math.min(90, cw - (wide ? 44 : 8)))), colour: p.softText },
							{ text: ` ${formatAge(i.since, q.now).padStart(4)}`, colour: p.muted },
							{
								text: wide
									? `  ${i.state === 'running' ? 'running' : i.state === 'failed' ? `${waitingOnNames(i, d.me)[0] ?? 'an admin'} can fix it` : 'waiting for ' + waitingOnText(i, d.me)}`
									: '',
								colour: p.muted,
							},
						],
					],
					`go:${i.id}`,
				),
			),
		);
		if (show.length && show.length < st.items.length)
			inn.push([{ text: `  and ${st.items.length - show.length} more`, colour: p.muted }]);
	}
	const pre = [...rows, ...inn.map((r): Row => [{ text: '  ' }, ...r])].slice(0, Math.max(0, h - act.length - 1));
	return [...pre, [], ...act.map((r): Row => [{ text: '  ' }, ...r])].slice(-h);
}

function help(q: DrawContext, w: number, h: number): Row[] {
	const { palette: p, nav: s } = q,
		title = (t: string): Row => [{ text: t, colour: p.text, bold: true }],
		n = w < 60 ? 15 : 20;
	const l = (k: string, t: string, c = p.text): Row[] =>
		prose(t, w - n, p).map((r, m) => [{ text: padToWidth(m ? '' : k, n), colour: c }, ...r]);
	const all: Row[] = [
		title('What the marks mean'),
		...STATE_ORDER.flatMap((y) =>
			l(
				w < 60 ? STATE[y]!.mark + ' ' + (y === 'ask' ? 'Answer' : STATE[y]!.label) : `${STATE[y]!.mark} ${STATE[y]!.label}`,
				{
					ask: 'a named person or team has to decide',
					failed: 'the stage stopped and will not restart by itself',
					running: 'an agent or a person is on it',
					waiting: 'for a review, a check or a merge',
					queued: 'for a free slot: a line works on a limited number of items',
				}[y]!,
				p[STATE[y]!.colour],
			),
		),
		[],
		title('With an item'),
		...l('enter', 'read everything about it'),
		...l('o', 'open it in Port, to decide, answer or fix it there'),
		...l('y', 'copy its link'),
		...l('c', 'ask Claude about it, in the chat'),
		...l('v  l', 'open its pull request or its other link'),
		[],
		title('Move around'),
		...l('1  2  3', 'For you, All work, Lines'),
		...l('↑ ↓', 'move through the list'),
		...l('← →', 'move between stages, on Lines'),
		...l('←', 'go back'),
		...l('/', 'search all open work'),
		...l('d', 'on All work: only what has waited over 2 days'),
		...l('s', 'on Lines: sort by urgency, wait, slots or cost'),
		...l('f', 'use the full window'),
		...l('esc', 'leave the full window'),
		...l('g', 'refresh now'),
		[],
		title('Commands'),
		...l('/factory help', 'show the first tips again'),
		...l('/factory light', 'light colours; dark goes back'),
		...l('/factory us', 'read app.us.port.io; eu reads app.port.io'),
		[],
		...(q.view?.acts
			? [
					title('Change something in Port'),
					...(DECIDES ? [...l('a', 'approve, or answer a question'), ...l('w', 'continue without answering')] : []),
					...l('r', DECIDES ? 'reject, or retry what failed' : 'retry what failed'),
					...l('p', 'on Lines: pause or resume the line'),
					...prose('You always confirm before anything is sent.', w, p, p.muted),
					...prose('To only read again, type /factory actions off', w, p, p.muted),
					[],
				]
			: [
					...prose(
						`This panel only reads. ${DECIDES ? 'To act from here, type /factory actions on.' : 'To retry failed work or pause a line from here, type /factory actions on.'}`,
						w,
						p,
						p.muted,
					),
				]),
		...prose('You can also click anything.', w, p, p.muted),
	];
	q.mostRows = Math.max(0, all.length - h + 2);
	const from = Math.min(s.scroll, q.mostRows);
	return [
		...fitRows(all.slice(from, from + h - 2), w, Math.min(all.length, h - 2), p.background),
		[],
		[{ text: q.mostRows ? '↑↓ scroll, any other key closes' : 'Any key closes', colour: p.muted }],
	];
}

// A paste, or keys typed very fast, comes as one key with all of the text. It is only ever text: no part of it works as a key.
const pasted = (k: string) =>
	[...k].length > 1 &&
	!/^(up|down|left|right|return|enter|tab|backspace|delete|insert|home|end|page ?up|page ?down|space|escape|clear|wheel ?up|wheel ?down|f\d{1,2})$/.test(
		k,
	);
export default function Screen(props: Props, surface: any) {
	const { data: d, details: det, view, press } = props,
		p = view.light ? LIGHT : DARK,
		W: number = surface.columns || 100,
		H: number = surface.rows || 40;
	let s: Nav = surface.state?.who === d.key ? surface.state : props.nav; // what the last person was typing is not for the next one
	const clock = typeof Date !== 'undefined' && Date.now ? Date.now() : d.at;
	const make = (s: Nav): { rows: Row[]; q: DrawContext } => {
		const q: DrawContext = {
			palette: p,
			data: d,
			details: det,
			nav: s,
			place: place(s, d),
			width: W,
			height: H,
			view,
			isWide: W >= 100,
			mostRows: 0,
			now: Math.max(d.at, clock),
		};
		return { rows: paint(q), q };
	};
	let shot = make(s);
	let act: Act | null = null; // what the keys of this frame ask for: posts of one frame replace each other
	const press1 = (k: string, seen = s.seen, clicked = false) => {
		const r = step(clicked ? click(s, k) : s, k, d, det, shot.q.mostRows, view);
		if (r.s === s && !r.act && seen === s.seen) return;
		s = { ...r.s, seen, who: d.key };
		surface.setState(s);
		const it = place(s, d).it;
		act = r.act ?? act;
		surface.post({ nav: s, sel: it && s.tab !== 2 ? it.id : '', act });
	};
	{
		// Keys the side panel heard, each one once. If more came than were kept, the whole burst is dropped: half of it could mean something else.
		const missed = press.n - s.seen;
		if (missed > press.keys.length) {
			s = { ...s, seen: press.n, who: d.key };
			surface.setState(s);
		} else
			for (const k of missed > 0 ? press.keys.slice(-missed) : []) {
				press1(k, s.seen + 1);
				shot = make(s);
			}
	}
	surface.onKey((e: { key: string; ctrl?: true; meta?: true }) => {
		if (!e.ctrl && !e.meta) press1(pasted(e.key) ? `text:${e.key}` : e.key);
	});
	surface.onPointer((e: { type: string; x: number; y: number; button?: string }) => {
		if (e.type !== 'up' || (e.button && e.button !== 'left')) return;
		let x = 0;
		for (const sp of shot.rows[e.y] ?? []) {
			if (e.x < x + sp.text.length) {
				if (sp.key) {
					if (s.mode === 'search') {
						press1('return');
						shot = make(s);
					}
					press1(sp.key, s.seen, true);
				}
				return;
			}
			x += sp.text.length;
		}
	});
	const { Box, Text } = surface.elements;
	return (
		<Box flexDirection="column" width={W} height={H} backgroundColor={p.background}>
			{shot.rows.map((r) => (
				<Text wrap="clip">
					{mergeSpans(r, p).map((x) => (
						<Text
							color={x.colour ?? p.text}
							{...(x.background === p.background ? {} : { backgroundColor: x.background })}
							{...(x.bold ? { weight: 'bold' } : {})}
							{...(x.underline ? { underline: true } : {})}
						>
							{x.text.replace(/\u200b/g, '')}
						</Text>
					))}
				</Text>
			))}
		</Box>
	);
}

function paint(q: DrawContext): Row[] {
	const { palette: p, data: d, nav: s, place: v, width: W, height: H, isWide: wide } = q,
		at = s.only ? 2 : s.tab;
	const tab = (n: number, t: string, c: number | string, hot = false): Row => {
		const on = n === at,
			b = on ? p.primary : undefined,
			k = String(n + 1);
		return [
			{ text: ` ${n + 1} `, colour: on ? p.onPrimary : p.muted, background: b, key: k },
			{ text: t + ' ', colour: on ? p.onPrimary : p.softText, background: b, bold: on, key: k },
			...(c
				? [{ text: `(${c}) `, colour: on ? p.onPrimary : hot ? p.warning : p.muted, background: b, bold: on, key: k }]
				: []),
			{ text: ' ' },
		];
	};
	const old = q.now - d.at,
		age = formatAge(new Date(d.at).toISOString(), q.now);
	const head = spreadRow(
		[
			...tab(0, 'For you', needsMeCount(d), true),
			...tab(1, W < 46 ? 'All' : 'All work', d.items.length && !d.missing.includes('items') ? openItemCount(d) : 0),
			...tab(2, 'Lines', 0),
		],
		wide
			? [
					{
						text: `${shorten(d.org, 28)}, ${nameFromEmail(d.me)}, updated ${old < 60000 ? 'just now' : age + ' ago'}   ${betaBadge(!!q.view?.acts)} `,
						colour: p.muted,
						key: 'g',
					},
				]
			: W >= 72
				? [{ text: `${betaBadge(!!q.view?.acts)} `, colour: p.muted }]
				: [],
		W,
	);
	const keys =
		s.hold || s.mode === 'gone'
			? ''
			: s.mode === 'search'
				? 'enter keep   ← clear'
				: s.mode === 'help'
					? ''
					: s.read
						? '↑↓ scroll   space next page   ← back'
						: at === 2 && !s.only
							? `↑↓ line   ←→ stage   ${wide ? 'enter see the work   ' : ''}s sort${W < 60 ? '' : '   / search'}`
							: `${W < 60 ? '' : '↑↓ move   '}enter read${s.only || s.q ? '   ← back' : s.tab === 1 ? `   d ${s.old ? 'all' : 'over 2 days'}` : ''}   / search`;
	const said = q.view?.note ?? '',
		long = said.length > W - 2,
		foot =
			said && !long
				? [{ text: ` ${said}`, colour: q.view?.bad ? p.warning : p.success }]
				: spreadRow(
						[{ text: ` ${keys}`, colour: p.muted }],
						s.mode ? [] : [{ text: '? help ', colour: p.muted, key: '?' }],
						W,
					);
	const h = H - 3,
		bar: Row[] = [];
	// A message that does not fit on the last row, such as a link to copy by hand, is shown whole.
	if (long) {
		for (let t = said; t;) {
			const c = startThatFits(t, W - 2);
			bar.push([{ text: ` ${c}`, colour: q.view?.bad ? p.warning : p.success }]);
			t = t.slice(c.length);
		}
		bar.push([]);
	}
	// Old numbers are never shown as if they were new, at any width.
	if (d.error || old > 240000)
		bar.push(
			...prose(
				`${d.error ? 'Port is not answering.' : 'Not refreshed lately.'} This is from ${age} ago. Press g to try again.`,
				W - 2,
				p,
				p.danger,
			).map((r) => [{ text: ' ' }, ...makeClickable([r], 'g')[0]!]),
			[],
		);
	if (d.missing.some((m) => m !== 'items') || (d.missing.length && s.tab === 2))
		bar.push(
			...prose(
				`You can’t see ${missingPartNames(d)}, so some names and progress are missing. A Port admin can allow it. Press m to copy a message for them.`,
				W - 2,
				p,
				p.warning,
			).map((r) => [{ text: ' ' }, ...makeClickable([r], 'm')[0]!]),
			[],
		);
	if (leftOutNotice(d) && s.tab > 0)
		bar.push(
			...prose(leftOutNotice(d), W - 2, p, p.muted)
				.slice(0, H < 30 ? 1 : 3)
				.map((r) => [{ text: ' ' }, ...r]),
			[],
		);
	if (q.view?.tips && !s.mode && H >= 24)
		bar.push(
			[{ text: ' New here?', colour: p.text, bold: true }],
			...firstTimeTips(false, q.view.acts)
				.flatMap((t, n) => prose(`${n + 1}. ${t}`, W - 3, p, p.softText))
				.map((r): Row => [{ text: ' ' }, ...r]),
			[{ text: ' ' }, ...buttonRow(p, 'x', 'Got it')],
			[],
		);
	if (s.tab === 1 && (s.mode === 'search' || s.q))
		bar.push(
			[
				{ text: ' / ', colour: p.muted, key: '/' },
				{ text: s.q, colour: p.text, bold: true, key: '/' },
				{ text: s.mode === 'search' ? '▏' : '', colour: p.primary },
				{ text: `  ${countLabel(v.flat.length, 'match', 'matches')}`, colour: p.muted },
			],
			[],
		);
	else if (s.only) {
		const l = v.lanes.find((y) => y.line.id === s.only!.line);
		bar.push(
			[
				{ text: ' ← Lines ', colour: p.text, key: 'left' },
				{
					text: ` ${l?.line.title}, ${l?.stages.find((a) => a.id === s.only!.stage)?.title ?? 'not started'}`,
					colour: p.muted,
				},
			],
			[],
		);
	} else if (s.old && s.tab === 1)
		bar.push(
			[
				{ text: ` Waiting over 2 days: ${v.flat.length} `, colour: p.warning, bold: true },
				{ text: ' d shows all', colour: p.muted, key: 'd' },
			],
			[],
		);
	const inset = (rows: Row[], x: number, w: number): Row[] =>
			rows.map((r) => fitRow([{ text: ' '.repeat(x) }, ...r], w, p.background)),
		room = Math.max(1, h - bar.length);
	let main: Row[];
	if (s.hold || s.mode === 'gone') main = inset(decision(q, Math.min(W - 6, 100), room), 3, W);
	else if (s.mode === 'help') main = inset(help(q, W - 6, room), 3, W);
	else if (s.tab === 2) main = linesTab(q, W - 2, room).map((r) => fitRow([{ text: ' ' }, ...r], W, p.background));
	else if (!v.it) main = inset(empty(q, W - 6), 3, W);
	else if (s.read) main = inset(reader(q, v.it, W - 4, room), 2, W);
	else if (wide) {
		const lw = Math.min(56, Math.floor(W * 0.36)),
			a = fitRows(list(q, lw, room, p.raised), lw, room, p.raised),
			b = fitRows(inset(item(q, v.it, W - lw - 6, room), 3, W - lw), W - lw, room, p.background);
		main = a.map((r, n) => [...r, ...b[n]!]);
	} else {
		const need = v.flat.length + v.groups.length * 2 - 1,
			lh = Math.min(need, room < 28 ? 4 : Math.floor(room * 0.3));
		main = [
			...fitRows(list(q, W, lh, p.raised), W, lh, p.raised),
			fitRow([], W, p.background),
			...inset(item(q, v.it, W - 4, room - lh - 1), 2, W),
		];
	}
	return [
		fitRow(head, W, p.background),
		fitRow([], W, p.background),
		...fitRows([...bar, ...main], W, h, p.background),
		fitRow(foot, W, p.background),
	];
}
export { START };
