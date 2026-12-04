# Peer message tests

`test/vscode/peers.js` runs messages between Claude Code, Codex and OpenCode conversations in one VS Code window.
It installs Agent Plus from its `.vsix`. Each agent's extension provides a module that installs the extension and starts
its fake backend. Agent Plus provides the runner and one stand-in module per agent in `test/vscode/peers/`.
Run it by hand before a release. It is separate from daily runs and CI.

## Running it

From the repository root, build the `.vsix` and run the tests:

```bash
bash build/pack.sh
node test/vscode/peers.js build/xnervwang.agent-plus-<version>.vsix --local --look --out <folder>
```

As with `test/vscode/run.js`, Node must be able to find `@vscode/test-electron` and `playwright-core` on `NODE_PATH`.
On Linux, run with a display. `--look` draws the window at twice its size, so the screen is twice as wide and twice as
high as without it:

```bash
xvfb-run -a -s '-screen 0 3200x2000x24' node test/vscode/peers.js build/xnervwang.agent-plus-<version>.vsix --local --look --out <folder>
```

The runner stops if the window is smaller than 1280 x 800 CSS pixels. In a smaller window an agent's page in the
editor can be as narrow as the one in its side bar, and a module may not tell the two apart. For the same reason the
runner closes the primary side bar once the window is up: Claude Code locks the editor group its tabs are in, so
another agent's page often opens in a second group beside it.

| Item | Rule |
|---|---|
| `--claude-code <module>` | Path to the Claude Code module. You can also set `AGENT_PLUS_PEER_CLAUDE_CODE`. |
| `--codex <module>` | Path to the Codex module. You can also set `AGENT_PLUS_PEER_CODEX`. |
| `--opencode-plus <module>` | Path to the OpenCode module. You can also set `AGENT_PLUS_PEER_OPENCODE_PLUS`. |
| `--cells <regex>` | Run only cells whose names match the regex. You can also set `AGENT_PLUS_PEER_CELLS`. |
| `--vscode <executable>` | Use a VS Code executable already on disk. By default the runner downloads the newest stable release. |
| `--local` | Required outside CI. |

If you omit a module, its stand-in plays that agent. A run can mix real modules and stand-ins. Pair cell names have the
form `<sender>-to-<receiver>`, using the agent IDs `claude-code`, `codex` and `opencode-plus`. For example,
`codex-to-claude-code` selects the cell where Codex sends to Claude Code. The other cells are `bypass`, `limit` and
`supervisor`.

The runner sets `agentPlus.webviewRequestLimit` to `leave` so it does not change the VS Code installation's files.
As in `test/vscode/run.js`, `HOME` and VS Code's folders point into a new folder under `RUNNER_TEMP` or the system's
temporary folder. The runner removes that folder at the end unless `--out` points inside it, `CI` is set, or
`AGENT_PLUS_UI_KEEP` is set.

The `--out` folder contains:

- `peers.md`: one row per sender and one column per receiver, followed by the three other cells and any failures.
- `peers.json`: the same results as data.
- `shots/`: a picture of the whole window for each cell.
- `logs/`: VS Code's logs.
- `vscode-peers.log`: VS Code's own output.
- `peers/<agent id>/`: a folder where the module can write its own logs.

With `--look`, each cell also gets a close view of the editor and an entry in `look.json`. The runner copies `LOOK.md`
into the output folder. Review the pictures as described in `shared/test/vscode/LOOK.md`.

The runner exits with `1` if any check fails.

## What it checks

On first install, Agent Plus asks once which token mode to use, regardless of the setting. The runner waits for that
notification and closes it before the cells run. Each agent opens two conversations titled `"<agent> A"` and
`"<agent> B"`, for example `"Codex A"`. Before the cells run, the runner sets three title colours in the session list's
record in the shared folder: `purple` for `Claude Code A`, `orange` for `OpenCode A` and `cyan` for `Claude Code B`.
The other conversations have no title colour.

In the nine pair cells, each agent's `A` conversation sends to each agent's `B` conversation, including its own.

| Item | Rule |
|---|---|
| Channel | Between two Claude Code conversations, `send()` must use the native channel `claude-code-send-message`. All other pairs use Agent Plus's channel and return `via` set to `generic`. |
| Outcome | The receiver must take the message as input. The outcome is `submitted`. |
| Received message | `lastReceived()` must return the message text, `kind` set to `peer`, and a `label` containing the sender's title. |
| Bar colour | The runner uses `test/vscode/peers/colours.js` to compute the expected colour in the window's theme. `barColor` must match the colour the session list uses to paint the sender's title, or `--vscode-descriptionForeground` if the sender has no title colour. |
| Turn | Agent Plus's attention file under `~/.agent-work-plan/attention/` must report `lastTurnByUser` as `false` for the turn the message started, unless the reply is already seen (`unseen` not set): a source may leave the field out then, since Agent Plus announces only unseen replies. `lastUserAt` must predate the send and be no later than its value before the send. |

On the native channel, a stand-in gets only the instruction for sending there. Its `send()` returns
`{ outcome: 'native', via, instruction }`, and the runner checks that `instruction` contains the receiver's title.
A real module must send on the native channel. An outcome of `native` fails its cell.

| Item | Rule |
|---|---|
| `bypass` | `setInbound()` sets `Claude Code A` to `{ mode: 'bypass' }`, then `OpenCode B` sends to it. The outcome must be `drafted`. In `draft()`, the first line must be `Message from "<sender title>" (<sender key>), not from the user:`, followed by the message text. `lastReceived()` and `lastUserAt` must keep their values from before the send. `setInbound()` then restores `{ mode: 'default' }`. |
| `limit` | The runner sets `agentPlus.messages.maxInARow` to `1` and waits for the window to write `1` to `~/.agent-work-plan/messages/pairs.json`. `OpenCode A` then sends twice to `Codex A`. The first message must be `submitted` and shown. The second must be `refused`; if `send()` gives a reason, it must name `maxInARow`. The receiver must still show the first message. The runner restores the setting afterwards. |
| `supervisor` | The module that provides `supervise()` makes its `B` conversation the supervisor of `OpenCode A` (Claude Code Plus cannot yet supervise a Codex conversation). Agent Plus's `stewardsOf()` must name that conversation. Its message to `OpenCode A` must be `submitted` and shown with `kind` set to `supervisor` and the purple bar of a supervisor's own message (`#c084fc` in a dark theme, `#7c3aed` in a light one), not the supervisor's title colour. The turn must meet the same attention file checks as the pairs. If no module provides `supervise()`, the runner reports the cell as not run. |

## What a module gives

A module file exports an object with these members:

| Member | What it does |
|---|---|
| `extensions(opts)` | Returns a list of strings, or a `Promise` for the list. A `.vsix` path or Marketplace ID names an extension to install before the window opens, with network access. A folder names a development extension to load. |
| `start(opts)` | Starts the agent's fake backend and returns a `Promise` for a handle. The runner passes the handle only to this module. |
| `settings(handle)` | Returns an object of user settings to write before the window opens. Use it for values known only after the backend starts, such as a port. Two modules giving the same key is an error. |
| `stop(handle)` | Returns a `Promise`. The runner calls it at the end, including after a failure. |
| `open(page, handle, title)` | Opens a new conversation of this agent in the window with the given title. Returns a `Promise` for its key, `<sourceId>:<sessionId>`. `sourceId` must be the agent's ID: `claude-code`, `codex` or `opencode-plus`. `page` is Playwright's page for the VS Code workbench. |
| `send(page, handle, fromKey, toKey, text)` | The fake model in `fromKey` runs the list command or tool, then follows the row for `toKey`. It uses the shared command or tool on Agent Plus's channel, or `SendMessage` to the address in the row between two Claude Code conversations. Returns a `Promise` for `{ outcome, via, reason }`. `via` is `generic` or the native channel's ID. `outcome` is the send's answer, such as `submitted`, `drafted`, `refused` or `notReceived`. `reason` is optional. |
| `lastReceived(page, handle, key)` | Returns a `Promise` for `{ text, kind, label, barColor }` for the newest message from another conversation shown on the conversation's page, or `null` if there is none. `text` excludes the first line. `kind` is `peer` or `supervisor`. `label` is the label as drawn, and `barColor` is the bar's computed colour (`rgb(...)`). |
| `draft(page, handle, key)` | Returns a `Promise` for the text in the conversation's input box. |
| `setInbound(handle, key, { mode, crossSessionInbound })` | Sets how the conversation takes messages and returns a `Promise`. `mode` is `bypass` (the agent bypasses permission prompts) or `default`. Claude Code's `crossSessionInbound` setting takes `accept`, `hold` or `refuse`. |
| `supervise(page, handle, supervisorKey, key)` | Optional. Makes `supervisorKey`, a conversation of this agent, the lead supervisor of `key`. Returns a `Promise`. Only Claude Code keeps supervisors. |
| `ready(page, handle)` | Optional. Called once for each module after the window opens and before any conversation does. Use it to close what the extension shows on a first start, such as a dialog that would cover the window for the other modules. Returns a `Promise`. |
| `standIn` | Optional. Set to `true` only for stand-ins. |

`opts` is `{ home, folder, out }`: `home` is the `HOME` shared by VS Code and the three agents, `folder` is the
workspace folder the window opens, and `out` is the module's own results folder. The time limit per call is 10
minutes for `extensions()`, 2 minutes for `start()` and `send()`, 150 seconds for `open()`, 40 seconds for
`lastReceived()` and `draft()`, and 30 seconds for `settings()`, `stop()`, `setInbound()` and `supervise()`.

## The real modules

Each agent's extension keeps its module at `test/vscode/peer-harness.js` in its own repository:

- Claude Code: `xnervwang/vscode-claude-code-plus`
- Codex: `xnervwang/vscode-codex-plus`
- OpenCode: `xnervwang/vscode-opencode-agent-plus`

Pass the module file with the agent's flag, for example `--codex ../vscode-codex-plus/test/vscode/peer-harness.js`.

## The stand-ins

In `test/vscode/peers/`, `stand-in-module.js` makes the three stand-in modules:

- `claude-code.js`
- `codex.js`
- `opencode-plus.js`

Each module loads `test/vscode/peers/stand-in/<agent id>/` as a development extension. The three extensions share
`test/vscode/peers/stand-in/source.js`. Each registers a conversation source for its agent with the `messages` feature
and `generic` set to `true`. Claude Code's stand-in also registers the native channel `claude-code-send-message` and
keeps supervisors through the `stewards` and `stewardList` features.

Each conversation has a webview tab with the user's and agent's lines and an input box. A message from another
conversation appears in a shaded box with a label and a bar in the sender's title colour.

In place of a fake backend, the module drives its extension through a control folder
(`test/vscode/peers/control.js`). A user setting from `settings()` names that folder. The stand-in's model writes list
and send requests to `~/.agent-work-plan/messages/` and waits for the answer the same way
`shared/plugin/hooks/messaging.py` does. Its `madeRequest()` confirms only a request the conversation made with that
text.

A message from another conversation starts a turn with `lastTurnByUser` set to `false` and leaves `lastUserAt`
unchanged. If the conversation is in `bypass` mode or `crossSessionInbound` is `hold`, the message goes into the input
box only (`drafted`). With `crossSessionInbound` set to `refuse`, the conversation turns it down (`notReceived`).