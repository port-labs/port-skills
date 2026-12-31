// What may go wrong around a yes: while an action is on its way to Port, or when the yes comes from a screen that is old.
import { expect } from 'claude-code/testing';
import type { Engine } from 'claude-code/testing';
import type { Data, Detail, Nav, View } from '../types';
import {
	askToRetry,
	askToPause,
	createWorldForActions,
	letTimePass,
	openPanelWithActions,
	readQuestion,
	waitForResult,
	waitUntilOver,
} from './acting';
import { org } from './port';
import { step } from './step';
import {
	MINUTE,
	SECOND,
	appText,
	changesSent,
	clearSession,
	expectOnlyReads,
	neverAnswer,
	press,
	reloadCode,
	runFactory,
	startSession,
	terminalText,
	test,
	type,
	withTool,
} from './world';
import type { Organization, Panel, World } from './world';

// Port gets the retry, and answers only when the test calls answerRetry().
function holdRetry(organization: Organization) {
	let answerRetry = () => {};
	const held = new Promise<void>((resolve) => {
		answerRetry = resolve;
	});
	const holding = withTool(organization, 'retry_work_item', async (askPort) => {
		await held;
		return askPort();
	});
	return { holding, answerRetry };
}

// The same organization, with another person in the place of Dana: signed in, with the same items and the same rights.
function withNoorForDana(organization: Organization): Organization {
	const rename = (value: unknown, from: string, to: string) => JSON.parse(JSON.stringify(value).replaceAll(from, to));
	const call: Organization['call'] = async (tool, args) => {
		const answer = await organization.call(tool, rename(args, 'noor@acme', 'dana@acme'));
		return rename(answer, 'dana@acme', 'noor@acme');
	};
	return { ...organization, call };
}

// The panel gives up on an answer after 30 seconds, and then looks for about 17 seconds what happened.
async function waitUntilUnsure(world: World) {
	await letTimePass(world, 31 * SECOND);
	await letTimePass(world, 20 * SECOND);
}

// ---- messages from the terminal's drawing
// After each key the drawing sends the panel one message. The test kit delivers all of them, and cannot show an old drawing.
// So these tests make the message with step(), as the drawing does, and send it themselves.

type ScreenProps = { data: Data; details: Record<string, Detail>; view: View; nav: Nav };
type Message = { nav: Nav; sel: string; act: ReturnType<typeof step>['act'] | null };

// The message after these keys, typed in one frame on what is on screen now. In one frame only the last message arrives.
async function messageAfter(panel: Panel, ...keys: string[]): Promise<Message> {
	const screen = await panel.find({ key: 'screen' });
	const { data, details, view, nav: navOnScreen } = screen!.props.props as ScreenProps;
	let nav: Nav = { ...navOnScreen, who: data.key };
	let act: Message['act'] = null;
	for (const key of keys) {
		const result = step(nav, key, data, details, 0, view);
		nav = result.s;
		act = result.act ?? act;
	}
	return { nav, sel: '', act };
}

async function send(world: World, panel: Panel, message: Message) {
	await panel.post(message as any, { in: 'screen' }); // plain data, which its type does not say
	await world.clock.settle();
}

// ---- while it is on its way

test('a reload while an action is sent: it may have gone through, and is not offered again', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	world.organization = withTool(world.organization, 'retry_work_item', neverAnswer);
	await press(world, panel, 'hold-yes');
	expect(await appText(panel)).toContain('Sending');

	await reloadCode($);
	await startSession($, 'desktop');
	await world.clock.settle();
	await press(world, panel, 'i-ACME-104');
	const text = await appText(panel);
	expect(text).toContain('Beta, actions on');
	expect(text).toContain('may have gone through');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();

	await waitUntilUnsure(world);
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();
	expect(changesSent(world)).toEqual(['retry_work_item']);
	await panel.unmount();
});

test('/clear while an action is sent: it is not offered again, and then it may have gone through', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	world.organization = withTool(world.organization, 'retry_work_item', neverAnswer);
	await press(world, panel, 'hold-yes');
	expect(await appText(panel)).toContain('Sending');

	await clearSession($);
	await runFactory($, world);
	await press(world, panel, 'tab-1', 'i-ACME-104');
	expect(await appText(panel)).toContain('Beta, actions on');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();

	await waitUntilUnsure(world);
	expect(await appText(panel)).toContain('may have gone through');
	expect(await panel.find({ key: 'act-retry' })).toBeUndefined();
	expect(changesSent(world)).toEqual(['retry_work_item']);
	await panel.unmount();
});

test('someone else of the same organization comes while an action is sent: they see nothing of it', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	const { holding, answerRetry } = holdRetry(world.organization);
	world.organization = holding;
	await press(world, panel, 'hold-yes');
	expect(changesSent(world)).toEqual(['retry_work_item']);

	// They can see and retry the same item, so what the first person did with it could show.
	world.organization = withNoorForDana(holding);
	await press(world, panel, 'b-g');
	await press(world, panel, 'tab-1', 'i-ACME-104');
	const ofFirstPerson = /Sending|new try has started|may have gone through|does not show the result/;
	expect(await appText(panel)).toContain('Retry failed card payments');
	expect(await appText(panel)).not.toMatch(ofFirstPerson);
	expect(await panel.find({ key: 'act-retry' })).toBeDefined();

	answerRetry();
	await waitForResult(world);
	expect(await appText(panel)).not.toMatch(ofFirstPerson);
	await waitUntilOver(world);
	expect(await appText(panel)).not.toMatch(ofFirstPerson);
	expect(changesSent(world)).toEqual(['retry_work_item']);
	await panel.unmount();
});

test('a second action while the first one is sent: not taken', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world);
	await askToRetry(world, panel);
	await readQuestion(world);
	world.organization = withTool(world.organization, 'retry_work_item', neverAnswer);
	await press(world, panel, 'hold-yes');

	await press(world, panel, 'tab-2', 'hold-docs-refresh');
	await readQuestion(world);
	await press(world, panel, 'hold-yes');
	expect(await appText(panel)).toContain('The last action is not finished yet');
	await waitUntilUnsure(world);
	expect(changesSent(world)).toEqual(['retry_work_item']);
	await panel.unmount();
});

// ---- a yes to something else than what was on screen

test('the words change and the yes comes in one frame: that was not confirmed', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world, 'terminal');
	await askToPause(world, panel);
	await readQuestion(world);
	const yesToOtherWords = await messageAfter(panel, 'n', 'X', 'X', 'return', 'y');
	expect(yesToOtherWords.act?.send?.words).toBe('okXX');

	await send(world, panel, yesToOtherWords);
	expect(await terminalText(panel)).toContain('That was not confirmed. Nothing was sent.');
	await waitUntilOver(world);
	expect(changesSent(world)).toEqual([]);
	await panel.unmount();
});

// A retry that may have gone through, and what the screen of before can still send: its question, and the yes to it.
async function retryUntilUnsure($: Engine, world: World) {
	const panel = await openPanelWithActions($, world, 'terminal');
	// ACME-104 is the last of the four items that wait for Dana.
	await type(world, panel, 'down', 'down', 'down', 'r', 'return');
	await readQuestion(world);
	const question = await messageAfter(panel);
	const yes = await messageAfter(panel, 'y');
	expect(yes.act?.send).toMatchObject({ verb: 'retry', id: 'ACME-104' });
	world.organization = withTool(world.organization, 'retry_work_item', neverAnswer);
	await type(world, panel, 'y');
	await waitUntilUnsure(world);
	expect(changesSent(world)).toEqual(['retry_work_item']);
	expect(await terminalText(panel)).toContain('may have gone through');
	return { panel, question, yes };
}

test('a yes from an old screen, after an action that may have gone through: not sent again', async ($, on) => {
	const world = createWorldForActions(on);
	const { panel, yes } = await retryUntilUnsure($, world);
	await send(world, panel, yes);
	await waitForResult(world);
	expect(await terminalText(panel)).toContain('That was not confirmed. Nothing was sent.');
	expect(changesSent(world)).toEqual(['retry_work_item']);
	await panel.unmount();
});

test('nor when the old screen shows its question again for long enough', async ($, on) => {
	const world = createWorldForActions(on);
	const { panel, question, yes } = await retryUntilUnsure($, world);
	await send(world, panel, question);
	await readQuestion(world);
	await send(world, panel, yes);
	await waitForResult(world);
	expect(await terminalText(panel)).toContain('It changed in Port since you read it. Nothing was sent.');
	expect(changesSent(world)).toEqual(['retry_work_item']);
	await panel.unmount();
});

test('Port stops answering while the question is open: no yes, not even from an old screen', async ($, on) => {
	const world = createWorldForActions(on);
	const panel = await openPanelWithActions($, world, 'terminal');
	await askToPause(world, panel);
	await readQuestion(world);
	const yes = await messageAfter(panel, 'y');
	expect(yes.act?.send?.verb).toBe('pause');
	const workingOrganization = world.organization;
	world.organization = org('down');
	await letTimePass(world, MINUTE);
	expect(await terminalText(panel)).toContain('Port is not answering');

	// Port is back, but the panel has not seen that yet. So only its own checks can stop the yes.
	world.organization = workingOrganization;
	await type(world, panel, 'y');
	await waitForResult(world);
	expect(changesSent(world)).toEqual([]);

	await send(world, panel, yes);
	expect(await terminalText(panel)).toContain('Port is not answering. Nothing was sent.');
	await waitForResult(world);
	expect(changesSent(world)).toEqual([]);
	expectOnlyReads(world);
	await panel.unmount();
});
