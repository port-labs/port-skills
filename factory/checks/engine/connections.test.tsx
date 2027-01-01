// Signing out, someone else signing in, /clear, and connections that fail: what may stay on screen, and what may not.
// run.sh copies this file next to port.ts and the panel's files. Only there do imports such as './step' and './port' work.
import { expect } from 'claude-code/testing';
import type { Engine } from 'claude-code/testing';
import { org } from './port';
import {
	AFTER_SERVER_CHANGE,
	AFTER_WAKING,
	FAILED,
	MINUTE,
	NOTHING_FROM_THE_PANEL,
	SECOND,
	SIGNED_OUT,
	appText,
	backgroundOf,
	changeServers,
	clearSession,
	closePanel,
	connectedAs,
	createWorld,
	failWith,
	holdAnswers,
	lineAbovePrompt,
	neverAnswer,
	openPanel,
	press,
	runCommand,
	startAndCheckPort,
	test,
	withTool,
} from './world';
import type { World } from './world';

// The list in /mcp, with the person's Port in this state.
const serversWithPort = (state: string): World['servers'] => [
	{ name: 'port', state },
	{ name: 'plugin:port-skills:port-us', state: 'needs-auth' },
];

async function changePortState($: Engine, world: World, state: 'connected' | 'needs-auth' | 'failed') {
	await changeServers($, serversWithPort(state));
	await world.clock.settle();
}

// ---- signing out, and signing in as someone else

test('signed out with the panel never opened: the line above the prompt goes at once', async ($, on) => {
	const world = createWorld(on);
	await startAndCheckPort($, world);
	expect(await lineAbovePrompt($)).toContain('decisions');
	world.connections.eu = SIGNED_OUT;
	await changePortState($, world, 'needs-auth');
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('signed out during a check: its late answer is dropped', async ($, on) => {
	const world = createWorld(on);
	const answers = holdAnswers(world);
	await startAndCheckPort($, world);
	world.connections.eu = SIGNED_OUT;
	await changePortState($, world, 'needs-auth');
	await answers.release();
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('signed out while the panel saves what it loaded: the numbers do not come back above the prompt', async ($, on) => {
	const world = createWorld(on);
	let isSignedOut = false;
	// The region is read between showing the lists and counting what waits.
	world.afterChoiceRead = async (key) => {
		if (key !== 'region' || isSignedOut || !world.portCalls.length) return;
		isSignedOut = true;
		await closePanel($);
		world.connections.eu = SIGNED_OUT;
		await changeServers($, serversWithPort('needs-auth'));
	};
	const panel = await openPanel($, world);
	expect(isSignedOut).toBe(true);
	await panel.unmount();
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('signed out with the panel open: the factory goes at once, also from an item', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	// "Move checkout to the new tax service": its title has to be gone.
	await press(world, panel, 'i-ACME-101');
	world.connections.eu = SIGNED_OUT;
	await changePortState($, world, 'needs-auth');
	await world.clock.advance(AFTER_SERVER_CHANGE);
	const text = await appText(panel);
	expect(text).toContain('Sign in to');
	expect(text).not.toContain('checkout');
	await panel.unmount();
});

test('a detail that arrives after signing out is dropped', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	const answers = holdAnswers(world);
	// Not press(): the details are still on their way when the person signs out.
	await panel.press({ key: 'i-ACME-103' });
	world.connections.eu = SIGNED_OUT;
	await changePortState($, world, 'needs-auth');
	await answers.release();

	// The same person is back, and now Port cannot give the details. So any detail on screen is the late one.
	world.connections.eu = connectedAs('port');
	world.organization = withTool(org('typical'), 'get_work_item', () => failWith(503));
	await changePortState($, world, 'connected');
	await world.clock.advance(AFTER_SERVER_CHANGE);
	await press(world, panel, 'i-ACME-103');
	expect(await appText(panel)).not.toContain('Can answer: you');
	await panel.unmount();
});

test('signed out on a screen that names the person: the name goes', async ($, on) => {
	const world = createWorld(on, { organization: 'off' });
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('dana@acme.example');

	await closePanel($);
	const answers = holdAnswers(world);
	await changePortState($, world, 'needs-auth');
	// Port hangs, so there is nothing to wait for but the clock.
	await runCommand($, 'factory');
	await world.clock.advance(16 * SECOND);
	const text = await appText(panel);
	expect(text).not.toContain('dana@acme.example');
	expect(text).toContain('slow to answer');
	await answers.release();
	await panel.unmount();
});

test('someone else on the same connection: the first person’s line goes, even when the lists then fail', async ($, on) => {
	const world = createWorld(on);
	await startAndCheckPort($, world);
	expect(await lineAbovePrompt($)).toContain('decisions');
	world.organization = withTool(org('other'), 'list_entities', () => failWith(503));
	await world.clock.advance(5 * MINUTE);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('a late detail of the last person leaves the new person’s item alone', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	const firstPersonAnswers = holdAnswers(world);
	// Not press(): the details are still on their way when the other person comes.
	await panel.press({ key: 'i-ACME-103' });

	firstPersonAnswers.holdNoMore();
	world.organization = org('other');
	// The load that follows starts when the clock moves.
	await changeServers($, serversWithPort('needs-auth'));
	await world.clock.advance(AFTER_SERVER_CHANGE);
	const buttons = await panel.findAll({ type: 'Button' });
	const firstItem = buttons.map((button) => String(button.key)).find((key) => key.startsWith('i-'))!;
	await press(world, panel, firstItem);
	const text = await appText(panel);
	expect(text).not.toContain('Reading the details');

	await firstPersonAnswers.release();
	expect(await appText(panel)).toBe(text);
	await panel.unmount();
});

// ---- a connection that fails

test('Port refuses who this is: nothing stays on screen', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	world.organization = { ...world.organization, call: () => failWith(401) };
	await world.clock.advance(MINUTE);
	const text = await appText(panel);
	expect(text).toContain('Sign in to app.port.io');
	expect(text).not.toContain('Acme Example');
	await panel.unmount();
});

test('a connection that failed: the last numbers stay, and it is tried again', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	const workingOrganization = world.organization;
	world.connections.eu = FAILED;
	world.organization = org('down');
	await changePortState($, world, 'failed');
	await world.clock.advance(MINUTE);
	const textWhileDown = await appText(panel);
	expect(textWhileDown).toContain('not answering');
	expect(textWhileDown).toContain('For you');
	expect(textWhileDown).not.toContain('Which Port');

	world.organization = workingOrganization;
	await world.clock.advance(MINUTE);
	const textAfterwards = await appText(panel);
	expect(textAfterwards).not.toContain('not answering');
	expect(textAfterwards).toContain('Up to date');
	expect(world.portCalls.every((call) => call.server === 'port')).toBe(true);
	await panel.unmount();
});

test('a connection that failed before the first look: Try again reaches Port', async ($, on) => {
	const world = createWorld(on, {
		connections: { eu: FAILED },
		organization: 'down',
		savedChoices: { region: 'eu' },
	});
	world.servers = [{ name: 'plugin:port-skills:port-eu', state: 'failed' }];
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('not answering');
	world.organization = org('typical');
	await press(world, panel, 'go-again');
	expect(await appText(panel)).toContain('Software Factory');
	await panel.unmount();
});

test('an item that never answers: says so after 30 seconds, and a refresh reads it', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	const workingOrganization = world.organization;
	world.organization = withTool(workingOrganization, 'get_work_item', neverAnswer);
	await press(world, panel, 'i-ACME-103');
	expect(await appText(panel)).toContain('Reading the details');

	world.organization = workingOrganization;
	await world.clock.advance(31 * SECOND);
	expect(await appText(panel)).not.toContain('Reading the details');

	await press(world, panel, 'b-g');
	const text = await appText(panel);
	expect(text).toContain('Can answer: you');
	expect(text).not.toContain('did not answer in time');
	await panel.unmount();
});

// ---- /clear

test('/clear, /resume or /branch during a refresh: colours, line and factory come back', async ($, on) => {
	const world = createWorld(on, { theme: 'light' });
	const panel = await openPanel($, world, 'terminal');
	const answers = holdAnswers(world);
	// The refresh starts after a minute, and /clear comes before its answers.
	await world.clock.advance(MINUTE);
	await clearSession($);
	await world.clock.advance(AFTER_WAKING);
	await answers.release();
	await world.clock.advance(MINUTE);
	expect(await backgroundOf(panel)).toBe('#FFFFFF');
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
	await panel.unmount();
});

test('/clear while choosing a Port: it opens again', async ($, on) => {
	const world = createWorld(on, { organization: 'off' });
	const panel = await openPanel($, world);
	await press(world, panel, 'go-region');
	world.organization = org('typical');
	await clearSession($);
	await world.clock.advance(61 * SECOND);
	expect(await appText(panel)).toContain('Software Factory');
	await panel.unmount();
});
