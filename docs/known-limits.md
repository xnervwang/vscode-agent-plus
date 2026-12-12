# Known limits

These limits apply across Agent Plus features; for limits specific to one feature, use the chapter links at the end.

## Windows of one machine

Your VS Code windows keep each other up to date on each conversation's state, notifications and the status bar count through files in `~/.agent-work-plan`, in your home folder on the machine where Agent Plus runs. The windows also pass along answers you send from the [Answer view](conversations-panel.md#answer-a-question), deliver messages between conversations and request that another window open a conversation. VS Code Stable and VS Code Insiders share that folder when both run on the same machine.

In a Remote-SSH window, Agent Plus uses the remote machine's folder, so the window shares updates only with windows connected to that machine.

## Bringing another window to the front

When a conversation is open in another window, you can bring that window to the front by choosing **Open** on a notification, clicking its row in the **Conversations** sidebar or choosing **Go to the conversation**. Agent Plus uses VS Code's `code` command with the window's folder or saved workspace.

Agent Plus cannot bring a window to the front if it has no folder, has an untitled workspace or uses a remote folder. The command also cannot reach a VS Code instance you start with its own `--user-data-dir`. In each case, the conversation still appears in that window.

## Restricted Mode

In an untrusted workspace, Agent Plus reads and displays information. In the [**Conversations** sidebar](conversations.md#restricted-mode), you can open, search and filter conversations and mark them read or unread. Rows in the **Work plan** view have no pen. You cannot send answers from the [**Answer** view](conversations-panel.md#restricted-mode).

Agent Plus does not send or accept answers or messages, archive or delete conversations automatically, or change VS Code's [request limit](request-limit.md).

If VS Code disables the agent's extension in an untrusted window, Agent Plus shows no views and stays silent there until you trust the workspace.

## Languages

| Part | Languages |
| --- | --- |
| The Conversations panel and its Answer view, the status bar entry, the waiting words of plan rows (`waiting for ...`), and the pen's text and title | English, or Simplified Chinese when VS Code's display language is Simplified Chinese |
| The [plan bar](plan-bar.md)'s supervisor label, `to decide` and waiting words | English, Simplified Chinese or Traditional Chinese, as the extension that draws the bar asks |
| The supervisors line in a row's details in the Conversations sidebar | English, Simplified Chinese or Traditional Chinese, following VS Code's display language |
| Everything else: the Conversations sidebar, the notifications, the dialogs, the other command titles | English |

## What depends on the agent's extension

- In the Conversations sidebar: opening a new conversation in VS Code's side bar with **New in sidebar**, temporary conversations, renaming and deleting conversations, account and usage information, and the agent's own menu items
- In the work plan and the Conversations panel: the pen on a plan row, the brief, and a supervisor's suggested answers
- Messages between conversations

## VS Code versions

You need VS Code 1.96 or later to use Agent Plus. The [request limit](request-limit.md) is in VS Code's files in version 1.130 and later.

## Limits in other chapters

- The envelope in the Conversations panel is hidden while `explorer.decorations.badges` is off: [Conversations panel](conversations-panel.md#limits).
- A remote window changes the request limit only in a VS Code installed in one of the standard folders: [Remote windows](request-limit.md#remote-windows).
- In a remote window, the times in a row's details use the remote machine's time zone: [Conversations sidebar](conversations.md#limits).
- Agent Plus shows no plan for a plan file over 8 MB: [Work plan](work-plan.md#limits).
- Notifications appear only in a focused VS Code window, and there are no system notifications: [Notifications and the status bar](notifications.md#which-window-shows-a-notification).
