// Connects the panel to Claude Code: what it listens to, and which file does the work.
// Nothing changes in Port unless the person turned actions on, and then only through dispatch() in dispatch.ts.
import type { EngineInterface, Register, RenderSurface } from 'claude-code';
import type { Data, Detail, Gate, Nav, Press, Region, View } from '../types';
import { DECIDES } from './actions';
import { App } from './app';
import { REGIONS, saveChoice, savedChoice } from './connection';
import { restoreSentActions } from './dispatch';
import { memory } from './memory';
import { PANE_ID, applyColours, detailsThatFit, openPane, paneClosed, startTimer, wakePane } from './pane';
import { chooseRegion, pressApp, pressSetup, pressTerminal, typeNote, typeSearch } from './presses';
import type { TerminalPress } from './presses';
import { copyActionsToView, refresh, serversChanged } from './refresh';
import { checkForWork, clearReminder, startReminders } from './reminders';
import { Setup } from './setup';
import { readBell, readData, readDetails, readGate, readNav, readPress, readView, updatePress, updateView } from './state';
import { place } from './step';
import { countLabel, shorten } from './text';
import { DARK, LIGHT } from './theme';

// These two are written here, not imported: only then can Claude Code's validate say what the panel listens to.
const PANE: typeof PANE_ID = 'factory';
// Claude can call the same Port tools. While actions are on, here or in another window, a decision, a cancel or a delete
// needs the person's own yes, whatever they allowed before.
const DECIDING = /^mcp__.+__((decide|cancel|delete)_work_item|submit_input_node_response)$/;

export const register: Register = (on) => {
	on('session.start', async ($, event, next) => {
		await registerCommand($);
		await useSavedChoices($);
		await restoreSentActions($);
		await copyActionsToView($);
		startReminders($);
		return next(event);
	});

	for (const name of ['factory', 'port-factory'])
		on('command.run', { command: name }, async ($, event, next) => {
			if (name !== memory.commandName) return next(event);
			return runCommand($, event);
		});

	on('tool.check', { tool: DECIDING }, async ($, event, next) => {
		const decision = await next(event);
		const actionsOn = memory.actionsOn || (await savedChoice($, 'actions')) === true;
		if (!actionsOn || decision.decision === 'deny') return decision;
		return { decision: 'ask', reason: whyClaudeHasToAsk(event.tool) };
	}).catch((_, event, next) =>
		memory.actionsOn ? { decision: 'deny', reason: 'The person could not be asked.' } : next(event),
	);

	on('ui.close', async ($, event, next) => {
		if (event.id === PANE) await paneClosed($);
		return next(event);
	}).catch(() => undefined);

	on('state.set', { plugin: 'engine', key: 'servers' }, async ($, event, next) => {
		const result = await next(event);
		await serversChanged($, event.value ?? []);
		return result;
	});

	// From the terminal's drawing.
	on('ui.message', async ($, event, next) => {
		await pressTerminal($, event.data as TerminalPress | null | undefined);
		return next(event);
	});

	on('ui.render', { component: 'Pane', requestId: PANE }, ($, event) => drawPane($, event));

	on('ui.key', { component: 'Pane' }, async ($, event, next) => {
		if (!(await isKeyForDrawing($, event))) return next(event);
		await updatePress($, (press) => ({ n: press.n + 1, keys: [...press.keys, event.key].slice(-30) }));
		return {};
	});

	on('ui.render', { component: 'AbovePrompt' }, async ($, event, next) => (await drawReminder($, event)) ?? next(event));
};

// ---- the /factory command
async function registerCommand($: EngineInterface) {
	memory.commandName = (await hasOwnFactoryCommand($)) ? 'port-factory' : 'factory';
	try {
		await $.command.register({
			name: memory.commandName,
			description: 'Your Port factory: what waits on you, all work, and the lines (beta)',
			argumentHint: '[full] [light|dark] [eu|us] [quiet|remind] [actions on|off] [help]',
			immediate: true,
		});
	} catch {
		// Without the command, the reminders still work.
	}
}

// Someone's own /factory stays theirs: then the panel is /port-factory.
async function hasOwnFactoryCommand($: EngineInterface): Promise<boolean> {
	try {
		const commands = await $.command.list();
		return commands.some((command) => command.name === 'factory' && command.source === 'user');
	} catch {
		return false;
	}
}

async function runCommand($: EngineInterface, event: { args?: string; origin?: { kind: string } }) {
	const words = (event.args ?? '').toLowerCase().split(/\s+/);
	if (words.includes('quiet') || words.includes('remind')) return setReminders($, words.includes('remind'));
	if (words.includes('actions')) return setActions($, words, event.origin?.kind === 'plugin');
	return openFactory($, words);
}

// The command works before these are read. What the person types meanwhile is newer than what was saved, so it stays.
async function useSavedChoices($: EngineInterface) {
	const { remindersChosen, actionsChosen } = memory;
	const isQuiet = await savedChoice($, 'quiet');
	if (remindersChosen === memory.remindersChosen) memory.remindersOn = !isQuiet;
	const actions = await savedChoice($, 'actions');
	if (actionsChosen === memory.actionsChosen) memory.actionsOn = actions === true;
}

const NOT_SAVED = ' This could not be saved, so it is for this session only.';

async function setReminders($: EngineInterface, turnOn: boolean) {
	memory.remindersOn = turnOn;
	memory.remindersChosen++;
	memory.nothingToCheck = false;
	const isSaved = await saveChoice($, 'quiet', !memory.remindersOn);
	await clearReminder($);
	if (memory.remindersOn) void checkForWork($);
	const text = memory.remindersOn
		? `Reminders are on: one line above the prompt when something in Port waits for you. To turn them off, type /${memory.commandName} quiet`
		: `Reminders are off. /${memory.commandName} still opens the panel. To turn them on again, type /${memory.commandName} remind`;
	return { text: text + (isSaved ? '' : NOT_SAVED) };
}

async function setActions($: EngineInterface, words: string[], isFromPlugin: boolean) {
	const turnOn = words.includes('on');
	const turnOff = words.includes('off');
	if (turnOn === turnOff) {
		const now = memory.actionsOn ? 'on' : 'off';
		const other = memory.actionsOn ? 'off' : 'on';
		return { text: `Actions are ${now}. Type /${memory.commandName} actions ${other} to turn them ${other}.` };
	}
	if (isFromPlugin) return { text: 'Only you can turn actions on or off, not another plugin.' };

	memory.actionsOn = turnOn;
	memory.actionsChosen++;
	const isSaved = await saveChoice($, 'actions', turnOn);
	await copyActionsToView($);
	const whatYouCanDo = DECIDES
		? 'approve, reject, answer and retry work items, and pause or resume lines'
		: 'retry failed work items, and pause or resume lines. You still approve and answer in Port';
	const text = turnOn
		? `Actions are on. From /${memory.commandName} you can now ${whatYouCanDo}. Each action asks you to confirm, and Port checks that you are allowed to. When Claude wants to decide, cancel or delete a work item, Claude Code asks you first. To go back to read-only, type /${memory.commandName} actions off`
		: `Actions are off. /${memory.commandName} only reads from Port. To turn them on again, type /${memory.commandName} actions on`;
	return { text: text + (isSaved ? '' : NOT_SAVED) };
}

// /factory, with or without full, light or dark, eu or us, and help.
async function openFactory($: EngineInterface, words: string[]) {
	const look = words.find((word) => word === 'light' || word === 'dark');
	const region = REGIONS.find((candidate) => words.includes(candidate));
	if (look) await saveChoice($, 'look', look);
	await applyColours($);
	if (words.includes('help')) await updateView($, (view) => ({ ...view, tips: true }));
	await openPane($, words.includes('full'));
	startTimer($);
	memory.isChoosingRegion = false;
	await loadChosenRegion($, region);
	return {};
}

// The loading goes on by itself, so the command is done at once.
async function loadChosenRegion($: EngineInterface, region: Region | undefined) {
	if (region && region !== (await readData($))?.region) {
		void chooseRegion($, region);
		return;
	}
	if (region) await saveChoice($, 'region', region);
	void refresh($);
}

// ---- Claude's own calls to Port
function whyClaudeHasToAsk(tool: string): string {
	const whatItDoes = /(cancel|delete)_work_item$/.test(tool)
		? 'This cancels or deletes a Port work item.'
		: 'This decides something in Port for you.';
	return `${whatItDoes} Only you can confirm it, because you turned factory actions on.`;
}

// ---- drawing the pane
// any: each surface has its own elements, props and event, and one function draws for all of them.
type OfSurface = any;

async function drawPane($: EngineInterface, event: OfSurface): Promise<OfSurface> {
	const elements = $.ui.resolve(event);
	const data = await readData($);
	const details = await readDetails($);
	const view = await readView($);
	const nav = await readNav($);
	const press = await readPress($);
	const gate = await readGate($);
	// After /clear or a reload nothing else tells the panel that its pane is still open: only this drawing does. So it also
	// starts the timer and the loading again, when they are gone.
	wakePane($, !data && gate.kind === 'loading', view.shown);
	if (!data) return drawSetup($, elements, event.surface, gate, view);
	if (event.surface !== 'terminal') return drawApp($, elements, event, { data, details, nav, view });
	return drawTerminal($, elements, event.props, { data, details, nav, view, press });
}

type Shown = { data: Data; details: Record<string, Detail>; nav: Nav; view: View };

function drawSetup($: EngineInterface, elements: OfSurface, surface: RenderSurface, gate: Gate, view: View) {
	return Setup(elements, gate, {
		inApp: surface !== 'terminal',
		light: view.light,
		note: view.note,
		press: (key, url) => pressSetup($, key, surface, url),
	});
}

async function drawApp($: EngineInterface, elements: OfSurface, event: OfSurface, { data, details, nav, view }: Shown) {
	const now = await $.clock.now();
	return App(
		elements,
		{ d: data, det: details, nav, view, cols: event.props.bodyColumns, now },
		{
			go: (key: string) => pressApp($, key, event.surface),
			type: (text: string) => typeNote($, text),
			find: (text: string) => typeSearch($, text),
		},
	);
}

function drawTerminal($: EngineInterface, elements: OfSurface, props: OfSurface, shown: Shown & { press: Press }) {
	const { data, details, nav, view, press } = shown;
	const { Box, Button, Client, Text } = elements;
	const itemOnScreen = place(nav, data).it?.id ?? '';
	const bodyRows = props.scroll?.bodyRows ?? 40;
	const isFull = props.placement === 'full';
	const screen = (
		<Client
			key="screen"
			module="./screen.tsx"
			width="100%"
			height={isFull ? bodyRows : bodyRows - 1}
			autoFocus
			props={{ data, details: detailsThatFit(data, details, itemOnScreen), view, nav, press }}
		/>
	);
	if (isFull) return screen;

	const palette = view.light ? LIGHT : DARK;
	// While something is being written or confirmed, f is not for the button.
	const isBusy = nav.mode && nav.mode !== 'help';
	return (
		<Box flexDirection="column">
			{screen}
			<Box height={1} justifyContent="flex-end" backgroundColor={palette.background}>
				{isBusy ? (
					<Text> </Text>
				) : (
					<Button key="full" plain hotkey="f" onPress={() => openPane($, true)}>
						<Text color={palette.muted}>full window </Text>
					</Button>
				)}
			</Box>
		</Box>
	);
}

type PaneKey = { requestId?: string; key: string; ctrl?: boolean; meta?: boolean };

// Beside the chat the pane has the keys, not the drawing: pass each one on, except those that Claude Code or the button needs.
async function isKeyForDrawing($: EngineInterface, event: PaneKey): Promise<boolean> {
	if (event.requestId !== PANE || event.ctrl || event.meta) return false;
	if (event.key === 'escape' || event.key === 'tab') return false;
	if (!(await readData($))) return false;
	if (event.key !== 'f') return true;
	// The button below the drawing has f: only a press may take the whole window.
	const { mode } = await readNav($);
	return mode !== '' && mode !== 'help';
}

// ---- drawing the line above the prompt
// One quiet row, only when something needs this person.
async function drawReminder($: EngineInterface, event: OfSurface): Promise<OfSurface> {
	const view = await readView($);
	const { ask, fix, top } = await readBell($);
	if (!memory.remindersOn || event.props.hasSurvey || view.shown || !(ask + fix)) return undefined;
	const { Box, Text } = $.ui.resolve(event);
	const counts = [ask && countLabel(ask, 'decision'), fix && countLabel(fix, 'failed item')];
	return (
		<Box>
			<Text wrap="truncate-end">
				<Text>{counts.filter(Boolean).join(' and ')} for you in Port. </Text>
				<Text dimColor>
					{shorten(top, 50)}
					{'  /'}
					{memory.commandName}
				</Text>
			</Text>
		</Box>
	);
}
