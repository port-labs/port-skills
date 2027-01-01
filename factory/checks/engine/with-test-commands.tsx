// The panel, plus four commands for what the test kit cannot raise by itself: a change of sign-in, /clear, a reload, and
// the person closing the panel. run.sh puts this file in hooks/ of a copy of the plugin, so its imports are relative to hooks/.
import type { Register } from 'claude-code';
import { forgetActions } from './memory';
import { paneClosed } from './pane';
import { serversChanged } from './refresh';
import { register as registerPanel } from './register';
import { EMPTY_VIEW, LOADING, updateData, updateDetails, updateGate, updateNav, updateView } from './state';
import { START } from './step';

export const register: Register = (on, options) => {
	registerPanel(on, options);

	// What /mcp does when a connection changes. The arguments are the list of servers, as JSON.
	on('command.run', { command: 'test-servers' }, async ($, event) => {
		await serversChanged($, JSON.parse(event.args));
		return {};
	});

	// What /clear does: Claude Code empties the panel's state, while the code keeps running with its memory.
	// Two parts of the state are left out, although the real /clear empties them too: press, the last keys, and bell, the
	// numbers in the line above the prompt.
	on('command.run', { command: 'test-clear' }, async ($) => {
		await updateData($, () => null);
		await updateDetails($, () => ({}));
		await updateGate($, () => LOADING);
		await updateNav($, () => START);
		await updateView($, () => EMPTY_VIEW);
		return {};
	});

	// What a reload does to the actions: the code starts again, while Claude Code keeps the panel's state.
	on('command.run', { command: 'test-reload' }, async () => {
		forgetActions();
		return {};
	});

	on('command.run', { command: 'test-close' }, async ($) => {
		await paneClosed($);
		return {};
	});
};
