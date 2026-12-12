# Notifications and the status bar

Agent Plus counts conversations that need you across all VS Code windows on this machine. The window you're working in shows a notification when a conversation starts waiting for you or finishes with a reply you haven't read.

![The status bar entry and its hover, listing a conversation that waits for an answer to a question in its plan](../images/shots/status.png)

## The status bar count

The status bar reads `N conversations need you` when at least one conversation is waiting for you. Otherwise, it reads `Conversations M`, where `M` is the number of running conversations in your workspace.

A conversation needs you when it asks for permission, a choice, an answer on a question form, or a review of a plan or a message from another conversation. It also needs you if its plan asks a question after your last message. Look for a red dot or red ring in the **Conversations** sidebar.

`N` counts each waiting conversation once across all projects and VS Code windows on this machine, including the conversation in front of you. An unread reply alone does not count toward `N`; it can bring a notification instead (see [When a notification is shown](#when-a-notification-is-shown)).

The badge on the panel's **Conversations** tab shows the same `N` as the status bar. The badge on the **Conversations** sidebar icon and its `Needs you` chip count only conversations in this window's project.

### Which conversations count

Temporary conversations don't count. When [`agentPlus.sessions.hideBackground`](organize-conversations.md#show-background-runs-sub-agents-and-empty-conversations) is on, the count also excludes background runs, sub-agents and empty conversations.

A plan question still counts after the turn ends and after the conversation stops. If the stopped conversation isn't open in any window, it counts only if it was active in the last 14 days. Plan questions count only when the agent's extension reports when you last wrote.

If no window has the project open, a conversation in that project counts only while it's running and a window reports that it's waiting for you.

## See which conversations need you

Hover over the status bar entry to see which conversations need you. Click it to focus the **Conversations** view in the panel.

The hover groups conversations under two headings: `Waiting for your answer to a question in their plan:` and `Waiting for you to approve something or answer:`. Each group lists up to 10 conversations, followed by `and N more` if there are more. A conversation from another project has ` · in <project>` at the end of its line.

With `agentPlus.conversationsView` off, the entry appears only when `N` is above zero. Clicking it opens a list where you can pick a conversation to open. The list includes conversations that need you and conversations that stopped with an unread reply.

Run **Agent Plus: Show the Conversations That Need You** to open that list at any time. If the list is empty, you see `No conversation needs you now.`

When your VS Code display language is Simplified Chinese, the status bar entry and its hover appear in Simplified Chinese.

## When a notification is shown

You get a notification when a conversation starts waiting for you, or when it stops with an unread reply and stays stopped for 5 seconds. Notifications cover conversations running in any VS Code window on this machine, across all projects.

A plan question triggers one notification with the question's wording. If later turns leave the same question unanswered, you don't get another notification for it, even if a timer runs the conversation again after each turn. A newer question gets its own notification.

You don't get a notification when another turn starts as soon as one ends, as with a queued message, or when only an envelope appears. You don't get one for a reply to a turn you didn't start, such as a turn started by a timer or a message from another conversation. A turn that a finished background command or sub-agent starts counts as yours, since it carries on work you asked for. Background work that ends more than 10 minutes after the reply doesn't trigger a notification either.

A window shows no notifications during its first 10 seconds. Changes within 2 seconds arrive together, with one notification per conversation.

### What the notification says

The notification text depends on why the conversation needs you or whether it has finished.

| The conversation | The notification says |
| --- | --- |
| Waits for you to approve a tool | `"<title>" is waiting for you to approve Bash.` |
| Waits for your approval, with no tool named | `"<title>" is waiting for your approval.` |
| Asks you a question | `"<title>" has a question for you.` |
| Has a plan for you to review | `"<title>" has a plan for you to review.` |
| Waits for you to choose | `"<title>" is waiting for you to choose.` |
| Asks you a question in its plan | `"<title>" has a question for you in its plan: <the question, up to 120 characters>` |
| Holds a message from another conversation for you | `"<title>" has a message from another conversation for you to review.` |
| Waits for you without saying why | `"<title>" is waiting for you.` |
| Stopped with a reply you have not read | `"<title>" finished.` |

Each notification starts with the time in your time zone, such as `[14:05]`. For a notification from another day, the timestamp includes the date: `[Nov 25 20:05]`. If you have more than one agent installed, the text after the timestamp starts with the agent's name: `Codex: "<title>" finished.`

## Which window shows a notification

Only the VS Code window you're working in shows notifications. It skips the conversation in front of you and any conversation open in one of its tabs or in its sidebar. A tab's dot shows the conversation's state, and the status bar counts conversations waiting for you.

If no VS Code window has focus when a notification arrives, you see it once when a window regains focus, provided the conversation still needs you. There is no system notification outside VS Code.

## Open the conversation from a notification

Click **Open** to bring the conversation and the window that shows it to the front. Click **Dismiss** to close the notification. Each conversation has its own notification and **Open** button.

If no window shows the conversation, you see `"<title>" is not open in any VS Code window on this machine.` If the agent's extension can open the conversation in your current window, click **Open it here**.

## Turn notifications off

You can turn off all notifications or just one kind. The status bar count stays the same.

- Turn off `agentPlus.notifications.enabled` for all notifications.
- Turn off `agentPlus.notifications.waiting` for conversations waiting for you, including plan questions and held messages from other conversations.
- Turn off `agentPlus.notifications.finished` for unread replies from conversations that have stopped.

Agent Plus drops notifications while they're turned off. Turning them back on won't show the ones you missed.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.notifications.enabled` | `true` | Shows notifications; off turns off both kinds below |
| `agentPlus.notifications.waiting` | `true` | Notifications for conversations waiting for you |
| `agentPlus.notifications.finished` | `true` | Notifications for conversations that stopped with a reply you have not read |
| `agentPlus.conversationsView` | `true` | Also decides what a click on the status bar entry does (see [Conversations panel](conversations-panel.md#settings)) |

## Limits

- VS Code windows share all this through a folder in your home folder on the machine the extension runs on, so a Remote-SSH window hears only from the windows on that machine (see [Known limits](known-limits.md#windows-of-one-machine)).
- **Open** brings the other window to the front with VS Code's `code` command, which needs that window to have a local folder or a saved workspace open, and does not reach a VS Code started with its own `--user-data-dir` (see [Known limits](known-limits.md#bringing-another-window-to-the-front)).
- The notifications are in English.
- Until Agent Plus learns your time zone from the **Answer** view or from the agent's extension, a notification's time is in the time zone of the machine the extension runs on, followed by the zone's name, such as `[14:05 UTC]`.

## See also

- [Conversations sidebar](conversations.md)
- [Conversations panel](conversations-panel.md)
- [Messages between conversations](messages.md)
- [Settings and commands](settings.md)
