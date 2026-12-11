# Agent Plus protocol, major 1

How an extension shows its agent's conversations in Agent Plus (`xnervwang.agent-plus`). Based on the work plan host protocol of Claude Code Plus (`docs/work-plan-host.md` at vscode-claude-code-extras `d2efd51`), renamed and renumbered.

## Roles

| Part | Who | Does |
| --- | --- | --- |
| Core | Agent Plus | Work plan view, Conversations view, Answer view, the Conversations and token mode entries in the status bar, the token mode setting (`agentPlus.tokenMode`, the choice of features that add text to an agent's context), reading plan files (see Plan files), notifications of conversations that need the user, raising VS Code's limit on webview resource responses in flight |
| Core | Agent Plus | Delivering the user's answers to the questions in plan rows across windows (see Answers), messages a feature extension sends into a conversation, messages between conversations, checking a supervisor's request with the supervisor's source (see Supervisors in any agent), opening a conversation in the window that shows it, closing a conversation's editor tab and reopening a conversation no window shows, when another extension asks |
| Source | Each feature extension (Claude Code Plus, Codex Plus, OpenCode Agent Plus) | One agent's conversations, plans, tabs, focus, and typing the user's answers into the agent (see Answers) |

## Setting up a feature extension

| Field in its `package.json` | Value | Why |
| --- | --- | --- |
| `extensionDependencies` | includes `xnervwang.agent-plus` | VS Code installs and activates the core first |
| `agentPlus.protocol` | the protocol major its source implements, `1` | The core reads it from the manifest before the extension activates, to tell the user which extension to update (see Telling the user which extension to update) |
| `extensionKind` | `["workspace"]` | `exports` cannot cross extension hosts; the core is `workspace` too |
| `capabilities.untrustedWorkspaces` | `{ "supported": "limited", ... }` | The core runs limited in Restricted Mode; an extension disabled there would leave it looking alone (see Installed with nothing that uses it) |

- Get the interface: `const ext = vscode.extensions.getExtension('xnervwang.agent-plus')`, then `ext.exports.agentPlus`. The core is active by then; `await ext.activate()` is harmless.
- Call `registerSource(source)` once with your source object (see Source members). Show views of your own only after its result's `accepted` is true (see Result of `registerSource`), under a context key you set then.
- A view the core does not draw (such as your agent's own session list) can go in the core's activity bar container, id `agentPlus`.
- For each feature in your extension that adds text to the agent's context, read its setting through `effective(vscode, key)` in your extension's `src/token-mode.js`, `key` being the setting's full id such as `claudeCodePlus.workPlan`. The call returns whether the feature runs now. Your extension's `build/sync-shared.js` is a copy of Agent Plus's `shared/build/sync-shared.js`. It copies `src/token-mode.js` from Agent Plus into your extension. List the setting in `SWITCHES` in Agent Plus's own `src/token-mode.js`, not in the copy.

## Ids the core owns

| Kind | Id |
| --- | --- |
| Activity bar container | `agentPlus` |
| Panel container | `agentPlusPanel` |
| Views | `agentPlus.workPlan`, `agentPlus.conversations`, `agentPlus.answer` |
| Context key | `agentPlus.alone`: set to true only once the core finds nothing installed that depends on it and no source registered. The views, the status bar entries and the commands are hidden by `!agentPlus.alone`, so an unset key shows them: the key does not exist until the core has activated, and a window's panel is put back before that |
| Commands | `agentPlus.*` |
| Settings | `agentPlus.tokenMode`, `agentPlus.workPlanView`, `agentPlus.conversationsView`, `agentPlus.notifications.*`, `agentPlus.webviewRequestLimit`, `agentPlus.messages.maxInARow` |

## The interface

| Member | Meaning |
| --- | --- |
| `family` | `'agent-plus'` |
| `version` | The core's marketplace version |
| `protocol` | The newest protocol major the core implements; also the first number of `version` |
| `accepts` | An array of the source protocol majors the core accepts |
| `features` | An array naming optional core capabilities: `'allConversations'` provides `allConversations()` (below). With `'waitingFor'`, the core reads each conversation's `waitingFor`, names the reason in its notices (see Notifications), and provides `announcesWaits()` (below). `'planSummary'` provides `planSummary()`, `onDidChangePlanSummary` (below) and the two commands in Plan bar. The features `'deliver'` and `'planPathOf'` each add a method of the same name. `'stewards'` adds `stewardOf()`, and `'stewardList'` adds `stewardsOf()` (rows below). With either feature, the core also has the `onDidChangeStewards` event. With `'stewardLead'`, the core reads the lead (the one supervisor that acts on a conversation, see `stewardOf()` below) that sources mark in their `stewardsOf()` answers. With `'prefill'`, the core adds a pen to each Work plan row when the source of the displayed conversation also lists `'prefill'` (see Writing about a row). With `'answerDraft'`, the core provides `answerDraft()` (below). When a source reports `waitingFor: { kind: 'heldMessage' }` (see Conversations) and the core lists `'heldMessage'`, the core's notice says: `"<title>" has a message from another conversation for you to review.` A source skips its agent's own held-message notice only while the core lists `'heldMessage'` and `announcesWaits()` returns true. With `'messages'`, the core takes the requests that conversations write to message each other and reads a source's `messaging` and `madeRequest` (see Messages between conversations). With `'supervise'`, entries of `allConversations()` can have `supervises` (below). With `'confirmRequest'`, the core provides `confirmRequest()` (below). With `'stewardManaged'`, the core reads `managedBy` (see Source members) from the sources that list `'stewardManaged'`. The features `'closeConversation'` and `'resumeConversation'` each add a method of the same name (rows below). |
| `registerSource(source)` | Registers a source; never throws; returns a frozen result |
| `allConversations()` | With `'allConversations'`. Returns a frozen array with one entry per conversation from the last time the core read the sources' lists. For each source, the core includes the results of `listConversations()` and, if the source implements it, `listAllConversations()` (see Source members). Each entry has the form `{ sourceId, label, sessionId, title, steward, cwd, lastActiveAt }` (`sourceId` is the source's `id`; the other fields as in Conversations), where `label` is the source's label and `title` is the title displayed in the Conversations view. An entry also has `color` when the user gave the conversation a title colour in a session list (`red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink` or `cyan`); when two projects' session lists (see Session list) give the conversation different colours, the later change wins. With the core feature `'supervise'`, an entry also has `supervises: true` when its source lists `'supervise'` in its `features` (see Supervisors in any agent). Kept current only while something listens to `onDidChangeAllConversations` (next row), and empty until then. A link to a conversation in the array opens with `agentPlus.openConversation` (see Opening a conversation from another extension) |
| `onDidChangeAllConversations` | With `'allConversations'`. `vscode.Event<void>`: a conversation came or went, or its title, folder, `color` or `supervises` changed. If only `lastActiveAt` changes, the event does not fire, but `allConversations()` returns the new value. Listening starts a pass at once |
| `announcesWaits()` | With `'waitingFor'`: whether this window tells the user when a conversation starts to wait for them (the core's views are shown in this window, the workspace is trusted, `agentPlus.notifications.enabled` and `.waiting` are on). If a source's agent has its own notice for the same wait, such as an approval request, the source skips that notice while `announcesWaits()` returns true and shows it when the call returns false. The source calls `announcesWaits()` again when the `agentPlus.notifications` settings or workspace trust change |
| `planSummary(sourceId, sessionId)` | With `'planSummary'`. Also accepts `{ sourceId, sessionId }` as one argument. Returns a frozen object with the figures for one conversation's plan bar (see Plan bar). Returns `null` if the source is not registered or the conversation's plan file is missing, cannot be parsed or has no rows. After excluding archived subtrees (see Plan files), the core also returns `null` if `total` is `0` and at least one remaining row has a state this version of the core does not know. A page calls it for the conversation it shows and passes the result to the bar's `update()` (see The page fragment). Calling `planSummary()` also makes the core follow that conversation's summary for changes, up to the 200 most recently requested (see Timing and limits). |
| `onDidChangePlanSummary` | With `'planSummary'`. `vscode.Event<{ sourceId, sessionId }>`: a summary requested through `planSummary()` changed, including to or from `null`. While the event has a listener, the core recalculates the summaries each time it rereads the plans: when a plan folder changes, on its 30-second tick, or when a source registers or goes away. When the event's `sourceId` and `sessionId` match the page's conversation, the page calls `planSummary()` again. |
| `deliver({ sourceId, sessionId, text })` | With `'deliver'`. Sends `text` to that conversation as a message, through the answers folder and whichever window can type into the conversation (see Answers). Returns a `Promise` of a frozen `{ outcome, reason }` and never rejects. `outcome` is one of the four in Answers; `reason` says why for `notReceived` and `uncertain`, can say why the message waits in the box for `drafted`, and is `''` otherwise. `text` is a non-empty string of at most 20000 characters. Each call is one message: the core neither drops a repeated text nor retries. In Restricted Mode, while the window is closing, or with an argument it cannot use, the call resolves to `notReceived` at once. Each call settles within about 40 seconds (see Timing and limits). When this window closes, pending calls settle immediately. The outcome is `uncertain` for a message a window has already taken and `notReceived` for a message still waiting to be taken. |
| `answerDraft({ sourceId, sessionId, row, text, from })` | With `'answerDraft'`. Makes `text` the draft of the question on `row` (a row number such as `'3'` or `'2.1'`) of that conversation's plan in this window's Answer view, and shows that question there; nothing is sent. `from` is the title of the supervisor that suggests it, which the view names above the box while the box holds the suggestion as it came. Returns a `Promise` of a frozen `{ outcome, reason }` and never rejects: `drafted`; `kept` when the user has typed in or cleared that question's draft since the last suggestion, or has typed a draft without a prior suggestion; `notAsked` when that row is not waiting for the user's answer or no source in this window lists the conversation; `notReceived` in Restricted Mode, while the window is closing, while an answer to that question is on its way, or with an argument it cannot use. `text` is a non-empty string of at most 20000 characters. The suggestion goes, with its draft if the user has not changed it, once the row stops asking that question; sending it makes it the user's answer like any other |
| `planPathOf(sourceId, sessionId)` | With `'planPathOf'`. Like `planSummary()`, it accepts the two IDs separately or as `{ sourceId, sessionId }`. Returns the absolute path the source's `planPath(sessionId)` (see Source members) gives for that conversation, or `''` when the source is not registered in this window, gives nothing or a relative path, or throws |
| `stewardOf(sourceId, sessionId)` | With `'stewards'`. Like `planSummary()`, it accepts the two IDs separately or as `{ sourceId, sessionId }`. Returns a frozen `{ sourceId, sessionId }`: the conversation's lead, the one supervisor that acts on it. A feature extension sends hand-offs (see Notices and hand-offs) only to the lead. Only the lead receives notifications when the conversation waits for the user or asks a new question. The other supervisors in `stewardsOf()` observe the conversation. That is not the conversation's own `steward` field, which says the conversation is a supervisor itself (see Conversations). The call is synchronous. When an entry of `stewardsOf()` (next row) has `lead` true, the call returns that entry's two IDs. Otherwise the core asks each source registered in this window that lists `'stewards'`, in the order they registered, and returns the first answer whose two fields are usable IDs (see Ids in Timing and limits); an answer of any other form, or a source that throws, is skipped. Returns `null` when no source answers. That happens when no supervisor leads the conversation now, or when Claude Code Plus, the extension that keeps the supervisors, is not installed or has not registered in this window yet. Also `null` for an ID that is not usable, and in Restricted Mode |
| `stewardsOf(sourceId, sessionId)` | With `'stewardList'`. Takes its arguments as `stewardOf()` does. Returns a frozen array of frozen `{ sourceId, sessionId, title, open, lead }`: every supervisor that looks after that conversation, as far as the sources registered in this window know. `lead` is true on at most one entry, the lead that `stewardOf()` returns, and that entry comes first; the other entries observe the conversation and have `lead` false. `open` is true when a VS Code window on this machine shows the supervisor's conversation. The core goes by the window entries of the supervisor's source (see Open elsewhere), this window's own among them, and reads them again at most every 2 seconds; `open` is false when the supervisor's source is not registered in this window. The call is synchronous. The core asks each source that lists `'stewardList'` (see Source members) in registration order. It appends the lists in that order, each as received, and skips supervisors already in the result. The lead is the first supervisor a source marks as its lead, taking the sources in registration order. The core moves the lead to the front, with the title of its first occurrence; a supervisor that a later source marks as its lead is listed with the others. The core skips entries without two usable IDs. For `title`, it trims strings and limits them to 200 characters; for other values, it uses the empty string. The call returns at most 20 entries, and the lead is always among them. It returns an empty array if no source answers, either input ID is unusable, or the window is in Restricted Mode. |
| `onDidChangeStewards` | With `'stewards'` or `'stewardList'`. `vscode.Event<void>`: an answer of `stewardOf()`, `stewardsOf()` or a source's `managedBy` may have changed, as when the conversation gets another lead. Fires when a source that lists `'stewards'`, `'stewardList'` or `'stewardManaged'` fires its own `onDidChangeStewards` (see Source members), registers or goes away, and when the workspace is trusted while such a source is registered. Several of these in one turn of the event loop fire it once |
| `confirmRequest(sourceId, sessionId, kind, text, details)` | With `'confirmRequest'`. Asks the source registered under `sourceId` in this window whether its conversation made the request. Returns `Promise<boolean>` and never rejects. It resolves to `true` only when the source lists `'supervise'` and its `madeRequest` confirms with `true` within 10 seconds (see Confirming a request under Supervisors in any agent). |
| `closeConversation({ sourceId, sessionId, confirmed })` | With `'closeConversation'`. Closes that conversation's editor tab; the conversation is not deleted and can be opened again from the session list. `confirmed` defaults to `false`; unless it is `true`, a conversation that is working, running background work or waiting for an answer is not closed. Returns a `Promise` of a frozen `{ outcome, reason }` and never rejects (see Closing and reopening a conversation for another extension) |
| `resumeConversation({ sourceId, sessionId, text, title, cwd })` | With `'resumeConversation'`. Opens a conversation that no VS Code window shows. Once the conversation can take messages (its source's `canDeliver`), sends it `text` through `deliver()`. `text` is optional; `title` and `cwd` are as in `agentPlus.openConversation` (see Opening a conversation from another extension). Returns a `Promise` of a frozen `{ outcome, reason, opened }`, where `opened` says whether this call opened the conversation, and never rejects (see the outcomes under Reopening) |

### Result of `registerSource`

| Field | Meaning |
| --- | --- |
| `accepted` | `true` when the source is registered |
| `code` | `''` when accepted, else one of the codes below |
| `reason` | A sentence saying why it was refused |
| `registration` | A `vscode.Disposable` when accepted, else `null`. Disposing removes the source and its conversations |

| `code` | When |
| --- | --- |
| `shape` | Not an object, or `protocol` is not a positive integer |
| `core-too-old` | `protocol` is above every major in `accepts` |
| `source-too-old` | `protocol` is below every major in `accepts` |
| `id` | `id` is not a usable id (see limits) |
| `duplicate` | A source with that id is registered |
| `closing` | The window is closing |
| `failed` | The core could not start, or attaching the source failed |

- On `core-too-old` and `source-too-old` the core tells the user which extension to update. The source says nothing more.

## Source members

Only `protocol` and `id` are required. A missing member, or one that throws when read or called, counts as absent.

| Member | Meaning |
| --- | --- |
| `protocol` | `1` |
| `features` | Optional capability names the source implements. `'brief'`: its conversations keep a brief in their plans (see Plan files), so clicking a conversation's row shows its brief in the Answer view instead of going to the conversation. The core calls `shows`, `shownIn` and `openHere` (rows below) only if the source lists the corresponding name here. The core listens to the source's `onDidChangeStewards` if the source lists `'stewards'`, `'stewardList'` or `'stewardManaged'`. `'messages'`: its conversations can send messages to other conversations and receive theirs, through `messaging` and `madeRequest` (rows below). `'supervise'`: the source gives its model the supervisor skill and tools, and its `madeRequest` recognises `relay`, `manage`, `take-lead` and `hand-over`. Its conversations receive notices and hand-offs through `deliver()` (see Supervisors in any agent). |
| `id` | Source id, such as `'codex'` or `'claude-code'` |
| `label` | Shown in tooltips and in the work plan view's description |
| `extensionId` | The extension that registered it, such as `'xnervwang.codex-plus'`; used for update notices |
| `logo` | `{ light, dark }` SVG `vscode.Uri` values, read from the agent's own extension; drawn with the conversation's activity dot (see Conversations) when more than one source is registered |
| `planPath(sessionId)` | Absolute path of the conversation's plan file, or `null` |
| `planDir()` | Folder of the plan files; the core watches it, with the folder itself as the watcher's base and `*.json` as the pattern, and never writes or deletes in it. A folder that does not exist yet is watched once it appears |
| `sessionForTab(tab)` | A session id for a tab showing that conversation; `''` for this source's tab with no conversation yet; anything else for a tab not its own. Asked again for the same tab object once its label changes, on every tab event while the last answer was `''`, and after the source fires `onDidFocus` (next row): a tab keeps one object for its whole life, so a new conversation answers `''` and then an id without ever becoming a different tab |
| `onDidFocus` | `vscode.Event<{ sessionId }>` when a conversation comes to front outside an editor tab, and when the tab in front has a conversation at last: see below |
| `isFocused(sessionId)` | Whether that conversation is still in front; the core asks before taking an `onDidFocus` report |
| `listConversations()` | This window's conversations, as `Promise<Conversation[]>` with the fields in Conversations; the array may carry a string `problem`, shown above the source's rows |
| `onDidChangeConversations` | `vscode.Event<void>`, fired when `listConversations()` would now give a different list; the core then calls it again |
| `reveal(sessionId, row)` | `Promise<boolean>`; `row` is `{ title, cwd }`. Focus a tab already in this window; never open a second copy of a conversation running elsewhere. `false` makes the core try the other windows (see Notifications, Opening) |
| `canDeliver(sessionId)` | Whether this window can deliver a message to the conversation now. The core also checks this after opening a conversation for an answer (see Answers). Return `false` while the conversation's page in this window is still loading. |
| `deliverAnswer(sessionId, text, { deliveryId })` | `Promise<{ outcome, reason? }>`, see Answers |
| `prefill(sessionId, text)` | With `'prefill'` in `features`. `Promise<{ outcome, reason? }>`, see Writing about a row |
| `planNotice()` | `null` or `{ title, description, detail, command, arguments }`: a row above the plan, such as a plugin that failed to install. A side bar of VS Code's default width cuts the title and can hide the description, so keep the title short and start the description with what a click on the row does. The row's hover shows the title, the description and the detail |
| `onDidChangePlanNotice` | `vscode.Event<void>` |
| `timeZone()` | The reader's IANA time zone, when the source knows it |
| `listAllConversations()` | `Promise<Conversation[]>`, the same shape as `listConversations()`, covering every conversation on this machine rather than this window's, with states every window agrees on. A call must not report a state older than one an earlier call reported: the core merges every window's report and one whose `activity` is `waiting` outranks the rest, so a wait reported after it ended keeps the conversation waiting in every window, and its next wait is not announced. Read for notifications and for `allConversations()` only; without it the core reads `listConversations()` |
| `shows(sessionId)` | Whether this window shows that conversation where `sessionForTab` cannot see it, such as a sidebar (see Opening). If `shows` returns `true` and `shownIn` is absent or answers neither `'sidebar'` nor `'tab'`, the row hover in the session list (see Session list) says Open in this window without naming a place. If the user reopens such a conversation after it closes in this window, it opens at the first place listed in the source's `sessionActions.open` (see What the source provides) |
| `shownIn(sessionId)` | When `shows` returns `true`, `shownIn` returns `'sidebar'` for the sidebar or `'tab'` for a tab that `sessionForTab` could not match. Any other value means the place is unknown. If the user reopens a closed conversation, it opens at the place `shownIn` gave while the conversation was open. The session list's hover names the sidebar after Open in this window only for `'sidebar'` |
| `openHere(sessionId, row)` | `Promise<boolean>`: open the conversation in this window, after no window took the request and the user picked Open it here (see Notifications, Opening) |
| `open(sessionId, row)` | `Promise<'here'\|'sent'\|'nowhere'>`: bring the conversation to the front in whichever window shows it, and that window with it; the core counts any result but `'nowhere'` as opened (see Opening a conversation from another extension). Without it the core does this itself through `reveal` in each window (see Notifications) |
| `stewardOf(sourceId, sessionId)` | With `'stewards'`: this source's answer for the core's `stewardOf()` about that conversation: its lead as `{ sourceId, sessionId }`, or `null` when it has none. The core asks only when no source marks a lead in `stewardsOf()`. Asked about a conversation of any source, and the supervisor may belong to another source. Synchronous |
| `stewardsOf(sourceId, sessionId)` | If the source lists `'stewardList'`, it returns its own list of supervisors for that conversation. The core's `stewardsOf()` joins these lists. Each list is an array of `{ sourceId, sessionId, title, lead }`. `lead: true` marks the conversation's lead, which the source puts first; the other supervisors observe the conversation and leave `lead` out or false. If no entry has `lead: true`, the conversation currently has no lead. The core takes only the first entry marked `lead: true` and reads any other value as not marked; it reads at most the first 200 entries of a list. `title` is the name the user knows the supervisor by. A source that also lists `'stewards'` answers `stewardOf` with the lead, or with `null` when it marks none. A source marks its lead whether or not the core lists `'stewardLead'`: a core without this feature drops `lead` but keeps the source's list in order, with the lead first. That core's `stewardOf()` passes on the lead returned by the source's `stewardOf`. Asked about a conversation of any source. Synchronous |
| `managedBy(sourceId, sessionId)` | If the source lists `'stewardManaged'`: the conversations on that supervisor's list, closed ones too, as `{ leads, observes }`, or `null` when the source does not know the supervisor. `leads` holds the conversations that supervisor leads and `observes` the others on its list, each entry as `{ sourceId, sessionId, title }`. The core asks the sources that list `'stewardManaged'` in registration order and takes the first answer that is an object (not an array). It reads at most the first 100 entries of each array and skips entries without two usable IDs. It also skips a conversation it already took from the answer, so one in both arrays stays in `leads`. A missing array, or a value of any other type, counts as empty. For `title`, it trims strings and limits them to 200 characters; for other values, it uses the empty string. Asked about a supervisor of any source. Synchronous |
| `onDidChangeStewards` | With `'stewards'`, `'stewardList'` or `'stewardManaged'`: `vscode.Event<void>` when an answer from `stewardOf`, `stewardsOf` or `managedBy` may have changed, including the lead, a supervisor's title, the order of the supervisors and the conversations on a supervisor's list |
| `messaging` | With `'messages'`: `{ generic, channels, addressOf, instructionFor }`, how this source's conversations send and receive messages (see Messages between conversations) |
| `madeRequest(sessionId, kind, text, details)` | For a source that lists `'messages'` or `'supervise'`. For `kind` `'send'`, whether that conversation's own record shows it asked to send that text (see Messages between conversations). For `'relay'`, `'manage'`, `'take-lead'` or `'hand-over'`, whether its own record shows it made the supervisor's tool call (see Supervisors in any agent). |

## Conversations

| Field | Meaning |
| --- | --- |
| `sessionId` | Unique within its source; a conversation is `(source id, sessionId)` |
| `title` | Title. Before showing it, the core removes any crown, envelope or old bell in it and puts one crown after a supervisor's title, before the unread-reply envelope (see `steward`; `withMarks()` in `src/title-marks.js`) |
| `steward` | Optional boolean: the conversation is a supervisor, one the user has given other conversations to look after. Earlier versions called a supervisor a steward, and the protocol's names (`steward`, `stewardOf()`, `'stewards'` and the rest) keep that word |
| `cwd` | Working folder; compared with the workspace folders through real paths |
| `state` | `'prompt'` (waiting for the user), `'working'`, `'unread'` or `'idle'`; anything else reads as `'idle'` |
| `activity` | Optional. `'working'` (a turn is running), `'background'` (the turn is over and only background work runs), `'waiting'` (waiting for the user: a permission prompt, a choice) or `'stopped'` (stopped, no background work). Without it, or with any other value, it follows `state`: `prompt` is waiting, `working` is working, `unread` and `idle` are stopped |
| `waitingFor` | Optional, read only while `activity` is `waiting`: what it waits for. `{ kind: 'permission', tool }` approval of a tool call, `tool` the tool's name (up to 80 characters) when the source knows it; `{ kind: 'question' }` an answer to a question the agent asked; `{ kind: 'plan' }` a plan the agent made, waiting for the user to review it; `{ kind: 'choice' }` any other choice the agent's interface asks for; `{ kind: 'planQuestion' }` a question in the conversation's plan, a reason the core also sets itself when the plan makes the conversation wait (see `lastUserAt`); `{ kind: 'heldMessage' }` a message another conversation sent this one, which the agent holds back for the user to review. Anything else counts as no reason |
| `unseen` | Optional boolean: the conversation has a reply the user has not seen. Without it, a conversation whose `state` is `unread` counts as unseen. It does not depend on `activity`: a working conversation can have one |
| `lastUserAt` | Optional. When the user's last message was sent, in epoch milliseconds or a date string. A question in the plan is a row with `waitingOn: user` (see `questions` under The summary). Its time is the row's `asked` field, when the question was put, or, for a row without `asked`, its `since`, when the row entered its state. A question asked after `lastUserAt` makes the conversation `waiting`; a question asked before `lastUserAt` does not. Without it, the plan does not change `activity`. `lastUserAt` leaves out messages from other conversations (see The first line under Messages between conversations) |
| `lastTurnByUser` | Optional boolean (default `true`). Count the latest finished turn as the user's if they started it or wrote during it, either directly or through a supervisor writing for them. Also count a turn that continues work the user asked for if the result from a background command, subagent or detached job in that conversation started it. Otherwise, set `false` for turns started by timers, scheduled wake-ups, messages from other conversations or notices from supervisors or extensions. The core skips the reply notice (see Notifications, `lastTurnByUser`) but preserves `unseen` as reported. An unread reply keeps its envelope in the conversation's row. |
| `running` | Defaults to `true`. A conversation not running has stopped, whatever its `activity` says, unless its plan has a question asked after `lastUserAt` |
| `lastActiveAt` | When the conversation last changed, in epoch milliseconds or a date string. Sources differ in what moves it: Claude Code Plus takes the transcript file's modification time, which every new record moves, a rename included, and OpenCode Agent Plus moves it when a turn starts, runs and ends. For when a turn ended, see `lastReplyAt`; a session list row's `lastActiveAt` counts messages only (see Session) |
| `lastReplyAt` | Optional. When the agent's last reply landed, in the same forms. Notifications use it instead of `lastActiveAt` to detect a turn that started and ended between two reads (see Notifications, When) |
| `hasPlan` | Whether the conversation has a plan. Used only when the source gives no `planPath` |

- The core derives "needs you" from the questions in the plan. In the Conversations view, the conversation in front comes first even if it is not running. This is the conversation the Work plan view shows. The rest follow in this order: prompt, needs you, working, unread, idle.
- The Conversations view draws `activity` in the row's icon: a green dot working, a green ring background, a red dot waiting, nothing stopped. An envelope at the end of the row shows `unseen`: 📩 (U+1F4E9) in a dark theme, and in a light theme the plain envelope's text form ✉︎ (U+2709 U+FE0E), since a colour emoji font draws both envelopes white there; `src/envelope.js` picks between them for any extension that draws the envelope too.
- A stopped conversation (`running: false`) is listed if its `cwd` is in a workspace folder, its plan has open rows (see The summary), and the plan file was written in the last 7 days.

## Notifications

| Item | Rule |
| --- | --- |
| What counts | A running conversation that is `waiting`, or `stopped` and `unseen` |
| Shared | Each window writes `attention/<window>.json` under the shared folder `~/.agent-work-plan`, `<window>` being an id the window makes when it starts. The window writes its sources' running conversations whether or not its notifications are on. For conversations whose `activity` is `'stopped'`, the window writes only those marked `unseen` or shown in the window. When notifications are on or something listens to `onDidChangeAllConversations`, the window uses a source's `listAllConversations()` if the source has it. In all other cases it uses `listConversations()`. Each conversation is written with `state`, `activity`, `unseen`, `steward`, `lastActiveAt` (the source's `lastReplyAt` when it gives one), `waitingFor` while waiting, `lastTurnByUser: false` when its source reports `false`, `lastUserAt` when its source gives one, and `here: true` when the window shows it (in front, in a tab, or where only its source can see it). A file is rewritten at least every 20 seconds; one older than a minute is a window that has gone. While a window has the focus, `front` lists the conversations in its file that it shows in front. The `settled` list records `[sourceId, sessionId, time]` for each conversation the window notified the user about in the last day or would have notified them about if the conversation had not already been in front of them; `time` is when that happened, in epoch milliseconds. Once the window has told the user of a question in a conversation's plan, that conversation's entry has a fourth element, `asked`: when the newest question it has told the user of was asked, also in epoch milliseconds. A `waitingFor` of kind `planQuestion` is written with `asked` and `text`, which the core takes from the plan: the time and the words (the row's question, or its title when it has none) of the newest plan question since `lastUserAt`. The `needs` list has one `{ sourceId, sessionId, title, cwd, dialog, questions, waitingFor }` entry for each conversation whose session list row has a red dot or ring (see Activity dots in the Session list section), excluding rows the session list hides. `dialog` is true when `activity` is `'waiting'` and `waitingFor` has a kind other than `planQuestion`. `questions` counts plan questions asked after `lastUserAt`, the time of the user's last message. The `quiet` list has one `[sourceId, sessionId]` entry for each conversation that the session list hides but would otherwise count. This applies to temporary conversations (see Temporary conversations) and, while `agentPlus.sessions.hideBackground` is on, conversations whose `kind` is not `'user'` (see Session). A search or filter does not add entries to `quiet`. `project` is the name the window's session list uses for its project. The hover of the Conversations entry in the status bar shows this name at the end of the line for a conversation from another project. Each window reads the attention files of all other live windows. An item without `activity`, from an older version, is read from `state`: `prompt` is waiting, `unread` is stopped and `unseen`. An item without `steward` is a supervisor's when its title starts with the crown. When windows report one conversation differently, a report marked `here` wins over one that is not, since a list of the whole machine can be half a minute old; between reports both marked or both not, the one that needs the user most wins: `waiting`, then `working`, `background`, `stopped`. When windows report one waiting conversation with different reasons, a `permission` with its `tool` or any other kind wins over a `permission` without one |
| When | A conversation that becomes `waiting`. A conversation that goes from `working` or `background` to `stopped` and `unseen`, once it has stayed that way for 5 seconds; one that turns up `stopped` and `unseen` with a `lastReplyAt` (or, without it, a `lastActiveAt`) newer than any this window read before for it counts too, as its turn ran between two reads. Not one that only becomes `unseen`, nor one that starts working again within those 5 seconds. An older window's `unread` is announced when it appears, after the 5 seconds. What a window reads in its first 10 seconds, and a conversation whose window went away and came back within two minutes in the same state (still waiting, or still stopped and `unseen`), is not new. A plan question is announced once: when a conversation waits on a plan question again after a later turn, the wait is not announced if the question was asked at or before the `asked` time in a live window's `settled` entry for that conversation. A notice says what the windows report when it is shown, not when the wait was first seen; if no window has reported the `tool` for a `permission` wait, the core waits for the tool name until 3 seconds after the wait was first seen |
| `lastTurnByUser` | The core skips the reply notice for a turn that ends with `lastTurnByUser` set to `false`. If that turn starts during the 5-second wait to announce an unread reply from the user's turn, the core announces that reply once the conversation has stayed `stopped` for 5 seconds after the interrupting turn ends. Where windows report one conversation differently, the core takes `lastTurnByUser` from the report with the newer `lastActiveAt`, even if the older report is marked `here`. If the timestamps match, `false` wins. |
| Who shows it | Only the window with the focus, after waiting 2 seconds to gather other conversations that change in that time, one notice for each conversation. The window skips the notice if it shows the conversation in front (`isFocused`), in any tab (`sessionForTab`) or where only its source can see it, such as a side bar (`shows`): the user is already looking at a conversation shown in front; for the others, the user is already in the window where they answer the conversation, and its tab dot and the count show that it needs attention. That holds for a reply left unread as for a wait. Each window's Conversations entry in the status bar counts each conversation that needs the user once across all windows on this machine. For conversations in its own session list, the window counts rows with a red dot or ring, including the conversation in front. When its own list has no row for a conversation, the window counts that conversation if it appears in another window's `needs`. A wait reported by any window also counts if the conversation has no row in the window's own list, has not been counted yet and is absent from every other window's `quiet` list. A conversation from a project with no open window counts only while it runs and a window reports it waiting. Older windows omit `needs`, `quiet` and `project`, so only the waits they report count. See Activity dots in the session list section for the full rule. A source with a session list includes `'sessions'` in its `features` (see What the source provides). For a source without that feature, while `agentPlus.conversationsView` is on, the status bar entry counts its conversations in that view that would have a red dot or ring. Whether the view is on or off, the entry also counts any conversation from that source that a window reports as waiting. Stopped `unseen` conversations get notifications and do not count |
| While no window has the focus | Each window keeps what it would have shown. The first window that gets the focus again shows each pending notice once if the conversation still needs the user. The window skips conversations it shows and any that no longer need the user, such as those with an answered wait or a reply the user has read. It also skips a pending notice if another window's `settled` list has an entry for that conversation from after this window saved the notice. The next window that gets the focus does not repeat what the first window has told the user about |
| Text | `"<title>" is waiting for you to approve <tool>.`, `is waiting for your approval.`, `has a question for you.`, `has a plan for you to review.`, `is waiting for you to choose.`, `has a question for you in its plan: <question>`, the question cut to 120 characters, `has a message from another conversation for you to review.`, or `is waiting for you.` without a reason; `"<title>" finished.` for an unread reply. With more than one source registered, the source's label comes first: `Codex: "<title>" finished.` |
| Sound | The core plays no sound. Some sources play a sound when a turn ends. Play it only when `lastTurnByUser` is `true`. Skip the sound for a reply the source deliberately reports with `unseen` set to `false`. |
| Buttons | A plain message with two buttons, Open and Dismiss. Open brings that notice's conversation to the front (see Opening). The core cannot close the message: VS Code moves it into its notification list after a few seconds |
| Opening | `open()` when the source has it; else `reveal` in this window, then a request in `open/` under the shared folder that the window showing the conversation takes; that window reveals the conversation and brings itself to the front with VS Code's command line. A request nobody takes in 5 seconds is withdrawn, and the user is told no window has the conversation, with an Open it here button when the source lists `openHere` in its `features`. To send an answer to a conversation that is not running, the core can write a request in `open/` asking another VS Code window to open the conversation (see Answers). |
| Settings | `agentPlus.notifications.enabled`, `.finished`, `.waiting` |

## Opening a conversation from another extension

`agentPlus.openConversation` takes one argument and does not appear in the command palette.

| Item | Detail |
| --- | --- |
| Use | Opens a conversation as the arrow on its row in the Conversations view does. A feature extension runs it with `vscode.commands.executeCommand`, for instance when the user clicks a link to a conversation from `allConversations()` |
| Argument | `{ sourceId, sessionId, title, cwd }`. `sourceId` is the source's `id` and `sessionId` the conversation's, as in `allConversations()`. `title` and `cwd` are optional; a value that is not a string counts as `''`. The core passes them to the source as the `row` of `open()` or `reveal`, and uses `title` in the message below |
| Which window | The command goes to the source registered under `sourceId` in the window that runs it. If that source has `open()`, the core calls only that; any result other than `'nowhere'` counts as opened. If it has no `open()`, the core calls `reveal` in this window and, if that does not show the conversation, asks the other VS Code windows on this machine (see Notifications, Opening): the window that shows the conversation reveals it and comes to the front. |
| Not open anywhere | If `open()` resolves `'nowhere'` or throws, or no window takes the request within 5 seconds, the core shows `"<title>" is not open in any VS Code window on this machine.`, with `sessionId` in place of an empty `title`. When the source lists `openHere` in its `features`, the message has an Open it here button that calls `openHere(sessionId, row)` in this window. The command does not wait for the user to pick |
| Nothing happens | The argument is missing or has no `sessionId`, or no source with that `sourceId` is registered in this window: its extension is not installed, has not registered yet, or was refused. Nothing is shown to the user |
| Result | The promise `executeCommand` returns resolves to `undefined` when `open()` settles, when `reveal` shows the conversation in this window, when another window takes the request, or when the 5 seconds pass. It does not reject; an error goes to the Agent Plus output channel |
| Without Agent Plus | When the core is not installed or is disabled, VS Code rejects `executeCommand` with `command 'agentPlus.openConversation' not found` (the message in VS Code 1.147). An extension that works without the core checks `vscode.extensions.getExtension('xnervwang.agent-plus')` first |

## Closing and reopening a conversation for another extension

### Closing

| Item | Rule |
| --- | --- |
| Use | With `closeConversation()` and `resumeConversation()` (see The interface), an extension that depends on the core closes or reopens a conversation of any source. Claude Code Plus calls them when a supervisor runs `steward-relay.py --close` or `--resume` on another agent's conversation (see Supervisor requests) |
| Which window | If the calling window shows the conversation, it closes it itself; otherwise it writes a close request (below) for the other VS Code windows on this machine |
| At work | The window that closes it first reads the conversation's source's `listConversations()` again, waiting up to the usual 3 seconds (see Timing and limits), and finds the conversation there or in the closing window's session list. Unless `confirmed` is `true`, it leaves open a running conversation (`running` not `false`) with `activity` `working` (reason `it is working`), `background` (`it is running background work`) or `waiting` (`it is waiting for an answer`). A conversation without an `activity` is judged by its `state` (see Conversations). A question waiting in the plan, without the source reporting `waiting`, does not stop the close |
| Closing | It then sends the source `runSessionAction('close', [sessionId], {})` (see Actions under Session list) and waits up to 20 seconds for its answer |
| The close request | `<request>.json`, with a new name for each request, in `open/` under the shared folder (see Notifications, Opening) with `format: 2`, `kind: 'close'`, `at` (when it was written, in epoch milliseconds), `from` (the asking window's id, as in `attention/<window>.json`), `sourceId`, `sessionId` and `confirmed`. A build that reads `format: 2` also checks `kind`. A window of an earlier build reads `format: 1` requests (to bring a conversation to the front) and, at most, `format: 2` requests of `kind: 'answer'` (see Answers), so it leaves a close request alone |
| Taking it | A trusted window that shows the conversation renames the request to `<request>.taken` within 5 seconds of `at`, closes the conversation as above and writes `<request>.done` with `{ format: 2, at, by, outcome, reason }`, `by` being its own window id. If no window takes it within 5 seconds, the asking window renames it to `<request>.gone`. Once a window has taken it, the asking window waits up to 25 seconds more for `<request>.done` (see Timing and limits) |

| `outcome` | Meaning |
| --- | --- |
| `closed` | The source closed the tab, and `reason` is `''` |
| `busy` | The conversation is at work and `confirmed` was not `true`; `reason` says what it is doing |
| `notShown` | No window took the request. `reason` says that no window on this machine shows the conversation; when its source's window entries (see Open elsewhere) say a window does show it, `reason` says instead that the window may run an older Agent Plus and should be reloaded |
| `refused` | The source refused (as for a conversation shown only in its sidebar), its `sessionActions.close` is not `true` (see What the source provides), the target's `sourceId` or `sessionId` is not a usable ID (see Ids under Timing and limits), or the calling window is in Restricted Mode or closing |
| `failed` | The source answered `'failed'`, or an error stopped the attempt in the window that took the request |
| `uncertain` | The source gave no answer within 20 seconds, or the window that took the request gave none within 25 seconds; the tab may have closed |

### Reopening

| Item | Rule |
| --- | --- |
| Open already | When this window shows the conversation, the outcome is `alreadyOpen` and `text` is not sent; the caller sends a message with `deliver()` instead |
| Opening in this window | Otherwise, if this window's session list has a row for the conversation and no other VS Code window shows it, this window opens it through the session list's `'open'` action, as a click on its row would (see An answer to a conversation that is not running) |
| Through another window | Otherwise it asks the other windows to open it with a request of `kind: 'answer'` (see Taking the request under An answer to a conversation that is not running), and the window that takes it opens the conversation through its session list's `'open'` action unless it already shows it. That window's `<request>.done` says whether the conversation was already open there (`shown`); if it was, the outcome is `alreadyOpen` and `text` is not sent |
| The text | `text` is a string of at most 20000 characters, or left out. The calling window sends the text through `deliver()` once the conversation can take messages. Once the conversation is open, the window that opened it waits up to 120 seconds for it to take messages (see Ready to take messages). When `text` is left out, empty or only white space, nothing is sent, and the outcome is `opened` once the conversation is open |
| `opened` | `true` when this call opened the conversation, even if the text was not delivered |
| Timing | Through another window a call can take about 170 seconds: 5 for the request to be taken, up to 125 for that window's answer (the opening, then up to 120 for the conversation to take messages), and about 40 for `deliver()` |

| `outcome` | Meaning |
| --- | --- |
| `alreadyOpen` | A window shows it, and `opened` is `false` |
| `opened` | It was opened, with no text to send |
| `notOpened` | No window opened it, and `reason` says why: for example, no VS Code window on this machine has its project open, or another program has it open |
| `refused` | The target's `sourceId` or `sessionId` is not a usable ID, `text` is not a string or is too long, or the calling window is in Restricted Mode or closing |
| `failed` | An error stopped the attempt in the calling window |
| `submitted`, `drafted`, `notReceived`, `uncertain` | The outcome of `deliver()`, or `notReceived` when the conversation could not take messages in time |

## Plan files

| Item | Rule |
| --- | --- |
| Authority | This section. `src/workplan.js` is the core's reading of it, and a source reading its own plans keeps to the same states, the same `waitingOn` values and the same limits (the ones below, and Plan file under Timing and limits) |
| Shape | The contract at the top of `src/workplan.js` |
| `format` | Plan format version, `1`; absent means 1. A higher one is drawn as far as format 1 goes, with a row saying the plan is newer |
| Row states | `discussing`, `todo`, `doing`, `waiting`, `parked`, `done`, `dropped` (see the table in `shared/plugin/skills/maintain/SKILL.md`); a row with no `state` reads as `todo` |
| Unknown state | Drawn with its name and "this version of Agent Plus does not know this state"; left out of every state's count, and the conversation's row in the Conversations view says how many of its rows have one |
| `waitingOn` | `user` (a question for the user, see `questions` under The summary), `build`, `someone`, `session` (another conversation), `other` (see "Who a held-up row waits on" in `shared/plugin/skills/maintain/SKILL.md`) |
| `awaits` | Optional, on a `waiting` row: which conversation or row it waits for. On a row whose `waitingOn` is `session`, `{ "session": "<key>", "title": "<title>" }` names another conversation. `<key>` is the conversation's key (see Conversation keys and the supervisors' table), and `title` is its title when the row was written. The Work plan view and the plan bar show that conversation's title from its source's last `listConversations()` in this window, else the `title` recorded in `awaits`, else `<key>`; an `awaits` `title` longer than 200 code points counts as none. On a row whose `waitingOn` is `other`, `{ "row": "<number>" }` names another row of the same plan by the number in front of it, a string of one to eight dot-separated positions counted from 1, such as `4`, or `2.1` for the first row under row 2. Row numbers do not change (see Placeholder for moved rows), so the number still refers to that row once it is `done` or `dropped` |
| Reading `awaits` | A key or a number of another shape, a `session` form on a row whose `waitingOn` is not `session`, a `row` form on a row whose `waitingOn` is not `other`, or a row in any state but `waiting` counts as no `awaits`. The agents' work plan plugins (see Retitle requests) write it with `shared/plugin/hooks/plan-row.py --awaits`, which refuses a row that waits for itself or for one of its ancestors, and drop it when the row's own state or `waitingOn` changes. While the row it names is `done`, `dropped` or missing, the plan text the plugins add to the agent's context at the start of each turn says so |
| `brief` | The optional `brief` object at the top of the plan file is the conversation's account of itself. It holds the text `summary` and a `status` object with the texts `doing`, `progress` and `next`. `summaryAt` and `statusAt` are ISO 8601 timestamps of the last write of `summary` and of `status`. A `summary` or a text in `status` that is missing or of the wrong type reads as not written |
| Brief widths | The agents' work plan plugins (see Retitle requests) keep the brief within these widths: `summary` 400, `doing` 80, `progress` 100, `next` 60, where a character whose East Asian Width is Wide (W) or Fullwidth (F) counts 2 and any other 1, as for titles |
| Reading the brief | Shown for a source that lists `'brief'`. The core builds a missing `summary` from up to 6 of the plan's top-level rows, open ones first (see The summary). If the conversation has written none of the texts in `status`, the core builds `status` from the plan's `doing` rows at any depth, includes each row's optional `note` text and adds a line saying how long ago the conversation was last active (`lastActiveAt`). The Answer view marks each such part with the line "Put together from the work plan, not written by the conversation." |
| Status out of date | A written status is marked as possibly out of date when the conversation's `lastActiveAt` is more than 5 minutes after `statusAt` |
| Closed rows moved out | A subtree whose rows are all `done` or `dropped`, the last of them closed more than a day ago, may be moved to `closed/<session id>.json` in the plan's folder: `{ "format": 1, "nodes": [...] }`. Each moved subtree has one entry in `nodes` with its original child nesting, and the entry's top row stores its plan number in `row` (see `number` under The summary). The plugins' `plan-row.py` (`shared/plugin/hooks/plan-row.py`) moves rows out and back |
| Placeholder for moved rows | The plan keeps one placeholder in the subtree's place, so no row number changes: `{ "title", "state", "archived": true }` with the title and state of the subtree's top row, the title cut to 80 characters |
| Reading moved rows | The core reads both files and puts each moved subtree back at the placeholder with the same row number, so the views show the plan as it was. A placeholder whose row number has no entry in the `closed/` file is drawn as a closed row with its short title. A change to the `closed/` file counts as a change to the plan |
| Changes | Fields are only added; a changed meaning takes a new `format` |
| Writing | Nothing is asked of how a plan file is written. A file read halfway through a write does not parse, and while the file's last change is less than 2 seconds old, the core shows the plan that last parsed; after that the Work plan view shows a row saying the plan could not be read |
| Reading again | A file whose modification time and size, and those of its `closed/` file, are all unchanged since the core last read them is not parsed again. `Agent Plus: Refresh` parses every plan afresh |

## Retitle requests

A conversation asks to be renamed through the work plan plugin (`shared/plugin/` in this repository): `retitle.py` (the title on standard input, the conversation from the variable the agent sets in a command's environment, such as `CLAUDE_CODE_SESSION_ID`), or a tool that calls `plan_common.request_retitle`. The extension hosting the conversation does the renaming. Requests and answers are JSON files in `retitle/` in the agent's plan folder, each written to a temporary name and renamed into place.

| Item | Rule |
| --- | --- |
| Request | `retitle/<key>.json`: `{ "format": 1, "key", "agent", "sessionId", "title", "at", "via", "asked" }`. `key`, which the requester picks afresh for each request, is 12 to 40 characters from `0-9a-z`; `agent` is `Claude Code`, `Codex` or `OpenCode`; `title` is the title exactly as the conversation gave it; `at` is when it was written, in epoch milliseconds; `via` is `command` or `tool`; `asked` is `true` when the conversation says the user asked for this rename (`retitle.py --asked`), and absent otherwise. The requester writes nothing for an empty title or one `plan_common.check_title` refuses (next row) |
| Checks before the request | `plan_common.check_title(session_id, title, directory, asked)` gives the reason the requester reports; `directory` is the folder of the conversation's plan. A title wider than 32 is refused, where a character whose East Asian Width is Wide (W) or Fullwidth (F) counts 2 and any other character 1 (`plan_common.width`, `shared/host/text-width.js`), and runs of white space count once. Without `asked`, it also refuses a title with words that go stale (next row), any rename while the title record (Title records, below) says `by` is `user`, and one within 24 hours of the record's `at` when `by` is `self` or `supervisor` |
| Words that go stale | A date (`2026-11-30` or `2026/11/30` with a year from 1900 to 2099, `2026年11月`, `11月30日`, a capitalised month's name with a day such as `Nov 30`), a percentage (a number before `%` or `％`, `百分之`), a progress word (`WIP` anywhere; `done`, `finished`, `unfinished`, `completed`, `in progress`, `已完成`, `进行中` and eight more Chinese ones (listed in `STALE` in `shared/plugin/hooks/plan_common.py`) only in brackets or set off at the start or end by a colon, a dash or a bar, so that `Show done rows` is kept), a fraction in brackets or `step 3 of 5`, or a check mark. |
| The word list | `blocked`, `waiting`, `pending`, `TODO`, `fixed` and `resolved` are not on the list. The list is `plan_common.STALE`; OpenCode Agent Plus keeps the same list for its `set_title` tool, whose request to its window can also carry `suggest`, answered `suggested` when the title is only recorded as a suggestion. |
| Reasons: width and words | The reasons, each given without its final full stop: `the title is <N> wide, over the limit of 32; shorten it. A CJK or full-width character or an emoji counts 2, any other character 1`; `the title has "<text>", a date, which goes stale; name the work instead` (or `a percentage`, `a progress word`, `a progress count`, `a progress mark`) |
| Reasons: who set the title | `the user named this conversation, so it keeps that title until they ask for another; suggest the new title in your reply instead`; `it renamed itself at <time> UTC; unless the user asks for a new title, it can be renamed again after <time> UTC` (`a supervisor renamed it` for a supervisor's rename), times written `YYYY-MM-DD HH:MM UTC` |
| Claiming | A window takes a request by renaming `<key>.json` to `<key>.claimed`; the one whose rename succeeds handles it. A window showing the conversation claims at once; the others give it 2 seconds and claim only if the request is still there |
| Checking | The window renames the conversation only when the conversation's own record (its transcript, or the calls the window saw it make) shows the command or tool call asking for that title; otherwise it refuses. It also refuses a title wider than 32 and, unless the request has `asked`, a rename the title record rules out: `by` `user`, or `self` or `supervisor` within 24 hours. |
| Checking `asked` | With `asked`, it renames only when the user's own latest message in the conversation before the call is no more than 30 minutes old; a message that begins `Sent by the supervisor ` does not count |
| Cleaning | Runs of white space become one space, the ends are trimmed, and marks the extensions draw (crown, envelope) are removed. The title is not cut. A title empty after cleaning is refused |
| Recording | Before renaming, the window records the new title in the conversation's title record (Title records, Renaming): `by` `self`, or `user` for a request with `asked` |
| Answer | `retitle/<key>.result.json`: `{ "format": 1, "key", "outcome", "reason", "title", "at" }`, `outcome` being `done`, `refused` or `failed`, `reason` `''` for `done`, and `title` the title set, or `''`. The window then removes `<key>.claimed` |
| Waiting | The requester reads the answer every 200 ms for 15 seconds and removes it once read. With none by then it renames `<key>.json` to `<key>.withdrawn`, removes it and reports `untaken`. When that rename fails, a window has the request, and the requester waits 10 seconds more before reporting `unclear` |
| Leftovers | A window removes files in `retitle/` older than 10 minutes |

## Title records

| Item | Rule |
| --- | --- |
| `<session id>.title.json` | Beside the conversation's plan (Plan files): who set the conversation's current title. `{ "format": 1, "title", "by", "at", "steward" }`. `title` is the title the extension last set or saw, without the marks it draws; `at` is when that title was set or first seen, in epoch milliseconds; `steward` is the supervisor's key (see Conversation keys and the supervisors' table) when `by` is `supervisor`, else `''`. For another agent's conversation (one not in Claude Code), the shared scripts in `shared/plugin/` take the plan's path from the supervisors' table, `stewards.json` |
| Who writes `title.json` | Only the extension that shows the conversation writes it, the whole file each time, to a temporary name that it then renames into place |
| `by` | `user`: Rename in Agent Plus's session list, a rename in the agent's own interface, a rename the user asked for (`asked`, or the `--said-at` option of `steward-relay.py`, a Claude Code supervisor's command described under Supervisors in any agent, which gives the time of the user's message), and any change the extension did not make and cannot place. `self`: the conversation's own rename (`retitle.py`, OpenCode's `set_title`). `supervisor`: a supervisor's `steward-relay.py --rename`. `extension`: a title the agent or the extension made, such as Claude Code's generated title, OpenCode's default title ("New session - <time>"), or a temporary title from the first message. A reader takes any other value as `user` |
| Renaming | The extension writes the new record first, then has the agent rename the conversation, and writes the earlier record back when the rename fails. Another window that lists the conversation in between then finds the new title already in the record |
| Reading a listing | A title that matches `title`, marks removed, leaves the record as it is. A different title is recorded by the agent's own account of it, with `at` set to when it was seen. A title the agent made is `extension`: Claude Code's `aiTitle`, or the first message before any title; a Codex name first seen within 10 minutes of the conversation's start that Codex Plus did not set; OpenCode's default title, or the one OpenCode gives in its place while the record still holds the default |
| Titles the user can set | `user`: Claude Code's `customTitle`, a Codex name that appears or changes later, any other OpenCode title this extension did not set, and anything else |
| A conversation with no record | The first time the extension sees it, it judges the title the same way (Reading a listing). It records `supervisor` only for a supervisor's rename it carried out itself (Actions, `'rename'`) |
| `<session id>.titling.json` | Beside the plan: the conversation's title suggestions and, for a supervisor, the latest rename or suggestion it made (`last` and `suggested` below). `{ "format": 1, "last": { "at", "kind", "key" }, "suggested": [{ "key", "from", "to", "why", "at" }] }`, times in epoch milliseconds, `key` a session id, or `<source id>:<session id>` for another agent's conversation. The shared scripts write it (`retitle.py`, `steward-relay.py`, and Codex Plus's `set_title` tool through `plan_common`), whole each time through a temporary file, like `title.json`. OpenCode Agent Plus writes it in the same shape for its conversations, whose `set_title` tool cannot run the shared scripts |
| `last` | A supervisor's latest rename (`kind` `rename`) or title suggestion (`kind` `suggest`), and the conversation it was for. A rename the user asked for is not recorded. `steward-relay.py --rename` and `--suggest-title` print a note when `last` is less than 30 minutes old, and still go ahead. Only a supervisor's record has a `last` |
| `suggested` | Each title suggestion: `from` the title then, `to` the suggested one, `why` the reason. A supervisor records its own with `steward-relay.py --suggest-title`; a conversation records its own with `retitle.py --suggest`, or with `set_title` and `suggest` in Codex Plus and OpenCode Agent Plus, `key` being its own session id. The same `to` for the same `key` is recorded once, and the newest 50 in the file are kept |

## The conversation in front

- Every change of editor tabs offers the active tab to each source's `sessionForTab`.
- A session id moves the work plan view to that conversation; `''` shows that source with no plan; anything else from every source leaves the view where it was.
- The sources are asked in the order they registered, and the work plan view follows the first that answers with a session id or `''`.
- A source registering is offered the tab in front there and then, whether or not another source holds the focus: that tab may belong to the registering source, opened before its extension had finished starting.
- A source unregistering gives up the focus, and the tab is offered again to the sources that are left, never back to the one going away.
- `onDidFocus` moves the view a moment later, if `isFocused` (when present) still says so. An empty `sessionId` clears the view only when it shows that source.
- The latest signal wins, counted in the order the signals arrived: a focus report acted on after the reader has changed tabs is dropped.

### `isFocused`

- A source with no reliable signal for a conversation in its own sidebar may answer from the last focus signal it saw: whether that signal was for this conversation.
- It must answer false once the active editor tab is a tab that is not its own. Otherwise the core, asking a moment after a report, pulls the view back to a conversation the reader has left.
- Answering false is never wrong in itself: the core then leaves the view where it is.

### Telling the core a tab's conversation is known now

- `sessionForTab` answers `''` for a tab of this source with no conversation yet, such as a new one before its first message.
- When that tab does have a conversation, the source fires `onDidFocus` with the new `sessionId`. The core offers the tab in front to every source again before it acts on the report, so the tab is picked up whether or not `isFocused` says yes.
- There may be no tab event to carry this: a tab keeps one object for its whole life, and VS Code fires nothing when only the conversation behind it changed. The core also asks a tab again on any tab event while the last answer for it was `''`, so a source that cannot fire `onDidFocus` then is not stuck.

## Answers

| Item | Rule |
| --- | --- |
| Folder | `~/.agent-work-plan/answers`, mode 0700, the same for every VS Code product and window of this user; made once a source is registered in a trusted window |
| Record | `<id>.json` with `format: 1`, `id` (the delivery's own id, see `deliveryId`), `sourceId`, `sessionId`, `row`, `text`, `at` (when the record was written, in epoch milliseconds); one record per answer. Records from `deliver()` omit `row`. A message between conversations carries `message: true`, and only a source that lists `'messages'` is handed it |
| Taking | Renaming `<id>.json` to `<id>.taken` in the same folder; only one window succeeds |
| Withdrawing | The sender withdraws an answer nobody took after 15 seconds by renaming `<id>.json` to `<id>.withdrawn` and removing it. On the way out it withdraws every one it sent that no window had taken |
| Too late to deliver | A receiving window throws away a record more than 15 seconds plus 5 seconds old rather than delivering it, and writes `notReceived` as its outcome in `<id>.result`, which the sender reads |
| `deliveryId` | The record's `id`, passed to `deliverAnswer`; a source asked twice with one id types it once |
| Newer `format`, or no usable `sourceId` | Not taken |

| `outcome` | Meaning | The Answer view |
| --- | --- | --- |
| `submitted` | The conversation has it as a message | Clears the draft |
| `drafted` | It is in the conversation's input box, not sent; `reason` can say why | Keeps the draft; says to press Enter there |
| `notReceived` | It did not get there; `reason` says why | Keeps the draft; copies the answer to the clipboard |
| `uncertain` | Handed over with no outcome within 20 seconds of being taken, or the source cannot tell | Keeps the draft; says to look before sending again; no clipboard copy |

- `submitted` clears the draft only while the Answer view's box still holds the text that was sent; anything typed while the answer was on its way is kept.
- A row that stopped asking takes no answer: the view says so instead. A row now asking something else keeps its draft and drops the outcome of the question before it.
- A draft from `answerDraft()` is sent like one the user typed, in the same message that names the row and its question.

- A timeout after a window took the answer is `uncertain`, never a failure: the answer may still arrive.
- A message sent through `deliver()` gets the same outcomes, given to its caller: nothing is shown in the Answer view and nothing is put on the clipboard.
- Send is disabled for a question while its answer is on the way.
- The folder is read when it changes, on a 2 second interval of its own while a registered source could take an answer or a `deliver()` call waits for its outcome, and on `onDidFocus` and `onDidChangeConversations` from any source.

### An answer to a conversation that is not running

| Item | Rule |
| --- | --- |
| Which questions | If the conversation is not running and its plan row still asks the question (see `questions` under The summary), the Answer view accepts an answer unless the window is in Restricted Mode. Before Send, if there is no outcome to show, the Answer view's status line reads `Not running. Send opens the conversation first, then sends the answer.` |
| Leaving the Conversations view | A question can already be in the Answer view when its conversation leaves the Conversations view. The Conversations view drops a stopped conversation when its plan file was last written more than 7 days ago. A conversation also leaves the view if its `cwd` is outside this window's workspace folders or its source no longer lists it. The core then reads the question's row from the conversation's plan. |
| Opening here | On Send, this window reveals the conversation if it already shows it. If this window's session list has a row for the conversation and no other VS Code window shows it, this window opens it as a click on that row would, using the session list's `'open'` action (see Actions under Session list) without a notification. While the conversation opens, Send is disabled and the line reads `Opening the conversation. The answer goes once the conversation can take messages...`. |
| Asking another window | If this window can neither reveal nor open the conversation, it asks the other VS Code windows on this machine to open it. It writes `<request>.json` in `open/` under the shared folder with `format: 2`, `kind: 'answer'` and the same fields as a request to bring a conversation to the front: `at`, `from`, `sourceId`, `sessionId`, `title`, `cwd`. `from` is the asking window's id, as in `attention/<window>.json`. An older Agent Plus reads only `format: 1` and leaves the request alone. |
| Taking the request | A window can take the request if it shows the conversation or would open it under the "Opening here" rule. It renames the request to `<request>.taken` and reveals or opens the conversation the same way, without coming to the front. If no window takes the request within 5 seconds, the asking window renames it to `<request>.gone`. If a window takes it, the asking window waits up to 125 more seconds for `<request>.done` (see Ready to take messages). |
| Ready to take messages | The window that reveals or opens the conversation checks the source's `canDeliver` every 250 ms for up to 120 seconds. A window that took a request writes `<request>.done` with `{ format: 2, at, by, ready, reason, opened, shown }` when the conversation can take messages or the attempt fails; `by` is its own window id, `opened` is `true` once the conversation is open in that window, and `shown` is `true` when that window already showed it before the request. When `<request>.done` has no `opened` or `shown`, as from an earlier build, they read as `ready` and `false`. The window where Send was clicked checks readiness locally or reads it from `<request>.done`. If the conversation is ready, that window checks that the plan row still asks the same question, then sends the answer through the answers folder as usual. |
| Not sent | When a step in this table fails, the line reads `Not sent: <reason>. Copied to the clipboard.` The draft stays in the box. |
| Reasons when no window took the request | The reason says that no VS Code window on this machine has the conversation's project open. If another window's session list has a row for the conversation (see `archive()` under What the core tells sources), the reason instead names that window's project and says the window may be running an older Agent Plus and should be reloaded. |

## Messages between conversations

A conversation can ask which other conversations it can reach and send a message to one of them. The core chooses between a native channel and Agent Plus's channel (`agent-plus`); a native channel is one the agents have of their own, such as Claude Code's `SendMessage`. To send a message, the conversation's agent uses `message.py` or its own tool to write a request file in `messages/` in the shared folder (see Requests), and a VS Code window where the sender's source is registered takes the request. The window has the sender's source confirm the request through `madeRequest`, then chooses the channel.

If a native channel qualifies (see Choosing the channel), the window's answer to the request tells the sender's model how to send the message there, and the core sends nothing. If `agent-plus` does, the window counts the message against the limit for the pair (see Messages in a row), then passes it to `deliver()` with the first line that names the sender (see The first line).

### Taking part

| Item | Rule |
| --- | --- |
| Core and source features | With the core feature `'messages'`, the core takes requests and reads the source members `messaging` and `madeRequest` for sources that list `'messages'` in their own `features`. `confirmRequest()` also reads `madeRequest` of a source that lists `'supervise'` (see Supervisors in any agent). |
| `messaging` | The object is `{ generic, channels, addressOf(channelId, sessionId), instructionFor(channelId, address) }`. A missing part or one that throws when read or called counts as absent. A non-string answer from either method counts as `''`. |
| `generic` | Set to `true` when the source has given its model the shared command or tool that writes requests to send on `agent-plus`. |
| `channels` | List native channels in order of preference, each as `{ id, send, receive, reach }`. `id` is a usable id (see Ids under Timing and limits) other than `agent-plus`. `send` and `receive` are booleans. `reach` is `'machine'` for this machine or `'remote'` for other machines. The core reads at most 16 entries and skips an entry with any other `reach` or an `id` that appeared earlier in the list. |
| `addressOf(channelId, sessionId)` | Return the address a sender uses for this source's conversation on the channel, at most 500 characters. Return `''` if the conversation cannot be reached there now. |
| `instructionFor(channelId, address)` | Return one sentence telling this source's model how to send to `address` on the channel, at most 1000 characters. |
| `madeRequest(sessionId, kind, text, details)` | The core calls it only for `kind` `'send'`. Check the conversation's own record: its transcript or the calls the window saw it make must show the command or tool call with that text. `details` is `{ to, at, via }` from the request (see Requests). Return `true` or a Promise of `true` to confirm. The core refuses the request on any other answer, a rejection or a throw, or when no answer comes within 10 seconds. A source without `madeRequest` cannot send. |
| Receiving on `agent-plus` | A participating source also needs `canDeliver` and `deliverAnswer` (see Answers). The source reads its agent's settings on its own side and submits the message as input (`submitted`), puts it in the input box (`drafted`, with a reason such as that its tools run unasked) or refuses it (`notReceived` with a reason). |

### Choosing the channel

| Item | Rule |
| --- | --- |
| Native channel | For a message from A to B, choose the first channel in A's `channels` where A has `send`, B's source has `receive` for the same `id`, and both have `reach: 'machine'`. B's `addressOf` must give an address and A's `instructionFor` must give a sentence for it. The core gives A's model that sentence and sends nothing on the channel. A channel with `reach: 'remote'` is never chosen in this version. |
| `agent-plus` | If no native channel qualifies, choose `agent-plus` when A's source has `generic` set to `true` and B's source receives on it (see Receiving on `agent-plus` under Taking part). If B's source is not registered in the choosing window, it counts as receiving on `agent-plus`; the window showing B checks its source (see When a message does not get there). |
| No channel | If neither channel qualifies, give a reason naming the extension that cannot take part. |
| Native delivery failure | The native channel tells its sender when it cannot deliver. The core does not send the message on `agent-plus` instead. |

### Requests

| Item | Rule |
| --- | --- |
| Folder | Requests and answers go in `messages/` in the shared folder (`~/.agent-work-plan/messages`, mode `0700`). |
| Writer | `request_message()` in `shared/plugin/hooks/messaging.py` writes the request. `shared/plugin/hooks/message.py` calls it for agents whose shell commands get the conversation's id in an environment variable (`CLAUDE_CODE_SESSION_ID` in Claude Code, `CODEX_THREAD_ID` in Codex). An agent's own tool can also call `request_message()`. |
| Request | `<key>.json` holds `{ format: 1, key, kind, from: { sourceId, sessionId }, to, text, at, via }`. Pick a new `key` of 12 to 40 characters from `0-9a-z` for each request. `kind` is `send` or `list`; a `list` request has no `to` or `text`. `from` identifies the sender; `sourceId` is the sender's source `id`. `at` is the write time in epoch milliseconds. `via` is `command` or `tool`. |
| `send` fields | `to` is the receiver's key, `<sourceId>:<sessionId>`, split at the first colon. `text` must be nonempty and at most 19000 characters so that the first line and text fit in the 20000 characters `deliver()` takes. |
| Taking a request | Only a trusted window with the sender's source registered and participating can take the request (see Taking part). A window showing the sender takes it at once; other eligible windows can take it 2 seconds after `at`. The window that renames `<key>.json` to `<key>.claimed` handles it. A window removes a request that no window has taken after 20 seconds, without answering it. |
| Handling `send` | Check the `to` key, reject a send to the sender itself, and check `text` against the `send` fields rule. Ask the sender's source to confirm with `madeRequest`, then choose the channel. For `agent-plus`, count the message (see Messages in a row) and call `deliver()` with the first line and text. Set `message: true` in the `answers/` record that `deliver()` writes. |
| Handling `list` | Skip `madeRequest`. Return up to 100 conversations other than the sender that are running or shown in a VS Code window. Use the source lists of the window that takes the request (machine-wide for a source with `listAllConversations()`) and every window's attention file. Put conversations shown in a window first, then order by most recent activity. |
| List entry | Each entry is `{ key, title, agent, open, running, channel, instruction, reason }`. `key` is the conversation's `<sourceId>:<sessionId>`, the `to` of a `send`; `agent` is the source's label; `open` says whether a window shows the conversation. `channel` is `agent-plus`, a native channel's id or `''` with a `reason` when no channel reaches it. Give `instruction` for a native channel; `instruction` and `reason` are left out when they do not apply. |
| Answer | Write `<key>.result.json` as `{ format: 1, key, at, outcome, reason }` with the fields for its outcome, then remove `<key>.claimed`. |
| `send` answer | For `submitted`, `drafted`, `notReceived` or `uncertain` from `deliver()`, include `to`, `title` (the receiver's), `count` (messages in a row, this one included except after `notReceived`) and `max` (the `agentPlus.messages.maxInARow` setting). For `native`, include `channel`, `instruction`, `to` and `title`. For `refused`, give the `reason`; include `count` and `max` when the pair is at its limit. |
| `list` answer | Set `outcome` to `listed` and include `conversations` and `max`. |
| Waiting | The requester reads the answer every 200 ms and removes it once read. If no window has taken the request after 15 seconds, the requester renames `<key>.json` to `<key>.withdrawn` and removes it. Once a window has taken the request, the requester waits up to 50 seconds more. Both waits are parameters of `request_message()`; see When a message does not get there for the timeout outcomes. |
| Leftovers | A window removes files in `messages/` older than 10 minutes, except `pairs.json` (see Messages in a row). |

### The first line

| Item | Rule |
| --- | --- |
| Message on `agent-plus` | Send `Message from "<title>" (<sourceId>:<sessionId>), not from the user:`, a newline, then `text`. |
| Title | Use the sender's title as the window that takes the request knows it. Remove the marks the extensions draw (crown, bell, envelope and hourglass, as `src/title-marks.js` lists them), each with any variation selector (U+FE0E or U+FE0F) after it. Replace control characters and line breaks with spaces and `"` with `'`. Collapse runs of spaces to one, trim the ends and cut to 200 code points. Use the session id if the title is empty, with its control characters, line breaks and `"` replaced the same way. |
| Sender ids | `sourceId` is 1 to 64 characters from `A-Za-z0-9._-`. `sessionId` is 1 to 200 code points with no control characters and no space at either end. The core refuses a message from a sender whose ids do not fit. |
| Parsing | `parse()` in `src/message-line.js` and `parse_line()` in `shared/plugin/hooks/messaging.py` match the whole line by the same rules. They allow one carriage return at the end and a title of 0 to 200 code points with no `"` or control character. The prefix `Message from` alone does not match. `build/sync-shared.js` copies `src/message-line.js` into each feature extension. |
| Feature extensions | Use the parsed line to draw the message as one from another conversation. Report `lastTurnByUser` as `false` for a turn the message started and exclude the message from `lastUserAt`. |
| Prompt hook | `shared/plugin/hooks/tell-message-from.py` checks the prompt that starts a turn. When it contains a matching line, the hook adds a note telling the model that the message is not the user's and how to reply. |

### Messages in a row

| Item | Rule |
| --- | --- |
| Setting | `agentPlus.messages.maxInARow` is an integer of at least 1, with a default of 5. It limits how many messages two conversations can send each other, on `agent-plus` and through Claude Code's `SendMessage`. Messages in both directions count toward the limit until the user writes in either conversation and the count starts again. |
| Pair record | `messages/pairs.json` holds `{ format: 1, max, pairs: [{ a, b, n, reset, at }] }`. Each window writes the current setting to `max` when it starts taking requests and when the setting changes. `a` and `b` are the two conversation keys in either order. `n` counts messages since `reset`, the latest user message time counted for either conversation. `at` is the pair's last send time. Both times are epoch milliseconds. |
| Retention and locking | Keep a pair for 7 days after its last message and keep at most 1000 pairs. Write the whole file under the directory lock `pairs.json.lock`. Clear a lock older than 10 seconds; a writer waits at most 2 seconds for it. |
| User message time | Take `lastUserAt` from the sources' lists and the attention files (see Notifications). Each source leaves out messages from other conversations (see The first line). The user's own messages, a supervisor's messages sent for the user and answers from the Answer view count. |
| Counting | Take the later `lastUserAt` of the two conversations. If it is later than `reset`, set `n` to 0 and `reset` to that time. If `n` is already `max` or more, refuse the message. Otherwise increment `n` by one. |
| `agent-plus` | Count before calling `deliver()`. Undo the increment for a `notReceived` outcome. |
| `SendMessage` | `shared/plugin/claude/steward-send-guard.py` counts each call that names exactly one other Claude Code session: a running one by the name in its `~/.claude/sessions/` record or by `uds:` and the path of its messaging socket, or any one by its session id. It uses keys of the form `claude-code:<session id>` and denies a call over the limit. It takes the later `lastUserAt` of the two conversations from the attention files and their transcripts, reading a transcript as `steward-peek.py --said` does (see User message time, and `supervise_peek` under Supervisor tools). |
| Refusal at the limit | `this conversation and "<title>" have sent each other <n> messages in a row since the user last wrote in either of them. The limit is the agentPlus.messages.maxInARow setting, now <max>` |

### When a message does not get there

| Item | Rule |
| --- | --- |
| Receiver is not open in any VS Code window | `deliver()` answers `notReceived` when no window takes the delivery within 15 seconds. The message is not kept and the conversation is not opened. |
| Receiver is waiting for its user | If the receiver is waiting for tool approval or an answer to a question, its source returns `notReceived` with a reason. |
| Receiver's source does not list `'messages'` | The window showing the receiver answers `notReceived` and says its extension does not take messages from other conversations. |
| Request timeout | The requester reports `untaken` if no window took the request, or `unclear` if a window took it and gave no answer. The Waiting row under Requests gives both waits. |
| Restricted Mode | The window takes no requests. |

## Supervisors in any agent

A supervisor is a Claude Code, Codex or OpenCode conversation the user has given other conversations to look after. Claude Code Plus writes the supervisors' table, `stewards.json`, and its VS Code windows take and carry out supervisors' requests.

A Codex or OpenCode supervisor makes a request with one of its agent's supervisor tools, and a Claude Code supervisor with `steward-relay.py`. A request to pass a message on, rename a conversation, change the supervisor's list, take a conversation over or hand one over goes to one of the four shared Python functions in `supervising.py`. The function first checks what it can from the supervisors' table, such as whether another supervisor leads the conversation, and writes nothing if a check fails; otherwise, it writes the request to `relay/` in the Claude Code Plus plugin data folder, with the caller's key (see Conversation keys and the supervisors' table) and the call as the tool or command received it.

A Claude Code Plus window takes the request and confirms that the supervisor made the call: it checks a Claude Code supervisor's transcript or, for any other supervisor, calls Agent Plus's `confirmRequest()`, which asks the supervisor's own source. The window carries out the request and writes its answer beside it.

### Taking part

| Item | Rule |
| --- | --- |
| Source feature `'supervise'` | The source gives its model the supervisor skill (`shared/plugin/skills/supervisor/SKILL.md`, which `sync-shared.js` fills in from the agent's `supervisor-skill.txt`) and the six tools in Supervisor tools. Its `madeRequest` recognises `relay`, `manage`, `take-lead` and `hand-over` (see Confirming a request). |
| Core feature `'supervise'` | An entry of `allConversations()` has `supervises: true` when its source lists `'supervise'` in its `features`. The field is absent otherwise. |
| Core feature `'confirmRequest'` | The core provides `confirmRequest(sourceId, sessionId, kind, text, details)`. Only extensions that depend on Agent Plus call it: Claude Code Plus calls it for a supervisor other than a Claude Code conversation (see Confirming a request). |
| Codex and OpenCode supervisors | Claude Code Plus must be installed on the machine and open in a VS Code window. Without such a window, a request that passes the shared functions' checks comes back `untaken`, and the `reason` says so. |

### Conversation keys and the supervisors' table

| Item | Rule |
| --- | --- |
| Claude Code key | A Claude Code conversation's key is its bare session id, a lowercase UUID, whether the conversation supervises or is looked after. |
| Other agents' keys | The key is `<sourceId>:<sessionId>` for both supervisors and conversations they look after. `sourceId` matches `[a-z0-9][a-z0-9-]{0,63}`. `sessionId` matches `[A-Za-z0-9][A-Za-z0-9_-]{0,199}` and keeps its letter case. |
| Source ids | `SOURCE_ID` in each agent's `plan_agent.py` (`shared/plugin/<agent>/plan_agent.py`) is `claude-code` for Claude Code Plus, `codex` for Codex Plus and `opencode-plus` for OpenCode Agent Plus. |
| `stewards.json` | Its layout is described at the top of `shared/plugin/claude/steward_table.py`. In version `5`, each key of `stewards` and each `lead`, `was`, `pending.to` and `tell.from` in `leads` can be a bare id or `<sourceId>:<sessionId>`, and so can both keys in each `"<supervisor key> <conversation key>"` entry of `tickets`. |
| Table reader | `shared/plugin/claude/steward_table.py` reads versions `5` and `4` and never writes the table. `steward_table.OTHER_SOURCES` is `("opencode-plus", "codex")`; conversations from either source can be looked after. A table older than version `5` comes from a build that knew no Codex conversations, so its `all`, the supervisor's "All, including new ones" switch, does not cover one; a Codex conversation on a supervisor's list still counts. |
| File names | `steward_table.file_name(key)` leaves a bare id unchanged and replaces `:` with `__` in any other key: `codex:abc` gives `codex__abc`. Windows does not allow `:` in a file name. A source id uses only `[a-z0-9-]` and has no underscore, so the first `__` is unambiguously the separator. No key is ever derived from a file name. |

### Supervisor tools

| Item | Rule |
| --- | --- |
| Tool names | The Codex Plus `work_plan` Model Context Protocol (MCP) server and the OpenCode Agent Plus plugin provide `supervise_list`, `supervise_peek`, `supervise_relay`, `supervise_manage`, `supervise_take_lead` and `supervise_hand_over`. The four request tools take the parameters listed under Supervisor request kinds. |
| `supervise_list` | Lists the conversations the supervisor looks after and their states from local files, with `steward.py --key <supervisor key> --list`. It records nothing, so the list `steward.py` adds to the next turn (see Shared functions) still reports every change since the turn before. |
| `supervise_peek` | Takes a conversation's key (see Conversation keys and the supervisors' table) in its `key` parameter and reads that conversation's latest reply, or with `said` true the user's latest messages there. `said` defaults to `false`. Neither `supervise_list` nor `supervise_peek` writes a request or goes through a request check. |
| Caller key | Each tool passes its caller's key to the shared functions. Codex builds `codex:<thread>` from the tool's `thread` parameter. OpenCode builds `opencode-plus:<sessionID>` from its session id, which starts with `ses_`. Neither takes the key from an environment variable. |
| Claude Code commands | A Claude Code supervisor uses `steward-relay.py` and `steward-peek.py`. `steward-relay.py` takes its caller key from `CLAUDE_CODE_SESSION_ID` and passes `'command'` as `via` (see Supervisor requests) to the shared functions. |
| Claude Code supervisors only | A Claude Code Plus window refuses the `steward-relay.py` actions `--open`, `--resume`, `--close`, `--archive`, `--transfer` and `--draft` from a supervisor that is a Codex or OpenCode conversation, and the shared functions do not offer them. A Claude Code supervisor can use `--resume`, `--close` and `--archive` on a Codex or OpenCode Agent Plus conversation as well (see Another agent's conversation under Supervisor requests). `--transfer` moves conversations from this supervisor's list to another Claude Code conversation, which then leads them. With `--auto`, it moves exactly one conversation to another conversation that is already a supervisor, without the user's request. The supervisor's "New conversations" switch (see `manage` under Supervisor request kinds) must have added the conversation being moved, and the user must not have ticked, unticked or moved it since. `stewards.json` lists these conversations in `byNew`. The request carries `auto: true` and the moving supervisor's reason in `text`. `--draft` suggests an answer in the Answer view. |

### Shared functions

Claude Code Plus, Codex Plus and OpenCode Agent Plus each copy the Python functions in `shared/plugin/hooks/`. Supervisor request kinds gives the parameters of each request, and Supervisor requests gives the two waits.

| Item | Rule |
| --- | --- |
| `supervising.py` | Writes requests through the four functions below. `data` is Claude Code Plus's plugin data folder, `steward_table.claude_data_dir()` when `None`. Each returns a dict with at least `outcome` and `reason` and passes back the window's answer unchanged. `succeeded(result, kind)` says whether the request was carried out. |
| `request_relay(caller, to, text, action="send", asked=False, via="tool", data=None, wait=15.0, claimed_wait=50.0, said_at=None)` | Writes a `relay` request. `said_at`, the time of the user's message that asked for the rename in epoch milliseconds, is for `steward-relay.py --said-at` only and puts `saidAt` in the request. |
| `request_manage(caller, op, key="", value="", via="tool", data=None, wait=15.0, claimed_wait=25.0)` | Writes a `manage` request. |
| `request_take_lead(caller, key, ask=False, via="tool", data=None, wait=15.0, claimed_wait=25.0)` | Writes a `take-lead` request. |
| `request_hand_over(caller, key, text, via="tool", data=None, wait=15.0, claimed_wait=25.0)` | Writes a `hand-over` request. |
| `describe(result, kind)` | Turns the result into text for the model: one line, or more when a reminder or the user's words go with it. |
| `peek(caller, key, said=False, data=None)` | In `peeking.py`, reads the transcript for a Claude Code conversation. For another agent's conversation, it reads `<plan>.reply.json` next to the plan's path, even if the plan does not yet exist. It uses only the plan path in `paths` in the supervisors' table. |
| `shared/plugin/claude/steward.py` | Supplies the list, added to each turn, of the conversations the supervisor looks after. It reads a Claude Code conversation's state from Claude Code's session records, which also show a conversation that is not running. Another agent's conversation's state comes from Agent Plus's attention files. With `--key <supervisor key>`, it prints plain text, which the agent's tool or hook adds to the turn. Without `--key`, it takes the Claude Code session id from the hook's input and prints its hook output. |

### Supervisor requests

| Item | Rule |
| --- | --- |
| Folder | `steward-relay.py` and the shared functions write to `relay/` in Claude Code Plus's plugin data folder: `<CLAUDE_CONFIG_DIR or ~/.claude>/plugins/data/agent-work-plan-claude-code-extras/relay/`. `steward_table.claude_data_dir()` gives the data folder. Claude Code Plus's `src/relay.js` watches `relay/`. |
| Request | `<id>.v4.json` holds `{ id, action, to, text, at, seq, steward, term, ask?, asked?, saidAt?, source? }`. `at` is when the request was written, in epoch milliseconds. `seq` numbers requests sent to the conversation named by `to`. Each change of lead increases the conversation's `term` under `leads` in `stewards.json` by one, and `term` in the request carries that value. When a request renames, closes or resumes another agent's conversation, `source` holds that conversation's source id. For `ask` and `asked`, see `take-lead` and `relay` under Supervisor request kinds. `action` is `send` or `rename` for `relay`, `take`, `drop`, `all` or `new` for `manage`, or `take-lead` or `hand-over` (see Supervisor request kinds). Each request a shared function writes, including one from `steward-relay.py`, also has `caller`, `via` and `call`. |
| `caller` | The caller's key has the same value as `steward`. Claude Code Plus checks a bare id against the caller's transcript and calls `confirmRequest()` for a caller with a `<sourceId>:<sessionId>` key. |
| `via` | `'command'` for a command line or `'tool'` for a Codex MCP tool or an OpenCode plugin tool. |
| `call` | `{ tool, text, ... }` holds the parameters in Supervisor request kinds as the tool or command receives them, with defaults filled in. Claude Code Plus builds the `text` and `details` arguments of `confirmRequest()` from `call` and adds the request's `at` and `via` to `details`. |
| The user's word | For a caller other than a Claude Code conversation, the window reads only the caller's `lastUserAt` in Agent Plus's attention files, never a message. A list change (`take`, `drop`, `all` or `new`) and a user-requested rename (the request has `asked: true` and no `saidAt`) are refused when the caller has no `lastUserAt` or it is more than 30 minutes before the request's `at`. For the user's answer to a `take-lead` question, `lastUserAt` must be later than the question. For a Claude Code caller, the window reads its transcript instead. |
| Answer | `<id>.result.json` holds `{ outcome, reason, ... }` in the same format as the answer to `steward-relay.py`. `succeeded(result, kind)` in `supervising.py` (see Shared functions) says whether the request was carried out. |
| Another agent's conversation | `steward-relay.py --close`, `--resume` and `--archive` also take the key of a Codex or OpenCode Agent Plus conversation. The window that shows the supervisor takes the request. When `action` is `'close'` or `'resume'`, `to` is that key (for an archive, see Archiving another agent's conversation). All three requests also have `id`, `text` (`''` except for a resume with a message), `at`, `seq`, `steward` and `term` as above |
| Closing another agent's conversation | The window handles `{ action: 'close', to, source, confirmed }` by calling `closeConversation({ sourceId, sessionId, confirmed })`; the request includes `confirmed: true` only with `--confirmed`. It reports `closed` as `submitted`, `notShown` as `notReceived` and `busy` as `refused` with the reason `busy: <the reason>; ask the user, and run --close --confirmed if they still want it closed`; it returns `refused`, `failed` and `uncertain` unchanged |
| Resuming another agent's conversation | For `{ action: 'resume', to, source, text }` (`text` is `''` without a message), the window calls `resumeConversation({ sourceId, sessionId, text, title, cwd })`; `steward-relay.py` skips the search for the conversation's folder that it makes for a Claude Code conversation, and waits up to 110 seconds for the answer, as for a Claude Code resume. The window reports `opened` as `submitted` with `opened: true`, `notOpened` as `notReceived` and `alreadyOpen` as `refused`, with a reason saying that a window already shows the conversation, so a plain message reaches it; it returns other outcomes unchanged with `opened` |
| Archiving another agent's conversation | For `{ action: 'archive', to, ids, terms }`, the window calls `archive()` (see What the core tells sources) once per source; `ids` holds Claude Code session ids and `<sourceId>:<sessionId>` keys together, `to` is the first entry in `ids` and `term` its lead term, and `terms` maps each entry to its lead term. For each entry in `ids`, the window's answer includes one `{ sessionId, outcome, reason, title }` in `results`, with `sessionId` set to that entry |
| Waiting for a window | If no window has taken the request after `wait` seconds (default `15`), the requester deletes `<id>.v4.json` and reports `untaken`. If the delete fails because a window took the request just then, the requester waits for its answer as the next row says. |
| Waiting for an answer | Once a window takes the request, the requester waits up to `claimed_wait` seconds more (default `50` for `request_relay`, `25` for the other three functions). It reports `unclear` if no answer arrives in time. |
| Errors before a window takes the request | The requester returns `refused` if a check fails before it writes the request, with the same reasons as `steward-relay.py`; for `via` `'tool'` the reasons name the tools instead of the script's flags. It returns `already` for a take-lead when the caller already leads the conversation or it is being handed to the caller, and `failed` if it cannot write the request. |

### Confirming a request

| Item | Rule |
| --- | --- |
| `confirmRequest(sourceId, sessionId, kind, text, details)` | Returns `Promise<boolean>` and never rejects. It resolves to `true` only when every rule below holds. |
| Window and source | The window is outside Restricted Mode. A source with id `sourceId` is registered in that window, lists `'supervise'` in its `features` and has `madeRequest`. |
| Arguments | `sourceId` and `sessionId` are usable ids (see Ids in Timing and limits). `kind` is `relay`, `manage`, `take-lead` or `hand-over`. `text` is a string of at most 20000 characters and may be `''`. `details` is a plain object. |
| Copy of `details` | The core passes `madeRequest` a frozen shallow copy of `details` that keeps only fields whose values are strings, finite numbers or booleans. |
| Source's answer | `madeRequest(sessionId, kind, text, details)` returns `true` or a `Promise` that resolves to `true` within 10 seconds. |

### Supervisor request kinds

| Item | Rule |
| --- | --- |
| Recorded call | The conversation's own record contains a call of the tool for `kind` made in the 5 minutes before `details.at`. `details.at` is the time the request was written in epoch milliseconds. `details.via` is `'tool'` or `'command'` as in Supervisor requests. |
| Parameter match | `text` and each field of `details` other than `at` and `via` match the parameters of the same names in the recorded call, with the defaults below for omitted parameters. Strings match exactly. |
| As given | The shared Python functions write the parameters they receive into `call` without changing letter case or trimming white space. |

| `kind` | Tool | `text` | `details` other than `at` and `via` |
| --- | --- | --- | --- |
| `relay` | `supervise_relay` | The tool's `text` parameter: the words to pass on (action `send`) or the new title (action `rename`). | `to`: the conversation's key or bare id. `action`: `'send'` (the default) or `'rename'`. `asked`: boolean, default `false`; `true` only when the user asked for the rename. |
| `manage` | `supervise_manage` | `''` (the tool has no `text` parameter). | `op`: `'take'`, `'drop'`, `'all'` (the "All, including new ones" switch) or `'new'` (the "New conversations" switch). `key`: for `take` and `drop`, the conversation's key, bare id or exact title; for `all` and `new`, `''`. `value`: for `all` and `new`, `'on'` or `'off'`; for `take` and `drop`, `''`. |
| `take-lead` | `supervise_take_lead` | `''` | `key`: the conversation's key or bare id. `ask`: boolean, default `false`; `true` makes the window reply with a question for the user before the supervisor takes the conversation over. |
| `hand-over` | `supervise_hand_over` | The tool's `text` parameter: a short note for the conversation being handed over. | `key`: the conversation's key or bare id. |

### The supervisor's first line

| Item | Rule |
| --- | --- |
| Message sent for the user | The first line is `Sent by the supervisor "<title>" (<key>) for the user:`. `<key>` is the supervisor's bare session id for Claude Code or `<sourceId>:<sessionId>` for another agent. |
| Title | The title follows the `cleanTitle` rules in `src/message-line.js` (see Messages between conversations). Remove the crown, bell, envelope and hourglass marks with their variation selectors. Replace control characters and line breaks with spaces and `"` with `'`. Collapse runs of spaces to one, trim the ends and cut to 200 code points. If the cleaned title is empty or equals the key, omit `"<title>" `, including the space after the quoted title. |
| Parsing | Match the whole line against `Sent by the (supervisor\|steward) (?:"(.*)" )?\((<key>)\) for the user:`, allowing trailing white space and an optional final carriage return. Letters outside the title and the key match in any case. Take a UUID in lowercase. For `<sourceId>:<sessionId>`, the source id must be lowercase and the session id keeps its case. |
| Python | `shared/plugin/hooks/supervisor_line.py` provides `first_line(title, key)`, `parse_line(line)`, `sender_of(text)` and `body_of(text)`. `parse_line(line)` returns `{key, title, sourceId, sessionId}` or `None`. `sender_of(text)` parses the first line after leading white space. |
| JavaScript | `src/supervisor-line.js` follows the same rules as `shared/plugin/hooks/supervisor_line.py`. It provides `firstLine({ title, key })`, `parse(line)`, `senderOf(text)` and `bodyOf(text)`. `build/sync-shared.js` copies it into each feature extension. |

### Notices and hand-offs

| Item | Rule |
| --- | --- |
| Delivery | A supervisor whose source lists `'supervise'` receives notices and hand-offs through `deliver()` (see Answers). A notice starts with `Supervisor notice from <extension name>, not a message from the user`. A hand-off starts with `Handoff from `. |
| User message time | When a delivery's first line starts with `Supervisor notice from `, `Steward notice from ` (older builds) or `Handoff from `, the source does not count it as the user's words: it reports `lastTurnByUser: false` for the turn it starts and leaves it out of `lastUserAt`. |
| Permission prompts | Only a notice or hand-off that an extension's own code sends with `deliver()` goes straight into a supervisor conversation that bypasses permission prompts. Anything from a request folder, including text that starts with `Supervisor notice from`, follows the holding rules in Messages between conversations. |

## Writing about a row

| Item | Rule |
| --- | --- |
| The pen | A pen button appears at the end of each Work plan row only while the source of the current conversation lists `'prefill'` in its `features`. Its tooltip is the command's title, in VS Code's display language. A click runs `agentPlus.writeAboutRow`, which is not in the command palette. Clicking a question row itself, rather than its pen, still opens its question in the Answer view |
| Text | `关于第 N 行（标题）：` when VS Code's display language is Chinese, and `About row N (title): ` for English and for every language the core has no strings for. N is the row's number as the view shows it, such as `2.1`. A title longer than 80 characters is cut to 79 and an ellipsis. `text` is at most 2,000 characters |
| `prefill(sessionId, text)` | The core calls this method on the source of the conversation whose plan is open in the Work plan view. If no tab or view in this window shows the conversation, the source opens it here as it would any other conversation. The source brings it to the front in this window and puts `text` in its message box without sending it. If the box already contains the user's text, the source appends `text`, inserting a space unless the existing text ends in white space. If the source cannot append, it returns `notReceived` and leaves the box unchanged. The box has the focus, with the cursor after `text` |
| Outcomes | `drafted`: `text` is in the box. `notReceived` with a `reason`: it is not, and nothing was changed. `uncertain`: the source put it there but could not tell whether it arrived. The source answers within 10 seconds and never rejects. The core treats a late answer as `uncertain`. If the source rejects, throws or returns an unknown outcome, the core treats the result as `notReceived`. |
| When it is not `drafted` | The core puts `text` on the clipboard and shows a notification: the `reason` for `notReceived`, or that it could not tell for `uncertain`. If the clipboard cannot be written, the notification gives `text` itself |
| Restricted Mode | No pen: as with answers, nothing is typed into a conversation there, and `prefill` is not called |

## Plan bar

The core provides the plan summary, a page fragment that draws the plan bar, and two commands for clicks. The bar shows the summary for the conversation in the panel just above the agent's input box. Claude Code Plus draws it in Claude Code's panel and Codex Plus in the Codex page. Each feature extension owns its setting for turning the bar off; in Claude Code Plus it is `claudeCodePlus.show.planBar`.

### The summary

- Plan order is file order, with parents before their children.
- `number` comes from the row's place in the file, as in the Work plan view: `1`, `2.1.1`.
- An open row is a counted row (see `total`) that is not `done`.

| Field | Meaning |
|---|---|
| `total` | Number of counted rows. Excludes rows in `dropped`, rows in states this version of the core does not know, archived rows, and all rows under archived rows. |
| `done` | Number of counted rows in `done`. |
| `counts` | `{ discussing, todo, doing, waiting, parked, done }`: number of counted rows in each state. |
| `current` | `{ number, title, state, dim }` or `null`. The deepest `doing` row; plan order breaks ties. `null` when no row is `doing`. `dim`, which would draw the row in grey (see Contents, left to right), is always `false`; it is kept so that a bar written for an older core still reads the field. |
| `allDone` | `true` when no row is open and no row outside an archived subtree is in a state this version of the core does not know. This includes `total` of `0` when every row is archived or `dropped`. |
| `questions` | Number of rows waiting for the user's answer: rows in `waiting` or `discussing` with `waitingOn: user`. If any of those questions was asked after `lastUserAt`, the time of the user's last message, the conversation gets a red dot or ring in the session list (see Activity dots). It still counts toward the status bar's `N conversations need you` after its turn ends or the conversation stops. If a stopped conversation is open in no window or terminal, the session list reads its plan only if the conversation was active in the last 14 days. Without `lastUserAt` from the source, `questions` still counts the rows, but no plan question gives the conversation a dot or counts toward `N conversations need you`. |
| `open` | Counted rows that are not `done`, in plan order. It holds the first 30 such rows and, for each bubble's state (`doing`, `waiting`, `discussing`, `todo`), that state's first 30 rows not waiting for the user's answer, however far down the plan they are. Each is `{ number, title, state, depth }`, with `depth` of `1` for a top-level row, `2` for its children, and so on, `asks: true` on a row waiting for the user's answer, and `awaits` (see Plan files). When the row waits for another conversation, `awaits` is `{ kind: 'session', sourceId, sessionId, title, doing }`: `title` comes from its source's last `listConversations()` in this window, then from the `title` that the waiting row's `awaits` records in the plan file, then from that conversation's key, and `doing` is the title of that conversation's first `doing` row or `''`. When the waiting row names another row of its own plan, `awaits` is `{ kind: 'row', number, title, state }`, with `state` `done` or `dropped` once that row is closed, `''` while it is open, and `null`, with `title` `''`, if the plan has no such row. |
| `asking` | `{ discussing, waiting }`: how many of the counted rows in each of those states wait for the user's answer. Together they make `questions`. |
| `asks` | For the first 30 rows waiting for the user's answer in plan order, `asks` lists `{ number, title, question }`. `question` is the row's question, or its title when it has none, cut to 200 characters. |
| `supervisors` | `{ lead, observers, leading, observing, manages, self }`, present only when the conversation has a lead, an observer, or a conversation in `leading` or `observing`. `lead` is `null` or the `stewardsOf()` entry marked `lead`, as `{ sourceId, sessionId, title, open }`. `observers` lists the other entries in the same form and in `stewardsOf()` order. `leading` and `observing` are lists of the same kind: the conversations this one leads and observes as a supervisor, at most 100 each. They come from the first source that lists `'stewardManaged'` and answers `managedBy` with an object (see Source members), in that source's order. Without such an answer, the core takes them from its last pass over the sources' lists: the conversations whose `stewardsOf()` lists this one, under the titles they had in that pass, with the ones that mark this one as their lead in `leading`. `open` is worked out as in `stewardsOf()`. `manages` counts the entries of `leading` and `observing` together. `self` is this conversation's own `{ sourceId, sessionId }`, which the bar passes to the page's `onManaged` (see The page fragment). |

- The core leaves archived subtrees (see Plan files) out of every figure, but each `"archived": true` placeholder keeps its place in the numbering of later rows.
- The core cuts titles to 200 characters.
- A conversation with no summary (no plan file, or a plan with no rows) gets no `supervisors` either, and so no supervisor label (see Supervisor label under The page fragment).
- Besides the times listed under `onDidChangePlanSummary`, the core works `supervisors` out again when `onDidChangeStewards` fires and after each pass over the sources' lists, and fires `onDidChangePlanSummary` when `supervisors` changed. The `open` of each entry in `supervisors` is read at those times, so its window opening or closing can take until the next of them, at most 30 seconds, to show.

### The page fragment

`build/sync-shared.js` copies `shared/page/plan-bar.js` into each feature extension with the other shared files.

| Part | Detail |
|---|---|
| Object | The fragment exposes one global, `agentPlusPlanBar`, to keep its members from colliding with names in either page. It uses ASCII and ES5 like the page scripts and is also a module under Node. |
| `create(document, { onOpen, onAnswer, onSupervisor, onManaged, onConversation, css, lang })` | Returns `{ el, update(summary), fit(width), language(lang), model(), destroy() }`. The page places `el`, the bar's element, and can add `css`, a string of CSS declarations, to the bar's own style. Clicks and keys below says when each callback runs. `onManaged({ sourceId, sessionId })` is for a page that can show the user which conversations a supervisor manages, such as a Supervisor panel; a page without such a panel leaves the callback out, and the supervisor's own label (see Supervisor label) then calls `onOpen` like the rest of the bar (see The commands). `onConversation({ sourceId, sessionId, title })` opens the conversation a row waits for when the user clicks the row's `waiting for …` words in a hover list (see Hover); a page without it gets `onSupervisor` for those clicks. `lang` sets the language of the supervisor label, `to decide` (see Contents, left to right) and the `waiting for …` words (see Hover): `zh-TW`, `zh-HK`, `zh-MO` or a `zh-Hant` tag gives Traditional Chinese, any other string that starts with `zh` or `chinese` gives Simplified Chinese, and anything else gives English. A page passes the language it uses for its own supervisor text, such as a badge on a supervisor's message. |
| `update(summary)` | Draws the summary. `null` hides the bar. |
| `fit(width)` | Supplies the bar's own width in CSS pixels when the page knows it before layout. The fragment also watches its own width with a `ResizeObserver` when one is available. |
| `language(lang)` | Draws the supervisor label, `to decide` and the `waiting for …` words in another language; `lang` takes the same values as in `create()`. |
| `model()` | Returns `null` while the bar is hidden. Otherwise it returns what the bar last drew: the `compact` flag (see `COMPACT_BELOW`), whether `allDone` is true, the bubbles and the `to decide` text (see Contents, left to right), the screen-reader label and the list for each part (see Hover). |
| `destroy()` | Removes the bar and its hover list from the page. |
| Contents, left to right | The bar shows a list icon and `Plan`, the state bubbles, the question count if present, and an arrow. The bubbles appear in `doing`, `waiting`, `discussing`, `todo` order. Each shows its state's Work plan view icon and count (`counts` minus `asking` for that state), and a state whose count is zero gets no bubble. When `questions` is above `0`, a solid section shows a question mark and `N to decide` (`N 待你定` in either Chinese), where `N` counts only this conversation's questions. The displayed counts add up to the number of open rows that are not parked. If `allDone` is `true`, a green check with `All rows done` follows `Plan`. A summary without `asking`, from an older core, counts its asking rows in their states' bubbles too. The supervisor label is the last part before the arrow (see Supervisor label). |
| Supervisor label | Drawn from `supervisors` as a light grey capsule with a grey compass and words in the text colour (see Colours and Layout). When `leading` or `observing` has entries, the conversation is a supervisor and the label counts them: `Leads N · Observes M` (`监督 N · 旁观 M`), leaving out a part whose count is `0`. This takes the place of a lead's label when the supervisor has a lead of its own. A summary from an older core without `leading` and `observing` shows `Manages N conversations` (`管着 N 个对话`) when `manages` is above `0`. Otherwise, with a `lead`, the label shows `Supervisor: <title>` (`主管：<title>`), followed by `not open` (`未打开`) in grey when the lead's `open` is false. With observers but no lead it shows `No lead supervisor` (`无人监督`). The label shrinks before anything else on the bar. When it does not fit, a lead's label leaves out `Supervisor: ` first, keeping the lead's title, and a supervisor's own label takes its short form, `Lead N · Obs M` (`监 N · 旁 M`), and then its shortest, `LN · OM` (`监N · 旁M`); only then does the label end in an ellipsis. Once the title is cut to less than `READABLE` (3) ems, about the ellipsis and two Chinese characters or four Latin letters, `not open` goes, and only the label's hover still shows it. In any label, words still cut that narrow go as well, leaving the compass, and a bar without room for the compass shows no label. On a compact bar, a lead's label shows only the title. A supervisor's own label starts from its short form there and takes its shortest when that does not fit, and an older core's count is only the number. Traditional Chinese uses the same words in Traditional characters, such as `監督 N · 旁觀 M`, `無人監督`, `管著 N 個對話` and `未打開`. |
| Colours | The bar reads the Work plan view's state icon colours from the page's `--vscode-*` variables: `charts.blue` for `doing`, `descriptionForeground` (neutral grey) for `waiting`, `charts.yellow` (amber) for `discussing`, `charts.purple` for `todo`, `disabledForeground` (a fainter grey) for `parked` and `charts.green` for done. The `waiting` bubble counts only `waiting` rows that need a response from someone other than the user. Rows that need the user's answer count only toward `to decide`. Each bubble uses its state's colour for the icon and the same colour at `TINT` opacity for the background. The background opacity is 22%, or 45% in light themes so the tint shows on a light background. The `waiting` bubble uses half the opacity for its theme, so its grey stays quiet. In light themes the bar mixes black into the icons of `doing` and `discussing` (`DEEP`: 25% and 30%), in its bubbles and its hover list, so that each icon has a contrast ratio of 3:1 or more against its tint; the hover list's question marks get the same 30% as `discussing`. In high contrast themes each bubble, and the supervisor label, also has a 1-pixel border in the theme's `contrastBorder` colour. The border takes the place of a pixel of padding on each side, so the parts are as wide as in other themes. The `to decide` bubble has a solid `charts.yellow` background, the same amber as `discussing` and the Work plan view's question mark on rows that need an answer. Its text is dark except in the light high contrast theme, where `charts.yellow` is deep brown and the text is white. The supervisor label is filled with `SUP_FILL`: grey at 18% (`rgba(128,128,128,.18)`), or black at 6% (`rgba(0,0,0,.06)`) in light themes, the light high contrast one too, so that it stands apart from the bar without drawing the eye from `to decide`. |
| `COMPACT_BELOW` | The feature extensions use the exported `COMPACT_BELOW` threshold (400 CSS pixels). Below that width, the bar drops `Plan` and the arrow, and `to decide` keeps only its question mark and number; the bubbles stay. The compact bar returns to full size at `COMPACT_BELOW` plus `HYSTERESIS` (24 CSS pixels), so small width changes near the threshold do not switch it back and forth. |
| Layout | The bar fills the width of its containing element and stays on one line, 26 CSS pixels high. The bubbles, `to decide` and the supervisor label are 18 CSS pixels high with 9-pixel corners and equal-width digits. The supervisor label has the padding of `to decide`, or 5 pixels on each side when it shows only its compass. The space between the last bubble and `to decide` takes the rest of the width. |
| What it counts | The bar shows bubbles for the states listed in the page fragment's `BUBBLES`, in list order. The hover and screen-reader label use the state names from `WORD`. |
| Hover | After the pointer rests on the bar for 350 ms, a list shows above it, or below it when there is no room above. A bubble's hover counts and lists its state's rows, excluding those waiting for the user's answer. The `to decide` hover gives the question count and lists each question with its row number. Elsewhere on the bar, the hover shows the current row's full title, the number of rows not done and the rows from `open`. Each listed row has its state icon, or the question mark for a row waiting for the user's answer, and its row number, and is indented by depth. Each list shows up to `MAX_LIST` (30) rows. If more rows belong to that part, the list ends with `and N more`, or `and N more open` for the rest of the bar. `N` is the part's total row count minus the number listed. While a list is open, moving the pointer to another part shows that part's list immediately. The supervisor label's hover lists the conversation's supervisors, the lead first marked `lead` (`监督`) and then the observers marked `observing` (`旁观`), each with `not open` (`未打开`) when its window is not open. On a supervisor's own label, the hover is headed `Conversations this supervisor manages` (`这个主管管着的对话`) and lists the conversations in `leading` and then those in `observing`, marked in the same way. Past `MAX_LIST` rows it ends with `and N more` (`还有 N 条`). For an older core's count it shows only `Manages N conversations`. A row with `awaits` (see `open` under The summary) gets a second line, indented to its title, saying what it waits for: `waiting for "<title>"` (`在等「<title>」`) for a conversation, with a tooltip giving the title of that conversation's `doing` row, and `waiting for row N "<title>"` (`在等第 N 行「<title>」`) for a row, with `(done)`, `(dropped)` or `(no such row)` (`（已完成）`, `（已放弃）`, `（没有这一行）`) after it. The words are a link when the page gives a callback for clicking them (see Clicks and keys). A list with a link takes the pointer, and stays for `LINGER_MS` (300 ms) after the pointer leaves the bar or the list, so that the pointer can reach it; a list without one lets the pointer through. |
| Clicks and keys | A click, `Enter`, or `Space` on the bar or a bubble calls `onOpen`. On `to decide`, the same actions call only `onAnswer`. On a supervisor label that names a lead, they call only `onSupervisor({ sourceId, sessionId, title })` with the lead. On a supervisor's own label, they call only `onManaged({ sourceId, sessionId })` with the IDs in `self`. Any other supervisor label calls `onOpen`, and so does a label whose callback the page did not provide, or a supervisor's own label whose summary has no `self`. A click on what a row waits for in a hover list closes the list and calls `onConversation({ sourceId, sessionId, title })` for a conversation (`onSupervisor` with the same object when the page gave no `onConversation`), or `onOpen({ row })` with the number of the row waited for. Wherever else the bar calls `onOpen`, it passes no argument. |

### The commands

In Claude Code Plus and Codex Plus, `onOpen` runs `agentPlus.showWorkPlanOf` and `onAnswer` runs `agentPlus.answerQuestionOf`, each with the conversation's `{ sourceId, sessionId }`; `onOpen({ row })` passes `{ sourceId, sessionId, row }`. Neither command appears in the command palette. `onSupervisor` runs `agentPlus.openConversation` (see Opening a conversation from another extension) with the lead's `{ sourceId, sessionId, title }`, and `onConversation` runs it with the `{ sourceId, sessionId, title }` of the conversation a row waits for. In Claude Code Plus, `onManaged` runs `claudeCodePlus.showSupervisor` with the supervisor's `{ sourceId, sessionId }`, which brings the Supervisor panel forward at that supervisor's list; Codex Plus does not pass `onManaged`.

| Command | Does |
|---|---|
| `agentPlus.showWorkPlanOf` | Moves the Work plan view to the conversation, as a focus report does, and runs `agentPlus.workPlan.focus` to reveal the view. The next editor tab change moves the view as usual. With `row`, a row number as a string such as `'2.1'`, the view also expands that row's ancestors and selects it; a number the plan does not have selects nothing. In the Work plan view, the hover of a row waiting for another row has a link that runs this command with the number of the row it waits for. |
| `agentPlus.answerQuestionOf` | Reads the plan as it is now and shows the first question in the Answer view, in the same plan order the Conversations view uses. The argument may also carry `row`, a row number such as `2.1`. If that row still has a question, the command shows it; otherwise it uses the first question in plan order. Clicking a question row in the Work plan view passes its number. This works even for a conversation the Conversations view leaves out, such as one outside the window's folders. If the source's last list omits the conversation, the core calls the source's `listConversations()` once more and waits up to 3 seconds (the same limit the Conversations view uses) before treating the conversation as not running. If there is no question, a message says so. The Answer view's Go to the conversation button opens the conversation through its source's `open()` when the source provides it. |

## Session list

The session list is a webview view in an activity bar container of Agent Plus's own. It lists the conversations of this window's project from every registered source that lists `'sessions'`, together. The core keeps the list's own state for every source alike: groups, archived, pinned, title colours, the last reply the user saw, recently closed. A source lists its agent's conversations, says where else one is open, and carries out actions on them. A source with no `'sessions'` keeps its conversations out of the list and loses nothing else.

### What the source provides

| Member | Meaning |
| --- | --- |
| `features` | `'sessions'`: the source has `listSessions`, `onDidChangeSessions`, `sessionActions` and `runSessionAction`. `'sessionImport'`: it has `importSessions`. `'sessionSeen'`: it has `noteSeen`. `'sessionClose'`: it has `onDidCloseSession`. `'accountInfo'`: it has `accountInfo` and `onDidChangeAccountInfo`. `'sessionsNotice'`: it has `sessionsNotice` and `onDidChangeSessionsNotice` |
| `listSessions({ folders, cursor, limit })` | `Promise<{ sessions, cursor }>`: one page of this project's conversations, archived ones included, in any order. `folders` is the window's workspace folders as real paths, the first one first; the source lists the conversations it can open in this window from one of them, a folder below one, or a linked git worktree of one's repository (for Claude Code, only the first folder, as it can open no other). `cursor` is `null` on the first call and the previous answer's `cursor` after it; an answer whose `cursor` is `null` or `''` is the last page. `limit` is the most the core wants in one answer. `sessions` is an array of Session (below) |
| `onDidChangeSessions` | `vscode.Event<void>`: a conversation came or went, or any field of one changed. The core reads the list again within a second of the last event; firing more often than needed is harmless |
| `sessionActions` | Frozen object, or a function returning one: what `runSessionAction` can do (Actions below). `{ open, create, rename, delete, close, own }`: `open` and `create` are arrays of the places it can open into, `'tab'` and `'sidebar'`; `rename`, `delete` and `close` are booleans, `close` saying whether the source can close a conversation's editor tab in this window; `own` is the source's own row actions, `[{ id, title }]`, drawn at the end of the row's menu |
| `runSessionAction(action, sessionIds, args)` | `Promise<{ results }>`: carries out `action` on each of `sessionIds` and answers with `results` set to `[{ sessionId, outcome, reason }]`, `outcome` being `'done'`, `'refused'` (the source would not, such as for a conversation open in another process) or `'failed'`; `reason` is a sentence for the user. Never rejects |
| `describeDeletion(sessionIds)` | `Promise<[{ sessionId, what }]>`: for each, one line saying what deleting it removes (its files, sub-agents, their size), for the confirmation the user sees before Delete... |
| `wantSessionDetail(sessionIds)` | These rows are on screen and have `detail: false` (see `detail` under Session): read what is missing, then fire `onDidChangeSessions` |
| `importSessions({ folders })` | With `'sessionImport'`. `Promise<{ archived, groups, pinned, colors }>`: what the agent's own list, or this source's own list, had for this project, read once when the list starts for a project. `archived` is `[{ sessionId, at }]`, `at` when it was archived if known, in epoch milliseconds or a date string; `groups` is `[{ name, sessionIds }]`; `pinned` is an array of ids; `colors` maps an id to a colour name (Title colours below). An answer of `null`, or none within 10 seconds, means the source cannot read them yet: the core asks again after the next `onDidChangeSessions`, and counts the source imported only once it has an answer. Groups are matched to the list's own by name |
| `noteSeen(sessionIds, seen)` | With `'sessionSeen'`. The list recorded these conversations as seen (`seen` true: the user had one in front, or marked it read) or marked them unread (`false`). A source whose agent keeps its own record of what was read writes it there, so that the agent's own interface agrees with the list |
| `onDidCloseSession` | With `'sessionClose'`. `vscode.Event<{ sessionId, where }>`, `where` being `'tab'` or `'sidebar'`: this window closed the conversation. Without it the core finds closed conversations itself, from `sessionForTab` and `shows`, and may not know where one was shown |
| `accountInfo({ sessionId })` | With `'accountInfo'`. Returns at once, not a Promise: `null`, or the source's part of the Account & usage section (below). The core takes a Promise as `null`. `sessionId` is this source's conversation in front in this window; while another agent's conversation is in front, the last of this source's that was; or `''` when none of this source's has been |
| `onDidChangeAccountInfo` | With `'accountInfo'`. `vscode.Event<void>` |
| `sessionsNotice()` | With `'sessionsNotice'`. Returns at once, not a Promise (the core takes one as `null`): `null`, or `{ text, actions }`: a note the core draws above the list with the source's logo, such as why it lists nothing (its agent is not installed). `text` is at most 300 characters; `actions` is at most 3 buttons, `[{ label, command, arguments }]`, each running `command` with `arguments` |
| `onDidChangeSessionsNotice` | With `'sessionsNotice'`. `vscode.Event<void>` |

### Session

| Field | Meaning |
| --- | --- |
| `sessionId` | As for Conversations |
| `title` | As for Conversations |
| `cwd` | The conversation's folder |
| `createdAt` | When it started, in epoch milliseconds |
| `lastActiveAt` | When it last had a message, in epoch milliseconds. Not a file's modification time, nor a time a rename or another change of its metadata moves: the list shows it, and orders the rows of each group and of Ungrouped by it (Sections, Order and Open rows, below) |
| `lastReplyAt` | When the agent's last reply landed. A reply later than the newest time the user saw the conversation is unread |
| `lastUserAt` | When the user last wrote to it, as for Conversations. A plan question asked after it makes the conversation ask the user (the red dots) |
| `viewedAt` | Optional. When the agent's own interface last showed the conversation to the user, such as OpenCode's `time_viewed`; counts as seen |
| `unseen` | Optional. `true` when the agent's own interface holds the conversation as not read, such as a mark the user set there; the row then has the envelope until the source clears it, as when the user looks at the conversation in its agent; the core does not count it seen on its own account. `state` `unread` alone does not count here |
| `kind` | `'user'` (the default), `'background'` (a run nobody watches: `claude -p`, `claude --bg`, `codex exec`, `opencode run`), `'subagent'`, or `'empty'` (a conversation with no message yet). A source marks one `'background'` or `'subagent'` when it can tell; the list hides all but `'user'` while `agentPlus.sessions.hideBackground` is on |
| `parentId` | For a sub-agent or a background run, the conversation that started it, when known. Shown indented under it while background conversations are shown |
| `branch` | Its git branch, when known |
| `worktree` | The worktree's name when `cwd` is a git worktree of the project rather than one of the workspace folders. The row shows it as a badge after the title, and its hover as `Worktree: <name>` |
| `activity`, `waitingFor`, `running` | As for Conversations. A stopped conversation may leave them out |
| `detail` | `false` while the source has not read the conversation's state: the row shows no dot and no envelope until it has (see `wantSessionDetail`). Defaults to `true` |
| `elsewhere` | Optional array of the other places where the conversation is open or runs: `[{ kind, label, detail, running }]`, `kind` being `'vscode'`, `'terminal'`, `'desktop'`, `'exec'` or `'other'`, `label` a few words ("terminal pts/3 in ~/proj"), `detail` lines for the hover (process id, folder, how it was started), `running` whether a turn runs there. The core finds the VS Code windows that write window entries itself (Open elsewhere); `'vscode'` is for one the source can tell is a VS Code window and the core cannot see, and the core drops it when it sees one |
| `processes` | Optional. How many processes have the conversation open, when the source can count them; more than one is drawn as a warning |
| `badges` | Optional array of the source's own marks after the title, `[{ text, tooltip, dim }]`, at most 2. The row's hover has a line for each, its tooltip or, without one, its text. A row with no room for a badge beside its title cut to a few letters leaves the badge out whole rather than cutting it |
| `actions` | Optional array of the `own` action ids (see `sessionActions`) that apply to this row now |
| `hover` | Optional array of extra lines for the row's hover, at most 6, such as what is still running after its turn |
| `steward` | As for Conversations |

### Actions

| `action` | `args` | The source |
| --- | --- | --- |
| `'open'` | `{ where }`, `'tab'` or `'sidebar'` | Opens the conversation in this window when someone clicks its row or answers a question in a conversation that is not running. If another VS Code window shows the conversation, the core does not send `'open'`. For a click, it brings that window forward. For an answer, it asks that window to open the conversation in the background (see Answers). The core also skips `'open'` if `elsewhere` lists the conversation as open. Two processes writing to the same conversation would lose turns. |
| `'create'` | `{ where }` | Starts a new conversation; `sessionIds` is empty. Answers with `results` set to `[{ sessionId, outcome }]`, `sessionId` being the new conversation's id: the source may wait for the new conversation to get its id before answering, within the core's 60-second limit for an action (below). Without the id it answers `sessionId` `''` with `'done'`, and the core takes the next new conversation of that source shown in this window as the one started (except for a temporary one, see Temporary conversations) |
| `'rename'` | `{ title, by, steward }` | Gives it that title and records who set it (Title records). `by` is `user` from Rename on a row, which leaves `steward` out. From `rename()` (What the core tells sources) it is `user` or `supervisor`, with a supervisor's key or `''` as `steward`; a Claude Code Plus window calls `rename()` for a supervisor's `steward-relay.py --rename` of another agent's conversation, with `supervisor`, or `user` once it has checked the user's request (`--said-at`). The core does not send it for a conversation that runs in another process, which writes its old title back |
| `'delete'` | `{}` | Deletes it. The core sends only what its rules allow (Deleting below); the source checks again that nothing has it open and nothing runs, and refuses otherwise |
| `'close'` | `{}` | Closes the editor tab that shows the conversation in this window, for `closeConversation()` (see Closing and reopening a conversation for another extension). The conversation is not deleted and can be opened again from the session list. Answers `'refused'` for a conversation this window does not show. It also refuses one shown only in the sidebar here. The core sends it only when `sessionActions.close` is `true`, and only after its own check for a conversation at work (see At work under Closing), so the source need not check that |
| an `own` id | `{}` | Whatever that action does |

- The core sends one action to one source at a time and waits for its answer before sending that source another. It gives up waiting after 60 seconds and shows the action as failed; a later answer is ignored.
- Restricted Mode: the core sends no action, and the list is read only.

### Account & usage

A collapsible section at the top of the list, with one part per source that gives `accountInfo()`. The part's head is the source's logo and label.

| Field of `accountInfo()` | Meaning |
| --- | --- |
| `rows` | `[{ label, value, tooltip }]`, at most 12: a label and its value on one line, such as the sign-in method or today's tokens |
| `bars` | `[{ label, percent, resetsAt, tooltip }]`, at most 4: a bar filled to `percent` (0 to 100), with when it resets in epoch milliseconds when known, such as a rate limit |
| `links` | `[{ label, command, arguments }]`, at most 3: links that run a command of the source's |
| `conversation` | Optional `{ title, rows }`: the figures of the conversation of this source in front, rows as above |

### Open elsewhere

A row is open elsewhere when another VS Code window on this machine shows the conversation, or its `elsewhere` lists a place. For the first, the core reads the window entries each source extension already writes, `<planDir()>/windows/<pid>.json` with the window's `name` and the `sessions` it shows (`shared/host/window-entries.js`), for every source with a `planDir`.

An entry can also carry `pageAt`, in epoch milliseconds: the last time a page of the source in that window sent the source's extension host a message. Such a page shows the source's conversations and can be a webview the source draws or the agent's own panel where the source runs code.

When an entry's `pageAt` is more than 5 minutes old, no page of the source is on the screen in that window. This can happen when the computer slept and a new window took over while the old extension host kept running.

In other windows, the core stops counting the conversations in that entry as open elsewhere. The window that wrote the entry leaves pending any request from another window to bring one of those conversations forward. Once a page of the source in that window sends another message, that window takes the requests. Another window can ask to open a conversation that is not running so that the conversation can take an answer; the window that wrote the entry normally takes the request and opens the conversation if it already shows that conversation or if its session list includes it and no other VS Code window shows it. If `pageAt` in that window's entry is more than 5 minutes old, the window leaves the request to another open window if the other window's session list includes the conversation and its entry for the same source has no `pageAt` or a `pageAt` later than that of the window leaving the request. A window that has just taken over has no `pageAt` in its entry until a page of the source sends a message. If no other window meets those conditions, the window that wrote the entry takes the request because closing a page stops its messages even when the window is still on the screen and can still open the conversation. Source builds made before `pageAt` was added omit the field, so the core counts an entry without `pageAt` as shown.

A row open elsewhere is drawn dimmed with its dot as it is. If another VS Code window shows the conversation, clicking the row brings that window forward. For a conversation open in a terminal or the desktop app, the row has a not-allowed cursor and clicking it opens nothing; the hover says where to close the conversation first.

### Activity dots

The list and the core's other views draw one of four dots, or none, worked out from `activity`, `running` and the plan's questions:

| Dot | When |
| --- | --- |
| Red, filled | A row whose `activity` is `'waiting'` gets a filled red dot for any kind of `waitingFor`, including a permission, a choice, a question form, a plan to review or a plan question (`planQuestion`). A plan question asked after `lastUserAt` also gives the row a filled red dot when neither a turn nor background work is running. |
| Red, ring | The same question, while a turn runs or background work runs |
| Green, filled | A turn runs |
| Green, ring | No turn runs, and background work does |
| None | Stopped, with no question |

"Needs you" counts both red dots and red rings. The session list's Needs you count and its activity bar badge include only those rows in this window's project. When the title bar filter hides no agents and no search is active, the chips at the top of the session list (All, Open, Running, Needs you and Pinned) each show the core's count of the rows that chip keeps, and the Needs you count on the chip matches the activity bar badge. When the filter hides an agent or a search is active, each chip shows how many conversations you would see in the session list if you selected it. A conversation that appears in two sections counts once. The activity bar badge still counts all rows in this window's project that need you. The status bar entry and the Conversations view's panel tab badge count each conversation once across all windows on this machine. A conversation outside all session lists also counts if a window reports it as waiting, unless a session list hides it. Among the dots, only a filled red dot on a running conversation brings a notification. An unread reply adds no dot; it gets a notice of its own (see When under Notifications).

### What the core does with them

- **Sections**: Account & usage (collapsed at first), Recently closed (this window's, newest first, collapsed at first), the user's groups, Ungrouped, Archived. A conversation is listed once, except that one in Recently closed is also in its own section.
- **Order**: in each group and in Ungrouped, open rows come first. Their blue stripe is solid for conversations shown in this window (in a tab or the sidebar) and outlined for conversations that another VS Code window, a terminal, a command-line run or another program has open. Closed rows follow, newest `lastActiveAt` first, then by title for equal times. Running a turn or background work does not affect the order. Archived lists conversations by when they were archived, newest first. While the pointer is on the sections, a menu of the list is open, or the arrow keys are on a row, the rows keep their places, and take the new order once none of these holds; a new row appears where the new order puts it.
- **Open rows**: the core sorts open rows by the 15-minute slot containing `lastActiveAt`, newest slot first. Slots start at :00, :15, :30 and :45 on this machine's clock. The core remembers row order in memory separately for each group and for Ungrouped. Rows still in their slot from the previous list build keep their order, even after a new message. A row that was not in the slot at the previous list build goes first in that slot if its `lastActiveAt` moved up from an older slot or its `createdAt` falls within the slot. Other arrivals, including rows just opened, reopened or moved in from another section, go last in their slot. Among rows added together at either end, newest `lastActiveAt` comes first. A new or reloaded window has no remembered order and sorts each slot by `lastActiveAt`, newest first.
- **New conversations**: the New bar, the control at the top of the list that starts a conversation in a tab or the sidebar, checks `claude-code`, `codex`, and `opencode-plus` in that order and starts with the first registered source whose `create` list includes a tab or sidebar. If none qualifies, the bar uses the first other registered source with a nonempty `create` list, in registration order. An agent the user picks from the bar's menu stays selected until they pick another, also after a reload and in windows opened later; a window where that agent is not registered uses the order above. The core remembers which half of the bar, tab or sidebar, was used last.
- **Archived**: a mark the core keeps; the conversation moves out of its group, can still run and be opened, and stays archived when opened. Unarchiving puts it in Ungrouped. A source's own archive is not read or written after the import.
- **Archiving on its own**: a conversation inactive for `agentPlus.sessions.archiveAfterDays` days (14 by default) is archived, unless it is open in this window or elsewhere, runs or waits, is unread, is in a group, or is pinned.
- **Deleting**: only an archived conversation that is not pinned, that no window and no other process has open, and in which nothing runs. With `agentPlus.sessions.deleteArchived` on (the default), one archived for `agentPlus.sessions.deleteAfterDays` days (90 by default) is deleted, counting from the later of when the list first saw it archived and its `lastActiveAt`. Only one window on the machine archives and deletes on its own at a time.
- **Pinned**: pinning a conversation leaves its row in place. The core does not archive or delete a pinned conversation on its own; its row's menu has no Delete... item, and the core refuses requests to delete it. Archiving it from the list or with `archive()` (see What the core tells sources) unpins it. The core reads the agent's own list of archived and pinned conversations only once, when the session list first runs for a project (see Archived). If the agent's list marks a conversation as both pinned and archived at import, the core imports it as archived and keeps it pinned.
- **Unread**: the core records the newest `lastReplyAt` the user has seen of each conversation; `viewedAt` counts too, and so does the time the core's record of the project began, so that a first look does not show every old conversation as unread. A conversation counts as seen once it has been in front of the window for 1.5 seconds, so that a tab brought forward for a moment (as when restored tabs are loaded one after another) is not read. It tells a source with `'sessionSeen'` (`noteSeen`). A Session with `unseen` `true` is unread whatever the core recorded, until the source clears it. Marking the conversation in front unread keeps it unread until another conversation has been in front, or until the user opens it from the list.
- **Restricted Mode**: the list still shows what the sources list, and changes nothing: no action goes to a source, nothing is archived or deleted on its own, the menus offer only opening and the read marks. A note above the list says so, with a Manage Workspace Trust button; it also says some agents start only in a trusted workspace, since an extension that does not start registers no source to explain itself.
- **A changed rule**: changing `agentPlus.sessions.archiveAfterDays`, `deleteArchived` or `deleteAfterDays` applies it at once, rather than at the next of the hourly passes that archive and delete on their own.
- **Supervisors in the hover**: for conversations with supervisors, the row's hover shows one line in VS Code's display language: `Supervisors: <lead> (lead); observing: <title>, <title>`, or `主管：<标题>（监督）；旁观：<标题>、<标题>`, and in Traditional Chinese (`zh-tw`, `zh-hk`) `主管：<標題>（監督）；旁觀：<標題>、<標題>`. If there is no lead, `no lead` (`无人监督`, `無人監督`) takes the place of the lead's title. A supervisor whose window is not open gets `not open` (`未打开`, `未打開`) in brackets after its title, as in `<lead> (lead, not open)` and `<title> (not open)`. The row shows no icon for its supervisors. The core reads `stewardsOf()` for each row when it builds the list, and builds it again when `onDidChangeStewards` fires.
- **Reopening**: Ctrl+Shift+T (Cmd+Shift+T) runs `agentPlus.reopenClosedConversation` while `agentPlus.lastClosedWasConversation` is set: the conversation of any source closed last in this window, at the place it was shown. A source whose agent binds the same key for its own conversations keeps that binding's condition off while `sessionListManages()` (see What the core tells sources) is `true`.

### What the core tells sources

| Member of the interface | Meaning |
| --- | --- |
| `features` | `'sessionList'` while the core has the session list; `'archive'` when it has `archive()` (below); `'rename'` when it has `rename()` (below); `'temporary'` when it has the members of Temporary conversations (below) |
| `sessionListManages()` | Whether the session list archives and deletes conversations on its own in this window now: `true` while the session list runs in this window and the workspace is trusted. A source with its own archiving or deleting on its own leaves it off while this is `true`, and calls `sessionListManages()` again each time before it would archive or delete, so that turning the list off, or the core going, brings it back |
| `sessionDeletionDue(sourceId)` | A frozen object from session id to when the list will delete that conversation (epoch milliseconds), or to `null` for one it will not delete (not archived, pinned, or deleting on its own off). For a source whose agent deletes old conversations by a rule of its own, such as Claude Code's `cleanupPeriodDays`, to keep each until that time, or for good when it is `null` |
| `onDidChangeSessionDeletionDue` | `vscode.Event<{ sourceId }>` |
| `archive({ sourceId, sessionIds })` | With `'archive'`. Archives conversations of `sourceId` (at most 50 ids) as Archive on a row does: out of its group, unpinned. It changes the list's own state (see Session list) in every project whose list has a row for the conversation in any open VS Code window on this machine. Each window's list writes its project and its rows to `~/.agent-work-plan/session-list/windows/<pid>.json`, `<pid>` its extension host's process id (`{ format: 1, at, project, label, keys: [[sourceId, sessionId], ...] }`, `at` when it was written in epoch milliseconds, `project` the key of the project the list is for, worked out from the window's saved workspace file or else its first folder, and `label` its name), when they change and every 30 seconds. A window removes its entry when it closes, and an entry whose `at` is more than 2 minutes old, or whose process is gone, does not count. Resolves to a frozen array of frozen `{ sessionId, outcome, reason }`: `archived`, `notListed` when no list in an open window has a row for it, or `refused` (Restricted Mode, no session list, no `sourceId` given). The caller decides whether the conversation may be archived; this does not look at whether it runs |
| `rename({ sourceId, sessionId, title, by, steward })` | With `'rename'`. Sends that source's `runSessionAction('rename', [sessionId], { title, by, steward })`, whether or not this window's list shows the conversation; it tells the user nothing. Runs of white space in `title` become one space and its ends are trimmed. `by` is `user` (the default) or `supervisor`, and others are refused; `steward` defaults to `''`. It is refused without a session list, for a source not registered here or without a `rename` action, and for a conversation that runs in another process. Resolves to a frozen `{ sessionId, outcome, reason }` with the source's outcome or `refused`; never rejects |

### Temporary conversations

A temporary conversation is one the user means to throw away. The session list hides it. After it closes and its grace period ends, its source deletes its files.

The core lists `'temporary'` in its features when it provides these members:

| Member | Meaning |
|---|---|
| `isTemporary(sourceId, sessionId)` | Returns synchronously whether the conversation is temporary. |
| `temporaryIds(sourceId)` | Returns a frozen array of that source's temporary session ids synchronously. |
| `onDidChangeTemporary` | A `vscode.Event<{ sourceId }>` that fires when an id for that source becomes temporary or stops being temporary because the conversation was kept or deleted. |
| `addTemporary(sourceId, sessionId, { by })` | Registers a conversation the source started as temporary outside the core's `create` (as a supervisor's `steward-relay.py --open --temp` does), or whose id the source learned after answering `create` with `''`. `by` is `'source'` or `'supervisor'`. Returns a `Promise<{ ok, reason }>` that never rejects. An id already temporary gives `{ ok: true }`. The core refuses the call if the source does not list `'temporary'`, if Restricted Mode is active, or if the list shows the conversation's last user message, or its start when it has no last user message, more than 2 minutes before the call, or shows neither time. A conversation the list has not shown yet is taken, and stops being temporary if the list later shows it was already that old when the call came. |

No member removes an id or turns an existing ordinary conversation into a temporary one. Only the user can do either, in the session list.

A source lists `'temporary'` in its features when it accepts `temporary: true` in `create`, accepts `{ temporary: true }` in `delete`, and marks its temporary tabs. Without that feature, the New bar's hourglass toggle is off for that source, and the core makes none of its conversations temporary.

| Member | Meaning |
|---|---|
| `sessionActions.temporary` | Optional subset of the `create` places (`'tab'`, `'sidebar'`) where the source starts temporary conversations. If omitted, the `create` places apply. |
| `runSessionAction('create', [], { where, temporary: true })` | Starts the conversation as for `create`, already temporary and with its tab marked. If the source knows the id, it returns it and the core registers it. If the source returns `''`, the core does not guess which conversation it started. The source calls `addTemporary` once it knows the id. |
| `runSessionAction('delete', [sessionId], { temporary: true })` | First checks that `isTemporary` is true and that no window or process has the conversation open. If either check fails, returns `'refused'` with a reason. Deletes only the conversation's record, the agent's storage for it, and its work plan file. Leaves project files, worktrees, and detached agents the conversation started alone. |
| Tab title | Prefix the title with `⏳ ` (U+23F3 and a space) while `isTemporary` is true. Update it on `onDidChangeTemporary`. |
| `listSessions` | Keep listing the temporary conversation like any other conversation. |

What the core does:

- **Hidden**: the core excludes temporary conversations from all list sections, including Recently closed, and from list search, the Needs you filter, and list counts. The status bar entry, the Conversations view's panel tab badge and the session list's activity bar badge also exclude temporary conversations. Notifications treat them like any other conversation.
- **New bar**: the hourglass toggle sits beside the bar, in a frame of its own. When it is on, the next conversation started from either half is temporary, then the toggle turns off. While it is on, the core greys out a half if the source cannot start temporary conversations in that place. `agentPlus.newTemporaryConversation` (New Temporary Conversation) starts one with the bar's agent and place.
- **Make Temporary**: the row menu for an ordinary conversation open in this window offers Make Temporary... and asks for confirmation before making it temporary.
- **Closing**: once no window shows the conversation and nothing runs in it, the core immediately writes the closing time and due time to the list's store. Deletion is due `agentPlus.temporaryConversations.deleteAfterMinutes` minutes after closing (default 10, range 1 to 1440). The window that closed the conversation shows a notification with the number of minutes until deletion and offers Keep and Delete Now. Keep makes the conversation ordinary and returns it to the list. If a window shows it again before deletion, the core treats it as open and clears the due time.
- **Deleting**: on each list refresh, the core holds the project's sweep lock while it asks the source to delete past-due conversations, so only one window does this. The due time is on disk, so after a restart the first refresh picks up conversations whose time ran out. If a conversation looks closed when the list starts, the core waits a minute before starting its grace period because restored tabs may not yet have reported which conversation they show. If the source refuses deletion or deletion fails, the core keeps the record for the next try.

### Title colours

`red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink` and `cyan`, the colours of Claude Code's `/color`, drawn in the theme's chart colours.

### Limits

| What | Limit |
| --- | --- |
| Sessions per source | 20000, over all pages; the core asks for 500 a page and stops at the limit |
| A page | Settles within 10 seconds, or the core keeps the source's previous list and tries again on the next change |
| `title` | 500 characters, cut |
| `elsewhere` | 8 places; `label` 80 characters, each `detail` line 200 |

## Timing and limits

| Item | Value |
| --- | --- |
| Wait for a source's `listConversations()` answer before drawing its previous one | 3 seconds |
| A list call outstanding | Never abandoned; no new call until it settles; after 20 seconds the Conversations view says it is still waiting |
| Change during a list call | One more call after it |
| Answer waiting to be taken | 15 seconds |
| Taken answer waiting for its outcome | 20 seconds |
| Conversation opened for an answer, waiting to take messages | 120 seconds |
| Answers folder read on its own interval | 2 seconds |
| Message sent through `deliver()` | 20000 characters |
| A `deliver()` call settles | Within about 40 seconds: 15 to be taken, 20 for the outcome, 5 to spare |
| Message between conversations | 19000 characters of text, after the first line |
| Message request: waiting to be taken, then waiting for its answer once taken | 15 seconds; 50 seconds |
| Sender's source confirming a request (`madeRequest`) | 10 seconds |
| Supervisor's source confirming a request (`confirmRequest`) | 10 seconds |
| Supervisor request waiting to be taken; taken, waiting for its answer | 15 seconds; 50 seconds for `request_relay`, 25 seconds for the others |
| A `closeConversation()` call settles | Within about 30 seconds: up to 5 for another window to take the request, and up to 25 for its answer (3 to read the source's list, 20 for the source's answer, 2 to spare) |
| A `resumeConversation()` call settles | Within about 170 seconds through another window: up to 5 for a window to take the request, up to 125 for its answer (the opening, then up to 120 for the conversation to take messages), and about 40 for `deliver()` |
| Plan folder and conversation list events gathered up for | 250 ms |
| Conversations per `listConversations()` or `listAllConversations()` answer | 2000 |
| Plan file | 8 MB, regular files only |
| Logo file | 256 KB, regular files only |
| Ids | Non-empty, at most 200 characters, no space at either end, well-formed UTF-16 |
| Plan summaries followed for changes | 200, the most recently requested |
| Open rows in a summary | 30 |

## Restricted Mode

The views read and draw only.

- No answer is sent or taken, no message request is taken, and rows show the plain activity dot. The core does not change VS Code's own files to raise the webview limit (see Roles).
- Sources should not type into conversations either (`canDeliver` false), and the Work plan view's rows have no pen.
- `deliver()` resolves to `notReceived` at once, `closeConversation()` and `resumeConversation()` to `refused`, `stewardOf()` returns `null`, `stewardsOf()` an empty array and `confirmRequest()` `false`; `planPathOf()` answers as usual.

## Installed with nothing that uses it

| Case | What the core does |
| --- | --- |
| No installed extension lists the core in `extensionDependencies`, none ever did on this profile | No view, no status bar entry, nothing written; one notice with a button for each extension known to use the core, named as the Extensions view names it |
| One did before, none does now | One notice saying it does nothing alone and can be uninstalled in the Extensions view; no uninstall button |
| One is installed later | The views appear (`vscode.extensions.onDidChange`) |
| Restricted Mode | The views are hidden the same way, but nothing is said and nothing recorded as said: VS Code disables an extension whose own dependency is disabled, so an untrusted window cannot see a dependent that is installed, and a notice is said once for good. Worked out again on `onDidGrantWorkspaceTrust` |

- Being alone is read from the installed manifests, synchronously, needing no other extension to have activated.
- The notice waits a few seconds, and waits again on every `vscode.extensions.onDidChange`: a remote installs extensions one at a time, and this one can arrive first. A window that then finds a dependent takes back a notice already recorded as said.
- A disabled extension, or one installed on the other side of a remote connection, is not seen; hence no uninstall button.

## Versions and compatibility

| Rule | Detail |
| --- | --- |
| Marketplace version | Its first number is the protocol major: 1.0.0 implements protocol 1 |
| Adding | A new member goes under a feature name and is used only when the other side lists it; the major stays |
| Breaking | Removing a member or changing its meaning takes a new major |
| A source | Implements one major |
| The core, after a new major | Keeps the previous one in `accepts` for at least 90 days, and until every published feature extension has a release that supports the new one |

### Telling the user which extension to update

The gallery is the Visual Studio Marketplace for VS Code, Open VSX for other editors.

| Mismatch | Notice | Button |
| --- | --- | --- |
| Source newer than the core (`core-too-old`) | Update Agent Plus | Installs the gallery's newest Agent Plus when it accepts that protocol and its `engines.vscode` allows the running VS Code version; otherwise opens its page with the reason |
| Core past the source (`source-too-old`) | Update the feature extension | Installs its newest release when that uses a protocol the core accepts; otherwise opens its page with the reason |

- The user sees the notice once for each combination of the installed Agent Plus version and the feature extension's version.
- `workbench.extensions.installExtension` with the bare extension id (`publisher.name`, no version) installs the newest version of an installed extension (read from VS Code's sources, not tried against a live gallery).

## Installing, updating, uninstalling

Read from VS Code's sources:

- Installing a feature extension from the marketplace or from a `.vsix` looks the core up on the marketplace and installs it.
- When the core is not on the marketplace, or the marketplace cannot be reached, nothing reports an error and the core is not installed; the feature extension then does not start.
- Updating a feature extension does not update an installed core.
- Uninstalling a feature extension leaves the core.
- Uninstalling the core is refused while an extension depends on it.

| Release step | Detail |
| --- | --- |
| Publish the core | To the Visual Studio Marketplace and Open VSX, before any feature extension that needs it |
| Test without the marketplace | Install the core's `.vsix` first, then the feature extension's |
