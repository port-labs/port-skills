// For the tests of actions, act.test.tsx and sending.test.tsx: a Port that takes them, and the waits around a yes.
// run.sh copies this file next to port.ts and the panel's files. Only there do imports such as './step' and './port' work.
import { expect } from 'claude-code/testing';
import type { Engine } from 'claude-code/testing';
import type { On } from 'claude-code';
import { org } from './port';
import { SECOND, createWorld, openPanel, press, runFactory, terminalText, type } from './world';
import type { Panel, World, WorldOptions } from './world';

// A world with a Port that also takes actions.
export function createWorldForActions(on: On, options: WorldOptions = {}): World {
	const world = createWorld(on, options);
	world.organization = org('typical', { writes: true });
	return world;
}

export async function openPanelWithActions($: Engine, world: World, surface?: 'desktop' | 'terminal'): Promise<Panel> {
	const panel = await openPanel($, world, surface);
	await runFactory($, world, 'actions on');
	return panel;
}

export async function letTimePass(world: World, ms: number) {
	await world.clock.advance(ms);
	await world.clock.settle();
}

// A yes counts only when its question has been on screen for half a second.
export const readQuestion = (world: World) => letTimePass(world, 600);

// Long enough for the panel to see in Port what an action did, and short enough to still show the message about it.
export async function waitForResult(world: World) {
	await letTimePass(world, 1000);
	await letTimePass(world, 1500);
}

// Long enough for that message to be gone too. A message that something was not sent stays until the next press.
export async function waitUntilOver(world: World) {
	for (let second = 0; second < 8; second++) await letTimePass(world, SECOND);
}

// ACME-104 failed, so it can be retried. This stops at the question, before the yes.
export const askToRetry = (world: World, panel: Panel) =>
	press(world, panel, 'tab-1', 'i-ACME-104', 'act-retry', 'hold-next');

// In the terminal: pausing a line, with the reason "ok". This stops at the question, before the yes. The first line on
// screen is paused already, so it is the second one.
export async function askToPause(world: World, panel: Panel) {
	await type(world, panel, '3', 'down', 'p', 'o', 'k', 'return');
	const text = await terminalText(panel);
	expect(text).toContain('Pause this line?');
	expect(text).toContain('Your reason: ok');
}
