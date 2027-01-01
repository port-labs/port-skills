// What the five test files share: a pretend Port, disk, clock and Claude Code around the real panel, and short names for
// what a person does and sees. run.sh puts this file in hooks/ of a copy of the plugin, so its imports are relative to hooks/.
import { expect, mock, test as testInKit } from 'claude-code/testing';
import type { Engine, MockClock, Mounted, TestBody } from 'claude-code/testing';
import type { CommandRunInput, On } from 'claude-code';
import { NOW, org } from './port';
import type { Scenario } from './port';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
// An empty panel loads by itself 1 ms after it is drawn.
export const AFTER_WAKING = 10;
// An empty panel loads again 0.2 seconds after something changed in /mcp.
export const AFTER_SERVER_CHANGE = 300;
// Without /factory quiet, Port is checked for reminders every 5 minutes: twice in this time.
export const PAST_TWO_CHECKS = 700 * SECOND;

// The items the tests use, all of them Dana's: ACME-101 (about the checkout) and ACME-102 wait for an approval, ACME-103 asks
// Dana two questions, and ACME-104 failed. Dana is the person at the keyboard.
//
// Buttons in the app: tab-1 All work, tab-2 Lines, i-… an item, act-… what an item offers (act-c Ask Claude), b-g refresh,
// b-x Got it, under the tips, go-… on the screens before the factory. hold-<line> asks to pause or resume a line, hold-next
// goes from the reason to the question, hold-yes is the yes.
// Keys in the terminal: 1 2 3 the tabs, p pause or resume the line, r retry, return from the reason to the question, y yes,
// n back to the reason. When no question is open: o opens the browser, y copies the link.

// Every engine test runs through this. The kit's own limit of 5 seconds is too short on a busy computer.
export const test = (name: string, body: TestBody) => testInKit(name, { timeoutMs: 20 * SECOND }, body);

// ---- the world

export type Organization = ReturnType<typeof org>;

// How Claude Code is connected to one Port address: through the server with this name, or not, and why.
type Connection = { server: string } | { problem: 'auth' | 'failed' };
export const SIGNED_OUT: Connection = { problem: 'auth' };
export const FAILED: Connection = { problem: 'failed' };
export const connectedAs = (server: string): Connection => ({ server });

export type WorldOptions = {
	organization?: Scenario;
	connections?: Partial<World['connections']>;
	surfaces?: string[];
	// The person's own commands and skills.
	commands?: { name: string; description: string; source: string }[];
	theme?: string;
	platform?: string;
	browserOpens?: boolean;
	clipboardWorks?: boolean;
	// What the panel saved in an earlier session.
	savedChoices?: Record<string, unknown>;
	// Nothing can be saved. What is in savedChoices can still be read, and a test may change it, as another window would.
	diskIsFull?: boolean;
};

export type World = {
	clock: MockClock;

	// ---- what a test can change on the way
	// By the last two letters of the server's name. The person is signed in to the EU one, unless a test says otherwise.
	connections: { eu: Connection; us: Connection };
	// Answers every call to Port, whichever server it goes to.
	organization: Organization;
	// While this is set, an answer from Port waits for it. See holdAnswers().
	answersWaitFor: Promise<void> | null;
	// Runs each time the panel has read a saved choice, before it gets the answer. So a test can do something in between.
	afterChoiceRead: ((key: string) => Promise<void>) | null;
	// When this is set, Port gives it as the answer to every call.
	fixedAnswer: { isError: boolean; content: { type: 'text'; text: string }[] } | null;
	// Claude Code saves a large answer in a file, and gives the panel only its path.
	listsAreLarge: boolean;
	// By the end of their path.
	files: Record<string, string>;
	// The list in /mcp.
	servers: { name: string; scope?: string; state: string }[];
	// Where the session draws: 'terminal', 'desktop', or nowhere.
	surfaces: string[];
	browserExitCode: number;

	// ---- what happened, oldest first
	portCalls: { server: string; tool: string }[];
	filesRead: string[];
	panesOpened: { backgroundColor?: string }[];
	programsRun: string[][];
	textsCopied: string[];
	promptsFilled: { text: string; mode?: string }[];
	commandName: string;
};

export function createWorld(on: On, options: WorldOptions = {}): World {
	const world: World = {
		clock: mock.clock(on, { now: NOW }),
		connections: { eu: connectedAs('port'), us: SIGNED_OUT, ...options.connections },
		organization: org(options.organization ?? 'typical'),
		answersWaitFor: null,
		afterChoiceRead: null,
		fixedAnswer: null,
		listsAreLarge: false,
		files: {},
		servers: [],
		surfaces: options.surfaces ?? ['terminal'],
		browserExitCode: 0,
		portCalls: [],
		filesRead: [],
		panesOpened: [],
		programsRun: [],
		textsCopied: [],
		promptsFilled: [],
		commandName: '',
	};
	const fakeOn = on as unknown as FakeOn;
	fakeDisk(fakeOn, world, options);
	fakeSession(fakeOn, world, options);
	fakeCommands(fakeOn, world, options);
	fakeDrawing(fakeOn, world);
	fakeConnections(fakeOn, world);
	fakePort(fakeOn, world);
	fakeFiles(fakeOn, world);
	fakeBrowser(fakeOn, world, options);
	fakeClipboard(fakeOn, world, options);
	fakePrompt(fakeOn, world);
	return world;
}

// ---- its parts, each for one thing the panel uses

// Like On, without the types of what each event gives and expects: a fake answers only with what the panel reads.
type Answer = ($: any, event: any) => unknown;
type FakeOn = (event: string, ...answer: [Answer] | [matcher: object, Answer]) => unknown;

function fakeDisk(on: FakeOn, world: World, { savedChoices = {}, diskIsFull }: WorldOptions) {
	// A full disk still gives what a test changes in savedChoices.
	const saved = diskIsFull ? savedChoices : { ...savedChoices };
	const change = (makeChange: () => void) => {
		if (diskIsFull) throw new Error('disk full');
		makeChange();
		return { value: undefined };
	};
	on('store.get', async (_, event) => {
		const value = saved[event.key];
		await world.afterChoiceRead?.(event.key);
		return { value };
	});
	on('store.set', (_, event) => change(() => (saved[event.key] = event.value)));
	on('store.delete', (_, event) => change(() => delete saved[event.key]));
}

function fakeSession(on: FakeOn, world: World, options: WorldOptions) {
	on('session.start', (_, event) => ({ cwd: event.cwd }));
	on('session.surfaces', () => ({ value: world.surfaces }));
	on('session.info', () => ({ value: { platform: options.platform ?? 'macos' } }));
	on('config.list', () => ({ value: [{ key: 'theme', value: options.theme ?? 'auto' }] }));
}

function fakeCommands(on: FakeOn, world: World, options: WorldOptions) {
	on('command.list', () => ({ value: options.commands ?? [] }));
	on('command.register', (_, event) => {
		world.commandName = event.name;
		return { value: { command: event.name } };
	});
	// What Claude Code does with a command that the panel leaves alone.
	on('command.run', () => ({}));
}

// What Claude Code draws itself, where the panel draws nothing.
export const NOTHING_FROM_THE_PANEL = 'engine';

function fakeDrawing(on: FakeOn, world: World) {
	on('ui.open', (_, event) => {
		world.panesOpened.push(event);
		return { value: { isPlaced: true } };
	});
	on('ui.close', () => ({ value: undefined }));
	on('ui.scroll', () => ({ value: {} }));
	on('ui.render', ($, event) => {
		const { Text } = $.ui.resolve(event);
		return <Text>{NOTHING_FROM_THE_PANEL}</Text>;
	});
}

function fakeConnections(on: FakeOn, world: World) {
	on('mcp.connect', (_, event) => {
		const region = event.server.slice(-2) as 'eu' | 'us';
		const connection = world.connections[region];
		if ('server' in connection) return { value: { isConnected: true, server: connection.server } };
		const { problem } = connection;
		return { value: { isConnected: false, reason: problem, message: `port ${problem}` } };
	});
	on('state.get', { plugin: 'engine', key: 'servers' }, () => ({ value: { value: world.servers, version: 1 } }));
}

function fakePort(on: FakeOn, world: World) {
	on('mcp.call', async (_, event) => {
		world.portCalls.push({ server: event.server, tool: event.tool });
		// The organization at the moment of the question, also when the answer comes after someone else signed in.
		const { organization } = world;
		if (world.answersWaitFor) await world.answersWaitFor;
		if (world.fixedAnswer) return { value: world.fixedAnswer };
		try {
			const answer = JSON.stringify(await organization.call(event.tool, event.args ?? {}));
			const isLarge = world.listsAreLarge && event.tool === 'list_entities';
			const text = isLarge ? saveLargeAnswer(world, answer) : answer;
			return { value: { content: [{ type: 'text', text }] } };
		} catch (error) {
			return { value: { isError: true, content: [{ type: 'text', text: (error as Error).message }] } };
		}
	});
}

// Where Claude Code saves a large answer, and how its message about it starts: on Windows, on other systems, and there under
// its other name. Which of the two names it takes depends on the size.
const LARGE_ANSWERS = [
	{ path: 'C:\\Users\\Dana Doe\\.claude\\projects\\x\\tool-results\\mcp-port-list_entities-', intro: '' },
	{ path: '/home/dana/.claude/projects/x/tool-results/mcp-port-list_entities-', intro: '' },
	{ path: '/home/dana/.claude/projects/x/tool-results/toolu_plugin_36ede', intro: '<persisted-output>\n' },
];

// Takes the three ways in turn. Returns what the panel gets instead of the answer.
function saveLargeAnswer(world: World, answer: string): string {
	const number = Object.keys(world.files).length;
	const { path: start, intro } = LARGE_ANSWERS[number % LARGE_ANSWERS.length]!;
	const path = `${start}${number}.txt`;
	world.files[path] = answer;
	return `${intro}Output too large (70KB). Full output saved to: ${path}\n\nPreview`;
}

function fakeFiles(on: FakeOn, world: World) {
	on('fs.read', (_, event) => {
		world.filesRead.push(event.path);
		const file = Object.entries(world.files).find(([end]) => event.path.endsWith(end));
		return { value: file?.[1] };
	});
}

function fakeBrowser(on: FakeOn, world: World, { browserOpens = true }: WorldOptions) {
	on('process.run', (_, event) => {
		world.programsRun.push(event.argv);
		if (!browserOpens) throw new Error('no such command');
		return { value: { exitCode: world.browserExitCode, stdout: '', stderr: '' } };
	});
}

function fakeClipboard(on: FakeOn, world: World, { clipboardWorks = true }: WorldOptions) {
	on('ui.copy', (_, event) => {
		world.textsCopied.push(event.text);
		return { value: clipboardWorks ? { isCopied: true } : { isCopied: false, reason: 'no path' } };
	});
}

function fakePrompt(on: FakeOn, world: World) {
	on('prompt.fill', (_, event) => {
		world.promptsFilled.push({ text: event.text, mode: event.mode });
		return { isFilled: true };
	});
}

// ---- a Port that is slow, or says no

// From now on Port's answers wait, until release(). A test releases them before it ends: a load that still waits then fails
// when the panel is unloaded, reads the panel's state after that, and makes the whole file fail.
export function holdAnswers(world: World) {
	let answer = () => {};
	const held = new Promise<void>((resolve) => {
		answer = resolve;
	});
	world.answersWaitFor = held;
	// Calls from now on are answered at once. The ones before keep waiting.
	const holdNoMore = () => {
		world.answersWaitFor = null;
	};
	const release = async () => {
		holdNoMore();
		answer();
		await held;
		await world.clock.settle();
	};
	return { holdNoMore, release };
}

// The same organization, with another answer from one tool. askPort gives the usual answer.
export function withTool(
	organization: Organization,
	tool: string,
	answer: (askPort: () => Promise<unknown>) => Promise<unknown>,
): Organization {
	const call: Organization['call'] = (name, args) => {
		const askPort = () => organization.call(name, args);
		return name === tool ? answer(askPort) : askPort();
	};
	return { ...organization, call };
}

export const failWith = (statusCode: number) => Promise.reject(new Error(`Request failed with status code ${statusCode}`));
export const neverAnswer = () => new Promise<never>(() => {});

// ---- what a person does
// The functions that take the world also wait until the panel has nothing left to do, but for startAndCheckPort. The others
// do not.

export function startSession($: Engine, surface: 'desktop' | 'terminal') {
	return $.session.start({ cwd: '/', surface, isInteractive: true });
}

export function startSessionWithoutScreen($: Engine) {
	return $.session.start({ cwd: '/', surface: null, isInteractive: false });
}

// The first check for the line above the prompt comes 1.5 seconds after the start. This moves the clock past it, and does not
// wait for an answer that Port holds back.
export async function startAndCheckPort($: Engine, world: World) {
	await startSession($, 'terminal');
	await world.clock.advance(2 * SECOND);
}

export function runCommand($: Engine, command: string, args = '') {
	// The rest of the input says where the command was typed. The panel only asks whether that was another plugin.
	return $.command.run({ command, args } as CommandRunInput);
}

// Types /factory, with these words after it. Returns what Claude Code then says in the chat.
export async function runFactory($: Engine, world: World, args = '') {
	const { text } = await runCommand($, 'factory', args);
	await world.clock.settle();
	return text;
}

export type Panel = Mounted<'terminal', 'Pane'>;

// Starts a session, types /factory and looks at the panel.
export async function openPanel($: Engine, world: World, surface: 'desktop' | 'terminal' = 'desktop'): Promise<Panel> {
	world.surfaces = [surface];
	await startSession($, surface);
	await runFactory($, world);
	return mountPanel($, surface);
}

export function mountPanel($: Engine, surface: 'desktop' | 'terminal', columns = 160): Promise<Panel> {
	return $.ui.mount({
		plugin: 'port-skills',
		surface,
		component: 'Pane',
		requestId: 'factory',
		props: {
			title: 'x',
			isFocused: true,
			bodyColumns: columns,
			placement: 'dock',
			scroll: { offset: 0, bodyRows: 44 },
			view: {},
		},
	}) as Promise<any>; // the kit has another type for each surface; the tests use what both have, and key()
}

// Presses buttons in the app, by their key, one after the other.
export async function press(world: World, panel: Panel, ...keys: string[]) {
	for (const key of keys) {
		await panel.press({ key });
		await world.clock.settle();
	}
}

// Types keys in the terminal, one after the other.
export async function type(world: World, panel: Panel, ...keys: string[]) {
	for (const key of keys) {
		await panel.key({ key, in: 'screen' });
		await world.clock.settle();
	}
}

// What with-test-commands.tsx adds, because the test kit cannot raise it by itself.
export function clearSession($: Engine) {
	return runCommand($, 'test-clear');
}
export function reloadCode($: Engine) {
	return runCommand($, 'test-reload');
}
export function closePanel($: Engine) {
	return runCommand($, 'test-close');
}
export function changeServers($: Engine, servers: World['servers']) {
	return runCommand($, 'test-servers', JSON.stringify(servers));
}

// ---- what a person sees

export async function appText(panel: Panel) {
	const texts = await panel.findAll({ type: 'Text' });
	return texts.map((text) => text.text).join('\n');
}

export async function terminalText(panel: Panel) {
	const texts = await panel.findAll({ type: 'Text', in: 'screen' });
	return texts.map((text) => text.text).join('\n');
}

export async function backgroundOf(panel: Panel) {
	const screen: any = await panel.drawn({ in: 'screen' }); // a Box, which is not in its type
	return screen.props.backgroundColor;
}

export async function linkTexts(panel: Panel) {
	const links = await panel.findAll({ type: 'Link' });
	return links.map((link) => link.text).join('\n');
}

export async function lineAbovePrompt($: Engine) {
	const line = await $.ui.mount({
		plugin: 'port-skills',
		surface: 'terminal',
		component: 'AbovePrompt',
		props: { hasSurvey: false, isEmpty: true, view: {} } as any, // the rest is the size of the row, which the panel does not read
	});
	const texts = await line.findAll({ type: 'Text' });
	await line.unmount();
	return texts.map((text) => text.text).join('\n');
}

// ---- what went to Port

const READ_TOOLS = ['describe_user_details', 'list_entities', 'get_work_item', 'simulate_blueprint_permissions'];

// The tools that change something in Port, in the order they were called.
export const changesSent = (world: World) =>
	world.portCalls.map((call) => call.tool).filter((tool) => !READ_TOOLS.includes(tool));

export const expectOnlyReads = (world: World) => expect(changesSent(world)).toEqual([]);
