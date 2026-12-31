// The factory in the Claude app and in editors: real text sizes, cards and pictures, in the app's own light or dark colours.
// It shares step() with the terminal, so a press means the same thing in both.
import type { Data, Detail, Item, Nav, View } from '../types';
import {
	ACTION_KEY,
	ACTION_LABEL,
	ACTION_NOTE,
	betaBadge,
	confirmationText,
	firstTimeTips,
	lineOffers,
	offers,
	portButtonLabel,
} from './actions';
import { itemCost, itemFacts, itemSituation } from './item-summary';
import type { DrawContext } from './item-summary';
import { webLink } from './port-text';
import {
	countLabel,
	formatAge,
	formatDollars,
	formatDuration,
	linkName,
	nameFromEmail,
	safeMarkdown,
	shorten,
} from './text';
import { DARK, STATE, STATE_ORDER } from './theme';
import {
	averageCost,
	findLines,
	isAgentRun,
	isEverythingRead,
	isLiveLane,
	LANE_SORTS,
	leftOutNotice,
	lineName,
	MAYBE_MORE_FOR_YOU,
	missingPartNames,
	needsMe,
	needsMeCount,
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
import { place } from './step';

const raw = (t: string) => t.replace(/\u200b/g, '');
const esc = (t: string) => raw(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Status colours are Port's. They are always a fill with dark ink on it, so they read on a light and on a dark app.
const fill = (state: string) => DARK[STATE[state]!.colour];
const svg = (w: number, h: number, body: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const SHAPE: Record<string, string> = {
	ask: '<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="F"/>',
	failed:
		'<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="#1E1C24" stroke-width="1.7" stroke-linecap="round"/>',
	running: '<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M6.5 5.2v5.6L11 8Z" fill="#1E1C24"/>',
	waiting:
		'<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M8 4.8V8l2.2 1.4" stroke="#1E1C24" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
	queued: '<circle cx="8" cy="8" r="5.6" fill="none" stroke="F" stroke-width="1.8"/>',
	done: '<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M5 8.2l2.1 2.1L11 6.2" stroke="#1E1C24" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
};
// The thin outline keeps the light colours visible on a white page.
const mark = (state: string) =>
	SHAPE[state]!.replace(/fill="F"\/>/, 'fill="F" stroke="#7A7885" stroke-width="1"/>').replace(
		/F(?=")/g,
		state === 'done' ? DARK.success : fill(state),
	);
// Port's official symbol in its white tile.
const LOGO = svg(
	28,
	28,
	'<rect x=".5" y=".5" width="27" height="27" rx="7" fill="#FFFFFF" stroke="#C4C4CE"/><g transform="translate(2 2) scale(.2)"><path d="M82.5 22.5C90.7843 22.5 97.5 29.2157 97.5 37.5V97.5H37.5C29.2157 97.5 22.5 90.7843 22.5 82.5V82.415H82.418V22.5H82.5ZM60.1689 69.3721H22.5V31.7041L60.1689 69.3721ZM68.9668 59.7227L31.7412 22.5H68.9668V59.7227Z" fill="black"/></g>',
);
const pillW = (t: string) => Math.round(raw(t).length * 6.6 + 30);
const pill = (state: string, t: string) =>
	svg(
		pillW(t),
		22,
		`<rect width="${pillW(t)}" height="22" rx="11" fill="${state === 'queued' ? '#C4C4CE' : fill(state)}"/><g transform="translate(6 4.5) scale(.8)">${SHAPE[state]!.replace(/#1E1C24/g, state === 'queued' ? '#C4C4CE' : fill(state)).replace(/F(?=")/g, '#1E1C24')}</g><text x="23" y="15" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="600" fill="#1E1C24">${esc(t)}</text>`,
	);

export type Tools = {
	go: (k: string) => Promise<unknown>;
	find: (q: string) => Promise<unknown>;
	type: (t: string) => Promise<unknown>;
};

export function App(
	El: any,
	h0: { d: Data; det: Record<string, Detail>; nav: Nav; view: View; cols: number; now: number },
	tools: Tools,
): any {
	const { Box, Text, Button, Svg, Input, Markdown, Link } = El,
		{ d, det, cols, view } = h0,
		s = h0.nav,
		v = place(s, d),
		wide = cols >= 96,
		now = h0.now;
	const q: DrawContext = {
		palette: DARK,
		data: d,
		details: det,
		nav: s,
		place: v,
		width: 200,
		height: 60,
		isWide: true,
		mostRows: 0,
		now,
		view,
	};
	const icon = (state: string, size = 14) => (
		<Svg
			source={svg(16, 16, mark(state))}
			alt={state === 'done' ? 'Passed' : STATE[state]!.label}
			width={size}
			height={size}
		/>
	);
	const T = (t: string, o: any = {}) => <Text {...o}>{raw(t)}</Text>;
	const dim = (t: string, o: any = {}) => T(t, { color: 'inactive', ...o });
	const h1 = (t: string) => T(t, { size: 'title', weight: 'semibold', color: 'text' }),
		h2 = (t: string) => T(t, { size: 'heading', weight: 'semibold', color: 'text' }),
		h3 = (t: string) => T(t, { weight: 'semibold', color: 'text' });
	const rule = () => <Box height={0.05} width="100%" backgroundColor="promptBorder" />;
	// Port's primary button: the strongest contrast there is, white on dark and dark on light.
	const btn = (k: string, label: string, o: { hot?: string; kind?: 'pri' | 'sec' | 'quiet'; id?: string } = {}) => {
		const pri = o.kind === 'pri',
			key = o.id ?? `b-${k}`;
		return (
			<Button key={key} plain label={raw(label)} {...(o.hot ? { hotkey: o.hot } : {})} onPress={() => tools.go(k)}>
				<Box
					key={`${key}-box`}
					paddingX="md"
					paddingY="xs"
					{...(pri ? { backgroundColor: 'text' } : {})}
					{...(o.kind === 'quiet'
						? {}
						: { borderStyle: 'round', borderColor: pri ? 'text' : 'promptBorder', hover: { borderColor: 'text' } })}
				>
					<Text
						color={pri ? 'inverseText' : 'text'}
						weight="medium"
						wrap="end"
						{...(o.kind === 'quiet' ? { hover: { underline: true } } : {})}
					>
						{raw(label)}
					</Text>
				</Box>
			</Button>
		);
	};
	// A page in the browser: Claude's own link, so it opens on the computer the person is looking at.
	// Only the words of a link can be clicked, so the space at its sides is part of the words.
	const SIDE = '\u00a0\u00a0\u00a0';
	const out = (url: string, label: string, kind: 'pri' | 'sec' = 'sec') => (
		<Box
			paddingY="xs"
			borderStyle="round"
			borderColor={kind === 'pri' ? 'text' : 'promptBorder'}
			{...(kind === 'pri' ? { backgroundColor: 'text' } : {})}
		>
			<Link href={url}>
				<Text color={kind === 'pri' ? 'inverseText' : 'text'} weight="medium">
					{SIDE + raw(label) + ' ↗' + SIDE}
				</Text>
			</Link>
		</Box>
	);
	const row = (...kids: any[]) => (
		<Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
			{kids}
		</Box>
	);
	const card = (kids: any, o: any = {}) => (
		<Box flexDirection="column" gap="sm" paddingX="lg" paddingY="md" borderStyle="round" borderColor="promptBorder" {...o}>
			{kids}
		</Box>
	);
	const md = (t: string) => <Markdown text={safeMarkdown(raw(t))} />;

	// ---- the top: whose factory, how fresh, and the three tabs
	const m = needsMe(d.items),
		mine = m.toDecide.length + m.toFix.length,
		at = s.only ? 2 : s.tab,
		stale = now - d.at > 240000 || !!d.error;
	const tab = (n: number, t: string) => {
		const on = n === at;
		return (
			<Button key={`tab-${n}`} plain label={t} hotkey={String(n + 1)} onPress={() => tools.go(String(n + 1))}>
				<Box key={`tab-${n}-box`} flexDirection="column" gap="xs">
					<Text color={on ? 'text' : 'inactive'} weight={on ? 'semibold' : 'regular'} hover={{ color: 'text' }}>
						{t}
					</Text>
					<Box height={0.12} width="100%" backgroundColor={on ? 'text' : 'transparent'} />
				</Box>
			</Button>
		);
	};
	const head = (
		<Box flexDirection="column" gap="md">
			<Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="md">
				<Box flexDirection="row" alignItems="center" gap="sm">
					<Svg source={LOGO} alt="Port" width={28} height={28} />
					{h2('Software Factory')}
					{wide ? dim(`${shorten(d.org, 28)}, ${nameFromEmail(d.me)}`) : null}
					{dim(betaBadge(view.acts), { size: 'footnote' })}
				</Box>
				<Box flexDirection="row" alignItems="center" gap="sm">
					{cols < 80 && !stale
						? null
						: T(stale ? `From ${formatAge(new Date(d.at).toISOString(), now)} ago` : 'Up to date', {
								color: stale ? 'warning' : 'inactive',
								size: 'footnote',
							})}
					{btn('g', 'Refresh', { kind: 'quiet' })}
				</Box>
			</Box>
			<Box flexDirection="column">
				<Box flexDirection="row" gap="lg">
					{tab(0, `For you${needsMeCount(d) ? `  ${needsMeCount(d)}` : ''}`)}
					{tab(1, d.missing.includes('items') ? 'All work' : `All work  ${openItemCount(d)}`)}
					{tab(2, 'Lines')}
				</Box>
				{rule()}
			</Box>
			{d.error
				? card(
						[h3('Port is not answering'), dim('These are the last numbers it gave. The panel tries again every minute.')],
						{ borderColor: 'warning' },
					)
				: null}
			{d.missing.length
				? card(
						[
							T(`You can’t see ${missingPartNames(d)}, so some names and progress are missing. A Port admin can allow it.`, {
								color: 'text',
							}),
							row(btn('m', 'Copy a message for your admin')),
						],
						{ borderColor: 'warning' },
					)
				: null}
			{leftOutNotice(d) && s.tab > 0 ? dim(leftOutNotice(d)) : null}
			{view.note ? (
				<Box flexDirection="row" gap="sm" alignItems="center">
					{view.bad ? null : icon('done', 14)}
					<Box flexShrink={1}>{T(view.note, { color: view.bad ? 'warning' : 'text' })}</Box>
				</Box>
			) : null}
			{view.tips && (s.tab > 0 || s.read) ? newHere() : null}
		</Box>
	);
	function newHere() {
		return card([
			h3('New here?'),
			...firstTimeTips(true, view.acts).map((t, n) => (
				<Box flexDirection="row" gap="sm">
					<Box width={3} flexShrink={0}>
						{dim(`${n + 1}.`)}
					</Box>
					<Box flexShrink={1}>{T(t, { color: 'text' })}</Box>
				</Box>
			)),
			row(btn('x', 'Got it')),
		]);
	}

	// ---- lists
	const itemRow = (i: Item) => {
		const yours = m.toDecide.includes(i) || m.toFix.includes(i),
			wait =
				i.state === 'running'
					? i.progress || 'running'
					: i.state === 'failed'
						? `${waitingOnNames(i, d.me)[0] ?? 'an admin'} can fix it`
						: `waits for ${waitingOnText(i, d.me)}`;
		return (
			<Button
				key={`i-${i.id}`}
				plain
				label={`${STATE[i.state]!.label}: ${raw(i.title)}`}
				onPress={() => tools.go(`open:${i.id}`)}
			>
				<Box key={`i-${i.id}-box`} flexDirection="column" gap="sm" width="100%">
					<Box flexDirection="row" gap="sm" alignItems="flex-start" width="100%">
						<Box width={2.5} paddingTop="xs">
							{icon(i.state)}
						</Box>
						<Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
							<Text color="text" weight="medium" wrap="end" hover={{ underline: true }}>
								{raw(i.title)}
							</Text>
							<Text color="inactive" size="footnote" wrap="end">
								{raw(`${lineName(d, i)}  ·  ${i.stageTitle || 'Not started'}  ·  ${shorten(wait, 70)}`)}
							</Text>
						</Box>
						{wide && i.cost ? (
							<Box width={9} justifyContent="flex-end">
								<Text color="inactive" tabular>
									{formatDollars(i.cost)}
								</Text>
							</Box>
						) : null}
						<Box width={6} justifyContent="flex-end">
							<Text color={yours ? 'text' : 'inactive'} tabular>
								{formatAge(i.since, now)}
							</Text>
						</Box>
					</Box>
					{rule()}
				</Box>
			</Button>
		);
	};
	// A very long list shows its first items; search reaches the rest.
	const caption = () =>
		wide ? (
			<Box flexDirection="row" gap="sm" justifyContent="flex-end">
				{dim('Cost so far', { size: 'footnote' })}
				{dim('· Time in this state', { size: 'footnote' })}
			</Box>
		) : null;
	const most = Math.max(12, Math.floor(90 / Math.max(1, v.groups.length)));
	const groups = () =>
		v.groups.map((g) => (
			<Box flexDirection="column" gap="sm">
				<Box flexDirection="row" gap="sm" alignItems="center">
					{h3(g.title)}
					{dim(String(g.items.length))}
				</Box>
				{rule()}
				{g.items.slice(0, most).map(itemRow)}
				{g.items.length > most ? dim(`${g.items.length - most} more. Search to find them, or open them from Lines.`) : null}
			</Box>
		));
	const tiles = () => (
		<Box flexDirection="row" flexWrap="wrap" gap="sm">
			{STATE_ORDER.map((y) => {
				return (
					<Box
						flexDirection="column"
						flexGrow={1}
						minWidth={14}
						paddingX="md"
						paddingY="sm"
						borderStyle="round"
						borderColor="promptBorder"
					>
						<Box flexDirection="row" gap="xs" alignItems="center">
							{icon(y)}
							{dim(STATE[y]!.label, { size: 'footnote' })}
						</Box>
						<Text size="title" weight="semibold" tabular color="text">
							{openCountInState(d, y)}
						</Text>
					</Box>
				);
			})}
		</Box>
	);
	const noItems = () =>
		card([
			h3('You can’t see work items here'),
			dim('Your Port role does not let you read them. A Port admin can allow it.'),
			row(btn('3', 'See the lines', { kind: 'pri', id: 'see-lines' })),
		]);
	const forYou = () =>
		d.missing.includes('items') ? (
			noItems()
		) : !d.items.length ? (
			<Box flexDirection="column" gap="lg">
				<Box flexDirection="column" gap="xs">
					{h1('No open work in the factory')}
					{dim('New work shows up here when someone adds it in Port.')}
				</Box>
				{view.tips ? newHere() : null}
				{row(btn('3', 'See the lines', { kind: 'pri', id: 'see-lines' }))}
			</Box>
		) : (
			<Box flexDirection="column" gap="lg">
				{v.flat.length ? (
					h1(
						mine
							? `${[m.toDecide.length && countLabel(m.toDecide.length, 'decision'), m.toFix.length && countLabel(m.toFix.length, 'failure')].filter(Boolean).join(' and ')} ${mine === 1 ? 'needs' : 'need'} you`
							: 'Your work is moving',
					)
				) : (
					<Box flexDirection="column" gap="xs">
						{h1(isEverythingRead(d) ? 'You’re all clear' : 'Nothing found for you')}
						{dim(
							`${isEverythingRead(d) ? 'Nothing in the factory needs you.' : MAYBE_MORE_FOR_YOU} Here is how it is doing.`,
						)}
					</Box>
				)}
				{view.tips ? newHere() : null}
				{v.flat.length
					? [caption(), groups()]
					: [
							tiles(),
							row(btn('2', 'See all work', { kind: 'pri', id: 'see-all' }), btn('3', 'See the lines', { id: 'see-lines' })),
						]}
			</Box>
		);
	const allWork = () => {
		if (d.missing.includes('items')) return noItems();
		const only = s.only && v.lanes.find((l) => l.line.id === s.only!.line),
			hit = findLines(d.lines, s.q)[0];
		return (
			<Box flexDirection="column" gap="lg">
				{only ? (
					<Box flexDirection="column" gap="xs">
						{row(btn('left', '← Lines', { kind: 'quiet' }))}
						{h1(only.stages.find((a) => a.id === s.only!.stage)?.title ?? 'Not started')}
						{dim(only.line.title)}
					</Box>
				) : (
					<Box flexDirection="row" flexWrap="wrap" gap="sm" alignItems="center">
						<Box flexGrow={1} minWidth={24}>
							<Input
								key="find"
								placeholder="Search a title, person, line or stage"
								value={s.q}
								submitLabel="search"
								onInput={(t: string) => {
									void tools.find(t);
								}}
								onSubmit={(t: string) => {
									void tools.find(t);
								}}
							/>
						</Box>
						{btn('d', s.old ? '✓ Waiting over 2 days' : 'Waiting over 2 days', { hot: 'd' })}
					</Box>
				)}
				{v.flat.length
					? [caption(), groups()]
					: card([
							h3(s.q ? `Nothing matches “${s.q}”` : s.old && !only ? 'Nothing has waited over 2 days' : 'No open work here'),
							dim(
								s.q
									? d.hidden || d.more.items
										? `Only the ${d.items.length} items loaded here were searched. Port may have more.`
										: 'Try a title, a person, a line or a stage.'
									: s.old && !only
										? 'Everything open moved in the last two days.'
										: 'Everything here has moved on.',
							),
							s.old && !only && !s.q ? row(btn('d', 'Show all work', { id: 'show-all' })) : null,
							hit && s.q ? row(btn(`line:${hit.id}`, `Open the line ${hit.title}`)) : null,
						])}
			</Box>
		);
	};

	// ---- the question before something is sent. It stands in for the page, so nothing else can be pressed by mistake.
	const decision = () => {
		if (!s.hold)
			return card(
				[
					h2('This changed in Port'),
					T('It is not the same any more as what you read. Nothing was sent.', { color: 'text' }),
					row(btn('return', 'Look again', { kind: 'pri', id: 'look-again' })),
				],
				{ borderColor: 'warning' },
			);
		const x = det[s.hold.id],
			to = confirmationText(s.hold, s, d, x),
			words = ACTION_NOTE[s.hold.verb],
			form = x?.ask?.form ?? [],
			ask = form[s.picks.length],
			back = btn('left', 'Back', { kind: 'quiet', id: 'hold-back' });
		const lines = (t: string) => t.split('\n').map((a) => T(a || ' ', { color: 'text' }));
		const write = (hint: string, must: boolean) => [
			<Input
				key={`write-${s.mode}-${s.picks.length}`}
				placeholder={hint}
				value={s.note}
				submitLabel="next"
				onInput={(t: string) => {
					void tools.type(t);
				}}
				onSubmit={(t: string) => {
					void tools.type(t).then(() => tools.go('next'));
				}}
			/>,
			row(btn('next', 'Next', { kind: s.note.trim() || !must ? 'pri' : 'sec', id: 'hold-next' }), back),
		];
		if (s.mode === 'note' && words)
			return card(
				[
					h2(`${ACTION_LABEL[s.hold.verb]}: ${to.name}`),
					dim(words.question),
					...write(words.isRequired ? 'Your reason' : 'Optional', words.isRequired),
				],
				{ borderColor: 'text' },
			);
		if (s.mode === 'form' && ask)
			return card(
				[
					h2(to.name),
					dim(`Question ${s.picks.length + 1} of ${form.length}`),
					...lines(ask.ask),
					...(s.own || !ask.options.length
						? write('Your answer', true)
						: [
								<Box flexDirection="column" gap="sm" alignItems="flex-start">
									{[...ask.options, 'Something else'].map((o, n) => btn(`pick:${n}`, o, { id: `pick-${n}` }))}
								</Box>,
								row(back),
							]),
				],
				{ borderColor: 'text' },
			);
		return card(
			[
				h2(to.title),
				T(to.name, { weight: 'semibold', color: 'text' }),
				...to.paragraphs.map((a) => <Box flexDirection="column">{lines(a)}</Box>),
				d.error ? T('Port is not answering now. You can confirm when it does.', { color: 'warning' }) : null,
				row(
					d.error ? null : btn('yes', to.yesLabel, { kind: 'pri', id: 'hold-yes' }),
					btn('no', 'No, go back', { id: 'hold-no' }),
				),
			],
			{ borderColor: 'text' },
		);
	};

	// ---- one item
	// One button does the job, in Port. The rest help to decide.
	const act = (it: Item, x: Detail | undefined, low = false) => {
		const url = webLink(d.region, d.orgId, 'item', it.id),
			id = low ? 'low' : 'act',
			can = offers(d, it, x, view);
		return row(
			...can.map((y, n) => btn(ACTION_KEY[y], ACTION_LABEL[y], { id: `${id}-${y}`, kind: n ? 'sec' : 'pri' })),
			out(url, can.length ? 'Open in Port' : portButtonLabel(it, x), can.length ? 'sec' : 'pri'),
			btn('c', 'Ask Claude', { hot: low ? undefined : 'c', id: `${id}-c` }),
			...(low
				? []
				: [
						x?.pr ? out(x.pr, linkName(x.pr).split(', ')[0]!) : null,
						x?.link ? out(x.link.url, linkName(x.link.url, x.link.name)) : null,
						btn('y', 'Copy link', { hot: 'y', id: 'act-y', kind: 'quiet' }),
					]),
		);
	};
	const itemPage = (it: Item) => {
		const x = det[it.id],
			line = d.lines.find((l) => l.id === it.line),
			sit = itemSituation(q, it, x),
			n = line?.stages.findIndex((y) => y.id === it.stage) ?? -1;
		const told = it.state === 'ask' && x ? [...x.runs].reverse().find((r) => r.why) : undefined,
			part = (t: string, ...kids: any[]) => (
				<Box flexDirection="column" gap="sm">
					{h2(t)}
					{kids}
				</Box>
			);
		const status = (
			<Box flexDirection="row" gap="sm" alignItems="center">
				<Svg
					source={pill(it.state, STATE[it.state]!.label)}
					alt={STATE[it.state]!.label}
					width={pillW(STATE[it.state]!.label)}
					height={22}
				/>
				{dim(
					`for ${formatAge(it.since, now)}${it.by ? `, requested by ${it.by.toLowerCase() === d.me.toLowerCase() ? 'you' : nameFromEmail(it.by)}` : ''}`,
				)}
			</Box>
		);
		const says = sit.lines.map((r) =>
			r.length > 1 ? (
				<Box flexDirection="row" gap="sm">
					<Box width={11}>{T(r[0]!.text.trim(), { weight: 'medium', color: 'text' })}</Box>
					<Box flexShrink={1}>
						{T(
							r
								.slice(1)
								.map((y) => y.text)
								.join(''),
							{ color: 'text' },
						)}
					</Box>
				</Box>
			) : (
				T(r.map((y) => y.text).join(''), {
					color: r[0]!.colour && /^#/.test(r[0]!.colour) && r[0]!.colour === DARK.text ? 'text' : 'inactive',
				})
			),
		);
		const track = line?.stages.length ? (
			<Box flexDirection="row" gap="xs" width="100%">
				{line.stages.map((y, k) => (
					<Box flexGrow={1} flexShrink={1} minWidth={0} width="1%" flexDirection="column" gap="xs">
						<Box
							height={0.25}
							width="100%"
							backgroundColor={k === n ? fill(it.state) : x?.passed.includes(y.id) ? DARK.success : 'promptBorder'}
						/>
						{wide && line.stages.length <= 7 ? (
							<Text
								size="caption"
								wrap="end"
								color={k === n ? 'text' : 'inactive'}
								weight={k === n ? 'semibold' : 'regular'}
							>
								{raw(y.title)}
							</Text>
						) : null}
					</Box>
				))}
			</Box>
		) : null;
		const decide = card([h2(sit.headline), ...says, act(it, x)], {
			borderColor: portButtonLabel(it, x) !== 'Open in Port' ? 'text' : 'promptBorder',
		});
		const stageList = line?.stages.map((y, k) => {
			const [tries, cost] = x?.work[y.id] ?? [0, 0],
				here = k === n,
				ok = !here && x?.passed.includes(y.id);
			return (
				<Box flexDirection="row" gap="sm" alignItems="center" width="100%">
					{icon(here ? it.state : ok ? 'done' : 'queued', 12)}
					<Box flexGrow={1} flexShrink={1} minWidth={0}>
						<Text wrap="end" color={here || ok ? 'text' : 'inactive'} weight={here ? 'semibold' : 'regular'}>
							{raw(y.title)}
						</Text>
					</Box>
					{tries > 1 ? dim(countLabel(tries, 'try', 'tries'), { size: 'footnote' }) : null}
					<Text color="inactive" tabular>
						{cost ? formatDollars(cost) : ''}
					</Text>
				</Box>
			);
		});
		const from = Math.max(0, Math.min(n - 2, (stageList?.length ?? 0) - 8)),
			near = stageList && stageList.length > 10 ? stageList.slice(from, from + 8) : (stageList ?? []);
		const gone = Object.entries(x?.work ?? {})
			.filter(([id]) => !line?.stages.some((y) => y.id === id))
			.reduce((t, [, y]) => [t[0]! + y[0], t[1]! + y[1]], [0, 0]);
		const about: [string, string, string?][] = [];
		for (const r of itemFacts(q, it, x, 400))
			about.push([
				r[0]!.text.trim(),
				r
					.slice(1)
					.map((y) => y.text)
					.join(''),
				r[1]?.key,
			]);
		const side = (
			<Box flexDirection="column" gap="lg" {...(wide ? { width: '30%', flexShrink: 0 } : {})}>
				{stageList?.length
					? card([
							h3('Stages'),
							...near,
							stageList.length > near.length
								? dim(`and ${countLabel(stageList.length - near.length, 'other stage')}`, { size: 'footnote' })
								: null,
							gone[0]
								? dim(`Earlier stages: ${countLabel(gone[0], 'try', 'tries')}, ${formatDollars(gone[1]!)}`, {
										size: 'footnote',
									})
								: null,
						])
					: null}
				{card([
					h3('Details'),
					...about.map(([a, b, k]) => (
						<Box flexDirection="row" gap="sm">
							<Box width={15} flexShrink={0}>
								{dim(a)}
							</Box>
							<Box flexShrink={1}>
								{k && x ? (
									<Link href={k === 'v' ? x.pr : x.source}>
										<Text color="text" underline>
											{raw(b)}
										</Text>
									</Link>
								) : (
									T(b, { color: 'text' })
								)}
							</Box>
						</Box>
					)),
				])}
			</Box>
		);
		const runs = x?.runs.length
			? part(
					'Work so far',
					dim(
						`${countLabel(x.ran, 'stage run')}${x.agentSecs ? `, ${formatDuration(x.agentSecs)} of agent work` : ''}, ${formatDollars(itemCost(it, x))}`,
					),
					...x.runs.slice(-8).map((r, k, all) => {
						const ok = r.outcome === 'success',
							title = line?.stages.find((y) => y.id === r.stage)?.title ?? r.stage.replace(/_/g, ' ');
						return (
							<Box flexDirection="column">
								<Box flexDirection="row" gap="sm" alignItems="center">
									{icon(
										!r.outcome
											? it.state === 'ask'
												? 'ask'
												: it.state === 'waiting'
													? 'waiting'
													: 'running'
											: ok
												? 'done'
												: 'failed',
										12,
									)}
									<Box flexGrow={1} flexShrink={1}>
										{T(title + (r.n > 1 ? `, try ${r.n}` : ''), { color: 'text' })}
									</Box>
									{dim(r.outcome ? r.outcome.replace(/_/g, ' ') : it.state === 'ask' ? 'waiting for an answer' : 'open now')}
									{isAgentRun(r) && r.secs ? dim(formatDuration(r.secs)) : null}
									<Text color="inactive" tabular>
										{r.cost ? formatDollars(r.cost) : ''}
									</Text>
								</Box>
								{r.note && !(it.state === 'failed' && k === all.length - 1) ? (
									<Box paddingLeft="lg">
										{dim(shorten(r.note.replace(/\s+/g, ' '), 240), { size: 'footnote', maxLines: 2 })}
									</Box>
								) : null}
							</Box>
						);
					}),
				)
			: null;
		const text = !x ? (
			dim('Reading the details from Port…')
		) : x.error ? (
			card([h3('Port did not return the details'), dim(x.error), row(btn('g', 'Try again', { id: 'again' }))])
		) : (
			<Box flexDirection="column" gap="lg">
				{told
					? part(
							'What was asked for last time',
							<Box flexDirection="row" gap="sm">
								<Box width={0.3} backgroundColor={DARK.warning} />
								<Box flexShrink={1}>{T(told.why, { color: 'text' })}</Box>
							</Box>,
						)
					: null}
				{it.state === 'failed' ? part('Why it stopped', md(x.failed || it.reason || 'It left no reason.')) : null}
				{x.ask?.kind === 'question'
					? part('Questions', md(x.ask.questions || 'Port did not return the questions. Open the item in Port.'))
					: null}
				{it.state === 'ask' && x.ask?.review ? part('To review', md(x.ask.review)) : null}
				{it.state === 'ask' && x.ask?.review && x.canAnswer !== false && x.ask.review.split('\n').length >= 25
					? card([h3(sit.headline), act(it, x, true)])
					: null}
				{it.state !== 'ask' ? runs : null}
				{x.texts.map((t) => part(t.name, md(t.text)))}
				{x.request ? part('Original request', md(x.request)) : null}
				{it.state === 'ask' ? runs : null}
			</Box>
		);
		const main = (
			<Box flexDirection="column" gap="lg" flexGrow={1} flexShrink={1} minWidth={0}>
				{decide}
				{text}
				{wide ? null : side}
			</Box>
		);
		return (
			<Box flexDirection="column" gap="md">
				{row(btn('left', '← Back', { kind: 'quiet' }))}
				{status}
				{h1(it.title)}
				{dim(`${lineName(d, it)}${n >= 0 ? `, stage ${n + 1} of ${line!.stages.length}` : ''}`)}
				{track}
				{wide ? (
					<Box flexDirection="row" gap="lg" alignItems="flex-start" width="100%">
						{main}
						{side}
					</Box>
				) : (
					main
				)}
			</Box>
		);
	};

	// ---- lines: every stage has its name, and the work stands where it is
	const lineCard = (l: Lane) => {
		const y = l.line,
			off = y.status === 'paused',
			full = y.max > 0 && y.held >= y.max && y.queued > 0,
			wait = waitingSince(l),
			few = wide && l.stages.length <= 7,
			shown = few ? l.stages : l.stages.filter((a) => a.items.length),
			bare = l.stages.length - shown.length;
		const cell = (a: Lane['stages'][number]) => {
			const by = STATE_ORDER.map((z) => [z, a.items.filter((i) => i.state === z)] as const).filter((z) => z[1].length),
				body = (
					<Box key={`s-${y.id}-${a.id}-box`} flexDirection="column" gap="xs" width="100%">
						<Box height={0.2} width="100%" backgroundColor={by.length ? fill(by[0]![0]) : 'promptBorder'} />
						<Text
							size="footnote"
							wrap="end"
							color={by.length ? 'text' : 'inactive'}
							{...(by.length ? { hover: { underline: true } } : {})}
						>
							{raw(a.title)}
						</Text>
						<Box flexDirection="row" flexWrap="wrap" gap="xs">
							{by.map(([z, i]) => (
								<Svg
									source={pill(z, String(i.length))}
									alt={`${i.length} ${STATE[z]!.label.toLowerCase()}`}
									width={pillW(String(i.length))}
									height={22}
								/>
							))}
						</Box>
					</Box>
				);
			return (
				<Box flexGrow={1} flexShrink={1} minWidth={few ? 0 : 20} width={few ? '1%' : undefined}>
					{by.length ? (
						<Button
							key={`s-${y.id}-${a.id}`}
							plain
							label={`${raw(y.title)}, ${raw(a.title)}: ${by.map(([z, i]) => `${i.length} ${STATE[z]!.label.toLowerCase()}`).join(', ')}`}
							onPress={() => tools.go(`in:${y.id}:${a.id}`)}
						>
							{body}
						</Button>
					) : (
						body
					)}
				</Box>
			);
		};
		const numbers = [
			wait ? `Longest wait ${formatAge(wait, now)}` : '',
			y.done ? `${formatDollars(averageCost(y))} average per finished item` : '',
			y.cap ? `${formatDollars(y.cap)} monthly limit` : '',
			notShownCount(y) ? `${countLabel(notShownCount(y), 'more item')} only in Port` : '',
		]
			.filter(Boolean)
			.join('  ·  ');
		return card([
			<Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap="sm">
				<Box flexDirection="row" gap="sm" alignItems="center">
					{h2(y.title)}
				</Box>
				<Box flexDirection="row" gap="sm" alignItems="center">
					{T(d.missing.includes('items') ? `${y.max} slots` : `${slotsHeld(d, y)} slots in use`, {
						color: full ? 'warning' : 'inactive',
						weight: full ? 'semibold' : 'regular',
					})}
					{lineOffers(d, y, view).map((z) => btn(`hold:${y.id}`, ACTION_LABEL[z], { id: `hold-${y.id}` }))}
					<Link href={webLink(d.region, d.orgId, 'line', y.id)}>
						<Text color="text" weight="medium" underline>
							Open in Port ↗
						</Text>
					</Link>
				</Box>
			</Box>,
			d.missing.includes('items') ? dim('You can’t see its work items.', { size: 'footnote' }) : null,
			numbers ? dim(numbers, { size: 'footnote' }) : null,
			shown.length ? (
				<Box flexDirection="row" flexWrap={few ? 'nowrap' : 'wrap'} gap="sm" width="100%">
					{shown.map(cell)}
				</Box>
			) : null,
			bare && shown.length
				? dim(bare === 1 ? '1 stage has no work' : `${bare} stages have no work`, { size: 'footnote' })
				: null,
			off
				? T(
						y.why
							? /^paused/i.test(y.why)
								? y.why
								: `Paused: ${y.why}`
							: 'Paused. Nothing new starts until someone resumes it.',
						{ color: 'warning', size: 'footnote' },
					)
				: null,
			full ? T(`${y.queued} queued. ${whyQueued(y, d.more.items).reason}`, { color: 'warning', size: 'footnote' }) : null,
		]);
	};
	const lines = () => {
		const live = v.lanes.filter((l) => isLiveLane(l, d)),
			idle = v.lanes.filter((l) => !live.includes(l));
		let size = 0;
		const near = live.filter((l) => (size += l.stages.length + 6) < 250); // as many as one drawing takes
		return (
			<Box flexDirection="column" gap="md">
				<Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" gap="sm">
					<Box flexDirection="row" flexWrap="wrap" gap="md">
						{STATE_ORDER.map((y) => (
							<Box flexDirection="row" gap="xs" alignItems="center">
								{icon(y, 12)}
								{dim(
									{ waiting: 'Waiting for a review, check or merge', queued: 'Queued for a free slot' }[y] ??
										STATE[y]!.label,
									{ size: 'footnote' },
								)}
							</Box>
						))}
					</Box>
					{btn('s', `Sort: ${LANE_SORTS[s.sort % LANE_SORTS.length]!.name}`, { hot: 's' })}
				</Box>
				{!d.lines.length
					? card([
							h3(d.missing.includes('lines') ? 'You can’t see factory lines here' : 'No factory lines yet'),
							dim(
								d.missing.includes('lines')
									? 'Your Port role does not let you read them. A Port admin can allow it.'
									: 'Create your first line in Port and it shows up here.',
							),
						])
					: null}
				{near.map(lineCard)}
				{live.length > near.length
					? dim(
							`${countLabel(live.length - near.length, 'more line')} with work. Change the sort, or search for one in All work.`,
						)
					: null}
				{idle.length
					? dim(
							`${countLabel(idle.length, 'line')} with no open work: ${shorten(idle.map((l) => l.line.title).join(', '), 1500)}`,
						)
					: null}
			</Box>
		);
	};
	const body =
		s.hold || s.mode === 'gone'
			? decision()
			: s.tab === 2
				? lines()
				: s.read && v.it
					? itemPage(v.it)
					: s.tab === 0
						? forYou()
						: allWork();
	return (
		<Box flexDirection="column" gap="lg" paddingX={wide ? 'xl' : 'md'} paddingY="md">
			{head}
			{body}
			{wide ? null : dim(`${shorten(d.org, 28)}, ${nameFromEmail(d.me)}`, { size: 'footnote' })}
		</Box>
	);
}
