export type Region = 'eu' | 'us';
// other: a second Port that is connected too, offered when this one does not answer.
export type Scope = { server: string; region: Region; other?: Region };
// What stands between a person and their factory. The panel shows one of these until there is something to show.
export type Gate = {
	kind: 'loading' | 'region' | 'signin' | 'choose' | 'off' | 'none' | 'denied' | 'blocked' | 'down';
	region?: Region;
	server?: string;
	org?: string;
	me?: string;
	message?: string;
	slow?: boolean;
	other?: Region;
};
export type Item = {
	id: string;
	ver: string;
	title: string;
	line: string;
	stage: string;
	stageTitle: string;
	state: string;
	users: string[];
	teams: string[];
	roles: string[];
	owner: string;
	by: string;
	since: string;
	updated: string;
	progress: string;
	reason: string;
	cost: number;
	exec: string;
	forMe: boolean;
	forTeam: boolean;
	active: boolean;
};
// else: where the stage's own entry check can send an item instead. ruled: its approvals that open only when a rule applies.
export type Stage = { id: string; title: string; else?: string; ruled?: string[] };
// away: its open items that did not fit in the panel, by state.
export type Line = {
	id: string;
	title: string;
	status: string;
	why: string;
	stages: Stage[];
	max: number;
	held: number;
	queued: number;
	stuck: number;
	cap: number;
	done: number;
	doneCost: number;
	away: Record<string, number>;
};
// short: how many characters of the text did not fit. whole: all of it is here, and it is not empty.
// cp: the checkpoint that waits. form: its questions, when each one can be answered here. seen: a mark of the exact text and
// form this person was shown.
export type Question = { n: number; ask: string; options: string[] };
export type Ask = {
	cp: string;
	form: Question[] | null;
	seen: string;
	title: string;
	review: string;
	short: number;
	whole: boolean;
	kind: string;
	questions: string;
	responders: string[];
	yes: string;
	no: string;
};
// why: a person's own words when they rejected it. note: the start of the reason of a try that did not pass.
export type Run = {
	stage: string;
	n: number;
	outcome: string;
	why: string;
	note: string;
	secs: number;
	cost: number;
	who: string;
	by: string;
};
// work: tries, cost and seconds per stage, over all runs. texts: what the item hands over, under its own names.
// run: the try that waits, runs or ended last.
export type Detail = {
	run: string;
	id: string;
	at: string;
	ver: string;
	error: string;
	exec: string;
	work: Record<string, [number, number, number]>;
	made: string;
	owner: string;
	team: string[];
	helped: number;
	source: string;
	ask: Ask | null;
	pr: string;
	link: { name: string; url: string } | null;
	texts: { name: string; text: string }[];
	request: string;
	failed: string;
	runs: Run[];
	ran: number;
	agentSecs: number;
	passed: string[];
	tryMax: number;
	spent: boolean;
	canAnswer: boolean | null;
	canUpdate: boolean | null;
};
export type Part = 'items' | 'lines' | 'stages' | 'runs';
// roles: null when Port did not say.
// hidden: open items that did not fit in the panel. away: the same ones, by state.
// more.roles: some waiting items were not checked for this person's role. more.lost: some of those are not even here.
// key: whose data this is, as server|org|user. missing: what Port did not let this person read. more: lists that were longer
// than what was loaded.
export type Data = {
	key: string;
	region: Region;
	me: string;
	roles: string[] | null;
	teams: string[];
	org: string;
	orgId: string;
	at: number;
	items: Item[];
	hidden: number;
	away: Record<string, number>;
	lines: Line[];
	missing: Part[];
	more: { items: boolean; lines: boolean; stages: boolean; done: boolean; roles: boolean; lost: boolean };
	error: string;
};
// ---- changing something in Port
export type Verb = 'approve' | 'reject' | 'answer' | 'continue' | 'retry' | 'pause' | 'resume';
// What a person is about to do, tied to exactly what they saw: key says who they are, ver the state of the item or line, run
// and cp what waits, seen its text.
export type Hold = { verb: Verb; id: string; key: string; ver: string; run: string; cp: string; seen: string };
export type Order = Hold & { words: string; fields: Record<string, string> };
// refused: nothing changed. unsure: it was sent, and Port did not show what came of it.
export type Job = {
	key: string;
	verb: Verb;
	id: string;
	run: string;
	cp: string;
	state: 'sending' | 'done' | 'refused' | 'unsure';
	say: string;
	at: number;
};
export type Pick = { text: string; own: boolean };
// note: a reason or an answer is being written. who: whose screen it is, in the drawing's own copy. form: a question is
// being answered. sure: one yes away from sending. gone: Port changed it meanwhile.
export type Mode = '' | 'search' | 'help' | 'note' | 'form' | 'sure' | 'gone';
export type Nav = {
	tab: number;
	sel: string;
	was: string[];
	line: string;
	stage: string;
	only: { line: string; stage: string } | null;
	old: boolean;
	read: boolean;
	scroll: number;
	mode: Mode;
	q: string;
	seen: number;
	sort: number;
	hold: Hold | null;
	note: string;
	noteFor: string;
	picks: Pick[];
	cur: number;
	own: boolean;
	who?: string;
};
// The last keys the side panel heard; n counts them all, so none is lost when several arrive at once.
export type Press = { n: number; keys: string[] };
export type Look = 'auto' | 'light' | 'dark';
// acts: the person turned actions on. jobs: the last 30 actions they sent. tips: the first-time tips are on screen. note: a
// short message about the last press, such as "Opened in your browser".
export type View = {
	light: boolean;
	full: boolean;
	shown: boolean;
	tips: boolean;
	note: string;
	bad?: boolean;
	acts: boolean;
	jobs: Job[];
};
// key: whose numbers these are, as in Data.
export type Bell = { ask: number; fix: number; top: string; key: string };
declare module 'claude-code' {
	interface PluginState {
		'port-skills': {
			gate: Gate;
			data: Data | null;
			details: Record<string, Detail>;
			view: View;
			nav: Nav;
			press: Press;
			bell: Bell;
		};
	}
}
