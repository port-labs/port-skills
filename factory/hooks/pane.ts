// The panel's pane: opening, starting again, closing, its colours, and which details its drawing gets.
import type { EngineInterface } from 'claude-code';
import type { Data, Detail } from '../types';
import { savedChoice } from './connection';
import { memory } from './memory';
import { closeTips } from './notices';
import { squeeze } from './read-item';
import { copyActionsToView, refresh } from './refresh';
import { sessionSurfaces } from './reminders';
import { readData, readGate, readView, updateView } from './state';
import { DARK, LIGHT } from './theme';

// register.tsx has to write this id out too, for Claude Code. Its type there makes sure that both are the same.
export const PANE_ID = 'factory';

// ---- open and closed
// focus: false leaves the keys with the chat.
export async function openPane($: EngineInterface, full: boolean, focus = true) {
	const { light } = await readView($);
	const { background } = light ? LIGHT : DARK;
	const isInApp = !(await sessionSurfaces($)).includes('terminal');
	await updateView($, (view) => ({ ...view, full, shown: true }));
	await $.ui.open({
		id: PANE_ID,
		title: 'Port factory',
		...(focus ? { focus } : {}),
		...(isInApp ? {} : { backgroundColor: background }),
		...(full ? { placement: 'full' } : { columns: 76 }),
	});
}

// Loads every minute, and every 10 seconds while someone is signing in.
export function startTimer($: EngineInterface) {
	memory.panelTimer?.cancel?.();
	memory.timerTicks = 0;
	memory.panelTimer = $.clock.every(10000, async () => {
		memory.timerTicks++;
		const isMinute = memory.timerTicks % 6 === 0;
		if (isMinute || (await isSigningIn($))) await refresh($);
	});
}

async function isSigningIn($: EngineInterface): Promise<boolean> {
	return !(await readData($)) && (await readGate($)).kind === 'signin';
}

// After /clear, /resume, /branch or a reload the pane is still there, but its values or its timer are gone.
// The drawing calls this every time. blank: there is nothing to show yet. shown: the panel's state says it is open.
export function wakePane($: EngineInterface, blank: boolean, shown: boolean) {
	if (memory.isWaking) return;
	const isBeingFilled = !blank || memory.loadStartedAt !== 0;
	if (memory.panelTimer && shown && isBeingFilled) return;

	memory.isWaking = true;
	// Claude Code refuses a change of state while the pane is being drawn, so this comes just after it.
	$.clock.after(1, async () => {
		try {
			await applyColours($);
			await updateView($, (view) => ({ ...view, shown: true }));
			if (!memory.panelTimer) startTimer($);
			if (blank) memory.isChoosingRegion = false;
			await refresh($);
		} finally {
			memory.isWaking = false;
		}
	});
}

export async function paneClosed($: EngineInterface) {
	memory.panelTimer?.cancel?.();
	memory.panelTimer = undefined;
	memory.isChoosingRegion = false;
	await updateView($, (view) => ({ ...view, shown: false, note: '' }));
	await closeTips($);
}

// ---- what the drawing gets
// Light or dark: the person's own choice, or else what Claude Code uses.
export async function applyColours($: EngineInterface) {
	const look = await savedChoice($, 'look');
	const hasChosen = look === 'light' || look === 'dark';
	const light = hasChosen ? look === 'light' : await isClaudeCodeLight($);
	await updateView($, (view) => ({ ...view, light }));
	// This runs when the panel opens or wakes. After /clear the view is empty, so what it says about actions is filled in again too.
	await copyActionsToView($);
}

async function isClaudeCodeLight($: EngineInterface): Promise<boolean> {
	try {
		const settings = await $.config.list();
		const theme = settings.find((setting) => setting.key === 'theme')?.value;
		return /^light/.test(String(theme ?? ''));
	} catch {
		return false;
	}
}

// The item on screen always gets its details; earlier ones only while there is room, the latest first.
export function detailsThatFit(data: Data, details: Record<string, Detail>, shownId: string): Record<string, Detail> {
	const fitting: Record<string, Detail> = {};
	// Everything the drawing gets has to stay under 100,000 characters.
	let room = 92000 - JSON.stringify(data).length;
	const shown = details[shownId];
	if (shown) {
		fitting[shownId] = squeeze(shown, room);
		room -= JSON.stringify(fitting[shownId]).length;
	}
	for (const id of Object.keys(details).reverse()) {
		const detail = details[id];
		if (!detail) continue;
		const size = JSON.stringify(detail).length;
		if (id === shownId || size >= room) continue;
		fitting[id] = detail;
		room -= size;
	}
	return fitting;
}
