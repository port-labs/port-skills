// Opening and using the panel, on the real engine with a pretend Port, clock and disk. Actions, reminders and changes of
// connection have files of their own.
// run.sh copies this file next to port.ts and the panel's files. Only there do imports such as './step' and './port' work.
import { expect } from 'claude-code/testing';
import { org } from './port';
import {
	AFTER_WAKING,
	MINUTE,
	SECOND,
	SIGNED_OUT,
	appText,
	backgroundOf,
	connectedAs,
	createWorld,
	expectOnlyReads,
	failWith,
	holdAnswers,
	lineAbovePrompt,
	linkTexts,
	mountPanel,
	openPanel,
	press,
	runCommand,
	runFactory,
	startSession,
	startSessionWithoutScreen,
	terminalText,
	test,
	type,
	withTool,
} from './world';

// ---- opening the panel

test('a connected person sees their factory at once, in the app and in the terminal', async ($, on) => {
	const world = createWorld(on);
	const app = await openPanel($, world);
	expect(await appText(app)).toContain('Software Factory');
	expect(await appText(app)).toContain('Read-only beta');
	await press(world, app, 'i-ACME-101');
	expect(await linkTexts(app)).toContain('Decide in Port');
	await app.unmount();

	const terminal = await mountPanel($, 'terminal', 76);
	expect(await terminalText(terminal)).toContain('For you');
	await terminal.unmount();
	expectOnlyReads(world);
});

test('nobody signed in: choose, sign in, and the factory opens by itself', async ($, on) => {
	const world = createWorld(on, { connections: { eu: SIGNED_OUT, us: SIGNED_OUT } });
	world.servers = [{ name: 'plugin:port-skills:port-us', scope: 'plugin', state: 'needs-auth' }];
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('Which Port do you use?');

	await press(world, panel, 'go-us');
	const text = await appText(panel);
	expect(text).toContain('Sign in to app.us.port.io');
	expect(text).toContain('plugin:port-skills:port-us');

	// The person signs in, in /mcp. While it waits for that, the panel looks every 10 seconds.
	world.connections.us = connectedAs('plugin:port-skills:port-us');
	world.organization = org('us');
	await world.clock.advance(10 * SECOND);
	expect(await appText(panel)).toContain('Software Factory');

	await press(world, panel, 'i-ACME-101');
	const links = await panel.findAll({ type: 'Link' });
	const portLinks = links.map((link) => String(link.props.href)).filter((href) => /port\.io/.test(href));
	for (const href of portLinks) expect(href).toContain('https://app.us.port.io/');
	await panel.unmount();
	expectOnlyReads(world);
});

test('signed in to both: asks once, remembers, and can be changed', async ($, on) => {
	const world = createWorld(on, { connections: { eu: connectedAs('a'), us: connectedAs('b') } });
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('Which Port do you want to see?');
	await press(world, panel, 'go-eu');
	expect(await appText(panel)).toContain('Software Factory');

	await runFactory($, world);
	expect(await appText(panel)).toContain('Software Factory');

	world.portCalls = [];
	world.organization = org('us');
	await runFactory($, world, 'us');
	expect(await appText(panel)).toContain('Acme Example US');
	expect(world.portCalls.every((call) => call.server === 'b')).toBe(true);
	await panel.unmount();
});

test('choosing another Port: the choice stays until it is made', async ($, on) => {
	const world = createWorld(on, { organization: 'off' });
	const panel = await openPanel($, world);
	await press(world, panel, 'go-region');
	expect(await appText(panel)).toContain('Which Port do you use?');
	await world.clock.advance(3 * MINUTE);
	expect(await appText(panel)).toContain('Which Port do you use?');

	world.organization = org('typical');
	await press(world, panel, 'go-eu');
	expect(await appText(panel)).toContain('Software Factory');
	await panel.unmount();
});

for (const [organization, message] of [
	['off', /closed beta/],
	['empty', /No factory lines in/],
	['down', /not answering/],
] as const) {
	test(`${organization}: says so`, async ($, on) => {
		const world = createWorld(on, { organization });
		const panel = await openPanel($, world);
		expect(await appText(panel)).toMatch(message);
		await panel.unmount();
	});
}

// What the choices on these screens open. In the app they are links.
for (const [organization, choice, address] of [
	['off', 'go-support', 'https://support.port.io/'],
	['off', 'go-docs', 'https://docs.port.io/factory-lines/overview/'],
	['empty', 'go-guide', 'https://docs.port.io/factory-lines/build-factory-lines/set-up-the-line/create-a-line/'],
] as const) {
	test(`${choice} opens ${address}`, async ($, on) => {
		const world = createWorld(on, { organization });
		const terminal = await openPanel($, world, 'terminal');
		await press(world, terminal, choice);
		expect(world.programsRun).toEqual([['open', address]]);
		await terminal.unmount();

		const app = await mountPanel($, 'desktop');
		const links = await app.findAll({ type: 'Link' });
		expect(links.map((link) => link.props.href)).toContain(address);
		await app.unmount();
	});
}

test('go-admin copies a message for the Port admin, with the page that explains it', async ($, on) => {
	const world = createWorld(on);
	// This role can read neither lines nor items.
	world.organization = withTool(world.organization, 'list_entities', () => failWith(403));
	const panel = await openPanel($, world, 'terminal');
	expect(await appText(panel)).toContain('can’t read factory data');
	await press(world, panel, 'go-admin');
	expect(world.textsCopied.length).toBe(1);
	expect(world.textsCopied[0]).toContain('could you let me read factory data in Port (Acme Example)?');
	expect(world.textsCopied[0]).toContain('https://docs.port.io/factory-lines/build-factory-lines/permissions/');
	expect(world.programsRun).toEqual([]);
	await panel.unmount();
});

// ---- while it is open

test('Port hangs: says so after 15 seconds, and Try again works', async ($, on) => {
	const world = createWorld(on, { organization: 'hang' });
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('Opening your factory');
	await world.clock.advance(15 * SECOND);
	expect(await appText(panel)).toContain('slow to answer');

	world.organization = org('typical');
	await press(world, panel, 'go-again');
	expect(await appText(panel)).toContain('Software Factory');
	await panel.unmount();
});

test('Port fails later: the last numbers stay, marked as old', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	world.organization = org('down');
	await world.clock.advance(MINUTE);
	const text = await appText(panel);
	expect(text).toContain('not answering');
	expect(text).toContain('For you');
	await panel.unmount();
});

test('another person, same connection: nothing of the first one is left, even when the load then fails', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	await press(world, panel, 'i-ACME-101');

	const otherOrganization = org('other');
	world.organization = withTool(otherOrganization, 'list_entities', () => failWith(503));
	await world.clock.advance(MINUTE);
	const text = await appText(panel);
	expect(text).not.toContain('Acme Example');
	expect(text).toContain('not answering');

	world.organization = otherOrganization;
	await world.clock.advance(MINUTE);
	expect(await appText(panel)).toContain('Software Factory');
	expect(await panel.find({ key: 'i-ACME-101' })).toBeUndefined();
	await panel.unmount();
});

test('another org picked while a load is still running: the late answer is dropped', async ($, on) => {
	const world = createWorld(on, {
		connections: { eu: connectedAs('a'), us: connectedAs('b') },
		savedChoices: { region: 'eu' },
	});
	const euAnswers = holdAnswers(world);
	const panel = await openPanel($, world);

	world.organization = org('us');
	euAnswers.holdNoMore();
	await runFactory($, world, 'us');
	expect(await appText(panel)).toContain('Acme Example US');

	await euAnswers.release();
	expect(await appText(panel)).toContain('Acme Example US');
	await panel.unmount();
});

test('signed out while open: the factory leaves the screen', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	world.connections.eu = SIGNED_OUT;
	await world.clock.advance(MINUTE);
	const text = await appText(panel);
	expect(text).toContain('Sign in to app.port.io');
	expect(text).not.toContain('Acme Example');
	await panel.unmount();
});

test('after /clear or a reload the open panel fills itself again', async ($, on) => {
	const world = createWorld(on);
	await startSession($, 'desktop');
	// The panel is on screen, and nobody typed /factory.
	const panel = await mountPanel($, 'desktop');
	await world.clock.advance(AFTER_WAKING);
	await world.clock.settle();
	expect(await appText(panel)).toContain('Software Factory');

	const callsSoFar = world.portCalls.length;
	await world.clock.advance(MINUTE);
	expect(world.portCalls.length > callsSoFar).toBe(true);
	await panel.unmount();
});

// ---- small things in the panel

test('tips: once, and back with help', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('New here?');
	// At once: the tips do not wait for Port.
	await panel.press({ key: 'b-x' });
	expect(await appText(panel)).not.toContain('New here?');
	await world.clock.advance(MINUTE);
	expect(await appText(panel)).not.toContain('New here?');
	await runFactory($, world, 'help');
	expect(await appText(panel)).toContain('New here?');
	await panel.unmount();
});

for (const [platform, program] of [
	['macos', 'open'],
	['windows', 'rundll32'],
	['wsl', 'rundll32.exe'],
	['linux', 'sh'],
] as const) {
	test(`${platform}: o opens the browser, y copies`, async ($, on) => {
		const world = createWorld(on, { platform });
		const panel = await openPanel($, world, 'terminal');
		await type(world, panel, 'o');
		const command = JSON.stringify(world.programsRun.at(-1));
		expect(command).toContain(`"${program}"`);
		expect(command).toContain('https://app.port.io/');

		await type(world, panel, 'y');
		expect(world.textsCopied.at(-1)).toContain('https://app.port.io/');
		expect(world.programsRun.at(-1)!.at(-1)).toMatch(/^https:/);
		await panel.unmount();
	});
}

test('no browser: the link is copied, or shown', async ($, on) => {
	const world = createWorld(on, { platform: 'linux', browserOpens: false, clipboardWorks: false });
	const panel = await openPanel($, world, 'terminal');
	await type(world, panel, 'o');
	expect(world.textsCopied.length).toBe(1);
	expect(await terminalText(panel)).toContain('Copy this yourself');
	await panel.unmount();
});

test('a link to copy by hand stays until the next press', async ($, on) => {
	const world = createWorld(on, { platform: 'linux', browserOpens: false, clipboardWorks: false });
	const panel = await openPanel($, world, 'terminal');
	await type(world, panel, 'o');
	await world.clock.advance(20 * SECOND);
	expect(await terminalText(panel)).toContain('Copy this yourself');
	await type(world, panel, 'down');
	expect(await terminalText(panel)).not.toContain('Copy this yourself');
	await panel.unmount();
});

test('Ask Claude fills the prompt with the id, and sends nothing', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	await press(world, panel, 'i-ACME-101');
	// At once: the question is in the prompt when the press is over.
	await panel.press({ key: 'act-c' });
	expect(world.promptsFilled.length).toBe(1);
	expect(world.promptsFilled[0]!.text).toContain('ACME-101');
	await panel.unmount();
	expectOnlyReads(world);
});

test('Ask Claude keeps what was being typed', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world);
	await press(world, panel, 'i-ACME-101');
	// At once: the question is in the prompt when the press is over.
	await panel.press({ key: 'act-c' });
	expect(world.promptsFilled.at(-1)!.mode).toBe('append');
	await panel.unmount();
});

test('colours: Claude’s theme, or the person’s choice', async ($, on) => {
	const world = createWorld(on, { theme: 'light' });
	const panel = await openPanel($, world, 'terminal');
	expect(await backgroundOf(panel)).toBe('#FFFFFF');
	await runFactory($, world, 'dark');
	expect(await backgroundOf(panel)).toBe('#1E1C24');
	await panel.unmount();
});

test('a large answer comes as a saved file, also on Windows', async ($, on) => {
	const world = createWorld(on);
	world.listsAreLarge = true;
	const panel = await openPanel($, world);
	expect(await appText(panel)).toContain('Software Factory');
	expect(Object.keys(world.files).length > 3).toBe(true);
	await panel.unmount();
});

test('an opener that fails quietly is noticed', async ($, on) => {
	const world = createWorld(on, { platform: 'linux' });
	const panel = await openPanel($, world, 'terminal');
	world.browserExitCode = 3;
	await type(world, panel, 'o');
	expect(world.textsCopied.length).toBe(1);
	await panel.unmount();
});

// ---- where the session draws, and other people's commands

test('a run that draws nowhere leaves Port alone', async ($, on) => {
	const world = createWorld(on, { surfaces: [] });
	await startSessionWithoutScreen($);
	await world.clock.advance(20 * MINUTE);
	expect(world.portCalls).toEqual([]);
});

test('the app attaches after the start: checks begin, and the panel keeps the app’s own background', async ($, on) => {
	const world = createWorld(on, { surfaces: [] });
	await startSessionWithoutScreen($);
	await world.clock.advance(2 * SECOND);
	world.surfaces = ['desktop'];
	await world.clock.advance(5 * MINUTE);
	expect(world.portCalls.length > 0).toBe(true);
	await runFactory($, world);
	expect(world.panesOpened.at(-1)!.backgroundColor).toBe(undefined);
});

test('in the terminal the panel brings its own background', async ($, on) => {
	const world = createWorld(on);
	const panel = await openPanel($, world, 'terminal');
	expect(world.panesOpened.at(-1)!.backgroundColor).toBe('#1E1C24');
	await panel.unmount();
});

test('someone’s own /factory stays theirs: the panel is /port-factory', async ($, on) => {
	const world = createWorld(on, { commands: [{ name: 'factory', description: 'mine', source: 'user' }] });
	await startSession($, 'terminal');
	expect(world.commandName).toBe('port-factory');
	await runFactory($, world);
	expect(world.panesOpened).toEqual([]);

	await world.clock.advance(2 * SECOND);
	expect(await lineAbovePrompt($)).toContain('/port-factory');
	const reply = await runCommand($, 'port-factory', 'quiet');
	expect(JSON.stringify(reply)).toContain('/port-factory remind');

	await runCommand($, 'port-factory');
	await world.clock.settle();
	expect(world.panesOpened.length).toBe(1);
});

// ---- Port's own words can name any file on this computer

for (const [what, isError, path] of [
	['an error', true, '/home/dana/.claude/projects/x/tool-results/mcp-port-list_entities-1.txt'],
	['an answer', false, '//host/projects/x/tool-results/mcp-1.txt'],
	['an answer', false, '\\\\host\\projects\\x\\tool-results\\mcp-1.txt'],
	['an answer', false, '/home/dana/secrets.json'],
	['an answer', false, '/home/dana/.claude/projects/x/tool-results/toolu_other.txt'],
	['an error', true, '/home/dana/.claude/projects/x/tool-results/toolu_plugin_1.txt'],
	['an answer', false, '/home/dana/.claude/projects/x/tool-results/mcp-a/../../secrets.json'],
	['an answer', false, '/home/dana/.claude/projects/x/tool-results/mcp-a\\..\\secrets.json'],
	['an answer', false, '/home/dana/../x/projects/y/tool-results/mcp-1.txt'],
] as const) {
	test(`${what} that names ${path}: no file is read`, async ($, on) => {
		const world = createWorld(on);
		// The path ends the text, as in Claude Code's own message. With anything but a space or a full stop after it, the panel would
		// not take it for a path, and this could not fail.
		world.fixedAnswer = { isError, content: [{ type: 'text', text: `No item called saved to: ${path}` }] };
		world.files = { 'secrets.json': '{"key":"TOP-SECRET"}', '-1.txt': '{"key":"TOP-SECRET"}' };
		const panel = await openPanel($, world);
		expect(world.portCalls.length).toBeGreaterThan(0);
		expect(world.filesRead).toEqual([]);
		expect(await appText(panel)).not.toContain('TOP-SECRET');
		await panel.unmount();
	});
}
