// The factory in the Claude app and in editors: real text sizes, cards and pictures, in the app's own light or dark colours.
// It shares step() with the terminal, so a press means the same thing in both.
import type { Data, Detail, Nav, View } from '../types';
import { betaBadge } from './actions';
import { changedInPort, decisionScreen } from './app-decision';
import { itemScreen } from './app-item';
import { linesScreen } from './app-lines';
import { listScreen } from './app-lists';
import { createParts, firstTimeCard } from './app-parts';
import type { AppContext, Drawing, Parts, Tools } from './app-parts';
import { place } from './step';
import { formatAge, nameFromEmail, shorten } from './text';
import { leftOutNotice, missingPartNames, needsMeCount, openItemCount } from './work';

// det: the details that were read, by item. cols: how wide the panel is, in columns.
type AppInput = { d: Data; det: Record<string, Detail>; nav: Nav; view: View; cols: number; now: number };

export function App(El: Drawing, input: AppInput, tools: Tools): Drawing {
	const { d: data, det: details, nav, view, cols: columns, now } = input;
	const isWide = columns >= 96;
	const context: AppContext = { data, details, nav, place: place(nav, data), view, isWide, now, tools };
	const parts = createParts(El, tools);
	const { Box, smallMutedText } = parts;
	return (
		<Box flexDirection="column" gap="lg" paddingX={isWide ? 'xl' : 'md'} paddingY="md">
			{header(parts, context, columns)}
			{currentScreen(parts, context)}
			{isWide ? null : smallMutedText(whoseFactory(data))}
		</Box>
	);
}

function currentScreen(parts: Parts, context: AppContext): Drawing {
	const { nav } = context;
	const openItem = context.place.it;
	// The question before something is sent stands in for the page, so nothing else can be pressed by mistake.
	if (nav.hold) return decisionScreen(parts, context, nav.hold);
	if (nav.mode === 'gone') return changedInPort(parts);
	if (nav.tab === 2) return linesScreen(parts, context);
	if (nav.read && openItem) return itemScreen(parts, context, openItem);
	return listScreen(parts, context);
}

const whoseFactory = (data: Data) => `${shorten(data.org, 28)}, ${nameFromEmail(data.me)}`;

// ---- the top: whose factory, how fresh, the three tabs, and what there is to tell
function header(parts: Parts, context: AppContext, columns: number): Drawing {
	const { Box, mutedText } = parts;
	const { data, nav, view } = context;
	const isInListOrLines = nav.tab > 0;
	return (
		<Box flexDirection="column" gap="md">
			{titleBar(parts, context, columns)}
			{tabs(parts, context)}
			{data.error ? portIsDown(parts) : null}
			{data.missing.length ? missingAccess(parts, data) : null}
			{leftOutNotice(data) && isInListOrLines ? mutedText(leftOutNotice(data)) : null}
			{view.note ? message(parts, view) : null}
			{/* "For you" shows the tips itself, under its title. */}
			{view.tips && (isInListOrLines || nav.read) ? firstTimeCard(parts, view.acts) : null}
		</Box>
	);
}

function titleBar(parts: Parts, context: AppContext, columns: number): Drawing {
	const { Box, heading, logo, mutedText, quietButton, smallMutedText } = parts;
	const { data, isWide, view } = context;
	return (
		<Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="md">
			<Box flexDirection="row" alignItems="center" gap="sm">
				{logo()}
				{heading('Software Factory')}
				{isWide ? mutedText(whoseFactory(data)) : null}
				{smallMutedText(betaBadge(view.acts))}
			</Box>
			<Box flexDirection="row" alignItems="center" gap="sm">
				{freshness(parts, context, columns)}
				{quietButton('g', 'Refresh')}
			</Box>
		</Box>
	);
}

const FOUR_MINUTES = 240000;

// On a narrow panel only old numbers get a word about it.
function freshness({ smallMutedText, styledText }: Parts, { data, now }: AppContext, columns: number): Drawing {
	const isOld = now - data.at > FOUR_MINUTES || !!data.error;
	if (isOld) {
		const age = formatAge(new Date(data.at).toISOString(), now);
		return styledText(`From ${age} ago`, { color: 'warning', size: 'footnote' });
	}
	return columns < 80 ? null : smallMutedText('Up to date');
}

function tabs(parts: Parts, context: AppContext): Drawing {
	const { Box, divider } = parts;
	const { data } = context;
	const forMe = needsMeCount(data);
	return (
		<Box flexDirection="column">
			<Box flexDirection="row" gap="lg">
				{tab(parts, context, 0, forMe ? `For you  ${forMe}` : 'For you')}
				{tab(parts, context, 1, data.missing.includes('items') ? 'All work' : `All work  ${openItemCount(data)}`)}
				{tab(parts, context, 2, 'Lines')}
			</Box>
			{divider()}
		</Box>
	);
}

function tab({ Box, Button, Text }: Parts, { nav, tools }: AppContext, index: number, label: string): Drawing {
	// The work at one stage is opened from "Lines", so that tab stays lit.
	const openTab = nav.only ? 2 : nav.tab;
	const isOpen = index === openTab;
	const pressedKey = String(index + 1);
	return (
		<Button key={`tab-${index}`} plain label={label} hotkey={pressedKey} onPress={() => tools.go(pressedKey)}>
			<Box key={`tab-${index}-box`} flexDirection="column" gap="xs">
				<Text color={isOpen ? 'text' : 'inactive'} weight={isOpen ? 'semibold' : 'regular'} hover={{ color: 'text' }}>
					{label}
				</Text>
				<Box height={0.12} width="100%" backgroundColor={isOpen ? 'text' : 'transparent'} />
			</Box>
		</Button>
	);
}

function portIsDown({ card, mutedText, smallHeading }: Parts): Drawing {
	return card(
		[
			smallHeading('Port is not answering'),
			mutedText('These are the last numbers it gave. The panel tries again every minute.'),
		],
		'warning',
	);
}

function missingAccess({ buttonRow, card, plainText, secondaryButton }: Parts, data: Data): Drawing {
	return card(
		[
			plainText(
				`You can’t see ${missingPartNames(data)}, so some names and progress are missing. A Port admin can allow it.`,
			),
			buttonRow(secondaryButton('m', 'Copy a message for your admin')),
		],
		'warning',
	);
}

function message({ Box, stateIcon, styledText }: Parts, { bad: isProblem, note }: View): Drawing {
	return (
		<Box flexDirection="row" gap="sm" alignItems="center">
			{isProblem ? null : stateIcon('done')}
			<Box flexShrink={1}>{styledText(note, { color: isProblem ? 'warning' : 'text' })}</Box>
		</Box>
	);
}
