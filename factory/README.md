# Port factory panel for Claude Code

See your Port factory lines, and what waits on you, without leaving Claude Code. Type `/factory` and a panel opens beside your chat.

This is a **beta**, and it is **read-only until you turn actions on**. The panel shows your factory and links to Port. You approve and answer in Port.

## What it shows

- **For you**: decisions, questions and failed items that wait on you or your team.
- **All work**: every open work item, and where it is.
- **Lines**: each factory line, its stages, and where work is stuck.

When something needs you, one line above the prompt says so.

## Before you start

- **Claude Code 2.1.340 or later.** Run `claude --version` to check, and `claude update` to update. On an older version the rest of `port-skills` still works, without the panel.
- **A Port organization with factory lines.** They are in closed beta. Ask [Port support](https://support.port.io) for access.

## Install

The panel is part of the `port-skills` plugin for Claude Code. Run these in your shell. They cover both the terminal and the Claude desktop app on the same computer.

If you already have the plugin:

```bash
claude plugin marketplace update port-skills
claude plugin update port-skills@port-skills
```

If you do not:

```bash
claude plugin marketplace add port-labs/port-skills
claude plugin install port-skills@port-skills
```

Then start a new session, or type `/reload-plugins` in one that is open.

The panel is a "mod": a part of a plugin that adds to Claude Code's own screen. Like any plugin, it runs on your computer with your permissions. It is not part of the Cursor, GitHub Copilot or Devin plugins.

## Sign in to Port

Type `/factory` and pick the Port you use. Not sure? Look at the address when you open Port in your browser:

| Address | Region | Connection to choose |
|---|---|---|
| `app.port.io` | EU | `port-eu` |
| `app.us.port.io` | US | `port-us` |

You only need to sign in to one.

- **In the terminal:** type `/mcp`, select the connection for your region, choose **Authenticate**, and finish in your browser.
- **In the desktop app:** click **Customize** or **Plugins** in the sidebar and open **Connectors**. If there is no **Connectors** tab, look under **Your plugins**. Select the connection for your region and sign in.

The panel continues by itself once you are connected. If it does not, choose **I have signed in**.

## Use it

| Type | To |
|---|---|
| `/factory` | Open the panel |
| `/factory full` | Open it in the full window |
| `/factory light` or `/factory dark` | Change the colours in the terminal. Your choice is remembered. The desktop app uses its own colours |
| `/factory eu` or `/factory us` | Switch region |
| `/factory quiet` or `/factory remind` | Turn the reminders off or on |
| `/factory actions on` or `/factory actions off` | Allow the panel to change things in Port, or only read again. See [Actions](#actions) |
| `/factory help` | See the first-time tips again |

You can click everything you see. In the terminal, you can also use keys:

| Key | What it does |
|---|---|
| `1` `2` `3` | Go to For you, All work or Lines |
| Arrows | Move through the list. On Lines, left and right move between stages |
| `enter` | Read the item, or open the stage |
| Left arrow | Go back from an item |
| `o` | Open it in Port |
| `v` `u` `l` | Open its pull request, its source or its other link, if it has one |
| `y` | Copy the link |
| `c` | Ask Claude about it. This writes a question in your prompt, and you decide whether to send it |
| `/` | Search all open work |
| `d` | On All work, show only what has waited over 2 days |
| `s` | On Lines, change the order |
| `r` | With actions on: retry a failed item |
| `p` | With actions on, on Lines: pause or resume the line |
| `g` | Refresh |
| `f` | Full window |
| `?` | Help |

## Actions

Actions are off until you type `/factory actions on`. Your choice is remembered on this computer. You can then:

- **Retry** a failed item, with a note for the next try if you want.
- **Pause** or **resume** a factory line.

How it works:

- The panel shows what will happen and asks you to confirm. Only then is it sent.
- It checks Port again just before it sends. If the item, its text, its form or the person signed in is not the same any more, nothing is sent. A gap of about a second remains between that check and the action.
- Each action is sent once and never repeated by itself. If Port does not confirm it, the panel says so. Check it in Port before you try again.
- Port decides what you are allowed to do, as always.

While actions are on, Claude Code also asks you first when Claude wants to decide, cancel or delete a work item, or answer a waiting form in Port, even if you allowed that tool before. It does not cover Claude's other Port tools, such as retrying an item or changing a line, or anything that reaches Port in another way. Your Port permissions are what protects your factory.

You approve, reject and answer in Port: the panel links you there.

## Reminders

One line above the prompt tells you when a decision or a failed item in Port waits for you. To turn it off, type `/factory quiet`. To turn it on again, type `/factory remind`. The panel works either way.

## Privacy

**What the panel does**
- To show your factory, it uses four read tools (`describe_user_details`, `list_entities`, `get_work_item` and `simulate_blueprint_permissions`). With actions off, it refuses any other.
- With actions on, it can also use `retry_work_item`, and `upsert_factory_line` to change only the status of a line and the reason. It uses them only after you confirm.
- It sends data only to Port, and you see only what your Port permissions allow.
- It saves only your choices on your computer: region, colours, reminders, actions on or off, and whether you have seen the tips.
- When you are signed in to Port, it looks for items that wait for you when a session starts and every 5 minutes, and every minute while the panel is open. The checks in the background stop if you cannot see factory work items, and when you type `/factory quiet`.

**What to know**
- **With actions off the panel only reads. The Port connection can do more.** The plugin includes Port's normal connection, so Claude itself can change things in Port if you ask it to, with Claude Code's usual permission prompts.
- **Ask Claude shares the item with Claude.** The question contains only the item's ID. When you send it, Claude reads the item from Port, so its content goes to the model.
- Claude Code may save a very large answer from Port to a file on your computer.
- Other plugins you have installed can read and change this plugin's session data, including what it loaded from Port. Install only plugins you trust.

See also [Port's privacy policy](https://www.port.io/legal/privacy-policy).

## Limits

- In the terminal, a paste goes to the chat, not to the panel: type a reason or a note. In the desktop app you can paste.
- You cannot approve, reject, answer, cancel or create anything from the panel. Use the link to Port.
- Only Port's own EU and US addresses work, not a proxy or another address.
- In the desktop app, only web links in a text from Port can be clicked, and pictures are shown as links. Code copied from the panel can contain an invisible character: copy it from Port instead.
- In very large organizations, not everything is loaded. The panel then says how many are shown, and lists yours first.
- In the desktop app, it works in local sessions in the **Code** tab, not in SSH or WSL sessions. It does not work on mobile.

## If something goes wrong

| What you see | What to do |
|---|---|
| `/factory` runs something else | You have your own command or skill with that name. It stays yours, and the panel is `/port-factory` |
| `/factory` does nothing or does not exist | Check that you have Claude Code 2.1.340 or later (`claude --version`, then `claude update`, or update the desktop app). Then update the plugin with the two commands under [Install](#install). Type `/reload-plugins`, or start a new session. If it is still missing, your company may block mods. The plugin can look installed and still not run. Ask whoever manages Claude Code at your company |
| "Which Port do you use?" or a request to sign in | Follow [Sign in to Port](#sign-in-to-port) |
| Two similar entries in `/mcp`, or "1 MCP server needs authentication" when Claude Code starts | That is normal: `port-eu` is for `app.port.io` and `port-us` is for `app.us.port.io`. Sign in to yours. To stop the message, choose the other one in `/mcp` and disable it |
| Only one of them, or one with another name | You already had a connection to the same Port address. Claude Code uses that one. Nothing to fix |
| "You can’t see factory lines" | Either they are not turned on (they are in closed beta: ask [Port support](https://support.port.io)), or your role cannot see them (ask a Port admin) |
| Some data is hidden | Your Port role cannot read it. Ask a Port admin, who can follow [this guide](https://docs.port.io/factory-lines/build-factory-lines/permissions/) |
| The wrong organization | In `/mcp`, select the connection and choose **Clear authentication**. Open the right organization in your browser, then sign in again |

Still stuck? Write to [support@port.io](mailto:support@port.io).

## Read the code

The code is in `hooks/`. `register.tsx` shows everything the panel listens to. Then follow one of these, in this order:

- **Open:** `register.tsx` (the command), `pane.ts`, `refresh.ts`, `connection.ts` (which Port), `read-port.ts` (the lists) and `read-item.ts` (one item). `app.tsx` draws it in the desktop app, `screen.tsx` in the terminal.
- **A key or a click:** in the terminal `screen.tsx`, `step.ts`, `presses.ts`. Beside the chat, `register.tsx` hears the keys and passes them to `screen.tsx`. In the desktop app `app.tsx`, `presses.ts`, `step.ts`.
- **A yes:** `step-question.ts`, `presses.ts`, `dispatch.ts` (the checks) and `send.ts` (the only file that changes something in Port).

`types/index.d.ts` explains the words the code uses. `checks/run.sh` runs every check.

## Remove it

The panel comes with `port-skills`, so it cannot be removed on its own. `/factory quiet` stops it from showing anything until you open it. To remove the whole plugin, run `claude plugin uninstall port-skills@port-skills`.
