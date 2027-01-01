// The line above the prompt: how many things in Port wait for this person. It is checked every 5 minutes while the panel is
// closed.
import type { EngineInterface } from 'claude-code';
import type { Data } from '../types';
import { findPort } from './connection';
import { memory } from './memory';
import { readOnlyPort } from './port-call';
import { refused } from './port-text';
import { peek } from './read-port';
import { readBell, readView, updateBell } from './state';
import { needsMe } from './work';

// ---- the numbers in the line
export async function updateReminder($: EngineInterface, data: Data) {
	const { toDecide, toFix } = needsMe(data.items);
	await updateBell($, (bell) => ({
		...bell,
		ask: toDecide.length,
		fix: toFix.length,
		top: (toDecide[0] ?? toFix[0])?.title ?? '',
		key: data.key,
	}));
}

export async function clearReminder($: EngineInterface) {
	await updateBell($, (bell) => ({ ...bell, ask: 0, fix: 0, top: '', key: '' }));
}

// ---- checking
export function startReminders($: EngineInterface) {
	memory.nothingToCheck = false;
	memory.reminderTimer?.cancel?.();
	memory.reminderTimer = $.clock.every(300000, () => checkForWork($));
	$.clock.after(1500, () => checkForWork($));
}

export async function checkForWork($: EngineInterface) {
	if (!memory.remindersOn || memory.nothingToCheck) return;
	if ((await readView($)).shown) return;
	if (!(await sessionSurfaces($)).length) return;

	// Signing out, another Port or a load of the panel overtakes a check.
	const loadNumber = memory.loadNumber;
	const isLatest = () => loadNumber === memory.loadNumber;
	try {
		const found = await findPort($);
		if (!isLatest()) return;
		if ('kind' in found) {
			// When Port does not answer, the numbers stay and the next check tries again.
			if (found.kind !== 'down') await pauseChecks($);
			return;
		}

		memory.readingFrom = found.server;
		const clearSomeoneElses = async (key: string) => {
			if (isLatest() && (await readBell($)).key !== key) await clearReminder($);
		};
		const numbers = await peek(readOnlyPort($, found.server), found, memory.rolesByItem, clearSomeoneElses);
		if (!isLatest()) return;
		if (numbers) await updateBell($, (bell) => ({ ...bell, ...numbers }));
		else await pauseChecks($);
	} catch (error) {
		// After any other error the next check tries again.
		if (isLatest() && refused(error)) await clearReminder($);
	} finally {
		if (isLatest()) memory.readingFrom = '';
	}
}

// Until the panel loads, the connections change, or the person asks for reminders again.
async function pauseChecks($: EngineInterface) {
	memory.nothingToCheck = true;
	await clearReminder($);
}

// Where the session draws, such as the terminal or the app. Nowhere in a run without a screen; an app attaches a moment
// after the start.
export async function sessionSurfaces($: EngineInterface): Promise<readonly string[]> {
	try {
		return await $.session.surfaces();
	} catch {
		return ['terminal'];
	}
}
