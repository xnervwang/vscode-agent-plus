# Temporary conversations

Use a temporary conversation for work you don't need to keep. If your agent's extension supports temporary conversations, you can keep a conversation out of the **Conversations** sidebar and have the extension delete it a few minutes after you close it ([After you close it](#after-you-close-it) says when the wait starts).

A temporary conversation stays out of every section of the **Conversations** list, **Recently closed**, and **Find Conversation**, and the list's counts, the sidebar icon's badge and the status bar count all leave it out.

## Start a temporary conversation

Turn on the hourglass beside the New bar. The next conversation you start from the bar is temporary. The hourglass turns off when you start that conversation.

If the agent selected in the New bar cannot start temporary conversations, the hourglass is disabled and shows `<Agent> cannot start temporary conversations`. While the hourglass is on, `New in tab` is disabled if the agent cannot start a temporary conversation in a tab, and `New in sidebar` is disabled if it cannot start one in the sidebar.

From the **Command Palette**, run **Agent Plus: New Temporary Conversation** to start one where the New bar last opened a conversation. The command uses the bar's selected agent if it supports temporary conversations. Otherwise, it uses the first agent that supports them.

## Make an open conversation temporary

Choose `Make Temporary...` from the conversation's menu. If its agent supports temporary conversations, the menu offers it for a conversation that is open in this window and not archived.

The `Make "<title>" temporary?` dialog says the conversation leaves the list and is deleted `<n> minutes` after you close it, `<n>` being the setting below, unless you choose **Keep** in the notice you get when you close it. Select **Make Temporary** to confirm.

## After you close it

The wait starts when no VS Code window shows the conversation, no terminal or other program has it open, and nothing is running or waiting in it. If a window shows the conversation again before the time is up, Agent Plus cancels the wait. Otherwise, after the number of minutes set in `agentPlus.temporaryConversations.deleteAfterMinutes`, Agent Plus asks the agent's extension to delete the conversation.

The window that showed the conversation displays `Temporary conversation "<title>" was closed. It will be deleted in 10 minutes.` (with the default of 10 minutes). Choose **Keep** to make it an ordinary conversation and return it to the list, or **Delete Now** to delete it without waiting.

When the time is up, the agent's extension determines what it removes. Agent Plus saves the deletion time on disk. If deletion is due while VS Code is closed, the agent's extension deletes the conversation the next time you start VS Code.

If you change the number of minutes, the new wait applies to conversations you close after the change.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.temporaryConversations.deleteAfterMinutes` | `10` | Minutes, 1 to 1440, to keep a closed temporary conversation before it is deleted, unless you choose **Keep** |

## See also

- [Conversations sidebar](conversations.md)
- [Settings and commands](settings.md)
