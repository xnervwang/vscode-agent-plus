# Archive and delete conversations

Archiving moves a conversation to **Archived** in the **Conversations** sidebar, where you can still open it. The list archives idle conversations and later deletes archived ones on its own, or you can delete an archived conversation by hand.

## Archive or restore a conversation

Choose `Archive` from a conversation's row buttons or menu. You can archive any conversation, even if it's open or running. It leaves its group and loses its pin.

In **Archived**, the most recently archived conversations appear first. You can open and run a conversation there. Opening it leaves it in **Archived**. To restore it to **Ungrouped**, choose `Unarchive`.

To archive or restore several at once, [select several conversations](organize-conversations.md#select-several-conversations).

## What the list archives and deletes on its own

By default, the list archives a conversation after 14 days without a message and deletes it 90 days later, unless the conversation is protected.

A conversation's state determines when you or the list can archive or delete it.

| A conversation that is | Archived on its own | Deleted on its own, once archived | Deleted by hand, once archived |
| --- | --- | --- | --- |
| Pinned | No | No | No |
| Open in any window, terminal or program | No | No | No |
| Running, or waiting for you | No | No | No |
| In a group | No | Archiving takes it out of its group | Archiving takes it out of its group |
| Unread, or with a question for you | No | Yes | Yes |
| None of these | After `archiveAfterDays` days without a message | After `deleteAfterDays` days | Yes |

When more than one row applies, a No in any of them wins.

Deleting, on its own or by hand, also needs its agent's extension to support it. Archiving by hand works on every conversation.

`agentPlus.sessions.archiveAfterDays` sets how many days a conversation can go without a message before the list archives it. The default is 14 days. Set it to 0 to turn off automatic archiving.

`agentPlus.sessions.deleteArchived` is on by default. While it's on, the list deletes an eligible archived conversation after `agentPlus.sessions.deleteAfterDays` days (90 by default). The count starts when the conversation is archived or at its last message, whichever is later. Deletion requires support from the agent's extension.

In a trusted workspace, the list checks each project at most once an hour, in one window at a time. It also checks half a second after you change any of these three settings. These checks skip [temporary conversations](temporary-conversations.md).

You don't receive a notification. The **Agent Plus** output lists what the checks archive and delete, for example: `session list: archived 3 conversation(s) inactive for 14 days or more`.

## Delete an archived conversation

Choose `Delete...` from an archived conversation's row menu. The menu offers it only if the conversation is unpinned, is not open anywhere, and is not running, and its agent's extension supports deletion.

The dialog asks `Delete "<title>" from disk?` and says `This cannot be undone.` It names each conversation and its agent and tells you what the agent removes. If the dialog skips any selected conversations, it lists them with a reason for each, such as `it is pinned`, `it is open in this window`, or `it is running`.

When you confirm, the deleted conversations leave the list at once.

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
