// The colours of the panel, and how each state of a work item looks. The colours are Port's product colours.
export const DARK = {
	background: '#1E1C24',
	// A list beside the item, a little lighter than the background.
	raised: '#29272F',
	// Under what is selected, and behind a normal button.
	hover: '#322F39',
	border: '#4A4851',
	text: '#DFDFDF',
	softText: '#C6C6C7',
	muted: '#A1A0A4',
	// The strongest contrast there is: the main button and the open tab.
	primary: '#FFFFFF',
	onPrimary: '#1E1C24',
	info: '#60B1F0',
	success: '#73CA58',
	warning: '#EEC457',
	danger: '#ED785E',
	violet: '#8A90F8',
	// Text on a tile that is filled with the colour of a state.
	onStatus: '#1E1C24',
};
export type Palette = typeof DARK;
export const LIGHT: Palette = {
	background: '#FFFFFF',
	raised: '#EFEFF2',
	hover: '#E4E4EA',
	border: '#C4C4CE',
	text: '#1E1C24',
	softText: '#3A3843',
	muted: '#55535F',
	primary: '#1E1C24',
	onPrimary: '#FFFFFF',
	info: '#1A629F',
	success: '#276B16',
	warning: '#7A5600',
	danger: '#A63A23',
	violet: '#4F55C9',
	onStatus: '#FFFFFF',
};

// Port's awaiting_input covers two cases. With people named it needs an answer: ask. With nobody named it waits on a review
// or a merge: waiting.
export const STATE: Record<string, { mark: string; label: string; colour: keyof Palette }> = {
	ask: { mark: '◆', label: 'Needs an answer', colour: 'warning' },
	failed: { mark: '✕', label: 'Failed', colour: 'danger' },
	running: { mark: '●', label: 'Running', colour: 'info' },
	waiting: { mark: '◇', label: 'Waiting', colour: 'violet' },
	queued: { mark: '○', label: 'Queued', colour: 'muted' },
};
// The order in which states are listed everywhere: what needs a person comes first.
export const STATE_ORDER = ['ask', 'failed', 'running', 'waiting', 'queued'];
