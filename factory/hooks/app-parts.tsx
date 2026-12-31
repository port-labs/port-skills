// The building blocks of the desktop screens: pictures, texts, buttons and cards.
import type { Data, Detail, Nav, View } from '../types';
import { firstTimeTips } from './actions';
import type { place } from './step';
import { safeMarkdown } from './text';
import { DARK, STATE } from './theme';

// Claude Code gives the elements to draw with, and has no types for them that fit both the terminal and the app.
export type Drawing = any;

export type Tools = {
	go: (key: string) => Promise<unknown>;
	find: (words: string) => Promise<unknown>;
	type: (text: string) => Promise<unknown>;
};

// Everything a desktop screen needs to draw itself.
export type AppContext = {
	data: Data;
	details: Record<string, Detail>;
	nav: Nav;
	// What the person looks at now: the groups, the lanes, the open item.
	place: ReturnType<typeof place>;
	view: View;
	// Wide enough for two columns.
	isWide: boolean;
	now: number;
	// The buttons in Parts call these by themselves. A screen needs them for its text boxes, tabs, rows and stages.
	tools: Tools;
};

export type Parts = ReturnType<typeof createParts>;

// Claude Code's own elements that the screens use, and what is built from them.
export const createParts = (elements: Drawing, tools: Tools) => ({
	Box: elements.Box,
	Text: elements.Text,
	Button: elements.Button,
	Input: elements.Input,
	Link: elements.Link,
	...createPictures(elements),
	...createTexts(elements),
	...createButtons(elements, tools),
	...createWebLinks(elements),
	...createLayout(elements),
});

// Text from Port has a zero-width character after each wide one, to count the cells of a terminal. The app needs none.
export const withoutZeroWidth = (text: string) => text.replace(/\u200b/g, '');

// ---- pictures
// Status colours are Port's. They are always a fill with dark ink on it, so they read on a light and on a dark app.
export const stateColour = (state: string) => DARK[STATE[state]!.colour];

const INK = '#1E1C24';

// In each shape, "F" stands for the colour it is filled with.
const STATE_SHAPE: Record<string, string> = {
	ask: '<path d="M8 1.5 14.5 8 8 14.5 1.5 8Z" fill="F"/>',
	failed: `<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/>`,
	running: `<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M6.5 5.2v5.6L11 8Z" fill="${INK}"/>`,
	waiting: `<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M8 4.8V8l2.2 1.4" stroke="${INK}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
	queued: '<circle cx="8" cy="8" r="5.6" fill="none" stroke="F" stroke-width="1.8"/>',
	done: `<circle cx="8" cy="8" r="6.5" fill="F"/><path d="M5 8.2l2.1 2.1L11 6.2" stroke="${INK}" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
};
const FILL_COLOUR = /F(?=")/g;

const svgPicture = (width: number, height: number, body: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;

const escapeXml = (text: string) =>
	text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function iconPicture(state: string): string {
	const colour = state === 'done' ? DARK.success : stateColour(state);
	// The thin outline keeps the light colours visible on a white page.
	const outlined = STATE_SHAPE[state]!.replace(/fill="F"\/>/, 'fill="F" stroke="#7A7885" stroke-width="1"/>');
	return svgPicture(16, 16, outlined.replace(FILL_COLOUR, colour));
}

const PILL_HEIGHT = 22;
const pillWidth = (label: string) => Math.round(label.length * 6.6 + 30);

function pillPicture(state: string, label: string): string {
	const width = pillWidth(label);
	const colour = state === 'queued' ? '#C4C4CE' : stateColour(state);
	// On a pill the shape is dark, and what was ink in it takes the colour of the pill.
	const shape = STATE_SHAPE[state]!.replaceAll(INK, colour).replace(FILL_COLOUR, INK);
	return svgPicture(
		width,
		PILL_HEIGHT,
		`<rect width="${width}" height="22" rx="11" fill="${colour}"/>` +
			`<g transform="translate(6 4.5) scale(.8)">${shape}</g>` +
			`<text x="23" y="15" font-family="system-ui,-apple-system,sans-serif" font-size="12" font-weight="600" fill="${INK}">${escapeXml(label)}</text>`,
	);
}

// Port's official symbol in its white tile.
const LOGO = svgPicture(
	28,
	28,
	'<rect x=".5" y=".5" width="27" height="27" rx="7" fill="#FFFFFF" stroke="#C4C4CE"/><g transform="translate(2 2) scale(.2)"><path d="M82.5 22.5C90.7843 22.5 97.5 29.2157 97.5 37.5V97.5H37.5C29.2157 97.5 22.5 90.7843 22.5 82.5V82.415H82.418V22.5H82.5ZM60.1689 69.3721H22.5V31.7041L60.1689 69.3721ZM68.9668 59.7227L31.7412 22.5H68.9668V59.7227Z" fill="black"/></g>',
);

function createPictures({ Svg }: Drawing) {
	const logo = () => <Svg source={LOGO} alt="Port" width={28} height={28} />;

	// state: one of Port's, or "done" for a stage that is passed.
	const stateIcon = (state: string, size = 14) => (
		<Svg source={iconPicture(state)} alt={state === 'done' ? 'Passed' : STATE[state]!.label} width={size} height={size} />
	);

	// description: what the pill means, for who cannot see it.
	const statePill = (state: string, label: string, description: string) => (
		<Svg source={pillPicture(state, label)} alt={description} width={pillWidth(label)} height={PILL_HEIGHT} />
	);

	return { logo, stateIcon, statePill };
}

// ---- texts
// Attributes of <Text>, such as color, size and weight.
type TextStyle = Record<string, string | number>;

function createTexts({ Text, Markdown }: Drawing) {
	const styledText = (content: string, style: TextStyle) => <Text {...style}>{withoutZeroWidth(content)}</Text>;

	return {
		styledText,
		plainText: (content: string) => styledText(content, { color: 'text' }),
		mutedText: (content: string) => styledText(content, { color: 'inactive' }),
		smallMutedText: (content: string) => styledText(content, { color: 'inactive', size: 'footnote' }),
		pageTitle: (content: string) => styledText(content, { size: 'title', weight: 'semibold', color: 'text' }),
		heading: (content: string) => styledText(content, { size: 'heading', weight: 'semibold', color: 'text' }),
		smallHeading: (content: string) => styledText(content, { weight: 'semibold', color: 'text' }),
		markdown: (content: string) => <Markdown text={safeMarkdown(withoutZeroWidth(content))} />,
	};
}

// ---- buttons
// id: the element's own key, needed when two buttons on one screen press the same key.
type ButtonOptions = { id?: string; hotkey?: string };

function createButtons({ Box, Text, Button }: Drawing, tools: Tools) {
	const pressable = (
		pressedKey: string,
		label: string,
		{ id, hotkey }: ButtonOptions,
		boxStyle: object,
		textStyle: object,
	) => {
		const key = id ?? `b-${pressedKey}`;
		return (
			<Button
				key={key}
				plain
				label={withoutZeroWidth(label)}
				{...(hotkey ? { hotkey } : {})}
				onPress={() => tools.go(pressedKey)}
			>
				<Box key={`${key}-box`} paddingX="md" paddingY="xs" {...boxStyle}>
					<Text weight="medium" wrap="end" {...textStyle}>
						{withoutZeroWidth(label)}
					</Text>
				</Box>
			</Button>
		);
	};

	// Port's primary button: the strongest contrast there is, white on dark and dark on light.
	const primaryButton = (pressedKey: string, label: string, options: ButtonOptions = {}) =>
		pressable(
			pressedKey,
			label,
			options,
			{ backgroundColor: 'text', borderStyle: 'round', borderColor: 'text', hover: { borderColor: 'text' } },
			{ color: 'inverseText' },
		);

	const secondaryButton = (pressedKey: string, label: string, options: ButtonOptions = {}) =>
		pressable(
			pressedKey,
			label,
			options,
			{ borderStyle: 'round', borderColor: 'promptBorder', hover: { borderColor: 'text' } },
			{ color: 'text' },
		);

	const quietButton = (pressedKey: string, label: string, options: ButtonOptions = {}) =>
		pressable(pressedKey, label, options, {}, { color: 'text', hover: { underline: true } });

	return { primaryButton, secondaryButton, quietButton };
}

// Only the words of a link can be clicked, so the space at its sides is part of the words.
const LINK_SIDE = '\u00a0\u00a0\u00a0';

function createWebLinks({ Box, Text, Link }: Drawing) {
	// A page in the browser: Claude's own link, so it opens on the computer the person is looking at.
	const webLinkButton = (url: string, label: string, kind: 'primary' | 'secondary' = 'secondary') => {
		const isPrimary = kind === 'primary';
		return (
			<Box
				paddingY="xs"
				borderStyle="round"
				borderColor={isPrimary ? 'text' : 'promptBorder'}
				{...(isPrimary ? { backgroundColor: 'text' } : {})}
			>
				<Link href={url}>
					<Text color={isPrimary ? 'inverseText' : 'text'} weight="medium">
						{LINK_SIDE + withoutZeroWidth(label) + ' ↗' + LINK_SIDE}
					</Text>
				</Link>
			</Box>
		);
	};

	return { webLinkButton };
}

// ---- layout
function createLayout({ Box }: Drawing) {
	const divider = () => <Box height={0.05} width="100%" backgroundColor="promptBorder" />;

	const buttonRow = (...buttons: Drawing[]) => (
		<Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
			{buttons}
		</Box>
	);

	const card = (content: Drawing[], borderColor = 'promptBorder') => (
		<Box flexDirection="column" gap="sm" paddingX="lg" paddingY="md" borderStyle="round" borderColor={borderColor}>
			{content}
		</Box>
	);

	return { divider, buttonRow, card };
}

// ---- on more than one screen
export function firstTimeCard(parts: Parts, actionsOn: boolean): Drawing {
	const { Box, buttonRow, card, mutedText, plainText, secondaryButton, smallHeading } = parts;
	return card([
		smallHeading('New here?'),
		...firstTimeTips(true, actionsOn).map((tip, index) => (
			<Box flexDirection="row" gap="sm">
				<Box width={3} flexShrink={0}>
					{mutedText(`${index + 1}.`)}
				</Box>
				<Box flexShrink={1}>{plainText(tip)}</Box>
			</Box>
		)),
		buttonRow(secondaryButton('x', 'Got it')),
	]);
}
