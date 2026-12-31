// The panel's state. Claude Code keeps it, and draws again when it changes. It outlives a reload of this code, and /clear
// empties it.
// Claude Code accepts read() and update() only in the file that calls atom(), so other files use the functions below.
import { atom, read, update } from 'claude-code';
import type { EngineInterface } from 'claude-code';
import type { Bell, Data, Detail, Gate, Nav, Press, View } from '../types';
import { START } from './step';

type Details = Record<string, Detail>;

export const LOADING: Gate = { kind: 'loading' };
export const EMPTY_VIEW: View = { light: false, full: false, shown: false, tips: false, note: '', acts: false, jobs: [] };

const gate = atom({ plugin: 'port-skills', key: 'gate' } as const, LOADING);
const data = atom({ plugin: 'port-skills', key: 'data' } as const, null);
const details = atom({ plugin: 'port-skills', key: 'details' } as const, {});
const view = atom({ plugin: 'port-skills', key: 'view' } as const, EMPTY_VIEW);
const nav = atom({ plugin: 'port-skills', key: 'nav' } as const, START);
const press = atom({ plugin: 'port-skills', key: 'press' } as const, { n: 0, keys: [] });
const bell = atom({ plugin: 'port-skills', key: 'bell' } as const, { ask: 0, fix: 0, top: '', key: '' });

// What stands between the person and their factory, such as signing in.
export function readGate($: EngineInterface): Promise<Gate> {
	return read($, gate);
}
export function updateGate($: EngineInterface, change: (now: Gate) => Gate) {
	return update($, gate, change);
}

// What was read from Port. null until the first answer.
export function readData($: EngineInterface): Promise<Data | null> {
	return read($, data);
}
export function updateData($: EngineInterface, change: (now: Data | null) => Data | null) {
	return update($, data, change);
}

// The items that were opened, by id.
export function readDetails($: EngineInterface): Promise<Details> {
	return read($, details);
}
export function updateDetails($: EngineInterface, change: (now: Details) => Details) {
	return update($, details, change);
}

// How the panel is shown, and what it says about actions.
export function readView($: EngineInterface): Promise<View> {
	return read($, view);
}
export function updateView($: EngineInterface, change: (now: View) => View) {
	return update($, view, change);
}

// Where the person is in the panel.
export function readNav($: EngineInterface): Promise<Nav> {
	return read($, nav);
}
export function updateNav($: EngineInterface, change: (now: Nav) => Nav) {
	return update($, nav, change);
}

// The last keys, for the drawing beside the chat.
export function readPress($: EngineInterface): Promise<Press> {
	return read($, press);
}
export function updatePress($: EngineInterface, change: (now: Press) => Press) {
	return update($, press, change);
}

// The numbers in the line above the prompt.
export function readBell($: EngineInterface): Promise<Bell> {
	return read($, bell);
}
export function updateBell($: EngineInterface, change: (now: Bell) => Bell) {
	return update($, bell, change);
}
