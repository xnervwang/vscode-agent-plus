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

If you omit a module, its stand-in plays that agent. A run can mix real modules and stand-ins. Pair cell names use the
form `<sender>-to-<receiver>` with the agent IDs `claude-code`, `codex` and `opencode-plus`. For example,
`codex-to-claude-code` selects the cell where Codex sends to Claude Code.

`--cells supervises` selects the five cells with a supervisor of another agent: `codex-supervises-claude-code`,
`codex-supervises-opencode-plus`, `opencode-plus-supervises-codex`, `opencode-plus-supervises-claude-code` and
`claude-code-supervises-codex`. The other cells are `bypass`, `limit` and `supervisor`.

The runner sets `agentPlus.webviewRequestLimit` to `leave` so it does not change the VS Code installation's files.
As in `test/vscode/run.js`, `HOME` and VS Code's folders point into a new folder under `RUNNER_TEMP` or the system's
temporary folder. The runner removes that folder at the end unless `--out` points inside it, `CI` is set, or
`AGENT_PLUS_UI_KEEP` is set.

The `--out` folder contains:

- `peers.md`: one row per sender and one column per receiver, followed by results for `bypass`, `limit` and
  `supervisor`, a table of the five cells selected by `--cells supervises`, and any failures.
- `peers.json`: the same results as data.
- `shots/`: a picture of the whole window for each cell.
- `logs/`: VS Code's logs.
- `vscode-peers.log`: VS Code's own output.
- `peers/<agent id>/`: a folder where the module can write its own logs.

With `--look`, each cell also gets a close view of the editor and an entry in `look.json`. The runner copies `LOOK.md`
into the output folder. Review the pictures as described in `shared/test/vscode/LOOK.md`.

The supervisor cells' pictures of a notice expect what each agent draws of it. OpenCode draws the whole notice. Codex
Plus folds it to one dim line built from its text, which can be cut off at its end. Claude Code draws nothing for a
message posted to a conversation's inbox, which is how Claude Code Plus sends a notice, so a Claude Code supervisor's
picture shows only its reply to the notice. The text of each notice is checked through `lastNotice()`. The page is
scrolled to its newest turn, so the supervisor's calls before a notice can be above the view, and the turn at its top
edge can be cut by it; the calls themselves are checked through what the tools return.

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
| `bypass` | `setInbound()` sets `Claude Code A` to `{ mode: 'bypass' }`, then `OpenCode B` sends to it. The outcome must be `drafted`. In `draft()`, the first line must be `Message from "<sender title>" (<sender key>), not from the user:`, followed by the message text. `lastReceived()` and `lastUserAt` must keep their values from before the send. `setInbound()` then restores `{ mode: 'default' }`. The message stays in the input box, so this cell runs after all the others: text that `say()` types there later would be sent with it, and its turn would not count as the user's. |
| `limit` | The runner sets `agentPlus.messages.maxInARow` to `1` and waits for the window to write `1` to `~/.agent-work-plan/messages/pairs.json`. `OpenCode A` then sends twice to `Codex A`. The first message must be `submitted` and shown. The second must be `refused`; if `send()` gives a reason, it must name `maxInARow`. The receiver must still show the first message. The runner restores the setting afterwards. |
| `supervisor` | The module that provides `supervise()` makes its `B` conversation the supervisor of `OpenCode A`. Agent Plus's `stewardsOf()` must name that conversation. Its message to `OpenCode A` must be `submitted` and shown with `kind` set to `supervisor` and the purple bar of a supervisor's own message (`#c084fc` in a dark theme, `#7c3aed` in a light one), not the supervisor's title colour. The turn must meet the same attention file checks as the pairs. If no module provides `supervise()`, the runner reports the cell as not run. |

### Supervisors of other agents

Agent Plus describes the protocol in `docs/protocol.md` under "Supervisors in any agent". Claude Code Plus keeps the
supervisors' table and carries out their requests in its VS Code window. A run that tests Claude Code Plus itself needs
the real Claude Code module.

Before the supervisor's first cell, its module opens the supervisor conversation with `open()`, which types the title in
the Supervisor column below as the user's first message.

| Cell | Supervisor | Looked after |
|---|---|---|
| `codex-supervises-claude-code` | `Codex supervisor` | `Claude Code A` |
| `codex-supervises-opencode-plus` | `Codex supervisor` | `OpenCode B` |
| `opencode-plus-supervises-codex` | `OpenCode supervisor` | `Codex B` |
| `opencode-plus-supervises-claude-code` | `OpenCode supervisor` | `Claude Code A` |
| `claude-code-supervises-codex` | `Claude Code supervisor` | `Codex B` |

A cell runs only if Agent Plus lists both core features, `'supervise'` and `'confirmRequest'`, and each module provides
the members the cell needs (see "What a module gives"):

- the supervisor's module: `manage`, `relay`, `peek` and `lastNotice`;
- the looked-after conversation's module: `say`;
- the Claude Code module: `supervise`, with `supervisesAnyAgent` set.

The plan question and permission prompt steps run only with the real Claude Code module, as the stand-in sends no
such notices; the permission prompt step also needs `waitOnPermission` and `endPermission` from the looked-after
conversation's module. The runner opens Claude Code Plus's Supervisor panel before these two steps, since without it a
Claude Code supervisor is not told of a Claude Code conversation that waits on a permission prompt. On Windows a Claude
Code conversation has no inbox, so a Claude Code supervisor gets no notices there, and its cell skips every notice step.
A step that does not run is named in the cell's note.

Otherwise the runner reports the cell as not run and names each missing member and its module.

Each cell runs these steps in order:

| Step | Rule |
|---|---|
| Tick | The Claude Code module's `supervise()` makes the supervisor the conversation's lead, as the user does in the Supervisor panel. Agent Plus's `stewardsOf()` must list the supervisor with `lead` set to `true`. The supervisor's entry in `allConversations()` must have `supervises: true`. Claude Code Plus tells a lead about a turn the user typed only if an open row in the lead's plan names the looked-after conversation. The runner writes the supervisor's plan at the path `planPathOf()` returns. It includes one open row with the conversation's title and key. If `planPathOf()` returns no path, the runner notes this in the result. With the tick and the row, Claude Code Plus tells the supervisor of a turn the user typed in the conversation in the last 30 minutes, such as one an earlier cell started. A request the supervisor gets while that notice comes in can be taken as part of the notice's turn, so with the real Claude Code module the runner waits up to 20 seconds for such a notice before the next step. |
| Pass on | `relay()` sends a message for the user and must return the `supervise_relay` tool's answer, starting with `Sent: `. `lastReceived()` must return the message with `kind` set to `supervisor`, a `label` containing the supervisor's title, and the supervisor's purple bar. Agent Plus counts the message as the user's own (see `docs/protocol.md`, `lastTurnByUser` under Conversations and User message time under Messages in a row). The turn it starts must advance `lastUserAt` in the attention file. The file must not report `lastTurnByUser` as `false`. |
| Peek | `peek()` must name the conversation by its title in quotes. An answer of `Not done` fails the check. The `latest reply:` line must be followed by a reply; `(none found)` fails the check. The reply is to the message the supervisor passed on, which counts as the user's last message. |
| Notice | `say()` types a line into the conversation. The attention file must report the turn as the user's. Within 90 seconds after `say()` returns, `lastNotice()` must return a new notice that starts with `Supervisor notice from `, contains the conversation's session ID and quotes the line typed. Agent Plus's supervisor skill (`shared/plugin/skills/supervisor/SKILL.md`) describes this notice under "A turn the user typed directly". |
| Plan question | The runner adds a row to the looked-after conversation's plan, at the path `planPathOf()` returns, in `waiting` with `waitingOn` `user`, a question naming the conversation and the supervisor, and `opened`, `since` and `asked` set to the current time, written to a temporary file and renamed into place. Claude Code Plus tells the supervisor of a question on a Claude Code conversation's plan only when that conversation ends a turn or starts to wait for the user, so when the conversation is a Claude Code one, the supervisor then passes it a message with `relay()`, which must answer `Sent: `; a message passed on does not count as typed by the user, so the turn it starts brings no notice of a typed turn. Within 90 seconds, `lastNotice()` must return a notice that starts with `Supervisor notice from `, contains the conversation's session ID and quotes the question. The runner then puts the plan back as it was. |
| Permission prompt | For another agent's conversation, the question of the step before left it waiting for the user, and Claude Code Plus tells the supervisor when a wait starts, so the runner first waits up to 30 seconds for `allConversations()` to report it neither waiting nor `prompt`, and 11 seconds more for Claude Code Plus to look at it. `waitOnPermission()` then leaves the conversation waiting on a permission prompt. Within 150 seconds (90, and the minute Claude Code Plus leaves between two notices to one supervisor), `lastNotice()` must return a notice other than the newest one before the prompt, that contains the conversation's session ID and Claude Code Plus's words for the prompt: `only the user can answer it there` for another agent's conversation, `answer to a permission prompt` for a Claude Code one. A message passed on with `relay()` meanwhile must not be answered `Sent` or `Queued`. `endPermission()` then ends the prompt. |
| Bare id | Only for a looked-after conversation of Codex or OpenCode, and only when the Claude Code module sets `refusesBareIds`. `manage(..., 'take')` with the conversation's session ID alone, without its source ID, must not answer `Done: ` and must name the conversation's key. |
| List | After `manage(..., 'drop')`, `stewardsOf()` must no longer list the supervisor. After `manage(..., 'take')`, it must list the supervisor again. Both `manage()` calls must answer `Done: `. Claude Code Plus makes either change only if the user's latest message in the supervisor conversation is less than 30 minutes old. If the message is older, the runner notes this in the result. Each cell ends with a final `drop`. `Claude Code A` and `Codex B` are each looked after in two cells, so the runner takes the conversation off the supervisor's list at the end of each cell. |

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
| `supervise(page, handle, supervisorKey, key)` | Optional. Makes `supervisorKey` the lead supervisor of `key`. In Claude Code Plus's Supervisor panel, the user does this by ticking `key` for that supervisor. Returns a `Promise`. Only Claude Code keeps the supervisors' table. Without `supervisesAnyAgent`, `supervisorKey` must name a conversation of this agent. |
| `supervisesAnyAgent` | Optional. Set to `true` if `supervise()` accepts a supervisor key from another agent, starting with `codex:` or `opencode-plus:`. For all five cells, the Claude Code module must export `supervisesAnyAgent` as `true`. |
| `say(page, handle, key, text)` | Optional. Types `text` into the conversation's message box as the user would and sends it. Returns a `Promise` that resolves when the resulting turn ends. In the five cells with a supervisor of another agent, the looked-after conversation's module must provide this member. |
| `manage(page, handle, supKey, key, op)` | Optional. In `supKey`, a conversation of this agent, the fake model calls `supervise_manage` in its own turn. For `op` values `take` and `drop`, `key` names the conversation. For `all` and `new`, the Supervisor panel's "All, including new ones" and "New conversations" switches, set `key` to `on` or `off`. Returns a `Promise` for the text of the tool's answer. |
| `relay(page, handle, supKey, key, text)` | Optional. Works like `manage()` but calls `supervise_relay` to pass `text` on to `key` for the user. |
| `peek(page, handle, supKey, key)` | Optional. Works like `manage()` but calls `supervise_peek` to read the title, state, plan and latest reply of `key`. |
| `lastNotice(page, handle, supKey)` | Optional. Returns a `Promise` for the text of the newest supervisor notice or hand-off on the page for `supKey`, including its first line. The result is `null` if the page has neither. A notice starts with `Supervisor notice from `. A hand-off starts with `Handoff from `. |
| `waitOnPermission(page, handle, key)` | Optional. Leaves the conversation waiting on a permission prompt, as when its agent asks the user to approve a tool call. Returns a `Promise` that resolves once Agent Plus lists the conversation with `waitingFor` of kind `permission`. In the cells with a supervisor of another agent, the looked-after conversation's module provides this member for the permission prompt step. |
| `endPermission(page, handle, key)` | Optional. Ends the prompt `waitOnPermission()` left open, by denying it or by stopping the turn, and returns a `Promise` that resolves once the turn is over. |
| `refusesBareIds` | Optional, for the Claude Code module. Set to `true` once Claude Code Plus refuses a supervisor's request that names another agent's conversation by its session ID alone. |
| `ready(page, handle)` | Optional. Called once for each module after the window opens and before any conversation does. Use it to close what the extension shows on a first start, such as a dialog that would cover the window for the other modules. Returns a `Promise`. |
| `standIn` | Optional. Set to `true` only for stand-ins. |

`opts` has three members:

- `home`: the `HOME` that VS Code and the three agents share.
- `folder`: the workspace folder the window opens.
- `out`: the module's own results folder.

Each call has a time limit:

| Member | Time limit |
|---|---|
| `extensions()` | 10 minutes |
| `manage()`, `relay()`, `peek()` | 3 minutes |
| `start()`, `send()` | 2 minutes |
| `ready()` | 60 seconds |
| `open()`, `say()`, `waitOnPermission()` | 150 seconds |
| `endPermission()` | 2 minutes |
| `lastReceived()`, `draft()`, `lastNotice()` | 40 seconds |
| `settings()`, `stop()`, `setInbound()`, `supervise()` | 30 seconds |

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
and sets `generic` to `true`. Claude Code's stand-in also registers the native channel `claude-code-send-message` and
keeps the supervisors' table through the `stewards` and `stewardList` features. Like Claude Code, it uses UUIDs for
conversation session IDs. The Codex and OpenCode stand-ins list `supervise`.

Each conversation has a webview tab with the user's and agent's lines and an input box. A message from another
conversation appears in a shaded box with a label and a bar in the sender's title colour, or in the supervisor's purple
for a message from the conversation's supervisor.

In place of a fake backend, the module drives its extension through a control folder
(`test/vscode/peers/control.js`). A user setting from `settings()` names that folder. The stand-in's model writes list
and send requests to `~/.agent-work-plan/messages/` and waits for the answer the same way
`shared/plugin/hooks/messaging.py` does. Its `madeRequest()` confirms only a request the conversation made with that
text.

| What comes in | What the stand-in does |
|---|---|
| A message from another conversation | Starts a turn with `lastTurnByUser` set to `false` and leaves `lastUserAt` unchanged. |
| The same, in `bypass` mode or with `crossSessionInbound` set to `hold` | Puts the message in the input box only (`drafted`). |
| The same, with `crossSessionInbound` set to `refuse` | Turns the message down (`notReceived`). |
| A notice | Takes it as a message from another conversation and draws it in a dashed box. |
| A message a supervisor passes on for the user | Takes it as the user's own and draws it with the supervisor's purple bar. |
| Text typed with `say()` | Takes it as the user's own. |

### Supervisors in the stand-ins

The JavaScript tools in `test/vscode/peers/stand-in/supervising.js` write the same request fields as
`shared/plugin/hooks/supervising.py` and use the wording from its `describe()` function to report results.
`supervise_relay` and `supervise_manage` write a request to Claude Code Plus's relay folder,
`~/.claude/plugins/data/agent-work-plan-claude-code-extras/relay/`, and wait for an answer. `supervise_peek` uses the
answer format from `shared/plugin/hooks/peeking.py`.

Each Claude Code conversation has a transcript under `~/.claude/projects/`. For Codex and OpenCode, the conversation's
`planPath()` names the plan. The conversation writes `<session id>.reply.json` beside that plan at the end of each turn.
`supervise_peek` and Claude Code Plus read the transcript of a Claude Code conversation and the reply file of a Codex or
OpenCode one.

Claude Code's stand-in handles requests and notices for supervisors that are Codex or OpenCode conversations. The
stand-in writes the supervisors' table as `stewards.json` version 5, the format Claude Code Plus writes, and updates it
for `supervise()` calls and requests that change a supervisor's list. For each Codex or OpenCode conversation, the table
records the plan path from Agent Plus's `planPathOf()`.

The stand-in calls Agent Plus's `confirmRequest()` to ask the supervisor's agent to confirm each request in the relay
folder from a Codex or OpenCode supervisor. The stand-in carries out the `send` action of `supervise_relay` and the
`take` and `drop` actions of `supervise_manage`, and refuses other actions. List changes require the user's latest
message in the supervisor conversation to be less than 30 minutes old.

If a message the lead passes on for the user starts a turn, the stand-in notifies the lead through `deliver()` when the
turn ends. If the user types a message directly, the stand-in also notifies the lead at the end of that turn, but only
if an open row in the lead's plan names the looked-after conversation. That notice quotes the first line the user typed.
