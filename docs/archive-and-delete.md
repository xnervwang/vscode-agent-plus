# Archive and delete conversations

Archiving moves a conversation to **Archived** in the **Conversations** sidebar, where you can still open it. The **Conversations** list automatically archives conversations that go a set number of days without a message, and later deletes them. You can also delete an archived conversation yourself.

## Archive or restore a conversation

Click the `Archive` button on the conversation's row or choose `Archive` from the row menu. You can archive any conversation, even if it's open or running. It leaves its group and loses its pin.

In **Archived**, the most recently archived conversations appear first. You can open and run a conversation there without taking it out of **Archived**. To restore it to **Ungrouped**, choose `Unarchive`.

To archive or restore conversations together, [select several conversations](organize-conversations.md#select-several-conversations).

## What the list archives and deletes on its own

By default, the list archives a conversation after 14 days without a message and deletes it 90 days later. The table and the paragraphs after it say which conversations it leaves alone.

| A conversation that is | Archived on its own | Deleted on its own, once archived | Deleted by hand, once archived |
| --- | --- | --- | --- |
| Pinned | No | No | No |
| Open in any window, terminal or program | No | No | No |
| Running, or waiting for you | No | No | No |
| In a group | No | Archiving takes it out of its group | Archiving takes it out of its group |
| Unread, or with a question for you | No | Yes | Yes |
| None of these | After `agentPlus.sessions.archiveAfterDays` days without a message | After `agentPlus.sessions.deleteAfterDays` days | Yes |

When more than one row applies, a No in any of them wins. Both automatic and manual deletion require support from the agent's extension.

`agentPlus.sessions.archiveAfterDays` sets how many days a conversation can go without a message before the list archives it: 14 by default, or 0 to turn automatic archiving off.

`agentPlus.sessions.deleteArchived` is on by default. While it's on, the list deletes an eligible archived conversation after `agentPlus.sessions.deleteAfterDays` days (90 by default). The count starts when the conversation is archived or at its last message, whichever is later.

In a trusted workspace, the list checks each project on a schedule, at most once an hour and in one window at a time. It also checks half a second after you change any of these three settings. Neither check touches [temporary conversations](temporary-conversations.md).

You don't receive a notification. The **Agent Plus** channel of the **Output** panel lists what the checks archive and delete, for example: `session list: archived 3 conversation(s) inactive for 14 days or more`.

## Delete an archived conversation

Choose `Delete...` from an archived conversation's row menu, or from the menu of a selection of archived conversations. If its agent's extension supports deletion, the menu offers `Delete...` only when the conversation is unpinned, closed everywhere, and neither running nor waiting for you.

The dialog asks `Delete "<title>" from disk?` and says `This cannot be undone.` It names each conversation and its agent and tells you what the agent removes. If the dialog skips any selected conversations, it lists them with a reason for each, such as `it is pinned`, `it is open in this window`, or `it is running`.

The list drops the deleted conversations as soon as you confirm.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.sessions.archiveAfterDays` | `14` | Days without a message after which a conversation is archived on its own, 0 to 3650; 0 turns this off |
| `agentPlus.sessions.deleteArchived` | `true` | Deletes archived conversations on their own after `agentPlus.sessions.deleteAfterDays` |
| `agentPlus.sessions.deleteAfterDays` | `90` | Days, 1 to 3650, from when a conversation was archived or from its last message, whichever is later, until it is deleted |

## See also

- [Conversations sidebar](conversations.md)
- [Organize conversations](organize-conversations.md)
- [Settings and commands](settings.md)
