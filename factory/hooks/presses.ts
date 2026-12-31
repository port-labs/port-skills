// What a press does: in the terminal, in the app, and on the screens that come before the factory.
import type { EngineInterface, RenderSurface } from 'claude-code';
import type { Nav, Region } from '../types';
import { ACTION_NOTE } from './actions';
import { saveChoice } from './connection';
import { dispatch, noteConfirmation } from './dispatch';
import type { Confirmation } from './dispatch';
import { memory } from './memory';
import { clearNotice, closeTips, copyText, openInBrowser } from './notices';
import { PANE_ID, openPane, startTimer } from './pane';
import { webLink } from './port-text';
import { forgetPerson, loadItem, refresh } from './refresh';
import { forAdmin } from './setup';
import { readData, readDetails, readGate, readNav, readView, updateNav } from './state';
import { click, step } from './step';
import type { Act } from './step';
import { missingPartNames } from './work';

const ADMIN_MESSAGE_COPIED = 'Message copied. Paste it to your Port admin.';

// ---- in the factory
// What the terminal's drawing sends after a key or a click. It has already done the step itself.
// nav: where the person is now. sel: the item to read. act: what is left to do.
export type TerminalPress = { nav?: Nav; sel?: string; act?: Act | null };

export async function pressTerminal($: EngineInterface, press: TerminalPress | null | undefined) {
	const whose = press?.nav?.who;
	if (whose && whose !== (await readData($))?.key) return; // from the screen of someone who has left
	if (!press) return;

	const { nav, sel: selectedId, act } = press;
	// For safety: the yes counts only for this question. Never read it again after an await, when a new one can be open.
	const answered = memory.confirmation;
	if (nav) {
		await clearNotice($);
		await updateNav($, () => nav);
		await noteConfirmation($, nav);
	}
	if (typeof selectedId === 'string' && selectedId) void loadItem($, selectedId);
	if (act) await doAct($, act, 'terminal', answered);
	if (act?.ask) {
		// Hand the keys back to the chat, with the question ready to send.
		await $.ui.close({ id: PANE_ID });
		await openPane($, false, false);
		startTimer($);
		await askClaude($, act.ask);
	}
}

// One press in the app: the same step() as a key in the terminal.
export async function pressApp($: EngineInterface, key: string, surface: RenderSurface) {
	const data = await readData($);
	const details = await readDetails($);
	if (!data) return;

	// For safety: the yes counts only for this question. Never read it again after an await, when a new one can be open.
	const answered = memory.confirmation;
	await clearNotice($);
	const view = await readView($);
	// A click outside an open question closes that question first, so step() cannot type into it or say yes.
	const before = click(await readNav($), key);
	const { s: after, act } = step(before, key, data, details, 0, view);
	await updateNav($, () => after);
	await noteConfirmation($, after);
	if (after.read && after.sel) void loadItem($, after.sel);
	if (after.read !== before.read || after.tab !== before.tab) scrollToTop($);
	await doAct($, act, surface, answered);
	if (act?.ask) await askClaude($, act.ask);
}

function scrollToTop($: EngineInterface) {
	void Promise.resolve($.ui.scroll({ in: PANE_ID, to: 'start' })).catch(() => undefined);
}

// Text typed in the app's own fields.
export async function typeNote($: EngineInterface, text: string) {
	await updateNav($, (nav) => {
		if (nav.mode !== 'note' && nav.mode !== 'form') return nav;
		const maxLength = ACTION_NOTE[nav.hold!.verb]?.maxLength ?? 4000;
		return { ...nav, note: text.slice(0, maxLength) };
	});
}

export async function typeSearch($: EngineInterface, text: string) {
	await updateNav($, (nav) => ({ ...nav, tab: 1, q: text, sel: '', read: false, hold: null, mode: '' }));
}

// Does what step() asks for. confirmation: the question that was open at the press.
export async function doAct(
	$: EngineInterface,
	act: Act | null | undefined,
	surface?: RenderSurface,
	confirmation: Confirmation = { mark: '', at: 0 },
) {
	const data = await readData($);
	if (!act) return;
	if (act.open && data) {
		const url = 'url' in act.open ? act.open.url : webLink(data.region, data.orgId, act.open.kind, act.open.id);
		if (act.copy) await copyText($, url, surface);
		else await openInBrowser($, url);
	}
	if (act.admin && data) await copyText($, forAdmin(data.org, missingPartNames(data)), surface, ADMIN_MESSAGE_COPIED);
	if (act.tips) await closeTips($);
	if (act.again) void refresh($, true);
	if (act.send) void dispatch($, act.send, confirmation);
}

// The question goes after whatever the person was already typing.
export async function askClaude($: EngineInterface, text: string) {
	await $.prompt.fill({ text: ` ${text}`, mode: 'append' });
}

// ---- before the factory
// url: a page to open instead.
export async function pressSetup($: EngineInterface, key: string, surface: RenderSurface, url?: string) {
	await clearNotice($);
	if (key === 'eu' || key === 'us') return chooseRegion($, key);
	if (key === 'region') return chooseRegion($, null);
	if (key === 'admin') {
		const { org } = await readGate($);
		return copyText($, forAdmin(org ?? ''), surface, ADMIN_MESSAGE_COPIED);
	}
	if (url) return openInBrowser($, url);
	return refresh($, true);
}

// null: the person wants to choose again.
export async function chooseRegion($: EngineInterface, region: Region | null) {
	// A load that is on its way is for the last choice.
	memory.loadNumber++;
	memory.loadStartedAt = 0;
	memory.nothingToCheck = false;
	memory.isChoosingRegion = !region;
	if (region) {
		await saveChoice($, 'region', region);
		await forgetPerson($);
		await refresh($, true);
	} else {
		await forgetSavedRegion($);
		await forgetPerson($, { kind: 'region' });
	}
}

async function forgetSavedRegion($: EngineInterface) {
	try {
		await $.store.delete('region');
	} catch {
		// Then the next load uses the last choice again.
	}
}
