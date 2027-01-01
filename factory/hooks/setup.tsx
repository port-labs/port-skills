// Everything a person can meet before their factory is on screen: signing in, waiting, and each thing that can be in the way.
// say() decides the words once; Setup() draws them in the terminal and in the app.
import type { Gate, Region } from '../types';
import { APP } from './port-text';
import { DARK, LIGHT } from './theme';
import type { Palette } from './theme';

export const DOCS = 'https://docs.port.io/factory-lines/overview/';
const GUIDE = 'https://docs.port.io/factory-lines/build-factory-lines/set-up-the-line/create-a-line/';
const SUPPORT = 'https://support.port.io/';
const PERMISSIONS = 'https://docs.port.io/factory-lines/build-factory-lines/permissions/';
export const PLACE: Record<Region, string> = { eu: 'Europe', us: 'United States' };

// key: what pressSetup() gets. hot: the key that presses it in the terminal. url: a page to open instead.
export type Choice = { key: string; label: string; hot: string; url?: string };
// detail: a last line in small print.
export type Words = { title: string; text: string[]; steps?: string[]; choices: Choice[]; detail?: string };

export const forAdmin = (org: string, what = 'factory data') =>
	`Hi, could you let me read ${what} in Port${org ? ` (${org})` : ''}? My role needs read permission on the factory blueprints: work items, factory lines, factory stages and stage runs. How to set it: ${PERMISSIONS}`;

// ---- the choices
const TRY_AGAIN: Choice = { key: 'again', label: 'Try again', hot: 'g' };
const BOTH_REGIONS: Choice[] = [
	{ key: 'eu', label: `${APP.eu}  (${PLACE.eu})`, hot: '1' },
	{ key: 'us', label: `${APP.us}  (${PLACE.us})`, hot: '2' },
];

// The way to the other Port: directly when it is connected too, or else by choosing an address again.
function otherPortChoices(gate: Gate): Choice[] {
	if (gate.other)
		return [{ key: gate.other, label: `Use ${APP[gate.other]} instead`, hot: gate.other === 'eu' ? '1' : '2' }];
	if (gate.region) return [{ key: 'region', label: 'Use another Port address', hot: 'r' }];
	return [];
}

// ---- the words
export function say(gate: Gate, inApp: boolean): Words {
	switch (gate.kind) {
		case 'loading':
			return loadingWords(gate);
		case 'region':
			return {
				title: 'Which Port do you use?',
				text: ['It is the address in your browser when you are in Port.'],
				choices: BOTH_REGIONS,
			};
		case 'choose':
			return {
				title: 'Which Port do you want to see?',
				text: ['You are signed in to both. You can change this later with /factory eu or /factory us.'],
				choices: BOTH_REGIONS,
			};
		case 'signin':
			return signInWords(gate, inApp);
		case 'off':
			return noFactoryLinesWords(gate);
		case 'none':
			return {
				title: `No factory lines in ${orgName(gate)} yet`,
				text: [
					'A line is the path work follows, stage by stage, with agents and people. Create one in Port and it shows up here.',
				],
				choices: [
					{ key: 'guide', label: 'How to create a line', hot: 'd', url: GUIDE },
					TRY_AGAIN,
					...otherPortChoices(gate),
				],
			};
		case 'denied':
			return {
				title: 'Your Port role can’t read factory data',
				text: [`You are signed in to ${orgName(gate)}${gate.me ? ` as ${gate.me}` : ''}. A Port admin can allow it.`],
				choices: [{ key: 'admin', label: 'Copy a message for your admin', hot: 'm' }, TRY_AGAIN, ...otherPortChoices(gate)],
				detail: forAdmin(gate.org ?? ''),
			};
		case 'blocked':
			return blockedWords(gate, inApp);
		default:
			return {
				title: 'Port is not answering',
				text: ['The problem may be Port or your internet connection. This panel tries again every minute.'],
				choices: [TRY_AGAIN, ...otherPortChoices(gate)],
				detail: gate.message && `Details: ${gate.message}`,
			};
	}
}

const orgName = (gate: Gate) => gate.org || 'this organization';

// What to look for in the list of connections.
function connectionName(gate: Gate): string {
	if (gate.server) return gate.server;
	const address = gate.region === 'us' ? 'mcp.us.port.io' : 'mcp.port.io';
	return `port-${gate.region ?? 'eu'} (or your own entry for ${address})`;
}

function loadingWords(gate: Gate): Words {
	if (gate.slow) {
		return {
			title: 'Port is slow to answer',
			text: ['Still trying. You can wait, or start again.'],
			choices: [TRY_AGAIN],
		};
	}
	return { title: 'Opening your factory', text: ['Reading your work items and lines from Port.'], choices: [] };
}

function signInWords(gate: Gate, inApp: boolean): Words {
	const connection = connectionName(gate);
	const stepsInApp = [
		'In the sidebar, click Customize (or Plugins), then Connectors',
		`Select ${connection}`,
		'Sign in to Port in your browser',
	];
	const stepsInTerminal = [
		'Type /mcp in the prompt and press enter',
		`Choose ${connection}, then Authenticate`,
		'Sign in to Port in your browser',
	];
	return {
		title: `Sign in to ${APP[gate.region!]}`,
		text: ['Do these three steps. This panel then opens your factory by itself.'],
		steps: inApp ? stepsInApp : stepsInTerminal,
		detail: 'If you reach Port through a company proxy, sign in here too: only Port’s own addresses are supported.',
		choices: [{ ...TRY_AGAIN, label: 'I have signed in' }, ...otherPortChoices(gate)],
	};
}

function noFactoryLinesWords(gate: Gate): Words {
	return {
		title: `You can’t see factory lines in ${orgName(gate)}`,
		text: [
			'There are two possible reasons:',
			'• They are not turned on yet. They are in closed beta, and Port turns them on when you ask.',
			'• Your Port role can’t see them. A Port admin can change that.',
			...(gate.me ? [`You are signed in as ${gate.me}.`] : []),
		],
		choices: [
			{ key: 'support', label: 'Ask Port for access', hot: 'a', url: SUPPORT },
			{ key: 'docs', label: 'What are factory lines?', hot: 'd', url: DOCS },
			TRY_AGAIN,
			...otherPortChoices(gate),
		],
	};
}

function blockedWords(gate: Gate, inApp: boolean): Words {
	const connection = connectionName(gate);
	return {
		title: 'The Port connection is off',
		text: [
			'It is turned off in Claude Code, or your company does not allow it.',
			inApp
				? `Look for ${connection} in the sidebar, under Customize (or Plugins), Connectors. If you can’t turn it on, ask the person who manages Claude at your company.`
				: `Type /mcp and look for ${connection}. If you can’t turn it on, ask the person who manages Claude Code at your company.`,
		],
		choices: [TRY_AGAIN, ...otherPortChoices(gate)],
	};
}

// ---- the drawing
type PressHandler = (key: string, url?: string) => unknown;

export function Setup(
	// The elements of the surface that is drawn. any: each surface has its own.
	El: any,
	gate: Gate,
	{ inApp, light, note, press }: { inApp: boolean; light: boolean; note: string; press: PressHandler },
	// any: what a drawing returns has no type of its own here.
): any {
	const words = say(gate, inApp);
	// The first choice stands out, unless the two are equal.
	const hasMainChoice = gate.kind !== 'region' && gate.kind !== 'choose';
	if (inApp) return appScreen(El, words, hasMainChoice, note, press);
	return terminalScreen(El, words, hasMainChoice, note, press, light ? LIGHT : DARK);
}

// any: the app's elements, see Setup().
function appScreen(El: any, words: Words, hasMainChoice: boolean, note: string, press: PressHandler) {
	const { Box, Text } = El;
	return (
		<Box flexDirection="column" gap="lg" paddingX="xl" paddingY="lg">
			<Box flexDirection="column" gap="sm">
				<Text size="title" weight="semibold" color="text">
					{words.title}
				</Text>
				{words.text.map((line) => (
					<Text color="inactive">{line}</Text>
				))}
			</Box>
			{words.steps ? (
				<Box flexDirection="column" gap="sm">
					{words.steps.map((step, index) => (
						<Box flexDirection="row" gap="sm">
							<Box width={3} flexShrink={0}>
								<Text color="inactive" tabular>{`${index + 1}.`}</Text>
							</Box>
							<Box flexShrink={1}>
								<Text color="text">{step}</Text>
							</Box>
						</Box>
					))}
				</Box>
			) : null}
			{words.choices.length ? (
				<Box flexDirection="row" flexWrap="wrap" gap="sm">
					{words.choices.map((choice, index) => appChoice(El, choice, hasMainChoice && index === 0, press))}
				</Box>
			) : null}
			{note ? <Text color="text">{note}</Text> : null}
			{words.detail ? (
				<Text color="inactive" size="footnote">
					{words.detail}
				</Text>
			) : null}
		</Box>
	);
}

// any: the app's elements, see Setup().
function appChoice(El: any, choice: Choice, isMain: boolean, press: PressHandler) {
	const { Box, Text, Button, Link } = El;
	const label = (
		<Text color={isMain ? 'inverseText' : 'text'} weight="medium">
			{choice.label}
		</Text>
	);
	const frame = {
		paddingX: 'md',
		paddingY: 'xs',
		borderStyle: 'round',
		borderColor: isMain ? 'text' : 'promptBorder',
		...(isMain ? { backgroundColor: 'text' } : {}),
	};
	if (choice.url) {
		return (
			<Box {...frame}>
				<Link href={choice.url}>{label}</Link>
			</Box>
		);
	}
	return (
		<Button key={`go-${choice.key}`} plain label={choice.label} onPress={() => press(choice.key)}>
			<Box key={`go-${choice.key}-box`} {...frame} hover={{ borderColor: 'text' }}>
				{label}
			</Box>
		</Button>
	);
}

// any: the terminal's elements, see Setup().
function terminalScreen(El: any, words: Words, hasMainChoice: boolean, note: string, press: PressHandler, palette: Palette) {
	const { Box, Text } = El;
	return (
		<Box flexDirection="column" paddingX={2} paddingY={1} gap={1} backgroundColor={palette.background}>
			<Text color={palette.text} weight="bold">
				{words.title}
			</Text>
			<Box flexDirection="column">
				{words.text.map((line) => (
					<Text color={palette.softText}>{line}</Text>
				))}
			</Box>
			{words.steps ? (
				<Box flexDirection="column">
					{words.steps.map((step, index) => (
						<Text color={palette.text}>{`${index + 1}. ${step}`}</Text>
					))}
				</Box>
			) : null}
			{words.choices.length ? (
				<Box flexDirection="column">
					{words.choices.map((choice, index) => terminalChoice(El, choice, hasMainChoice && index === 0, press, palette))}
				</Box>
			) : null}
			{note ? <Text color={palette.success}>{note}</Text> : null}
			{words.detail ? <Text color={palette.muted}>{words.detail}</Text> : null}
		</Box>
	);
}

// any: the terminal's elements, see Setup().
function terminalChoice(El: any, choice: Choice, isMain: boolean, press: PressHandler, palette: Palette) {
	const { Text, Button } = El;
	return (
		<Button
			key={`go-${choice.key}`}
			plain
			hotkey={choice.hot}
			label={choice.label}
			onPress={() => press(choice.key, choice.url)}
		>
			{/* the terminal writes the key in front by itself */}
			<Text
				color={isMain ? palette.onPrimary : palette.text}
				backgroundColor={isMain ? palette.primary : palette.hover}
				weight={isMain ? 'bold' : 'regular'}
			>{` ${choice.label} `}</Text>
		</Button>
	);
}
