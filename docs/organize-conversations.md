# Organize conversations

In the **Conversations** sidebar, you can use a row's buttons and right-click menu to pin, colour and group conversations from any agent, and to rename them where the agent's extension supports it. Your changes apply across the project's windows.

![A row's menu in the Conversations sidebar with the Title Color submenu open](../images/shots/conversations-menu.png)

## Pin a conversation

Click the pin button on the row or choose `Pin` from its menu. The row buttons replace the time when you point at the row or highlight it with the keyboard. A purple pin marks a pinned row.

A pinned conversation is never archived or deleted automatically, and you can't delete it by hand while it's pinned. Choose `Unpin` to remove the pin. [Archiving the conversation by hand](archive-and-delete.md) also removes its pin.

See [how rows are ordered](conversations.md#how-rows-are-ordered) for where pinned rows appear. Select the [`Pinned` chip](conversations.md#narrow-the-list) to see only pinned conversations.

## Rename a conversation

If the agent's extension supports renaming, click the rename button, choose `Rename` from the row menu or press F2 on a highlighted row. You can also rename archived conversations.

The title becomes editable with the whole title selected. Press Enter or click away to save, or press Escape to cancel. If you leave the title empty or unchanged, the conversation keeps its title.

If the conversation is running in another process, you can't rename it here. The message tells you where to rename it: `"<title>" runs in <place>, which would write its old title back. Rename it there.`

## Colour a title

Choose `Title Color` from the row menu. A tick marks the current choice. You can choose **Default**, **Red**, **Blue**, **Green**, **Yellow**, **Purple**, **Orange**, **Pink** or **Cyan**. The title uses your theme's colours, and [the project's windows share your choice](conversations.md#what-the-list-shows).

## Mark a conversation read or unread

Choose `Mark as Unread` or `Mark as Read` from the row menu. An envelope marks an unread row.

If you mark the conversation in front of you unread, it stays unread until you bring another conversation to the front or open the unread conversation from the list.

## Select several conversations

Ctrl+click a row (Cmd+click on macOS) to add it to or remove it from your selection. Shift+click another row to select the range between the two rows. Press Escape to clear the selection.

Right-click a selected row to act on the whole selection. Menu items include the number of selected conversations, for example `Pin 3 Conversations` and `Archive 3 Conversations`. Dragging a selected row moves all selected rows together.

## Use the keyboard

You can use the keyboard to move through the list and choose actions from a row's menu.

| Key | What it does |
| --- | --- |
| Up, Down | Moves the highlight through the rows |
| Enter | [Opens](conversations.md#open-a-conversation) the highlighted conversation |
| F2 | Renames it |
| Shift+F10, or the context menu key | Opens its menu |
| Escape | One at a time: closes a menu, empties the search box, closes it, clears the selection, clears the highlight |
| Up, Down, Right, Left, Enter, Space in a menu | Up and Down move; Right opens a submenu and Left closes it; Enter or Space picks. A submenu also opens when the pointer rests on it |

## Group conversations

Groups are sections you create to hold conversations from any agent. To create a group, choose one of these commands:

- **Agent Plus: New Group** in the **Conversations** sidebar's `...` menu
- `New Group` in a group header's menu
- `New Group from Conversation` in a row's menu

The group appears last as `New group`, with its name ready to edit. Press Enter or click away to keep what you type. Press Escape to keep `New group`. You can have up to 100 groups, and a name can have up to 100 characters.

Choose `Add to Group` from a row's menu and pick the group, or drag rows onto a group's header or one of its rows. To take conversations out, choose `Remove from Group` or drag the rows onto **Ungrouped**. You can't add archived conversations. Conversations in a group are exempt from [automatic archiving](archive-and-delete.md).

To start a conversation in a group, right-click its header, choose `New Conversation in This Group` and pick an agent. The conversation joins the group when its agent reports it.

The header menu also lets you rename the group with `Rename Group` or reorder it with `Move Up` and `Move Down`. `Delete Group` deletes the group without asking for confirmation and moves its conversations to **Ungrouped**.

## The row menu

Right-click a row to see which actions are available for that conversation. In Restricted Mode, the menu keeps only `Open in Tab`, `Open in Sidebar`, `Mark as Unread` and `Mark as Read`.

| Item | When it is there |
| --- | --- |
| `Open in Tab`, `Open in Sidebar` | It is not open in this window, and its agent can open it there |
| `Rename` | Its agent can rename conversations |
| `Title Color` | Always |
| `Pin`, `Unpin` | `Pin` when it is neither pinned nor archived; `Unpin` when it is pinned |
| `New Group from Conversation` | It is not archived |
| `Add to Group` | It is not archived, and there is a group to add it to |
| `Remove from Group` | It is in a group |
| `Mark as Unread`, `Mark as Read` | Whichever it is not |
| Its agent's own items | When its agent's extension adds them |
| `Make Temporary...` | It is open in this window and not archived, and its agent supports [temporary conversations](temporary-conversations.md) |
| `Archive`, `Unarchive` | Whichever applies |
| `Delete...` | It is archived and [may be deleted](archive-and-delete.md#delete-an-archived-conversation) |

## Show background runs, sub-agents and empty conversations

Turn off `agentPlus.sessions.hideBackground` to see background runs, sub-agents and empty conversations. When one is in the same section as the conversation that started it, it appears indented beneath that conversation, up to three levels deep.

The setting is on by default. While it's on, these conversations don't appear in any section, chip or **Find Conversation** entry. Counts and badges exclude them, as does the status bar count in every other window.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.sessions.hideBackground` | `true` | Hides background runs, sub-agents and empty conversations everywhere in the list and its counts |

## See also

- [Conversations sidebar](conversations.md)
- [Archive and delete conversations](archive-and-delete.md)
- [Settings and commands](settings.md)
