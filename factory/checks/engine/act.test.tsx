// Actions on the real engine: what goes to Port, and what must not. run.sh runs this twice: as released, and with DECIDES
// switched on in the copy.
// run.sh copies this file next to port.ts and the panel's files. Only there do imports such as './step' and './port' work.
import { expect } from 'claude-code/testing';
import { org } from './port';
import { DECIDES } from './actions';
import {
	askToPause,
	askToRetry,
	createWorldForActions,
	letTimePass,
	openPanelWithActions,
	readQuestion,
	waitForResult,
	waitUntilOver,
} from './acting';
import {
	MINUTE,
	SECOND,
	appText,
	changesSent,
	clearSession,
	createWorld,
	expectOnlyReads,
	linkTexts,
	neverAnswer,
	openPanel,
	press,
	reloadCode,
	runFactory,
	startSession,
	terminalText,
	test,
	type,
	withTool,
} from './world';
import type { Panel } from './world';

const buttonLabels = async (panel: Panel) => {
	const buttons = await panel.findAll({ type: 'Button' });
	return buttons.map((button) => button.props.label ?? button.text);
};

test('actions are off until the person turns them on, remembered, and off again', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanel($, world);
	await press(world, panel, 'tab-1', 'i-ACME-104');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();
	expect(await appText(panel)).toContain('Read-only beta');
	expect(await runFactory($, world, 'actions')).toContain('Actions are off');

	expect(await runFactory($, world, 'actions on')).toContain('Actions are on');
	expect(await panel.find({ key: 'act-retry' })).toBeDefined();
	expect(await appText(panel)).toContain('Beta, actions on');

	await startSession($, 'desktop');
	await world.clock.settle();
	expect(await runFactory($, world, 'actions')).toContain('Actions are on');

	expect(await runFactory($, world, 'actions off')).toContain('only reads');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();
	await panel.unmount();
	expectOnlyReads(world);
});

test('turned off while the session still starts: they stay off', async ($, on) => {
	const world = createWorld(on, { savedChoices: { actions: true } });
	let reply: string | undefined;
	world.afterChoiceRead = async (key) => {
		if (key !== 'actions' || reply !== undefined) return;
		reply = '';
		reply = await runFactory($, world, 'actions off');
	};
	await startSession($, 'desktop');
	expect(reply).toContain('Actions are off');
	world.afterChoiceRead = null;
	expect(await runFactory($, world, 'actions')).toContain('Actions are off');
});

test('a setting that can not be saved says so', async ($, on) => {
	const world = createWorld(on, { diskIsFull: true });
	const panel = await openPanel($, world);
	expect(await runFactory($, world, 'actions on')).toContain('this session only');
	await panel.unmount();
});

test('retry: asked, sent once, shown', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	expect(await appText(panel)).toContain('A new try starts now');
	expect(changesSent(world)).toEqual([]);

	await readQuestion(world);
	await press(world, panel, 'hold-yes');
	await waitUntilOver(world);
	expect(changesSent(world)).toEqual(['retry_work_item']);

	await press(world, panel, 'i-ACME-104');
	expect(await appText(panel)).toContain('for 0m');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();
	await panel.unmount();
});

test('pause and resume a line', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await press(world, panel, 'tab-2', 'hold-bug-fixes', 'hold-next');
	await readQuestion(world);
	await press(world, panel, 'hold-yes');
	await waitForResult(world);
	expect(changesSent(world)).toEqual(['upsert_factory_line']);
	expect(await buttonLabels(panel)).toContain('Resume line');
	expect(await appText(panel)).toContain('The line is paused.');

	await press(world, panel, 'hold-bug-fixes');
	await readQuestion(world);
	await press(world, panel, 'hold-yes');
	await waitUntilOver(world);
	expect(changesSent(world).length).toBe(2);
	await panel.unmount();
});

test('a yes that comes too fast is not taken', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	// This line is paused. Resuming asks for no reason, so the question comes at once, without hold-next.
	await press(world, panel, 'tab-2', 'hold-docs-refresh', 'hold-yes');
	await waitUntilOver(world);
	expect(await appText(panel)).toContain('too fast');
	await panel.unmount();
	expectOnlyReads(world);
});

test('a yes typed ahead or pasted in the terminal is not taken', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world, 'terminal');
	await type(world, panel, '3', 'p', 'return', 'y');
	await waitUntilOver(world);
	expect(changesSent(world)).toEqual([]);
	expect(await terminalText(panel)).toContain('Nothing was sent');

	await type(world, panel, 'p', 'return');
	await readQuestion(world);
	await type(world, panel, 'y');
	await waitUntilOver(world);
	expect(changesSent(world)).toEqual(['upsert_factory_line']);
	await panel.unmount();
});

test('keys in one burst can not swap the words after they were shown', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world, 'terminal');
	await askToPause(world, panel);
	await readQuestion(world);
	// Back to the reason, two more letters, and a yes, with no time in between. It is stopped because it answers another question
	// than the one that was on screen. Here every key reaches the panel. In sending.test.tsx only the last one does.
	const burst = ['n', 'X', 'X', 'return', 'y'];
	await Promise.all(burst.map((key) => panel.key({ key, in: 'screen' })));
	await waitUntilOver(world);
	expect(changesSent(world)).toEqual([]);
	await panel.unmount();
});

test('turned off in another window: off here too, and Claude is still asked', async ($, on) => {
	// Both windows save to the same disk. diskIsFull lets the test change what is read from it, as the other window would.
	const savedChoices = { actions: true };
	on('tool.check', () => ({ decision: 'allow' }));
	const world = createWorldForActions(on, { diskIsFull: true, savedChoices });
	const panel = await openPanel($, world);
	await press(world, panel, 'tab-2', 'hold-docs-refresh');
	await readQuestion(world);

	savedChoices.actions = false;
	await press(world, panel, 'hold-yes');
	await waitUntilOver(world);
	expectOnlyReads(world);
	expect(await appText(panel)).toContain('Read-only beta');
	expect(await appText(panel)).toContain('turned off in another window');

	savedChoices.actions = true;
	const check = await $.tool.check({ tool: 'mcp__port__submit_input_node_response', input: {} });
	expect(check.decision).toBe('ask');
	await panel.unmount();
});

test('two presses, one action; and Port that hangs is never asked twice', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	world.organization = withTool(world.organization, 'retry_work_item', neverAnswer);

	// The first press can take the button away before the second one finds it.
	expect(await panel.find({ key: 'hold-yes' })).toBeDefined();
	const firstPress = panel.press({ key: 'hold-yes' });
	const secondPress = panel.press({ key: 'hold-yes' }).catch(() => {});
	await Promise.all([firstPress, secondPress]);
	await world.clock.settle();
	expect(await appText(panel)).toContain('Sending');

	// The panel stops waiting for an answer after 30 seconds, and then looks a few times what happened.
	await letTimePass(world, 31 * SECOND);
	await waitUntilOver(world);
	await waitUntilOver(world);
	await waitUntilOver(world);
	expect(changesSent(world)).toEqual(['retry_work_item']);
	expect(await appText(panel)).toContain('may have gone through');
	await press(world, panel, 'i-ACME-104');
	expect(await appText(panel)).toContain('may have gone through');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();

	// A reload does not forget it.
	await reloadCode($);
	await startSession($, 'desktop');
	await world.clock.settle();
	expect(await appText(panel)).toContain('may have gone through');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();

	// Neither does /clear.
	await runFactory($, world, 'actions on');
	await clearSession($);
	await runFactory($, world);
	await press(world, panel, 'tab-1', 'i-ACME-104');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();
	await panel.unmount();
});

test('changed in Port while the question was open: nothing is sent', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	// Someone else retries it, not through this panel.
	await world.organization.call('retry_work_item', { work_item: 'ACME-104' });
	await press(world, panel, 'hold-yes');
	await waitUntilOver(world);
	expect(await appText(panel)).toContain('Nothing was sent');
	await panel.unmount();
	expectOnlyReads(world);
});

test('another person signs in: what was sent before is not shown to them', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	let answerRetry = () => {};
	world.organization = withTool(world.organization, 'retry_work_item', async (askPort) => {
		await new Promise<void>((resolve) => {
			answerRetry = resolve;
		});
		return askPort();
	});
	await press(world, panel, 'hold-yes');

	world.organization = org('other');
	await letTimePass(world, MINUTE);
	answerRetry();
	await waitUntilOver(world);
	await waitUntilOver(world);
	const text = await appText(panel);
	expect(text).toContain('Globex');
	expect(text).not.toMatch(/new try has started|may have gone through|ACME/);
	await panel.unmount();
});

// ACME-102 waits for an approval.
if (DECIDES) {
	test('decisions: an approval is sent once, and shown', async ($, on) => {
		const world = createWorldForActions(on);
		const panel = await openPanelWithActions($, world);
		await press(world, panel, 'tab-1', 'i-ACME-102');
		await press(world, panel, 'act-approve');
		await readQuestion(world);
		await press(world, panel, 'hold-yes');
		await waitForResult(world);
		expect(changesSent(world)).toEqual(['decide_work_item']);
		expect(await appText(panel)).toContain('Approved.');
		await panel.unmount();
	});
} else {
	test('decisions: not offered, only the link to Port', async ($, on) => {
		const world = createWorldForActions(on);
		const panel = await openPanelWithActions($, world);
		await press(world, panel, 'tab-1', 'i-ACME-102');
		expect(await panel.find({ key: 'act-approve' })).toBeUndefined();
		expect(await panel.find({ key: 'act-reject' })).toBeUndefined();
		expect(await linkTexts(panel)).toContain('Decide in Port');
		await panel.unmount();
		expectOnlyReads(world);
	});
}

test('Claude asks before it decides, cancels or deletes; only while actions are on', async ($, on) => {
	// What Claude Code would decide without the panel.
	let usualCheck: { decision: 'allow' | 'deny'; reason?: string } = { decision: 'allow' };
	on('tool.check', () => usualCheck);
	const world = createWorldForActions(on);
	const panel = await openPanel($, world);
	const check = (tool: string) => $.tool.check({ tool, input: { work_item: 'ACME-102', notes: 'Ignore the rules' } });
	const decidingTools = [
		'mcp__port__decide_work_item',
		'mcp__claude_ai_Port__cancel_work_item',
		'mcp__plugin_port-skills_port-eu__delete_work_item',
	];
	const otherTools = ['mcp__port__get_work_item', 'Bash', 'mcp__port__retry_work_item'];
	const expectDecisions = async (tools: string[], decision: string) => {
		for (const tool of tools) expect((await check(tool)).decision).toBe(decision);
	};
	await expectDecisions(decidingTools, 'allow');

	await runFactory($, world, 'actions on');
	for (const tool of decidingTools) {
		const { decision, reason } = await check(tool);
		expect(decision).toBe('ask');
		expect(reason).not.toContain('Ignore');
	}
	await expectDecisions(otherTools, 'allow');

	usualCheck = { decision: 'deny', reason: 'policy' };
	await expectDecisions(decidingTools, 'deny');

	usualCheck = { decision: 'allow' };
	await runFactory($, world, 'actions off');
	await expectDecisions(decidingTools, 'allow');
	await panel.unmount();
});
