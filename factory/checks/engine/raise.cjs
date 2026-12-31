// Adds commands to the copy of the plugin that the checks run on, for what the test kit cannot raise: a change in the connections,
// as /mcp makes, the plugin's values emptied, as /clear does, and the panel closed by the person.
const fs = require('fs'),
	file = process.argv[2],
	at = "\ton('session.start', async";
const s = fs.readFileSync(file, 'utf8');
if (s.split(at).length !== 2) throw new Error('register.tsx has changed: update factory/checks/engine/raise.cjs');
fs.writeFileSync(
	file,
	s.replace(
		at,
		`  on('command.run', { command: 'test-servers' }, async ($: any, e: any) => { await changed($, JSON.parse(e.args)); return {} })
  on('command.run', { command: 'test-clear' }, async ($: any) => { await update($, data, () => null); await update($, details, () => ({})); await update($, gate, () => OPENING); await update($, nav, () => START); await update($, view, () => ({ light: false, full: false, shown: false, tips: false, note: '', acts: false, jobs: [] })); return {} })
  on('command.run', { command: 'test-reload' }, async () => { ledger = []; acting = false; armed = { mark: '', at: 0 }; sending = false; return {} })
  on('command.run', { command: 'test-close' }, async ($: any) => { await closed($); return {} })
${at}`,
	),
);
