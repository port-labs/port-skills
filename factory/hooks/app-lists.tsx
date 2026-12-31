// "For you" and "All work" in the app: the items in groups, and what is said when there are none.
import type { Item } from '../types';
import { firstTimeCard, withoutZeroWidth } from './app-parts';
import type { AppContext, Drawing, Parts } from './app-parts';
import { countLabel, formatAge, formatDollars, shorten } from './text';
import { STATE, STATE_ORDER } from './theme';
import {
	findLines,
	isEverythingRead,
	lineName,
	MAYBE_MORE_FOR_YOU,
	needsMe,
	openCountInState,
	waitingOnNames,
	waitingOnText,
} from './work';
import type { Group, Lane } from './work';

export function listScreen(parts: Parts, context: AppContext): Drawing {
	if (context.data.missing.includes('items')) return itemsNotReadable(parts);
	return context.nav.tab === 0 ? forYou(parts, context) : allWork(parts, context);
}

function itemsNotReadable({ buttonRow, card, mutedText, primaryButton, smallHeading }: Parts): Drawing {
	return card([
		smallHeading('You can’t see work items here'),
		mutedText('Your Port role does not let you read them. A Port admin can allow it.'),
		buttonRow(primaryButton('3', 'See the lines', { id: 'see-lines' })),
	]);
}

// ---- for you
function forYou(parts: Parts, context: AppContext): Drawing {
	const { data, place, view } = context;
	if (!data.items.length) return emptyFactory(parts, context);

	const { Box, buttonRow, pageTitle, primaryButton, secondaryButton } = parts;
	const hasWork = place.flat.length > 0;
	return (
		<Box flexDirection="column" gap="lg">
			{hasWork ? pageTitle(whatNeedsYou(data.items)) : nothingForYou(parts, context)}
			{view.tips ? firstTimeCard(parts, view.acts) : null}
			{hasWork
				? itemGroups(parts, context)
				: [
						countPerState(parts, context),
						buttonRow(
							primaryButton('2', 'See all work', { id: 'see-all' }),
							secondaryButton('3', 'See the lines', { id: 'see-lines' }),
						),
					]}
		</Box>
	);
}

function emptyFactory(parts: Parts, { view }: AppContext): Drawing {
	const { Box, buttonRow, mutedText, pageTitle, primaryButton } = parts;
	return (
		<Box flexDirection="column" gap="lg">
			<Box flexDirection="column" gap="xs">
				{pageTitle('No open work in the factory')}
				{mutedText('New work shows up here when someone adds it in Port.')}
			</Box>
			{view.tips ? firstTimeCard(parts, view.acts) : null}
			{buttonRow(primaryButton('3', 'See the lines', { id: 'see-lines' }))}
		</Box>
	);
}

// "2 decisions and 1 failure need you"
function whatNeedsYou(items: Item[]): string {
	const { toDecide, toFix } = needsMe(items);
	const total = toDecide.length + toFix.length;
	if (!total) return 'Your work is moving';
	const counts: string[] = [];
	if (toDecide.length) counts.push(countLabel(toDecide.length, 'decision'));
	if (toFix.length) counts.push(countLabel(toFix.length, 'failure'));
	return `${counts.join(' and ')} ${total === 1 ? 'needs' : 'need'} you`;
}

function nothingForYou({ Box, mutedText, pageTitle }: Parts, { data }: AppContext): Drawing {
	const isCertain = isEverythingRead(data);
	return (
		<Box flexDirection="column" gap="xs">
			{pageTitle(isCertain ? 'You’re all clear' : 'Nothing found for you')}
			{mutedText(`${isCertain ? 'Nothing in the factory needs you.' : MAYBE_MORE_FOR_YOU} Here is how it is doing.`)}
		</Box>
	);
}

function countPerState({ Box, Text, smallMutedText, stateIcon }: Parts, { data }: AppContext): Drawing {
	return (
		<Box flexDirection="row" flexWrap="wrap" gap="sm">
			{STATE_ORDER.map((state) => (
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
						{stateIcon(state)}
						{smallMutedText(STATE[state]!.label)}
					</Box>
					<Text size="title" weight="semibold" tabular color="text">
						{openCountInState(data, state)}
					</Text>
				</Box>
			))}
		</Box>
	);
}

// ---- all work
function allWork(parts: Parts, context: AppContext): Drawing {
	const { nav, place } = context;
	const { Box } = parts;
	// Opened from "Lines": only the work at one stage of one line.
	const onlyLane = nav.only ? place.lanes.find((lane) => lane.line.id === nav.only!.line) : undefined;
	return (
		<Box flexDirection="column" gap="lg">
			{onlyLane ? stageHeader(parts, onlyLane, nav.only!.stage) : searchBar(parts, context)}
			{place.flat.length ? itemGroups(parts, context) : nothingFound(parts, context, !!onlyLane)}
		</Box>
	);
}

function stageHeader(parts: Parts, lane: Lane, stageId: string): Drawing {
	const { Box, buttonRow, mutedText, pageTitle, quietButton } = parts;
	const stage = lane.stages.find((candidate) => candidate.id === stageId);
	return (
		<Box flexDirection="column" gap="xs">
			{buttonRow(quietButton('left', '← Lines'))}
			{pageTitle(stage?.title ?? 'Not started')}
			{mutedText(lane.line.title)}
		</Box>
	);
}

function searchBar({ Box, Input, secondaryButton }: Parts, { nav, tools }: AppContext): Drawing {
	const search = (words: string) => {
		void tools.find(words);
	};
	return (
		<Box flexDirection="row" flexWrap="wrap" gap="sm" alignItems="center">
			<Box flexGrow={1} minWidth={24}>
				<Input
					key="find"
					placeholder="Search a title, person, line or stage"
					value={nav.q}
					submitLabel="search"
					onInput={search}
					onSubmit={search}
				/>
			</Box>
			{secondaryButton('d', nav.old ? '✓ Waiting over 2 days' : 'Waiting over 2 days', { hotkey: 'd' })}
		</Box>
	);
}

function nothingFound(parts: Parts, context: AppContext, isOneStage: boolean): Drawing {
	const { buttonRow, card, mutedText, secondaryButton, smallHeading } = parts;
	const { data, nav } = context;
	const { headline, explanation } = whyNothingFound(context, isOneStage);
	const [matchingLine] = findLines(data.lines, nav.q);
	return card([
		smallHeading(headline),
		mutedText(explanation),
		nav.old && !isOneStage && !nav.q ? buttonRow(secondaryButton('d', 'Show all work', { id: 'show-all' })) : null,
		matchingLine ? buttonRow(secondaryButton(`line:${matchingLine.id}`, `Open the line ${matchingLine.title}`)) : null,
	]);
}

function whyNothingFound({ data, nav }: AppContext, isOneStage: boolean): { headline: string; explanation: string } {
	if (nav.q) {
		const isPartlyLoaded = data.hidden || data.more.items;
		return {
			headline: `Nothing matches “${nav.q}”`,
			explanation: isPartlyLoaded
				? `Only the ${data.items.length} items loaded here were searched. Port may have more.`
				: 'Try a title, a person, a line or a stage.',
		};
	}
	if (nav.old && !isOneStage)
		return {
			headline: 'Nothing has waited over 2 days',
			explanation: 'Everything open moved in the last two days.',
		};
	return { headline: 'No open work here', explanation: 'Everything here has moved on.' };
}

// ---- groups of items
function itemGroups(parts: Parts, context: AppContext): Drawing[] {
	const { data, place } = context;
	const { toDecide, toFix } = needsMe(data.items);
	const needingMe = new Set([...toDecide, ...toFix]);
	// A very long list shows its first items; search reaches the rest.
	const mostItems = Math.max(12, Math.floor(90 / Math.max(1, place.groups.length)));
	return [
		columnCaption(parts, context),
		place.groups.map((group) => itemGroup(parts, context, group, mostItems, needingMe)),
	];
}

function columnCaption({ Box, smallMutedText }: Parts, { isWide }: AppContext): Drawing {
	if (!isWide) return null;
	return (
		<Box flexDirection="row" gap="sm" justifyContent="flex-end">
			{smallMutedText('Cost so far')}
			{smallMutedText('· Time in this state')}
		</Box>
	);
}

function itemGroup(parts: Parts, context: AppContext, group: Group, mostItems: number, needingMe: Set<Item>): Drawing {
	const { Box, divider, mutedText, smallHeading } = parts;
	const { title, items } = group;
	const notListed = items.length - mostItems;
	return (
		<Box flexDirection="column" gap="sm">
			<Box flexDirection="row" gap="sm" alignItems="center">
				{smallHeading(title)}
				{mutedText(String(items.length))}
			</Box>
			{divider()}
			{items.slice(0, mostItems).map((item) => itemRow(parts, context, item, needingMe.has(item)))}
			{notListed > 0 ? mutedText(`${notListed} more. Search to find them, or open them from Lines.`) : null}
		</Box>
	);
}

function itemRow(parts: Parts, context: AppContext, item: Item, isForMe: boolean): Drawing {
	const { Box, Button, Text, divider, stateIcon } = parts;
	const { data, isWide, now, tools } = context;
	const title = withoutZeroWidth(item.title);
	const progress = shorten(whatHappensNow(item, data.me), 70);
	const summary = `${lineName(data, item)}  ·  ${item.stageTitle || 'Not started'}  ·  ${progress}`;
	return (
		<Button
			key={`i-${item.id}`}
			plain
			label={`${STATE[item.state]!.label}: ${title}`}
			onPress={() => tools.go(`open:${item.id}`)}
		>
			<Box key={`i-${item.id}-box`} flexDirection="column" gap="sm" width="100%">
				<Box flexDirection="row" gap="sm" alignItems="flex-start" width="100%">
					<Box width={2.5} paddingTop="xs">
						{stateIcon(item.state)}
					</Box>
					<Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
						<Text color="text" weight="medium" wrap="end" hover={{ underline: true }}>
							{title}
						</Text>
						<Text color="inactive" size="footnote" wrap="end">
							{withoutZeroWidth(summary)}
						</Text>
					</Box>
					{isWide && item.cost ? (
						<Box width={9} justifyContent="flex-end">
							<Text color="inactive" tabular>
								{formatDollars(item.cost)}
							</Text>
						</Box>
					) : null}
					<Box width={6} justifyContent="flex-end">
						<Text color={isForMe ? 'text' : 'inactive'} tabular>
							{formatAge(item.since, now)}
						</Text>
					</Box>
				</Box>
				{divider()}
			</Box>
		</Button>
	);
}

function whatHappensNow(item: Item, me: string): string {
	if (item.state === 'running') return item.progress || 'running';
	if (item.state === 'failed') return `${waitingOnNames(item, me)[0] ?? 'an admin'} can fix it`;
	return `waits for ${waitingOnText(item, me)}`;
}
