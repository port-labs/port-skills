// Everything a person can meet before their factory is on screen: signing in, waiting, and each thing that can be in the way.
// say() decides the words once; Setup draws them in the terminal and in the app.
import type { Gate, Region } from '../types';
import { APP } from './port-text';
import { DARK, LIGHT } from './theme';

export const DOCS = 'https://docs.port.io/factory-lines/overview/',
	GUIDE = 'https://docs.port.io/factory-lines/build-factory-lines/set-up-the-line/create-a-line/',
	SUPPORT = 'https://support.port.io/',
	PERMISSIONS = 'https://docs.port.io/factory-lines/build-factory-lines/permissions/';
export const PLACE: Record<Region, string> = { eu: 'Europe', us: 'United States' };
// key: what press() gets. url: a page to open instead.
export type Choice = { key: string; label: string; hot: string; url?: string };
export type Words = { title: string; text: string[]; steps?: string[]; choices: Choice[]; detail?: string };

export const forAdmin = (org: string, what = 'factory data') =>
	`Hi, could you let me read ${what} in Port${org ? ` (${org})` : ''}? My role needs read permission on the factory blueprints: work items, factory lines, factory stages and stage runs. How to set it: ${PERMISSIONS}`;

const again: Choice = { key: 'again', label: 'Try again', hot: 'g' };
const other = (g: Gate): Choice[] =>
	g.other
		? [{ key: g.other, label: `Use ${APP[g.other]} instead`, hot: g.other === 'eu' ? '1' : '2' }]
		: g.region
			? [{ key: 'region', label: 'Use another Port address', hot: 'r' }]
			: [];
const both: Choice[] = [
	{ key: 'eu', label: `${APP.eu}  (${PLACE.eu})`, hot: '1' },
	{ key: 'us', label: `${APP.us}  (${PLACE.us})`, hot: '2' },
];

export function say(g: Gate, inApp: boolean): Words {
	const org = g.org || 'this organization',
		entry =
			g.server || `port-${g.region ?? 'eu'} (or your own entry for ${g.region === 'us' ? 'mcp.us.port.io' : 'mcp.port.io'})`;
	switch (g.kind) {
		case 'loading':
			return g.slow
				? { title: 'Port is slow to answer', text: ['Still trying. You can wait, or start again.'], choices: [again] }
				: { title: 'Opening your factory', text: ['Reading your work items and lines from Port.'], choices: [] };
		case 'region':
			return {
				title: 'Which Port do you use?',
				text: ['It is the address in your browser when you are in Port.'],
				choices: both,
			};
		case 'choose':
			return {
				title: 'Which Port do you want to see?',
				text: ['You are signed in to both. You can change this later with /factory eu or /factory us.'],
				choices: both,
			};
		case 'signin':
			return {
				title: `Sign in to ${APP[g.region!]}`,
				text: ['Do these three steps. This panel then opens your factory by itself.'],
				steps: inApp
					? [
							'In the sidebar, click Customize (or Plugins), then Connectors',
							`Select ${entry}`,
							'Sign in to Port in your browser',
						]
					: [
							'Type /mcp in the prompt and press enter',
							`Choose ${entry}, then Authenticate`,
							'Sign in to Port in your browser',
						],
				detail: 'If you reach Port through a company proxy, sign in here too: only Port’s own addresses are supported.',
				choices: [{ ...again, label: 'I have signed in' }, ...other(g)],
			};
		case 'off':
			return {
				title: `You can’t see factory lines in ${org}`,
				text: [
					'There are two possible reasons:',
					'• They are not turned on yet. They are in closed beta, and Port turns them on when you ask.',
					'• Your Port role can’t see them. A Port admin can change that.',
					...(g.me ? [`You are signed in as ${g.me}.`] : []),
				],
				choices: [
					{ key: 'support', label: 'Ask Port for access', hot: 'a', url: SUPPORT },
					{ key: 'docs', label: 'What are factory lines?', hot: 'd', url: DOCS },
					again,
					...other(g),
				],
			};
		case 'none':
			return {
				title: `No factory lines in ${org} yet`,
				text: [
					'A line is the path work follows, stage by stage, with agents and people. Create one in Port and it shows up here.',
				],
				choices: [{ key: 'guide', label: 'How to create a line', hot: 'd', url: GUIDE }, again, ...other(g)],
			};
		case 'denied':
			return {
				title: 'Your Port role can’t read factory data',
				text: [`You are signed in to ${org}${g.me ? ` as ${g.me}` : ''}. A Port admin can allow it.`],
				choices: [{ key: 'admin', label: 'Copy a message for your admin', hot: 'm' }, again, ...other(g)],
				detail: forAdmin(g.org ?? ''),
			};
		case 'blocked':
			return {
				title: 'The Port connection is off',
				text: [
					'It is turned off in Claude Code, or your company does not allow it.',
					inApp
						? `Look for ${entry} in the sidebar, under Customize (or Plugins), Connectors. If you can’t turn it on, ask the person who manages Claude at your company.`
						: `Type /mcp and look for ${entry}. If you can’t turn it on, ask the person who manages Claude Code at your company.`,
				],
				choices: [again, ...other(g)],
			};
		default:
			return {
				title: 'Port is not answering',
				text: ['The problem may be Port or your internet connection. This panel tries again every minute.'],
				choices: [again, ...other(g)],
				detail: g.message && `Details: ${g.message}`,
			};
	}
}

export function Setup(
	El: any,
	g: Gate,
	o: { inApp: boolean; light: boolean; note: string; press: (key: string, url?: string) => unknown },
): any {
	const { Box, Text, Button, Link } = El,
		w = say(g, o.inApp),
		p = o.light ? LIGHT : DARK;
	if (o.inApp)
		return (
			<Box flexDirection="column" gap="lg" paddingX="xl" paddingY="lg">
				<Box flexDirection="column" gap="sm">
					<Text size="title" weight="semibold" color="text">
						{w.title}
					</Text>
					{w.text.map((t) => (
						<Text color="inactive">{t}</Text>
					))}
				</Box>
				{w.steps ? (
					<Box flexDirection="column" gap="sm">
						{w.steps.map((t, n) => (
							<Box flexDirection="row" gap="sm">
								<Box width={3} flexShrink={0}>
									<Text color="inactive" tabular>{`${n + 1}.`}</Text>
								</Box>
								<Box flexShrink={1}>
									<Text color="text">{t}</Text>
								</Box>
							</Box>
						))}
					</Box>
				) : null}
				{w.choices.length ? (
					<Box flexDirection="row" flexWrap="wrap" gap="sm">
						{w.choices.map((c, n) => {
							const pri = n === 0 && g.kind !== 'region' && g.kind !== 'choose',
								face = (
									<Text color={pri ? 'inverseText' : 'text'} weight="medium">
										{c.label}
									</Text>
								),
								box = {
									paddingX: 'md',
									paddingY: 'xs',
									borderStyle: 'round',
									borderColor: pri ? 'text' : 'promptBorder',
									...(pri ? { backgroundColor: 'text' } : {}),
								};
							return c.url ? (
								<Box {...box}>
									<Link href={c.url}>{face}</Link>
								</Box>
							) : (
								<Button key={`go-${c.key}`} plain label={c.label} onPress={() => o.press(c.key)}>
									<Box key={`go-${c.key}-box`} {...box} hover={{ borderColor: 'text' }}>
										{face}
									</Box>
								</Button>
							);
						})}
					</Box>
				) : null}
				{o.note ? <Text color="text">{o.note}</Text> : null}
				{w.detail ? (
					<Text color="inactive" size="footnote">
						{w.detail}
					</Text>
				) : null}
			</Box>
		);
	return (
		<Box flexDirection="column" paddingX={2} paddingY={1} gap={1} backgroundColor={p.background}>
			<Text color={p.text} weight="bold">
				{w.title}
			</Text>
			<Box flexDirection="column">
				{w.text.map((t) => (
					<Text color={p.softText}>{t}</Text>
				))}
			</Box>
			{w.steps ? (
				<Box flexDirection="column">
					{w.steps.map((t, n) => (
						<Text color={p.text}>{`${n + 1}. ${t}`}</Text>
					))}
				</Box>
			) : null}
			{w.choices.length ? (
				<Box flexDirection="column">
					{w.choices.map((c, n) => {
						const pri = n === 0 && g.kind !== 'region' && g.kind !== 'choose';
						return (
							<Button key={`go-${c.key}`} plain hotkey={c.hot} label={c.label} onPress={() => o.press(c.key, c.url)}>
								{/* the terminal writes the key in front by itself */}
								<Text
									color={pri ? p.onPrimary : p.text}
									backgroundColor={pri ? p.primary : p.hover}
									weight={pri ? 'bold' : 'regular'}
								>{` ${c.label} `}</Text>
							</Button>
						);
					})}
				</Box>
			) : null}
			{o.note ? <Text color={p.success}>{o.note}</Text> : null}
			{w.detail ? <Text color={p.muted}>{w.detail}</Text> : null}
		</Box>
	);
}
