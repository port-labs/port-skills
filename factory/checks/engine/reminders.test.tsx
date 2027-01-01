// The line above the prompt: when it shows, and how to turn it off.
// run.sh copies this file next to port.ts and the panel's files. Only there do imports such as './step' and './port' work.
import { expect } from 'claude-code/testing';
import { org } from './port';
import {
	MINUTE,
	NOTHING_FROM_THE_PANEL,
	PAST_TWO_CHECKS,
	SECOND,
	closePanel,
	createWorld,
	expectOnlyReads,
	lineAbovePrompt,
	openPanel,
	runCommand,
	runFactory,
	startAndCheckPort,
	startSession,
	test,
} from './world';

// ---- when it shows

test('the line above the prompt: nothing, then what waits, then quiet while the panel is open', async ($, on) => {
	const world = createWorld(on, { organization: 'noitems' });
	await startAndCheckPort($, world);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);

	world.organization = org('typical');
	await world.clock.advance(5 * MINUTE);
	expect(await lineAbovePrompt($)).toContain('3 decisions and 1 failed item for you in Port.');

	await runFactory($, world);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
	expectOnlyReads(world);
});

test('the row above the prompt keeps its two spaces', async ($, on) => {
	const world = createWorld(on);
	await startAndCheckPort($, world);
	expect(await lineAbovePrompt($)).toContain('  /factory');
});

test('not signed in, or no factory: it asks once and stops', async ($, on) => {
	const world = createWorld(on, { organization: 'off' });
	await startAndCheckPort($, world);
	const callsSoFar = world.portCalls.length;
	expect(callsSoFar > 0).toBe(true);
	await world.clock.advance(20 * MINUTE);
	expect(world.portCalls.length).toBe(callsSoFar);
});

test('a Port that is briefly down is asked again', async ($, on) => {
	const world = createWorld(on, { organization: 'down' });
	await startAndCheckPort($, world);
	world.organization = org('typical');
	await world.clock.advance(5 * MINUTE);
	expect(await lineAbovePrompt($)).toContain('decisions');
});

test('closing the panel: Port is left alone, and the line above the prompt is back', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	await panel.unmount();
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);

	await closePanel($);
	await world.clock.advance(2 * SECOND);
	const callsSoFar = world.portCalls.length;
	await world.clock.advance(2 * MINUTE);
	expect(world.portCalls.length).toBe(callsSoFar);
	expect(await lineAbovePrompt($)).toContain('decisions');
});

// ---- /factory quiet and /factory remind

test('/factory quiet: the line goes at once and stays away, Port is not asked, and /factory remind brings it back', async ($, on) => {
	const world = createWorld(on);
	await startAndCheckPort($, world);
	expect(await lineAbovePrompt($)).toContain('decisions');

	// At once: the line may not stay until Port answers something.
	const reply = await runCommand($, 'factory', 'quiet');
	expect(JSON.stringify(reply)).toContain('/factory remind');
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);

	const callsSoFar = world.portCalls.length;
	await world.clock.advance(PAST_TWO_CHECKS);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
	expect(world.portCalls.length).toBe(callsSoFar);

	await runFactory($, world, 'remind');
	expect(await lineAbovePrompt($)).toContain('decisions');
});

test('quiet is remembered in the next session', async ($, on) => {
	const world = createWorld(on, { savedChoices: { quiet: true } });
	await startSession($, 'terminal');
	await world.clock.advance(PAST_TWO_CHECKS);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
	expect(world.portCalls).toEqual([]);
});

test('quiet while the session still starts: it stays quiet', async ($, on) => {
	const world = createWorld(on);
	let isQuiet = false;
	world.afterChoiceRead = async (key) => {
		if (key !== 'quiet' || isQuiet) return;
		isQuiet = true;
		await runCommand($, 'factory', 'quiet');
	};
	await startSession($, 'terminal');
	expect(isQuiet).toBe(true);
	await world.clock.advance(PAST_TWO_CHECKS);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('quiet after the panel was used: closing it does not bring the line back', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	await panel.unmount();
	// Closed right after quiet, before anything else can run.
	await runCommand($, 'factory', 'quiet');
	await closePanel($);
	await world.clock.advance(PAST_TWO_CHECKS);
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('quiet that cannot be saved says so', async ($, on) => {
	const world = createWorld(on, { diskIsFull: true });
	await startAndCheckPort($, world);
	const reply = await runCommand($, 'factory', 'quiet');
	expect(JSON.stringify(reply)).toContain('this session only');
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});

test('remind never shows numbers from while it was quiet', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	await panel.unmount();
	// One right after the other. The panel then loads while the clock moves.
	await runCommand($, 'factory', 'quiet');
	await runCommand($, 'factory');
	await world.clock.advance(MINUTE);
	await closePanel($);
	world.organization = org('down');
	await runFactory($, world, 'remind');
	expect(await lineAbovePrompt($)).toBe(NOTHING_FROM_THE_PANEL);
});
