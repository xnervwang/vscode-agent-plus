# Settings and commands

Every Agent Plus setting and command, with the chapter that explains it. In VS Code's Settings editor, search for `agentPlus` to find the settings under **Agent Plus**.

## Settings

| Setting | Default | Explained in |
| --- | --- | --- |
| `agentPlus.tokenMode` | `all` | [Token costs](token-costs.md#choose-a-token-mode) |
| `agentPlus.skillSearch` | `auto` | [Skill search](skill-search.md#settings) |
| `agentPlus.workPlanView` | `true` | [Work plan](work-plan.md#settings) |
| `agentPlus.conversationsView` | `true` | [Conversations panel](conversations-panel.md#settings), [Notifications and the status bar](notifications.md#see-which-conversations-need-you) |
| `agentPlus.notifications.enabled` | `true` | [Notifications and the status bar](notifications.md#turn-notifications-off) |
| `agentPlus.notifications.finished` | `true` | [Notifications and the status bar](notifications.md#turn-notifications-off) |
| `agentPlus.notifications.waiting` | `true` | [Notifications and the status bar](notifications.md#turn-notifications-off) |
| `agentPlus.webviewRequestLimit` | `ask` | [VS Code's request limit](request-limit.md#when-agent-plus-asks) |
| `agentPlus.sessions.archiveAfterDays` | `14` | [Archive and delete conversations](archive-and-delete.md#what-the-list-archives-and-deletes-on-its-own) |
| `agentPlus.sessions.deleteArchived` | `true` | [Archive and delete conversations](archive-and-delete.md#what-the-list-archives-and-deletes-on-its-own) |
| `agentPlus.sessions.deleteAfterDays` | `90` | [Archive and delete conversations](archive-and-delete.md#what-the-list-archives-and-deletes-on-its-own) |
| `agentPlus.sessions.recentlyClosed` | `10` | [Conversations sidebar](conversations.md#reopen-a-closed-conversation) |
| `agentPlus.sessions.hideBackground` | `true` | [Organize conversations](organize-conversations.md#show-background-runs-sub-agents-and-empty-conversations) |
| `agentPlus.temporaryConversations.deleteAfterMinutes` | `10` | [Temporary conversations](temporary-conversations.md#after-you-close-it) |
| `agentPlus.messages.maxInARow` | `5` | [Messages between conversations](messages.md#limit-messages-in-a-row) |

`agentPlus.tokenMode`, `agentPlus.skillSearch` and `agentPlus.webviewRequestLimit` are user settings; the others can also be set for a workspace.

## Commands

| Command | In the Command Palette | Where else | Explained in |
| --- | --- | --- | --- |
| **Agent Plus: Refresh** | yes | The Work plan view's title bar | [Work plan](work-plan.md#open-the-plan-file) |
| **Agent Plus: Open the Work Plan File** | yes | The Work plan view's title bar, a row's right-click menu | [Work plan](work-plan.md#open-the-plan-file) |
| **Agent Plus: Show Conversations** | yes | The Work plan view's title bar, a click on the **Conversations** status bar entry while `agentPlus.conversationsView` is on | [Conversations panel](conversations-panel.md#the-conversations-view) |
| **Agent Plus: Show Status** | yes | | [Getting started](getting-started.md#check-that-it-works) |
| **Agent Plus: Put Back VS Code's Request Limit** | yes, also when no extension that uses Agent Plus is installed | | [VS Code's request limit](request-limit.md#put-the-limit-back) |
| **Agent Plus: Choose the Token Mode** | yes | A click on the token mode entry in the status bar | [Token costs](token-costs.md#choose-a-token-mode) |
| **Agent Plus: Show a Row of the Work Plan** | no | A click on a row of the Work plan view | [Work plan](work-plan.md#look-at-a-row) |
| **Agent Plus: Answer a Question** | no | A click on a question in the Conversations view | [Conversations panel](conversations-panel.md#answer-a-question) |
| **Agent Plus: Go to a Conversation** | no | A click on a doing row in the Conversations view, a waiting row's link, a plan bar's supervisor label | [Work plan](work-plan.md#rows-that-wait-for-something) |
| **Agent Plus: Show Where a Conversation Stands** | no | A click on a conversation in the Conversations view | [Conversations panel](conversations-panel.md#see-where-a-conversation-stands) |
| **Agent Plus: Go to the Conversation** | no | The arrow at the end of a conversation's row in the Conversations view | [Conversations panel](conversations-panel.md#the-conversations-view) |
| **Agent Plus: Show the Conversations That Need You** | yes | A click on the **Conversations** status bar entry while `agentPlus.conversationsView` is off | [Notifications and the status bar](notifications.md#see-which-conversations-need-you) |
| **Agent Plus: Open a Conversation That Needs You** | no | **Open** on a notification | [Notifications and the status bar](notifications.md#open-the-conversation-from-a-notification) |
| **Agent Plus: Show a Conversation's Work Plan** | no | A click on a plan bar | [Plan bar](plan-bar.md#read-the-bar) |
| **Agent Plus: Answer a Question in a Conversation's Plan** | no | `to decide` on a plan bar, a question row in the Work plan view | [Plan bar](plan-bar.md#read-the-bar) |
| **Agent Plus: Write About This Row in Its Conversation** | no | The pen at the end of a row in the Work plan view | [Work plan](work-plan.md#write-about-a-row-in-its-conversation) |
| **Agent Plus: Search Conversations** | yes | The Conversations sidebar's title bar | [Conversations sidebar](conversations.md#narrow-the-list) |
| **Agent Plus: Choose the Agents Shown** | yes | The Conversations sidebar's title bar | [Conversations sidebar](conversations.md#narrow-the-list) |
| **Agent Plus: New Group** | yes | The Conversations sidebar's `...` menu | [Organize conversations](organize-conversations.md#group-conversations) |
| **Agent Plus: Reopen Closed Conversation** | yes | The Conversations sidebar's `...` menu; Ctrl+Shift+T (Cmd+Shift+T on macOS) when the last thing closed in the window was a conversation | [Conversations sidebar](conversations.md#reopen-a-closed-conversation) |
| **Agent Plus: Find Conversation by Title or ID...** | yes | The Conversations sidebar's `...` menu | [Conversations sidebar](conversations.md#jump-to-a-conversation-by-title-or-id) |
| **Agent Plus: New Temporary Conversation** | yes | | [Temporary conversations](temporary-conversations.md#start-a-temporary-conversation) |

When an extension that uses Agent Plus is installed, the Command Palette lists every command marked "yes". Without an extension that uses Agent Plus, only **Agent Plus: Show Status** and **Agent Plus: Put Back VS Code's Request Limit** work. The Command Palette lists both, along with the six commands from **Agent Plus: Search Conversations** through **Agent Plus: New Temporary Conversation**.
