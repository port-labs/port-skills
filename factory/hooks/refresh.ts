// When to read from Port, and what to forget when the person or the connection changes.
// Loads, presses and sign-in changes can overlap. isLatest() says whether a load still counts: an overtaken one never writes.
import type { EngineInterface } from 'claude-code';
import type { Data, Detail, Gate, Scope } from '../types';
import { findPort, saveChoice, savedChoice } from './connection';
import { memory } from './memory';
import { readOnlyPort, withTimeLimit } from './port-call';
import { refused, tidy } from './port-text';
import { readItem, unread } from './read-item';
import { fillRoles, loadAll } from './read-port';
import { clearReminder, updateReminder } from './reminders';
import {
	LOADING,
	readBell,
	readData,
	readDetails,
	readGate,
	readNav,
	readView,
	updateData,
	updateDetails,
	updateGate,
	updateNav,
	updateView,
} from './state';
import { START, place } from './step';

// ---- loading the factory
// force: also when a load is on its way. The new one overtakes it.
export async function refresh($: EngineInterface, force = false) {
	const now = await $.clock.now();
	// After 45 seconds a load is taken for lost, and another one may start.
	const isLoading = memory.loadStartedAt !== 0 && now - memory.loadStartedAt < 45000;
	if (!force && (memory.isChoosingRegion || isLoading)) return;

	const loadNumber = ++memory.loadNumber;
	const isLatest = () => loadNumber === memory.loadNumber;
	memory.loadStartedAt = now;
	try {
		// Another gate, such as the steps to sign in, stays on screen while the panel looks by itself.
		if (!(await readData($)) && (force || (await readGate($)).kind === 'loading')) await updateGate($, () => LOADING);
		sayWhenSlow($, isLatest);
		const found = await findPort($);
		if (!isLatest()) return;
		if ('kind' in found) await showNoPort($, found);
		else await loadFrom($, found, now, isLatest);
	} finally {
		if (isLatest()) {
			memory.loadStartedAt = 0;
			memory.readingFrom = '';
		}
	}
}

function sayWhenSlow($: EngineInterface, isLatest: () => boolean) {
	$.clock.after(15000, async () => {
		if (!isLatest() || !memory.loadStartedAt) return;
		await updateGate($, (gate) => (gate.kind === 'loading' ? { ...gate, slow: true } : gate));
	});
}

// There is no Port to read.
async function showNoPort($: EngineInterface, gate: Gate) {
	if (gate.kind === 'down' && (await readData($))) {
		await updateData($, (data) => data && { ...data, error: gate.message || 'No connection' });
		return;
	}
	// What was on screen may belong to a connection that is gone.
	await forgetPerson($);
	await updateGate($, () => gate);
}

async function loadFrom($: EngineInterface, scope: Scope, now: number, isLatest: () => boolean) {
	const shownData = await readData($);
	if (shownData && !shownData.key.startsWith(`${scope.server}|`)) await forgetPerson($);
	memory.readingFrom = scope.server;
	try {
		await loadFactory($, scope, now, isLatest);
	} catch (error) {
		if (isLatest()) await showLoadError($, scope, error);
	}
}

async function loadFactory($: EngineInterface, scope: Scope, now: number, isLatest: () => boolean) {
	const call = readOnlyPort($, scope.server);
	// Port says who is signed in before it gives the lists.
	const onPersonKnown = async (key: string) => {
		if (isLatest()) await forgetSomeoneElse($, key);
	};
	const loaded = await loadAll(call, scope, now, memory.rolesByItem, onPersonKnown);
	if (!isLatest()) return;
	if ('gate' in loaded) {
		await forgetPerson($);
		await updateGate($, () => loaded.gate);
		return;
	}

	// The person can sign out at every await below. So isLatest() is asked again before their numbers go above the prompt.
	// copyActionsToView() and loadItem() look by themselves whose data is there now.
	const { data } = loaded;
	await updateData($, () => data);
	await copyActionsToView($);
	if (!isLatest()) return;
	await updateGate($, () => LOADING);
	memory.nothingToCheck = false;
	if (!(await savedChoice($, 'region'))) await saveChoice($, 'region', scope.region);
	if (!isLatest()) return;
	await updateReminder($, data);
	if (!(await savedChoice($, 'tips'))) await updateView($, (view) => ({ ...view, tips: true }));
	const selectedItem = place(await readNav($), data).it;
	if (selectedItem) void loadItem($, selectedItem.id, true);

	// Who can answer takes a call per item, so the lists are on screen before that.
	const dataWithRoles = await fillRoles(call, data, memory.rolesByItem);
	if (!dataWithRoles || !isLatest()) return;
	await updateData($, () => dataWithRoles);
	if (!isLatest()) return;
	await updateReminder($, dataWithRoles);
}

async function showLoadError($: EngineInterface, { server, region, other }: Scope, error: unknown) {
	const otherPort = other ? { other } : {};
	if (refused(error)) {
		await forgetPerson($);
		await updateGate($, () => ({ kind: 'signin', region, server, ...otherPort }));
		return;
	}
	const message = tidy(error, 200);
	// The last numbers stay, marked as old: they came through this same connection, for this same person.
	if (await readData($)) await updateData($, (data) => data && { ...data, error: message });
	else await updateGate($, () => ({ kind: 'down', region, server, message, ...otherPort }));
}

// ---- loading one item
// again: also when the last try failed.
export async function loadItem($: EngineInterface, id: string, again = false) {
	const data = await readData($);
	const item = data?.items.find((candidate) => candidate.id === id);
	const loaded = (await readDetails($))[id];
	if (!data || !item) return;
	const isUpToDate = loaded?.at === item.updated && loaded.ver === item.ver;
	const isRetry = again && !!loaded?.error;
	if (isUpToDate && !isRetry) return;
	const readKey = `${data.key} ${id} ${item.updated}`;
	if (memory.itemsBeingRead.has(readKey)) return;

	memory.itemsBeingRead.add(readKey);
	const server = data.key.split('|')[0]!;
	let detail: Detail;
	try {
		detail = await withTimeLimit($, 30000, readItem(readOnlyPort($, server), data, item));
	} catch (error) {
		detail = unread(item, String(error));
	}
	memory.itemsBeingRead.delete(readKey);

	if (!(await isStillShown($, data))) return;
	await updateDetails($, (details) => {
		const others = Object.entries(details).filter(([key]) => key !== id);
		return { ...Object.fromEntries(others.slice(-20)), [id]: detail };
	});
	// Someone can sign out in between.
	if (!(await isStillShown($, data))) await forgetItem($, id);
}

async function isStillShown($: EngineInterface, data: Data): Promise<boolean> {
	return (await readData($))?.key === data.key;
}

export async function forgetItem($: EngineInterface, id: string) {
	await updateDetails($, (details) => Object.fromEntries(Object.entries(details).filter(([key]) => key !== id)));
}

// ---- who is signed in
// Everything that belongs to a person. The data goes first: a detail that is still on its way checks it.
export async function forgetPerson($: EngineInterface, next: Gate = LOADING) {
	memory.personNumber++;
	memory.itemsBeingRead.clear();
	memory.rolesByItem.clear();
	await updateGate($, () => next);
	await updateData($, () => null);
	await updateDetails($, () => ({}));
	await updateNav($, (nav) => ({ ...START, seen: nav.seen }));
	await updateView($, (view) => ({ ...view, jobs: [], note: '' }));
	await clearReminder($);
}

// key: who Port says is signed in now, as server|org|user.
async function forgetSomeoneElse($: EngineInterface, key: string) {
	const dataKey = (await readData($))?.key;
	const reminderKey = (await readBell($)).key;
	const { me } = await readGate($);
	const isSomeoneElse =
		(dataKey && dataKey !== key) || (reminderKey && reminderKey !== key) || (me && !key.endsWith(`|${me}`));
	if (isSomeoneElse) await forgetPerson($);
}

// Signing in, out, or as someone else happens in /mcp: notice it, and never leave the last person's work on screen.
export async function serversChanged($: EngineInterface, servers: readonly { name: string; state: string }[]) {
	const isSignedOut = (key = '') =>
		servers.some(
			(server) => server.name === key.split('|')[0] && (server.state === 'needs-auth' || server.state === 'disabled'),
		);
	const gate = await readGate($);
	if (
		isSignedOut((await readData($))?.key) ||
		isSignedOut((await readBell($)).key) ||
		isSignedOut(memory.readingFrom) ||
		(gate.me && isSignedOut(gate.server))
	) {
		memory.loadNumber++;
		memory.loadStartedAt = 0;
		memory.readingFrom = '';
		await forgetPerson($);
	}

	if (!(await readView($)).shown) {
		memory.nothingToCheck = false;
		return;
	}
	const hasPort = servers.some((server) => /port/i.test(server.name));
	if (!(await readData($)) && hasPort) $.clock.after(200, () => refresh($));
}

// Tells the drawing whether actions are on, and which ones the person on screen sent last. memory has both, but a drawing
// only gets the view.
export async function copyActionsToView($: EngineInterface) {
	const key = (await readData($))?.key;
	await updateView($, (view) => ({
		...view,
		acts: memory.actionsOn,
		jobs: memory.sentActions.filter((job) => job.key === key).slice(-30),
	}));
}
