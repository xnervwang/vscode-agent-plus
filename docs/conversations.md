# Conversations sidebar

The **Conversations** sidebar brings together this workspace's conversations from Claude Code Plus, Codex Plus and OpenCode Agent Plus so you can start, find, open and organize them in one list. Each extension decides which of its conversations belong to the workspace and reports them to the list.

![The Conversations sidebar with a Claude Code conversation that waits for an answer and a Codex conversation](../images/shots/conversations.png)

## Open the sidebar

Click `Agent Plus - Conversations` in the activity bar. Its icon is a box over two boxes, above the Agent Plus icon for the **Work plan** view. Its badge counts conversations in this project that are waiting for you.

The badge counts rows with a red dot or red ring, including conversations from agents you hide in the list. Hover over the icon to see the count as text, for example `3 conversations need you`. The [status bar count](notifications.md#the-status-bar-count) covers every project on this machine.

## What the list shows

The list shows the conversations each agent's extension reports for this workspace. It keeps its own records per project and shares them across VS Code windows on this machine.

The saved workspace file identifies the project. If you don't have a saved workspace file, the first workspace folder identifies it. Groups, archive marks, pins, title colours and read marks apply across agents. A change in one window shows up at once in the other windows for the same project.

If an agent takes too long to respond, its previous rows stay in the list with `<Agent> did not list its conversations in time` above them. An empty list shows `No conversations yet`. An agent's extension can also show a note above the list with up to three buttons, such as `Codex was not found on this machine.` with **Install Codex**.

[Temporary conversations](temporary-conversations.md) stay out of the list. By default, the list also hides [background runs, sub-agents and empty conversations](organize-conversations.md#show-background-runs-sub-agents-and-empty-conversations).

## Start a conversation

Use the New bar at the top to start a conversation with the agent whose logo you see. Choose `New in tab` to open it in an editor tab or `New in sidebar` to open it in the sidebar. Click the hourglass beside these buttons to make your next conversation [temporary](temporary-conversations.md). It is deleted soon after you close it.

To switch agents, click the logo on the button with the small arrow. The menu lists the agents that can start conversations, with a tick beside the current agent. Your choice carries across windows and reloads. Until you pick one, the bar uses the first agent that can start a conversation in this order: Claude Code, Codex, OpenCode.

The half of the button you used last has the button colour. Initially, this is `New in tab`. If the agent can't open a conversation in one of the two places, that half is disabled. When the sidebar is narrow, the half without the button colour shows only its icon.

If the conversation doesn't start, you see `No new conversation: <reason>`. To start one in a group, use `New Conversation in This Group` in the [group's menu](organize-conversations.md#group-conversations).

## Sections of the list

Each conversation belongs in exactly one section: its group, `Ungrouped` or `Archived`. From top to bottom, the sections are `Account & usage`, `Recently closed`, your groups in the order you set, `Ungrouped` and `Archived`. `Recently closed` repeats conversations that also appear in their own sections.

Each header shows how many rows match your current filter. Click the header to fold or unfold the section. `Account & usage`, `Recently closed` and `Archived` start folded. Your choice carries across reloads.

`Recently closed` and `Archived` are hidden when empty. An empty group shows `Drag conversations here` unless a filter or search leaves it with no matching rows, in which case the group is hidden. An empty `Ungrouped` section is hidden if a filter is on or you have a group.

## Read a row

Each row shows where the conversation is open, what it's doing and how long ago its last message arrived.

| Part | What it tells you |
| --- | --- |
| Stripe at the start | Solid blue: open in this window. Blue outline: open somewhere else, in another VS Code window, a terminal or another program. Grey: closed in this window lately, one of the last 50 closed here |
| Agent logo | The agent the conversation runs in |
| Dot on the logo | Red: it waits for you, with a dialog or a question in its plan asked after your last message. Red ring: such a question while it is still working. Green: a turn is running. Green ring: only background work runs. No dot: stopped, with nothing asked |
| Title | Bold, on a tinted row, for the conversation in front; in the title colour you picked |
| Crown | It supervises other conversations (see [Supervisors](#supervisors)) |
| Badges | Labels from its agent, and the name of its worktree |
| `· 3 processes`, in red | More than one process has it open |
| Window or terminal icon | It is open in another VS Code window, or in a terminal or another program |
| Pin | You pinned it |
| Envelope | It has a reply you have not read |
| Time | How long ago its last message came: `now`, `5m`, `2h`, `3d`, `2mo`, `1y`; in Recently closed, how long ago it closed: `closed 5m` |

A conversation counts as read after it stays in front for 1.5 seconds. A row is dimmed if the conversation is open somewhere else. If it's open only in a terminal or another program, you see a not-allowed pointer over the row.

## How rows are ordered

Within each group and `Ungrouped`, conversations open anywhere come first, ordered by the 15-minute slot of their last message. Slots start at :00, :15, :30 and :45 on this machine's clock, with the newest slot first. Conversations that aren't open anywhere follow in order of last message, newest first. These include rows with a grey stripe.

A row's position within its slot depends on when you open the conversation and when a message arrives.

| What happens | Where the row goes |
| --- | --- |
| A new message in the same 15-minute slot | It stays where it is |
| A new message in a newer slot | First in that slot |
| A conversation starts | First in the current slot |
| You open or reopen a conversation | Last in its slot |
| A conversation closes | Among the rows not open anywhere, by its last message |
| You pin it, or a turn starts | It stays where it is |
| You reload the window, or open a new one | Each slot is sorted by last activity |

Rows stay in place while your pointer is over the list, a menu is open or you have a row highlighted with the arrow keys. New rows still appear. The list applies the new order afterwards.

## See the details of a row

Rest your pointer on a row for 600 ms to see its details.

| Line | When it is there |
| --- | --- |
| `Codex · Ungrouped` | Always: the agent and the section |
| `Session ID: <id>` | Always |
| `Started <date and time>`, `Last active <date and time>` | When its agent reports them |
| `A dialog waits for you`, `Asked you a question and stopped`, `Asked you a question and is still working`, `A turn is running`, `Background work is running` | When the row has a dot |
| `Supervisors: <title> (lead); observing: <title>` | When other conversations supervise it, lead first: `no lead` when it has only observers, and `not open` after a supervisor that no VS Code window shows |
| `Open in this window`, `Open in the VS Code window "<name>"`, `Runs in <place>` | Where it is open, and where a turn runs |
| `Worktree: <name>`, `Open in 2 processes at once` | When they apply |
| Its agent's badges and extra lines | When its agent adds them |

The details box appears below the row or, if there isn't room, above it. Rest your pointer on a button in the New bar or on a row button for 400 ms to see its name in the same kind of box.

![The details box of a conversation in the Conversations sidebar](../images/shots/conversations-hover.png)

## Open a conversation

Click a row or press Enter on a highlighted row to open its conversation. If it's already open, Agent Plus doesn't open a second copy.

| Where it is now | What opening the row does |
| --- | --- |
| Open in this window | Brings it to the front, in its tab or in the side bar |
| Open in another VS Code window on this machine | That window shows it and comes to the front. If that window does not answer within 5 seconds: `"<title>" is open in <place>, which did not answer. Close it there, or reload that window, to open it here.` |
| Open only in a terminal or another program | Nothing opens. A notification asks you to close it there first, so that two programs do not write the same conversation |
| Not open | It opens in this window, where you last had it, else where its agent opens conversations first, usually a tab |

To choose where to open a conversation, use `Open in Tab` or `Open in Sidebar` in the row menu. Opening an [archived conversation](archive-and-delete.md) leaves it in `Archived`.

## Narrow the list

Use the chips, search box and agent filter to choose which rows you see. Each chip above the sections shows a count:

- `All`: conversations that match the search and agent filter.
- `Open`: conversations open in this window.
- `Running`: conversations with a turn or background work running.
- `Needs you`: conversations with a red dot or red ring.
- `Pinned`: conversations you pin.

Click the selected chip again to return to `All`. When you hide an agent or enter a search, the chip counts include only rows that remain visible under those filters.

To search, click the search icon in the view's title bar, run **Agent Plus: Search Conversations** or start typing while the list has focus. Search matches the title or Git branch. Four or more characters with no spaces also match part of the session ID. Press `Enter` to open the first match. Press `Escape` to clear the box and `Escape` again to close it. Your search stays in place when the view redraws and clears when you reload.

Click the filter icon or run **Agent Plus: Choose the Agents Shown**. The menu has a checkbox for each agent. Clear a checkbox to hide that agent's rows. If no rows match your filters, you see `No conversations match`.

![A search for "budget" in the Conversations sidebar, which leaves the one conversation whose title has the word](../images/shots/conversations-search.png)

## Jump to a conversation by title or ID

Run **Agent Plus: Find Conversation by Title or ID...** and pick a conversation to open it. The command is in the view's `...` menu and the **Command Palette**.

You can choose from up to 200 conversations, with open conversations first, followed by the newest. Archived conversations are marked. Temporary conversations and hidden background conversations don't appear.

Type to match conversations as you would in the search box. When part of a session ID matches, the list highlights the part you type. Picking a conversation has the same effect as clicking its row.

![Find Conversation by Title or ID with "budget" typed](../images/shots/conversations-find.png)

## Reopen a closed conversation

`Recently closed` lists conversations you close in this window. Press Ctrl+Shift+T (Cmd+Shift+T on macOS) to reopen the last one if the last thing you closed in this window was a conversation. Otherwise the shortcut keeps its usual VS Code action.

`agentPlus.sessions.recentlyClosed` sets how many conversations appear here. The default is 10; set it to 0 to hide the section. It shows only conversations that aren't open in this window now, newest closure first, with `closed <age>` on each row. In their own sections, a grey stripe marks the last 50 conversations you closed. The record survives a window reload and excludes temporary conversations.

**Agent Plus: Reopen Closed Conversation**, in the view's `...` menu and the **Command Palette**, opens the most recently closed conversation that isn't open here. It opens where you last had it. If there's none to reopen, the command runs VS Code's **Reopen Closed Editor**.

## Organize conversations

You can pin, rename, colour or group conversations and mark them as read. See [Organize conversations](organize-conversations.md) to select several at once, use the keyboard and row menu, or show background runs.

## Archive and delete conversations

You can [archive a conversation](archive-and-delete.md) by hand or have it archived after 14 days idle. Archived conversations are deleted 90 days later, or you can delete one by hand.

## Temporary conversations

A [temporary conversation](temporary-conversations.md) stays out of the list and is deleted a few minutes after you close it.

## Account & usage

`Account & usage` shows one block for each agent whose extension reports account and usage information. If no agent reports any, the section is hidden.

Each block starts with the agent's logo and name and up to three links. Below them you see labels and values, followed by usage bars with percentages. A bar turns orange at 80%. Its reset time appears as a duration, such as `resets 2h 15m`, or as a date if the reset is more than a day away.

`This conversation` shows details about that agent's conversation in front, or the last one that was in front. A line separates one agent's block from the next.

## Supervisors

A crown after the title marks a conversation that supervises others. Rest your pointer on a supervised conversation to see its supervisors in the row's details box.

The crown appears whichever agent the supervisor runs in. [Supervisors](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) are a feature of Claude Code Plus. A Claude Code supervisor can also close, reopen and archive Codex and OpenCode conversations.

## Restricted Mode

In an untrusted workspace, you can view and open conversations without changing them. You can use the chips, search, the agent filter and **Agent Plus: Find Conversation by Title or ID...**. `Mark as Unread` and `Mark as Read` apply in this window; the marks are saved once you trust the workspace.

The New bar, the hourglass and the row buttons are hidden. You can't drag or rename conversations, and the other menu items are hidden. No conversations are archived or deleted automatically.

Above the list you see `Restricted Mode: the list shows conversations and changes nothing. Some agents start only in a trusted workspace.` Select **Manage Workspace Trust** to manage trust for the workspace.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.sessions.recentlyClosed` | `10` | How many conversations closed in this window [Recently closed](#reopen-a-closed-conversation) lists, 0 to 50; 0 hides the section |
| `agentPlus.sessions.hideBackground` | `true` | Hides [background runs, sub-agents and empty conversations](organize-conversations.md#show-background-runs-sub-agents-and-empty-conversations) |

The settings for archiving and deleting are in [Archive and delete conversations](archive-and-delete.md#settings), and the one for temporary conversations in [Temporary conversations](temporary-conversations.md#settings).

## Limits

- The list is in English in every display language, except the supervisors line of a row's details, which follows VS Code's display language in Simplified or Traditional Chinese.
- The `Started` and `Last active` times in a row's details are in the time zone of the machine the extension runs on; in a remote window, the remote machine's.
- What you can do with a conversation (start one in the side bar, rename, delete, temporary conversations, account and usage, the agent's own menu items) depends on its agent's extension.
- The list's records are kept in `~/.agent-work-plan/session-list/` on the machine the extension runs on, so windows connected to another machine keep their own.

## See also

- [Organize conversations](organize-conversations.md)
- [Archive and delete conversations](archive-and-delete.md)
- [Temporary conversations](temporary-conversations.md)
- [Conversations panel](conversations-panel.md)
- [Notifications and the status bar](notifications.md)
- [Settings and commands](settings.md)
