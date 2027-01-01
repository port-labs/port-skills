// The terminal: the help, with what the marks mean and what each key does.
import { DECIDES } from './actions';
import type { DrawContext } from './item-summary';
import { prose, titleRow } from './prose';
import { fitRows } from './rows';
import type { Row } from './rows';
import { padToWidth } from './text';
import { STATE, STATE_ORDER } from './theme';

const STATE_HELP: Record<string, string> = {
	ask: 'a named person or team has to decide',
	failed: 'the stage stopped and will not restart by itself',
	running: 'an agent or a person is on it',
	waiting: 'for a review, a check or a merge',
	queued: 'for a free slot: a line works on a limited number of items',
};

export function helpRows(context: DrawContext, width: number, height: number): Row[] {
	const { palette, nav } = context;
	const rows = helpText(context, width);
	const room = height - 2;
	context.mostRows = Math.max(0, rows.length - room);
	const from = Math.min(nav.scroll, context.mostRows);
	return [
		...fitRows(rows.slice(from, from + room), width, Math.min(rows.length, room), palette.background),
		[],
		[{ text: context.mostRows ? '↑↓ scroll, any other key closes' : 'Any key closes', colour: palette.muted }],
	];
}

function helpText({ palette, view }: DrawContext, width: number): Row[] {
	const isNarrow = width < 60;
	const keyWidth = isNarrow ? 15 : 20;
	const entry = (key: string, text: string, colour = palette.text): Row[] =>
		prose(text, width - keyWidth, palette).map((row, index) => [
			{ text: padToWidth(index ? '' : key, keyWidth), colour },
			...row,
		]);
	const sentence = (text: string) => prose(text, width, palette, palette.muted);
	const marks = STATE_ORDER.flatMap((state) => {
		const { mark, label, colour } = STATE[state]!;
		const name = isNarrow && state === 'ask' ? 'Answer' : label;
		return entry(`${mark} ${name}`, STATE_HELP[state]!, palette[colour]);
	});
	const actions = [
		titleRow('Change something in Port', palette),
		...(DECIDES ? [...entry('a', 'approve, or answer a question'), ...entry('w', 'continue without answering')] : []),
		...entry('r', DECIDES ? 'reject, or retry what failed' : 'retry what failed'),
		...entry('p', 'on Lines: pause or resume the line'),
		...sentence('You always confirm before anything is sent.'),
		...sentence('To only read again, type /factory actions off'),
		[],
	];
	const howToAct = DECIDES ? 'To act from here' : 'To retry failed work or pause a line from here';
	return [
		titleRow('What the marks mean', palette),
		...marks,
		[],
		titleRow('With an item', palette),
		...entry('enter', 'read everything about it'),
		...entry('o', 'open it in Port, to decide, answer or fix it there'),
		...entry('y', 'copy its link'),
		...entry('c', 'ask Claude about it, in the chat'),
		...entry('v  l', 'open its pull request or its other link'),
		[],
		titleRow('Move around', palette),
		...entry('1  2  3', 'For you, All work, Lines'),
		...entry('↑ ↓', 'move through the list'),
		...entry('← →', 'move between stages, on Lines'),
		...entry('←', 'go back'),
		...entry('/', 'search all open work'),
		...entry('d', 'on All work: only what has waited over 2 days'),
		...entry('s', 'on Lines: sort by urgency, wait, slots or cost'),
		...entry('f', 'use the full window'),
		...entry('esc', 'leave the full window'),
		...entry('g', 'refresh now'),
		[],
		titleRow('Commands', palette),
		...entry('/factory help', 'show the first tips again'),
		...entry('/factory light', 'light colours; dark goes back'),
		...entry('/factory us', 'read app.us.port.io; eu reads app.port.io'),
		[],
		...(view?.acts ? actions : sentence(`This panel only reads. ${howToAct}, type /factory actions on.`)),
		...sentence('You can also click anything.'),
	];
}
