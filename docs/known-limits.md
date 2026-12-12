# Known limits

These limits apply across Agent Plus features; for limits specific to one feature, use the chapter links at the end.

## Windows of one machine

Your VS Code windows share conversation states, notifications, the status bar count, answers, messages and requests to open a conversation. They use `~/.agent-work-plan` in your home folder on the machine where Agent Plus runs. VS Code Stable and Insiders share this folder on the same machine.

In a Remote-SSH window, Agent Plus uses the remote machine's folder. The window shares updates only with windows connected to the same remote machine. Your local windows do not receive those updates.

## Bringing another window to the front

When a conversation is open in another window, you can bring that window to the front by choosing **Open** on a notification, clicking the conversation's row or choosing **Go to the conversation**. Agent Plus uses VS Code's `code` command with the window's folder or saved workspace.

Agent Plus cannot bring a window to the front if it has no folder, has an untitled workspace or uses a remote folder. The command also cannot reach a VS Code instance you start with its own `--user-data-dir`. In each case, the conversation still appears in that window.

## Restricted Mode

In an untrusted workspace, Agent Plus reads and displays information. In the [**Conversations** sidebar](conversations.md#restricted-mode), you can open, search and filter conversations and mark them read or unread. Rows in the **Work plan** view have no pen. You cannot send answers from the [**Answer** view](conversations-panel.md#restricted-mode).

Agent Plus does not send or accept answers or messages, archive or delete conversations automatically, or change VS Code's request limit.

If VS Code disables the agent's extension in an untrusted window, Agent Plus shows no views and stays silent there until you trust the workspace.

## Languages

The languages you see depend on which part of Agent Plus you use.

| Part | Languages |
| --- | --- |
| The Conversations panel and its Answer view, the status bar entry, the waiting words of plan rows, and the pen's text and title | English, or Simplified Chinese when VS Code's display language is Simplified Chinese |
| The plan bar's supervisor label, `to decide` and waiting words | English, Simplified Chinese or Traditional Chinese, as the extension that draws the bar asks |
| The supervisors line in a row's details in the Conversations sidebar | English, Simplified Chinese or Traditional Chinese, following VS Code's display language |
| Everything else: the Conversations sidebar, the notifications, the dialogs, the other command titles | English |

## What depends on the agent's extension

Agent Plus shows what each agent's extension reports. Your agent's extension determines which of these features you can use:

- In the Conversations sidebar: opening a new conversation in VS Code's side bar with **New in sidebar**, temporary conversations, renaming and deleting conversations, account and usage information, and the agent's own menu items
- In the work plan and the Conversations panel: the pen on a plan row, the brief, and a supervisor's suggested answers
- Messages between conversations

## VS Code versions

You need VS Code 1.96 or later to use Agent Plus. The [request limit](request-limit.md) is in VS Code's files in version 1.130 and later.

## Limits of one feature

Each of these concerns one feature, and the link leads to its chapter.

- The envelope in the Conversations panel is hidden while `explorer.decorations.badges` is off: [Conversations panel](conversations-panel.md#limits).
- A remote window changes the request limit only in a VS Code installed in the usual place: [Remote windows](request-limit.md#remote-windows).
- The times in a row's details are in the remote machine's time zone in a remote window: [Conversations sidebar](conversations.md#limits).
- A plan file over 8 MB is read as no plan: [Work plan](work-plan.md#limits).
- Notifications appear only in a focused VS Code window, and there are no system notifications: [Notifications and the status bar](notifications.md#which-window-shows-a-notification).
