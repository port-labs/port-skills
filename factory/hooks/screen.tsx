// The terminal layout. One screen for the side panel and the full window: wide puts the list beside the item, narrow puts it above.
// The screen is built as rows of coloured text, so every click lands on exactly what is drawn.
import type { Data, Detail, Item, Nav, Press, View } from '../types';
import {
	DARK,
	DECIDES,
	KEY,
	LABEL,
	lay,
	LIGHT,
	NONE,
	SORTS,
	STATE,
	STATES,
	WORDS,
	badge,
	jobOf,
	lineOffers,
	offers,
	plan,
	tips,
	advice,
	agent,
	ago,
	avg,
	awayOf,
	chop,
	count,
	countOf,
	cut,
	dur,
	findLine,
	forMe,
	heldOf,
	hiddenFrom,
	allRead,
	inAll,
	isLive,
	UNSURE,
	leftOut,
	lineName,
	linkName,
	locked,
	needsMe,
	nextStage,
	oldest,
	pad,
	people,
	portLabel,
	team,
	total as openWork,
	usd,
	waitsOn,
	who,
	whyQueued,
} from './kit';
import type { Lane, Pal } from './kit';
import { START, click, place, step } from './step';
import type { Act } from './step';
type Props = { data: Data; details: Record<string, Detail>; view: View; nav: Nav; press: Press };
type Span = { t: string; c?: string; b?: string; w?: boolean; u?: boolean; k?: string };
type Row = Span[];
export type Ctx = {
	p: Pal;
	d: Data;
	det: Record<string, Detail>;
	s: Nav;
	v: ReturnType<typeof place>;
	W: number;
	H: number;
	wide: boolean;
	most: number;
	now: number;
	view?: View;
};

const len = (r: Row) => r.reduce((n, x) => n + x.t.length, 0);
// Makes a row exactly w cells wide, on one background.
const fit = (r: Row, w: number, bg: string): Row => {
	const out: Row = [];
	let left = w;
	for (const x of r) {
		if (left <= 0) break;
		const t = x.t.length > left ? cut(x.t, left).padEnd(left) : x.t;
		out.push({ ...x, t, b: x.b ?? bg });
		left -= t.length;
	}
	if (left > 0) out.push({ t: ' '.repeat(left), b: bg });
	return out;
};
// Neighbours that look alike become one span: a drawing may hold 100,000 characters in all.
const join = (r: Row, p: Pal): Row =>
	r.reduce((o: Row, x) => {
		const l = o[o.length - 1],
			b = x.b ?? p.bg;
		if (l && l.b === b && !!l.w === !!x.w && !!l.u === !!x.u && (l.c === x.c || (!x.t.trim() && !x.u))) l.t += x.t;
		else o.push({ ...x, b, k: undefined });
		return o;
	}, []);
const box = (rows: Row[], w: number, h: number, bg: string) =>
	Array.from({ length: h }, (_, n) => fit(rows[n] ?? [], w, rows[n]?.[0]?.b ?? bg));
const ends = (a: Row, b: Row, w: number): Row => [...a, { t: ' '.repeat(Math.max(1, w - len(a) - len(b))) }, ...b];
const link = (rows: Row[], k: string): Row[] => rows.map((r) => r.map((x) => ({ ...x, k: x.k ?? k })));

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
function prose(md: string, w0: number, p: Pal, c = p.text2): Row[] {
	const w = Math.max(6, w0),
		out: Row[] = [],
		lines = md
			.replace(/\n{3,}/g, '\n\n')
			.replace(/^\n+|\s+$/g, '')
			.split('\n'),
		gap = () => {
			if (out.length && len(out[out.length - 1]!)) out.push([]);
		};
	let code = '';
	lines.forEach((raw, at) => {
		const open = /^\s*(`{3,}|~{3,})\s*([^`]*)$/.exec(raw),
			shut = /^\s*(`{3,}|~{3,})\s*$/.exec(raw)?.[1];
		if (!code && open) {
			code = open[1]!;
			if (open[2]!.startsWith('mermaid'))
				out.push([{ t: 'Diagram, as its source text. Open the item in Port to see it drawn.', c: p.muted }]);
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
				const q = chop(t, w - 2) || t.slice(0, 1);
				out.push([
					{ t: '│ ', c: p.line },
					{ t: q, c: p.text },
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
		let row: Row = mark ? [{ t: mark, c: p.muted }] : [],
			n = mark.length,
			space = 0,
			group: Bit[] = [];
		const next = () => {
			out.push(row);
			row = hang ? [{ t: ' '.repeat(hang) }] : [];
			n = hang;
			space = 0;
		};
		const put = () => {
			// one word, which may change style inside
			const size = group.reduce((q, x) => q + x.t.length, 0);
			if (n > hang && n + space + size > w) next();
			if (space && n > hang) {
				row.push({ t: ' '.repeat(space) });
				n += space;
			}
			space = 0;
			for (const x of group)
				for (let t = x.t; t;) {
					if (n >= w) next();
					const q = chop(t, w - n) || (n > hang ? '' : t.slice(0, 2));
					if (!q) {
						next();
						continue;
					}
					row.push({ t: q, c: x.w || x.code ? p.text : c, w: x.w && !label });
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
		out.push(label ? row.map((x) => ({ ...x, c: p.muted })) : row);
	});
	return out;
}
const button = (p: Pal, k: string, label: string, kind: 'pri' | 'sec' = 'sec', act = k): Row => {
	const pri = kind === 'pri',
		b = pri ? p.pri : p.hover;
	return [
		{ t: ` ${k === 'return' ? 'enter' : k} `, b, c: pri ? p.priFg : p.muted, k: act },
		{ t: `${label} `, b, c: pri ? p.priFg : p.text, w: pri, k: act },
		{ t: '  ' },
	];
};
// Buttons never clip: what does not fit goes to the next row.
const flow = (bs: Row[], w: number): Row[] => {
	const out: Row[] = [[]];
	for (const b of bs) {
		if (len(out[out.length - 1]!) + len(b) - 2 > w && out[out.length - 1]!.length) out.push([]);
		out[out.length - 1]!.push(...b);
	}
	return out;
};

// Port's own total can miss a run that was taken over, so an open item adds up its runs.
export const total = (it: Item, x: Detail | undefined) =>
	x?.ran ? Object.values(x.work).reduce((n, y) => n + y[1], 0) : it.cost;
// The line's stages with what each one took: tries, and cost. The stage it stands on carries the item's own mark.
function stages(q: Ctx, it: Item, x: Detail | undefined, w: number, most = 99): Row[] {
	const { p, d } = q,
		line = d.lines.find((l) => l.id === it.line),
		at = line?.stages.findIndex((y) => y.id === it.stage) ?? -1;
	if (!line?.stages.length) return [];
	const rows = line.stages.map((y, n): Row => {
		const [tries, cost] = x?.work[y.id] ?? [0, 0],
			here = n === at,
			ok = !here && !!x?.passed.includes(y.id),
			[g, , c] = STATE[it.state]!;
		const right: Row = tries
			? [
					{ t: tries > 1 ? count(tries, 'try', 'tries') : '', c: p.muted },
					{ t: (cost ? usd(cost) : '-').padStart(9), c: here ? p.text : p.muted },
				]
			: [];
		return ends(
			[
				{ t: here ? `${g} ` : ok ? '✓ ' : tries ? '✕ ' : '○ ', c: here ? p[c] : ok ? p.ok : tries ? p.bad : p.line },
				{ t: cut(y.title, Math.max(6, w - 3 - len(right))), c: here ? p.pri : ok || tries ? p.text2 : p.muted, w: here },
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
			ends(
				[{ t: '  Earlier stages', c: p.muted }],
				[
					{ t: count(sum(0), 'try', 'tries'), c: p.muted },
					{ t: (sum(1) ? usd(sum(1)) : '-').padStart(9), c: p.muted },
				],
				w,
			),
		);
	if (rows.length <= most) return rows;
	const from = Math.max(0, Math.min(at - 1, rows.length - most + 1)),
		show = rows.slice(from, from + most - 1);
	return [...show, [{ t: `  and ${count(rows.length - show.length, 'other stage')}`, c: p.muted }]];
}
export function facts(q: Ctx, it: Item, x: Detail | undefined, w: number): Row[] {
	const { p, d } = q,
		me = (e: string) => (e.toLowerCase() === d.me.toLowerCase() ? 'you' : who(e)),
		all: [string, string, string?][] = [
			['Assigned to', it.owner ? me(it.owner) : 'nobody'],
			...(x?.team.length ? [['Team', x.team.map(team).join(', ')] as [string, string]] : []),
			...(x?.made ? [['Created', `${ago(x.made, q.now)} ago`] as [string, string]] : []),
			['Cost so far', total(it, x) ? usd(total(it, x)) : 'nothing yet'],
			...(x && !x.error
				? [
						...(x.helped ? [['Human help', count(x.helped, 'time')] as [string, string]] : []),
						...(x.pr ? [['Pull request', linkName(x.pr), 'v'] as [string, string, string]] : []),
						...(x.source
							? [['Came from', linkName(x.source, 'item').replace(/^item on /, ''), 'u'] as [string, string, string]]
							: []),
					]
				: []),
		];
	return all.flatMap(([a, t, k]) =>
		lay(t, w - 14).map((r, n): Row => [
			{ t: pad(n ? '' : a, 14), c: p.muted },
			{ t: r, c: p.text2, k, u: !!k },
		]),
	);
}
// The full window keeps both beside the text.
function side(q: Ctx, it: Item, x: Detail | undefined, w: number, h: number): Row[] {
	const { p } = q,
		t = (a: string): Row => [{ t: a, c: p.text, w: true }],
		f = facts(q, it, x, w),
		st = stages(q, it, x, w, Math.max(4, h - f.length - 4));
	return [...(st.length ? [t('Stages'), ...st, []] : []), t('Facts'), ...f].slice(0, h);
}
const SIDE = 36;
// Two columns when there is room: the text at a readable width, then the stages and facts.
const beside = (main: Row[], right: Row[], w: number, p: Pal): Row[] =>
	Array.from({ length: Math.max(main.length, right.length) }, (_, n) => [
		...fit(main[n] ?? [], w, p.bg),
		{ t: ' │ ', c: p.line },
		...(right[n] ?? []),
	]);

// Everything there is to read about an item, most useful first for what this person has to do.
function reading(q: Ctx, it: Item, x: Detail | undefined, w: number, wide = false): Row[] {
	const { p } = q,
		h = (t: string): Row => [{ t, c: p.text, w: true }],
		out: Row[] = [];
	const add = (t: string, rows: Row[]) => {
		if (rows.length) out.push(...(out.length ? [[]] : []), h(t), ...rows);
	};
	if (!x) return [[{ t: 'Reading the details from Port…', c: p.muted }]];
	if (x.error)
		return [h('Port did not return the details'), ...prose(x.error, w, p, p.muted), [], button(p, 'g', 'Try again')];
	const told = [...x.runs].reverse().find((r) => r.why);
	if (it.state === 'ask' && told)
		add(
			'What was asked for last time',
			prose(told.why, w - 2, p, p.text).map((r) => [{ t: '▎ ', c: p.warn }, ...r]),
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
					q.d.lines.find((l) => l.id === it.line)?.stages.find((y) => y.id === r.stage)?.title ?? r.stage.replace(/_/g, ' ');
			const now = open && it.state !== 'running' ? STATE[it.state]! : STATE.running!,
				top: Row = [
					{ t: open ? `${now[0]} ` : ok ? '✓ ' : '✕ ', c: open ? p[now[2]] : ok ? p.ok : p.bad },
					{ t: pad(title + (r.n > 1 ? `, try ${r.n}` : ''), Math.max(8, Math.min(26, w - 30))), c: p.text2 },
					{
						t: pad(open ? (it.state === 'ask' ? ' needs answer' : ' open now') : ' ' + r.outcome.replace(/_/g, ' '), 15),
						c: p.muted,
					},
					{ t: agent(r) && r.secs ? dur(r.secs).padStart(5) : '     ', c: p.muted },
					{ t: r.cost ? usd(r.cost).padStart(8) : '', c: p.muted },
				];
			const why =
				r.note && !(it.state === 'failed' && r === tries[tries.length - 1])
					? prose(r.note, w - 2, p, p.muted).filter((y) => len(y))
					: [];
			return [
				top,
				...why
					.slice(0, 2)
					.map((y, n): Row => [
						{ t: '  ' },
						...(n === 1 && why.length > 2
							? [...y.slice(0, -1), { ...y[y.length - 1]!, t: cut(y[y.length - 1]!.t + '  ', y[y.length - 1]!.t.length) }]
							: y),
					]),
			];
		});
	if (x.ran > tries.length)
		history.unshift([{ t: `  ${count(x.ran - tries.length, 'earlier try', 'earlier tries')}`, c: p.muted }]);
	const past = () => {
		if (!wide) add('Stages', stages(q, it, x, Math.min(w, 60)));
		add(
			`Work so far: ${count(x.ran, 'stage run')}${x.agentSecs ? `, ${dur(x.agentSecs)} of agent work` : ''}, ${usd(total(it, x))}`,
			history,
		);
		if (!wide) add('Facts', facts(q, it, x, Math.min(w, 60)));
	};
	if (it.state !== 'ask') past();
	for (const t of x.texts) add(t.name, prose(t.text, w, p));
	if (x.request) add('Original request', prose(x.request, w, p, p.muted));
	if (it.state === 'ask') past();
	return out;
}

// What is going on, in one sentence, and what each choice in Port does.
export function situation(q: Ctx, it: Item, x: Detail | undefined): { say: string; lines: Row[] } {
	const { p, d } = q,
		line = d.lines.find((l) => l.id === it.line),
		r = x?.runs[x.runs.length - 1];
	const tip = advice(x?.failed ?? ''),
		pair = (a: string, b: string): Row =>
			q.W < 60
				? [
						{ t: `${a}: `, c: p.text, w: true },
						{ t: b, c: p.text2 },
					]
				: [
						{ t: pad(a, 11), c: p.text, w: true },
						{ t: b, c: p.text2 },
					];
	const no = (t: string): Row => [{ t, c: p.muted }];
	const job = jobOf(q.view ?? NONE, it.id, x);
	if (x && job && job.state !== 'refused')
		return {
			say: job.state === 'sending' ? 'Sending to Port…' : job.say,
			lines: job.state === 'done' ? [no('Waiting for Port to show it.')] : [],
		};
	if (x && !x.error && x.ver !== it.ver)
		return { say: 'This item just changed in Port', lines: [no('Refresh to read it as it is now.')] };
	if (it.state === 'ask') {
		if (!x || x.error) return { say: 'An answer is needed', lines: [] };
		const t = x.ask?.title ?? '',
			names = (x.ask?.responders.length ? x.ask.responders : people(it, d.me)).join(', '),
			can = x.canAnswer !== false,
			may = no(can ? `Can answer: ${names || 'see Port'}` : `Only ${names || 'the people named in Port'} can answer.`);
		if (x.ask?.kind === 'question')
			return {
				say: t || 'The agent has questions',
				lines: [
					...(can
						? [
								pair('Answer', `“${it.stageTitle}” starts again with your answers.`),
								pair('Skip', 'The agent continues with its own assumptions.'),
							]
						: []),
					may,
				],
			};
		return {
			say: !t
				? 'An answer is needed'
				: /[?]$/.test(t)
					? t
					: /approved$/i.test(t)
						? `Approve the ${t.replace(/\s*approved$/i, '').toLowerCase()}?`
						: t + '?',
			lines: [...(can && x.ask ? [pair('Approve', x.ask.yes), pair('Reject', x.ask.no)] : []), may],
		};
	}
	if (it.state === 'failed') {
		const say = `${it.stageTitle ? `“${it.stageTitle}”` : 'This item'} failed${r && r.stage === it.stage && r.n > 1 ? ` on try ${r.n}${x!.tryMax ? ` of ${x!.tryMax}` : ''}` : ''}`;
		if (!x || x.error) return { say, lines: [] };
		return {
			say,
			lines: [
				...(tip
					? [
							[
								{
									t: cut(
										`Suggested: ${tip.replace(/^[a-z]/, (y) => y.toUpperCase()).replace(/([.!?])\s.*$/, '$1')}`,
										Math.max(40, q.W < 100 ? (Math.min(q.W, 104) - 6) * 2 - 14 : 140),
									),
									c: p.text,
								},
							] as Row,
						]
					: []),
				...(locked(x.failed || it.reason)
					? [[{ t: 'This looks like missing access. A retry may stop here again until that is fixed.', c: p.warn }]]
					: []),
				no(
					offers(d, it, x, q.view ?? NONE).length
						? 'You can retry this stage here, or take it over in Port.'
						: x.canUpdate === false
							? `Your Port role can’t change this item. Ask ${people(it, d.me).join(', ') || 'an admin'}.`
							: 'In Port you can retry this stage or take it over.',
				),
			],
		};
	}
	if (it.state === 'running')
		return !x || x.error
			? { say: `“${it.stageTitle}” is running`, lines: it.progress ? [no(it.progress)] : [] }
			: {
					say: agent(r)
						? `An agent is working on “${it.stageTitle}”`
						: `${r?.by ? who(r.by) : 'A person'} is working on “${it.stageTitle}”`,
					lines: it.progress ? [no(it.progress)] : [],
				};
	if (it.state === 'waiting' && x?.ask)
		return {
			say: `Waiting for an answer from ${x.ask.responders.join(', ') || 'someone in Port'}`,
			lines: [no('Open it in Port to answer.')],
		};
	if (it.state === 'waiting')
		return { say: `Waiting for ${waitsOn(it, d.me)}`, lines: [no(it.progress || 'Port moves it on by itself.')] };
	if (x?.spent)
		return {
			say: 'Waiting: its spend limit is reached',
			lines: [no('It starts when the limit is raised, or when the month renews for a line limit.')],
		};
	const y = whyQueued(line, d.more.items);
	return { say: y.say, lines: [no(y.why)] };
}

// The question before something is sent: write a reason, answer, or say yes. It has the whole screen, so nothing else can be pressed by mistake.
function decision(q: Ctx, w: number, h: number): Row[] {
	const { p, s, d, det } = q,
		t = (a: string): Row => [{ t: a, c: p.text, w: true }],
		say = (a: string, c = p.text2) => lay(a, w).map((r): Row => [{ t: r, c }]);
	q.most = 0;
	if (s.mode === 'gone' || !s.hold)
		return [
			t('This changed in Port'),
			...say('It is not the same any more as what you read. Nothing was sent.'),
			[],
			button(p, 'return', 'Look again', 'pri'),
		];
	const x = det[s.hold.id],
		to = plan(s.hold, s, d, x),
		words = WORDS[s.hold.verb],
		form = x?.ask?.form ?? [],
		ask = form[s.picks.length];
	// What is being written keeps its end in view.
	const typed = () => {
		const r = say(s.note, p.text),
			room = Math.max(1, Math.min(8, h - 8)),
			show = r.slice(-room),
			last = show.pop() ?? [];
		return [...show, [...last, { t: '▏', c: p.pri }]].map((y): Row => [{ t: '▎ ', c: p.info }, ...y]);
	};
	let body: Row[], act: Row[];
	if (s.mode === 'note' && words) {
		body = [
			...say(`${LABEL[s.hold.verb]}: ${to.name}`, p.text),
			...say(words.ask, p.muted),
			...say('Type it here: a paste goes to the chat.', p.muted),
			[],
			...typed(),
		];
		act = flow(
			[
				button(p, 'return', words.must && !s.note.trim() ? 'Write a reason first' : 'Next', 'pri'),
				button(p, '←', 'Back', 'sec', 'left'),
			],
			w,
		);
	} else if (s.mode === 'form' && ask) {
		const own = s.own || !ask.options.length;
		body = [
			...say(to.name, p.text),
			[{ t: `Question ${s.picks.length + 1} of ${form.length}`, c: p.muted }],
			[],
			...say(ask.ask, p.text),
			[],
			...(own
				? typed()
				: [...ask.options, 'Something else'].flatMap((o, n): Row[] =>
						link(
							lay(o, w - 5)
								.map((r): Row => [{ t: r, c: n === s.cur ? p.pri : p.text2 }])
								.map((r, m): Row => [
									{ t: n === s.cur && !m ? '▌ ' : '  ', c: p.pri },
									{ t: m ? '   ' : `${n < 9 ? n + 1 : ' '}  `, c: p.muted },
									...r,
								]),
							`pick:${n}`,
						),
					)),
		];
		act = flow(
			[
				button(p, 'return', own ? (s.note.trim() ? 'Next' : 'Write an answer first') : 'Choose', 'pri'),
				button(p, '←', 'Back', 'sec', 'left'),
			],
			w,
		);
	} else {
		body = [t(to.title), ...say(to.name, p.text), [], ...to.says.flatMap((a) => [...say(a), []])];
		act = flow([button(p, 'y', to.yes, 'pri', 'yes'), button(p, 'n', 'No, go back', 'sec', 'no')], w);
	}
	if (s.mode === 'sure' && d.error) {
		body.unshift(...say('Port is not answering now. You can confirm when it does.', p.warn), []);
		act = [button(p, 'n', 'No, go back', 'sec', 'no')];
	}
	// Nothing is confirmed that was not on screen: when it does not fit, yes waits until the end was reached.
	const fits = Math.max(1, h - act.length - 1),
		over = body.length > fits,
		room = over ? Math.max(1, fits - 1) : fits,
		on = body.findIndex((r) => r[0]?.t === '▌ ');
	q.most = over ? body.length - room : 0;
	const from = !over
		? 0
		: s.mode === 'sure'
			? Math.min(s.scroll, q.most)
			: on < 0
				? q.most
				: Math.max(0, Math.min(q.most, on - Math.floor(room / 2)));
	if (s.mode === 'sure' && !d.error && from < q.most)
		act = flow([button(p, '↓', 'Read on first', 'pri', 'down'), button(p, 'n', 'No, go back', 'sec', 'no')], w);
	return [
		...body.slice(from, from + room),
		...(over
			? [
					[
						{
							t:
								s.mode === 'sure'
									? `↑↓ ${from + 1} to ${Math.min(body.length, from + room)} of ${body.length} lines`
									: 'Not everything fits. Make the panel larger to read it all.',
							c: p.warn,
						},
					],
				]
			: []),
		[],
		...act,
	];
}
function choices(q: Ctx, it: Item, x: Detail | undefined, w: number): Row[] {
	const { p } = q;
	const can = offers(q.d, it, x, q.view ?? NONE);
	return flow(
		[
			...can.map((y, n) =>
				button(p, KEY[y], y === 'approve' && !q.s.read ? 'Read and approve' : LABEL[y], n ? 'sec' : 'pri'),
			),
			button(p, 'o', can.length ? 'Open in Port' : portLabel(it, x), can.length ? 'sec' : 'pri'),
			button(p, 'c', 'Ask Claude'),
			...(x?.pr ? [button(p, 'v', linkName(x.pr).split(', ')[0]!)] : []),
			...(x?.link ? [button(p, 'l', linkName(x.link.url, x.link.name))] : []),
			button(p, 'y', 'Copy link'),
		],
		w,
	);
}

function item(q: Ctx, it: Item, w0: number, h: number): Row[] {
	const { p, d, det } = q,
		x = det[it.id],
		two = w0 >= 100,
		w = two ? Math.min(w0 - SIDE - 3, 104) : Math.min(w0, 104),
		line = d.lines.find((l) => l.id === it.line),
		[g, word, c] = STATE[it.state]!,
		tight = h < 24;
	const at = line?.stages.findIndex((q) => q.id === it.stage) ?? -1,
		n = line?.stages.length ?? 0,
		seg = Math.max(2, Math.min(16, Math.floor(w / Math.max(1, n)))),
		next = nextStage(line, it);
	const passed = (id: string) => !!x?.passed.includes(id),
		name: Row[] = [];
	for (let t = it.title; t && name.length < 2;) {
		let c = name.length ? cut(t, w) : chop(t, w);
		if (!name.length && t.length > w && c.lastIndexOf(' ') > w / 2) c = c.slice(0, c.lastIndexOf(' '));
		name.push([{ t: c, c: p.text, w: true }]);
		t = t.slice(c.length).trimStart();
	}
	const sit = situation(q, it, x),
		full = reading(q, it, x, w, two),
		act = choices(q, it, x, w),
		wrapped = sit.lines.flatMap((r): Row[] =>
			len(r) > w
				? r.length === 2 && r[0]!.t.length === 11
					? prose(r[1]!.t, w - 11, p, r[1]!.c)
							.slice(0, tight ? 2 : 4)
							.map((y, m) => [m ? { t: ' '.repeat(11) } : r[0]!, ...y])
					: prose(r.map((y) => y.t).join(''), w, p, r[0]!.c ?? p.muted).slice(0, tight ? 2 : 4)
				: [r],
		);
	// When there is no room for the text under the buttons, the start of the reason goes above them.
	const reason =
		x && !x.error && it.state === 'failed'
			? prose(x.failed || it.reason, w, p)
					.filter((r) => len(r))
					.slice(0, 2)
			: [];
	const spent = x && total(it, x) ? `, ${usd(total(it, x))} so far` : '';
	const small = reason.length > 0 && h - act.length - wrapped.length - name.length - (tight ? 0 : 1) - 5 < 5;
	const head: Row[] = [
		[
			{ t: `${g} ${word}`, c: p[c], w: true },
			{ t: ` for ${ago(it.since, q.now)}`, c: p.muted },
			...(it.by
				? [{ t: `, requested by ${it.by.toLowerCase() === d.me.toLowerCase() ? 'you' : who(it.by)}`, c: p.muted }]
				: []),
		],
		...name,
		...(tight ? [] : [[]]),
		...(n
			? [
					(line?.stages ?? []).map((y, m) => ({
						t: (m === at || passed(y.id) ? '━' : '─').repeat(seg - 1) + ' ',
						c: m === at ? p[c] : passed(y.id) ? p.ok : p.line,
					})),
				]
			: []),
		[
			{ t: `${lineName(d, it)}: `, c: p.muted },
			{ t: it.stageTitle || 'not started', c: p.text2 },
			{
				t:
					at < 0
						? ''
						: `, stage ${at + 1} of ${n}${next && (two || !spent) ? `, then ${next.title}` : ''}${two ? '' : spent}`,
				c: p.muted,
			},
		],
		[],
		...lay(sit.say, w).map((t): Row => [{ t, c: p.text, w: true }]),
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
			{ t: 'enter', c: p.text, k: 'return' },
			{ t: ` to read all, ${count(rest, 'more line')}`, c: p.muted, k: 'return' },
		],
	]);
}

function reader(q: Ctx, it: Item, w0: number, h: number): Row[] {
	const { p, s, det } = q,
		two = w0 >= 100,
		w = two ? Math.min(w0 - SIDE - 3, 104) : Math.min(w0, 104),
		x = det[it.id],
		rows = reading(q, it, x, w, two),
		act = choices(q, it, x, w),
		sit = situation(q, it, x),
		room = Math.max(1, h - 4 - act.length);
	q.most = Math.max(0, rows.length - room);
	const from = Math.min(s.scroll, q.most),
		pct = q.most ? `${Math.min(rows.length, from + room)} of ${rows.length} lines` : '';
	const main = [
		ends(
			[
				{ t: '← ', c: p.text, k: 'left' },
				{ t: cut(it.title, w - 24), c: p.text, w: true, k: 'left' },
			],
			[{ t: pct, c: p.muted }],
			w,
		),
		[],
		...box(rows.slice(from, from + room), w, room, p.bg),
		[{ t: '─'.repeat(w), c: p.line }],
		[{ t: sit.say, c: p.text, w: true }],
		...act,
	];
	return two ? beside(main, side(q, it, x, SIDE, h), w, p) : main;
}

function list(q: Ctx, w: number, h: number, bg: string): Row[] {
	const { p, d, v, wide, s } = q,
		rows: Row[] = [],
		name = (i: Item) => lineName(d, i);
	let on = 0;
	const airy = wide && v.flat.length * 3 + v.groups.length * 2 <= h; // a blank row between items when they all fit
	for (const g of v.groups) {
		if (rows.length) rows.push([]);
		rows.push([
			{ t: `  ${g.title}`, c: p.text, w: true },
			{ t: ` ${g.items.length}`, c: p.muted },
		]);
		for (const i of g.items) {
			const me = i === v.it,
				b = me ? p.hover : bg,
				[glyph, , c] = STATE[i.state]!;
			if (airy && i !== g.items[0]) rows.push([]);
			if (me) on = rows.length;
			const team = g.title.startsWith('Your team') ? `, ${people(i, d.me)[0]}` : '';
			rows.push(
				...link(
					[
						ends(
							[
								{ t: me ? '▌' : ' ', c: p.pri, b },
								{ t: `${glyph} `, c: p[c], b },
								{ t: cut(i.title, w - 10), c: me ? p.pri : p.text, w: me, b },
							],
							[{ t: ago(i.since, q.now) + ' ', c: p.muted, b }],
							w,
						).map((y) => ({ ...y, b })),
					],
					`sel:${i.id}`,
				),
			);
			if (wide)
				rows.push(
					...link(
						[
							fit(
								[
									{ t: me ? '▌' : ' ', c: p.pri, b },
									{ t: `  ${cut(`${i.stageTitle || 'Not started'}, ${name(i)}${team}`, w - 5)}`, c: p.muted, b },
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
	const firsts = (r: Row[]) => new Set(r.map((y) => y[0]?.k).filter(Boolean));
	if (from > 0 && on !== from)
		out[0] = [{ t: `  ↑ ${firsts(rows).size - firsts(rows.slice(from + 1)).size} more`, c: p.muted }];
	if (from + h < rows.length)
		out[out.length - 1] = [{ t: `  ↓ ${firsts(rows).size - firsts(rows.slice(0, from + h - 1)).size} more`, c: p.muted }];
	return out;
}

function empty(q: Ctx, w: number): Row[] {
	const { p, d, s } = q,
		title = (t: string): Row => [{ t, c: p.text, w: true }],
		say = (t: string) => prose(t, Math.min(w, 80), p, p.muted);
	const at = findLine(d.lines, s.q)[0];
	if (s.tab === 1 && at)
		return [
			title(d.missing.includes('items') ? at.title : `${at.title} has no open work`),
			...say('It is one of your factory lines.'),
			[],
			button(p, 'return', 'Open the line', 'pri'),
		];
	if (s.tab === 1 && !s.q && !s.old && !s.only && !d.missing.includes('items'))
		return [
			title('Nothing is open in the factory'),
			...say('New work shows up here as soon as someone files it in Port.'),
			[],
			...flow([button(p, '3', 'See the lines', 'pri'), button(p, '1', 'For you')], w),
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
			button(p, '←', s.q ? 'Clear the search' : s.old ? 'Show all work' : 'Back to Lines', 'sec', 'left'),
		];
	if (d.missing.includes('items'))
		return [
			title('You can’t see work items here'),
			...say('Your Port role does not let you read them. A Port admin can allow it.'),
			[],
			...flow([button(p, 'm', 'Copy a message for your admin', 'pri'), button(p, '3', 'See the lines')], w),
		];
	if (!d.items.length)
		return [
			title('No open work in the factory'),
			...say('New work shows up here when someone adds it in Port.'),
			[],
			button(p, '3', 'See the lines', 'pri'),
		];
	const ask = inAll(d, 'ask');
	return [
		title(allRead(d) ? 'You’re all clear' : 'Nothing found for you'),
		...say(
			`${allRead(d) ? 'Nothing in the factory needs you.' : UNSURE} ${openWork(d)} ${openWork(d) === '1' ? 'item is' : 'items are'} open, and ${ask} ${ask === '1' ? 'waits' : 'wait'} for someone else’s answer.`,
		),
		[],
		...flow([button(p, '2', 'See all work', 'pri'), button(p, '3', 'See the lines')], w),
	];
}

const tally = (p: Pal, items: Item[], gap = '  ', lane?: Lane): Row =>
	STATES.flatMap((s) => {
		const n = lane ? countOf(lane, s) : items.filter((i) => i.state === s).length;
		return n ? [{ t: `${STATE[s]![0]}${n}${gap}`, c: p[STATE[s]![2]] }] : [];
	});
// A line is a track; the work stands at the stage where it is now. Each tile keeps its mark, so colour is never the only sign.
function track(q: Ctx, l: Lane, w: number, on: boolean): Row {
	const { p, v } = q,
		sw = Math.max(2, Math.floor(w / Math.max(1, l.at.length)));
	return l.at.flatMap((a): Row => {
		if (!a.items.length) return [{ t: '─'.repeat(sw), c: p.line }];
		const by = STATES.map((s) => [s, a.items.filter((i) => i.state === s)] as const).filter((y) => y[1].length),
			me = on && a.id === v.stage?.id,
			k = `at:${l.line.id}:${a.id}`,
			room = sw - 1 - (me ? 2 : 0);
		const face = (age: boolean) =>
				by.map(
					([s, i]) =>
						` ${STATE[s]![0]}${i.length}${age && (s === 'ask' || s === 'failed') ? ' ' + ago(i[0]!.since, q.now) : ''} `,
				),
			fits = (f: string[]) => f.join('').length <= room;
		const long = [face(true), face(false)].find(fits),
			tile = (t: string, s: string): Span => ({ t, b: p[STATE[s]![2]], c: p.ink, w: true, k });
		const tiles: Row = long
			? long.map((t, n) => tile(t, by[n]![0]))
			: [{ ...tile(chop(`${STATE[by[0]![0]]![0]}${by[0]![1].length}${by.length > 1 ? '+' : ''}`, sw), by[0]![0]), u: me }];
		const edge = (t: string): Row => (me && long ? [{ t, c: p.pri }] : []),
			r = [...edge('▐'), ...tiles, ...edge('▌')];
		return [...r, { t: '─'.repeat(Math.max(0, sw - len(r))), c: p.line }];
	});
}
function linesTab(q: Ctx, w: number, h: number): Row[] {
	const { p, v, wide, d, s } = q,
		lane = v.lane;
	if (!lane)
		return (
			d.missing.includes('lines')
				? [
						[{ t: 'You can’t see factory lines here', c: p.text, w: true }],
						...prose('Your Port role does not let you read them. A Port admin can allow it.', w - 2, p, p.muted),
						[],
						button(p, 'm', 'Copy a message for your admin', 'pri'),
					]
				: [
						[{ t: 'No factory lines yet', c: p.text, w: true }],
						...prose('Create your first line in Port and it shows up here.', w - 2, p, p.muted),
					]
		).map((r): Row => [{ t: ' ' }, ...r]);
	const live = v.lanes.filter((l) => isLive(l, d)),
		idle = v.lanes.filter((l) => !live.includes(l)),
		l = lane.line,
		st = v.stage,
		cw = w - 4,
		paused = l.status === 'paused';
	const slotW = 11,
		costW = w >= 110 ? 11 : 0,
		capW = w >= 116 ? 12 : 0,
		nameW = wide ? Math.max(24, Math.min(34, Math.floor(w * 0.22))) : w - 24,
		sort = SORTS[s.sort % SORTS.length]!.name,
		by = `Sort: ${sort}`,
		tw = w - nameW - slotW - costW - capW - 1;
	const full = (l: Lane) => l.line.max > 0 && l.line.held >= l.line.max,
		slots = (l: Lane): Span =>
			l.line.status === 'paused'
				? { t: '‖ paused', c: p.warn }
				: { t: heldOf(d, l.line), c: full(l) && l.items.some((i) => i.state === 'queued') ? p.warn : p.muted };
	const row = (l: Lane): Row[] => {
		const on = l === lane,
			b = on ? p.hover : p.bg,
			k = `at:${l.line.id}`,
			name: Row = [
				{ t: on ? '▌ ' : '  ', c: p.pri, k },
				{ t: pad(l.line.title, nameW - 3) + ' ', c: on ? p.pri : p.text, w: on, k },
			],
			cost = l.line.done ? usd(avg(l.line)) : '-',
			wait = oldest(l) ? ago(oldest(l), q.now) : '-',
			now: Span = l.line.status === 'paused' ? slots(l) : { ...slots(l), t: heldOf(d, l.line).replace(' of ', '/') };
		if (!wide) {
			// beside the chat: slots, and the wait or the cost, whichever the list is sorted by
			const last: Span = { t: (sort === 'average cost' ? cost : wait).padStart(8), c: p.muted },
				cols: Row =
					w < 58
						? [sort === 'most urgent' || sort === 'fullest' ? { ...now, t: now.t.padStart(9) } : last]
						: [{ ...now, t: now.t.padStart(9) }, last],
				marks = tally(p, l.items, ' ', l);
			return [
				fit(
					ends([name[0]!, { ...name[1]!, t: cut(l.line.title, w - 3 - len(marks) - len(cols)) }], [...marks, ...cols], w),
					w,
					b,
				),
			];
		}
		const out = [
			fit(
				[
					...name,
					...fit(track(q, l, tw, on), tw + 1, b),
					{ ...slots(l), t: pad(slots(l).t, slotW) },
					...(costW ? [{ t: pad(cost, costW), c: p.muted }] : []),
					...(capW ? [{ t: l.line.cap ? usd(l.line.cap) : 'none', c: p.muted }] : []),
				],
				w,
				b,
			),
		];
		if (!on || !l.at.length) return out;
		const sw = Math.max(2, Math.floor(tw / l.at.length)),
			n = l.at.indexOf(st!); // the selected line names its stages
		out.push(
			fit(
				[
					{ t: ' '.repeat(nameW) },
					...(sw >= 11
						? l.at.map((a): Span => ({
								t: pad(' ' + a.title, sw - 1) + ' ',
								c: a === st ? p.pri : p.muted,
								w: a === st,
								k: a.items.length ? `${k}:${a.id}` : undefined,
							}))
						: st
							? [
									{ t: ' '.repeat(Math.max(0, Math.min(n * sw, tw - st.title.length - 2))) },
									{ t: '↑ ', c: p.muted },
									{ t: st.title, c: p.pri, w: true },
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
	const pause = lineOffers(d, l, q.view ?? NONE)[0],
		act: Row[] = flow(
			[
				...(st
					? [button(p, 'return', st.items.length === 1 ? 'See this item' : `See these ${st.items.length} items`, 'pri')]
					: []),
				button(p, 'o', 'Open line in Port', st ? 'sec' : 'pri'),
				...(pause ? [button(p, 'p', LABEL[pause])] : []),
				button(p, 'y', 'Copy link'),
			],
			cw,
		);
	const queued = l.queued,
		why = queued ? whyQueued(l, d.more.items) : null;
	const inn: Row[] = [
		[
			{ t: l.title, c: p.text, w: true },
			{ t: st ? `, ${st.title}` : '', c: p.text, w: true },
		],
	];
	if (paused)
		inn.push(...prose(`‖ Paused. ${l.why || 'Nothing new starts until it is resumed.'}`, cw, p, p.warn).slice(0, 2));
	else if (why)
		inn.push(
			...prose(
				`${queued} queued. ${d.more.items || (l.max && l.held >= l.max) ? why.why : `${l.max - l.held} slots are free, so they should start soon. If not, open one in Port.`}`,
				cw,
				p,
				p.warn,
			).slice(0, 3),
		);
	inn.push(
		...[
			{
				t: `${heldOf(d, l)} slots${d.missing.includes('items') ? '' : ' held'}. ${l.done ? `${l.done}${d.more.done ? ' or more' : ''} finished, ${usd(l.doneCost / l.done)} average per item` : d.missing.includes('items') ? 'You can’t see its work items' : 'Nothing finished yet'}. ${l.cap ? `${usd(l.cap)} monthly limit` : 'No monthly limit'}.${awayOf(l) ? ` ${count(awayOf(l), 'more item')} on this line only in Port.` : ''}`,
				c: p.muted,
			},
		]
			.flatMap((x) => prose(x.t, cw, p, p.muted))
			.slice(0, 2),
	);
	const stages: Row[] = wide
		? []
		: lane.at
				.filter((a) => a.items.length)
				.map((a) => [
					{ t: a === st ? '▌' : ' ', c: p.pri, k: `at:${l.id}:${a.id}` },
					{ t: pad(a.title, cw - 20), c: p.text, w: a === st, k: `at:${l.id}:${a.id}` },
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
					{ t: pad(`  ${by}`, nameW), c: p.muted, k: 's' },
					{ t: pad('Where the work is', tw + 1), c: p.muted },
					{ t: pad('Slots held', slotW), c: p.muted },
					...(costW ? [{ t: pad('Avg cost', costW), c: p.muted }] : []),
					...(capW ? [{ t: 'Month limit', c: p.muted }] : []),
				],
			]
		: [
				ends(
					[{ t: `  ${by}`, c: p.muted, k: 's' }],
					w < 58
						? [{ t: sort === 'average cost' ? 'Avg cost' : sort === 'longest wait' ? 'Waited' : 'Slots', c: p.muted }]
						: [
								{ t: 'Slots'.padStart(9), c: p.muted },
								{ t: (sort === 'average cost' ? 'Avg cost' : 'Waited').padStart(9), c: p.muted },
							],
					w,
				),
			];
	blocks.slice(lo, hi).forEach((b) => {
		if (airy) rows.push([]);
		rows.push(...b);
	});
	if (hi - lo < blocks.length)
		rows.push([{ t: `  ${count(blocks.length - (hi - lo), 'more line')}, ↑↓ to reach them`, c: p.muted }]);
	const spare = () =>
		h - act.length - inn.length - 1 - rows.length - stageRows - (st ? Math.min(4, st.items.length + 1) : 0);
	if (idle.length && spare() > 4)
		rows.push(
			[],
			...prose(
				cut(
					`${count(idle.length, 'line')} with no open work: ${idle.map((l) => l.line.title).join(', ')}`,
					(w - 4) * 2 - 24,
				),
				w - 4,
				p,
				p.muted,
			)
				.slice(0, 2)
				.map((r) => [{ t: '  ' }, ...r]),
		);
	if (spare() > (wide ? 3 : 5) && w >= 66)
		rows.push(
			[],
			[
				{ t: '  ' },
				...STATES.flatMap((x): Row => [
					{ t: `${STATE[x]![0]} `, c: p[STATE[x]![2]] },
					{ t: `${STATE[x]![1]}${wide ? '   ' : '  '}`, c: p.muted },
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
				link(
					[
						[
							{ t: `${STATE[i.state]![0]} `, c: p[STATE[i.state]![2]] },
							{ t: pad(i.title, Math.max(12, Math.min(90, cw - (wide ? 44 : 8)))), c: p.text2 },
							{ t: ` ${ago(i.since, q.now).padStart(4)}`, c: p.muted },
							{
								t: wide
									? `  ${i.state === 'running' ? 'running' : i.state === 'failed' ? `${people(i, d.me)[0] ?? 'an admin'} can fix it` : 'waiting for ' + waitsOn(i, d.me)}`
									: '',
								c: p.muted,
							},
						],
					],
					`go:${i.id}`,
				),
			),
		);
		if (show.length && show.length < st.items.length)
			inn.push([{ t: `  and ${st.items.length - show.length} more`, c: p.muted }]);
	}
	const pre = [...rows, ...inn.map((r): Row => [{ t: '  ' }, ...r])].slice(0, Math.max(0, h - act.length - 1));
	return [...pre, [], ...act.map((r): Row => [{ t: '  ' }, ...r])].slice(-h);
}

function help(q: Ctx, w: number, h: number): Row[] {
	const { p, s } = q,
		title = (t: string): Row => [{ t, c: p.text, w: true }],
		n = w < 60 ? 15 : 20;
	const l = (k: string, t: string, c = p.text): Row[] =>
		prose(t, w - n, p).map((r, m) => [{ t: pad(m ? '' : k, n), c }, ...r]);
	const all: Row[] = [
		title('What the marks mean'),
		...STATES.flatMap((y) =>
			l(
				w < 60 ? STATE[y]![0] + ' ' + (y === 'ask' ? 'Answer' : STATE[y]![1]) : `${STATE[y]![0]} ${STATE[y]![1]}`,
				{
					ask: 'a named person or team has to decide',
					failed: 'the stage stopped and will not restart by itself',
					running: 'an agent or a person is on it',
					waiting: 'for a review, a check or a merge',
					queued: 'for a free slot: a line works on a limited number of items',
				}[y]!,
				p[STATE[y]![2]],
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
	q.most = Math.max(0, all.length - h + 2);
	const from = Math.min(s.scroll, q.most);
	return [
		...box(all.slice(from, from + h - 2), w, Math.min(all.length, h - 2), p.bg),
		[],
		[{ t: q.most ? '↑↓ scroll, any other key closes' : 'Any key closes', c: p.muted }],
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
	const make = (s: Nav): { rows: Row[]; q: Ctx } => {
		const q: Ctx = { p, d, det, s, v: place(s, d), W, H, view, wide: W >= 100, most: 0, now: Math.max(d.at, clock) };
		return { rows: paint(q), q };
	};
	let shot = make(s);
	let act: Act | null = null; // what the keys of this frame ask for: posts of one frame replace each other
	const press1 = (k: string, seen = s.seen, clicked = false) => {
		const r = step(clicked ? click(s, k) : s, k, d, det, shot.q.most, view);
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
			if (e.x < x + sp.t.length) {
				if (sp.k) {
					if (s.mode === 'search') {
						press1('return');
						shot = make(s);
					}
					press1(sp.k, s.seen, true);
				}
				return;
			}
			x += sp.t.length;
		}
	});
	const { Box, Text } = surface.elements;
	return (
		<Box flexDirection="column" width={W} height={H} backgroundColor={p.bg}>
			{shot.rows.map((r) => (
				<Text wrap="clip">
					{join(r, p).map((x) => (
						<Text
							color={x.c ?? p.text}
							{...(x.b === p.bg ? {} : { backgroundColor: x.b })}
							{...(x.w ? { weight: 'bold' } : {})}
							{...(x.u ? { underline: true } : {})}
						>
							{x.t.replace(/\u200b/g, '')}
						</Text>
					))}
				</Text>
			))}
		</Box>
	);
}

function paint(q: Ctx): Row[] {
	const { p, d, s, v, W, H, wide } = q,
		at = s.only ? 2 : s.tab;
	const tab = (n: number, t: string, c: number | string, hot = false): Row => {
		const on = n === at,
			b = on ? p.pri : undefined,
			k = String(n + 1);
		return [
			{ t: ` ${n + 1} `, c: on ? p.priFg : p.muted, b, k },
			{ t: t + ' ', c: on ? p.priFg : p.text2, b, w: on, k },
			...(c ? [{ t: `(${c}) `, c: on ? p.priFg : hot ? p.warn : p.muted, b, w: on, k }] : []),
			{ t: ' ' },
		];
	};
	const old = q.now - d.at,
		age = ago(new Date(d.at).toISOString(), q.now);
	const head = ends(
		[
			...tab(0, 'For you', forMe(d), true),
			...tab(1, W < 46 ? 'All' : 'All work', d.items.length && !d.missing.includes('items') ? openWork(d) : 0),
			...tab(2, 'Lines', 0),
		],
		wide
			? [
					{
						t: `${cut(d.org, 28)}, ${who(d.me)}, updated ${old < 60000 ? 'just now' : age + ' ago'}   ${badge(!!q.view?.acts)} `,
						c: p.muted,
						k: 'g',
					},
				]
			: W >= 72
				? [{ t: `${badge(!!q.view?.acts)} `, c: p.muted }]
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
				? [{ t: ` ${said}`, c: q.view?.bad ? p.warn : p.ok }]
				: ends([{ t: ` ${keys}`, c: p.muted }], s.mode ? [] : [{ t: '? help ', c: p.muted, k: '?' }], W);
	const h = H - 3,
		bar: Row[] = [];
	// A message that does not fit on the last row, such as a link to copy by hand, is shown whole.
	if (long) {
		for (let t = said; t;) {
			const c = chop(t, W - 2);
			bar.push([{ t: ` ${c}`, c: q.view?.bad ? p.warn : p.ok }]);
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
				p.bad,
			).map((r) => [{ t: ' ' }, ...link([r], 'g')[0]!]),
			[],
		);
	if (d.missing.some((m) => m !== 'items') || (d.missing.length && s.tab === 2))
		bar.push(
			...prose(
				`You can’t see ${hiddenFrom(d)}, so some names and progress are missing. A Port admin can allow it. Press m to copy a message for them.`,
				W - 2,
				p,
				p.warn,
			).map((r) => [{ t: ' ' }, ...link([r], 'm')[0]!]),
			[],
		);
	if (leftOut(d) && s.tab > 0)
		bar.push(
			...prose(leftOut(d), W - 2, p, p.muted)
				.slice(0, H < 30 ? 1 : 3)
				.map((r) => [{ t: ' ' }, ...r]),
			[],
		);
	if (q.view?.tips && !s.mode && H >= 24)
		bar.push(
			[{ t: ' New here?', c: p.text, w: true }],
			...tips(false, q.view.acts)
				.flatMap((t, n) => prose(`${n + 1}. ${t}`, W - 3, p, p.text2))
				.map((r): Row => [{ t: ' ' }, ...r]),
			[{ t: ' ' }, ...button(p, 'x', 'Got it')],
			[],
		);
	if (s.tab === 1 && (s.mode === 'search' || s.q))
		bar.push(
			[
				{ t: ' / ', c: p.muted, k: '/' },
				{ t: s.q, c: p.text, w: true, k: '/' },
				{ t: s.mode === 'search' ? '▏' : '', c: p.pri },
				{ t: `  ${count(v.flat.length, 'match', 'matches')}`, c: p.muted },
			],
			[],
		);
	else if (s.only) {
		const l = v.lanes.find((y) => y.line.id === s.only!.line);
		bar.push(
			[
				{ t: ' ← Lines ', c: p.text, k: 'left' },
				{ t: ` ${l?.line.title}, ${l?.at.find((a) => a.id === s.only!.stage)?.title ?? 'not started'}`, c: p.muted },
			],
			[],
		);
	} else if (s.old && s.tab === 1)
		bar.push(
			[
				{ t: ` Waiting over 2 days: ${v.flat.length} `, c: p.warn, w: true },
				{ t: ' d shows all', c: p.muted, k: 'd' },
			],
			[],
		);
	const inset = (rows: Row[], x: number, w: number): Row[] => rows.map((r) => fit([{ t: ' '.repeat(x) }, ...r], w, p.bg)),
		room = Math.max(1, h - bar.length);
	let main: Row[];
	if (s.hold || s.mode === 'gone') main = inset(decision(q, Math.min(W - 6, 100), room), 3, W);
	else if (s.mode === 'help') main = inset(help(q, W - 6, room), 3, W);
	else if (s.tab === 2) main = linesTab(q, W - 2, room).map((r) => fit([{ t: ' ' }, ...r], W, p.bg));
	else if (!v.it) main = inset(empty(q, W - 6), 3, W);
	else if (s.read) main = inset(reader(q, v.it, W - 4, room), 2, W);
	else if (wide) {
		const lw = Math.min(56, Math.floor(W * 0.36)),
			a = box(list(q, lw, room, p.raised), lw, room, p.raised),
			b = box(inset(item(q, v.it, W - lw - 6, room), 3, W - lw), W - lw, room, p.bg);
		main = a.map((r, n) => [...r, ...b[n]!]);
	} else {
		const need = v.flat.length + v.groups.length * 2 - 1,
			lh = Math.min(need, room < 28 ? 4 : Math.floor(room * 0.3));
		main = [
			...box(list(q, W, lh, p.raised), W, lh, p.raised),
			fit([], W, p.bg),
			...inset(item(q, v.it, W - 4, room - lh - 1), 2, W),
		];
	}
	return [fit(head, W, p.bg), fit([], W, p.bg), ...box([...bar, ...main], W, h, p.bg), fit(foot, W, p.bg)];
}
export { START };
