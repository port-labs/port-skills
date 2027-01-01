// What this code remembers between two events. A reload empties it, and /clear does not: state.ts is the other way round.
// Any await can let another event change it. So read memory.x at the moment you need it, and copy it before an await only to
// see whether it changed.
// One exception, for safety: a press copies `confirmation` first and uses that copy after its awaits, so a yes counts only
// for the question it answered. A fresh read could be the next question.
import type { Timer } from 'claude-code';
import type { Job } from '../types';
import type { RoleCache } from './read-port';

export const memory = {
	// ---- loading
	// One load at a time counts: an overtaken one never writes. The number also moves on when the person signs out or picks
	// another Port.
	loadNumber: 0,
	// When the load that is on its way began. 0 when there is none.
	loadStartedAt: 0,
	// The server a load or a check is reading from. Empty when there is none.
	readingFrom: '',
	// The person is choosing another Port, so nothing loads by itself.
	isChoosingRegion: false,
	// Who can answer each waiting item, so Port is asked once.
	rolesByItem: new Map() as RoleCache,
	// The items whose details are on their way, so each one is read once.
	itemsBeingRead: new Set<string>(),

	// ---- the command and the reminders
	// Someone's own /factory stays theirs: then the panel is /port-factory.
	commandName: 'factory',
	// The person's own choice, with /factory quiet.
	remindersOn: true,
	// Counts how often that changed since this code started.
	remindersChosen: 0,
	// Nothing to look for in this Port, or the person is signed out or has not chosen a region, so checks pause.
	nothingToCheck: false,

	// ---- changing something in Port
	// The person's own choice, with /factory actions on.
	actionsOn: false,
	// Counts how often that changed since this code started.
	actionsChosen: 0,
	// Counts the changes of person or connection.
	personNumber: 0,
	// Everything sent since this code started, with whose it is, so /clear cannot lose it and another person never sees it.
	sentActions: [] as Job[],
	// The question that waits for a yes, and since when: see Confirmation in dispatch.ts. Always replaced, never changed: a
	// press keeps the one it answers.
	confirmation: { mark: '', at: 0 },
	// One action at a time.
	isSending: false,

	// ---- the panel
	// Loads again while the panel is open. undefined when it is closed.
	panelTimer: undefined as Timer | undefined,
	// Checks for the line above the prompt.
	reminderTimer: undefined as Timer | undefined,
	// How often panelTimer went off since the panel opened.
	timerTicks: 0,
	// The panel is being started again after /clear, /resume, /branch or a reload.
	isWaking: false,

	// ---- short messages
	// Counts the messages, so an old one's timer does not take a newer one away.
	noticeNumber: 0,
	// The message stays until the next press: something to copy, or news about an action.
	noticeStays: false,
};

// What a reload does to the actions: they are off, and nothing is sent, asked or on its way. Only the tests call it, because
// they cannot reload the code.
export function forgetActions(): void {
	memory.sentActions = [];
	memory.actionsOn = false;
	memory.confirmation = { mark: '', at: 0 };
	memory.isSending = false;
}
