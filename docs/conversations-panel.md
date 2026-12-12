# Conversations panel

The **Conversations** tab in VS Code's bottom panel has two views side by side. In **Conversations**, you see your workspace's running conversations, the questions their plans ask you and the rows they're working on. In **Answer**, you can answer a question or see where a conversation stands.

![The Conversations view with a conversation's questions, and the Answer view showing one of them](../images/shots/panel.png)

## The Conversations view

The **Conversations** view lists the conversations running in this workspace, with the conversation in front first. Under each conversation, you see its questions for you, followed by the plan rows it's working on.

### Which conversations it lists

The view includes conversations from each agent registered in this window if the conversation's folder is inside a workspace folder. Running conversations stay in the list. Stopped conversations appear under the collapsed `N not running, with open rows` group only while their plan has open rows and was written in the last 7 days.

The conversation in front comes first even if it's stopped. The other running conversations appear in this order: `at a permission prompt`, `needs you`, `working`, `replied, not read`, then `idle`. Within each state, the conversation with the most recent activity comes first.

### What a row shows

Each conversation has the same [activity dot](conversations.md#read-a-row) you see in the **Conversations** sidebar. If more than one agent is registered, the dot sits on the agent's logo. Beside the title, you can see `N questions`, `N open` for rows that are neither done nor dropped, `N in a state this version does not know`, the conversation's state, or `no work plan`. An envelope at the end of the row means you have an unread reply.

Hover over a conversation to see its agent, its folder and what it's doing: `Running a turn`, `Turn over, only background work running`, `Waiting for you` or `Stopped`.

### Questions and doing rows

Conversations that need you, are at a permission prompt or are working start expanded. Each question shows its age, for example `asked 5m ago`. A row the conversation is working on has a blue triangle and `doing for <age>` while the turn is running. Otherwise it has a grey pause icon and `doing (conversation idle <age>)`. Click that row to go to the conversation.

Click a conversation's title to see [its brief](#see-where-a-conversation-stands) in **Answer** if its agent keeps one. Otherwise, the title takes you to the conversation. The arrow at the end of the row always takes you to the conversation.

### The badge, and when an agent cannot list

The tab's badge counts conversations that need you. It matches [the status bar count](notifications.md#the-status-bar-count).

If an agent can't list its conversations, the first row says `Could not list the running conversations`. Hover over it for the agent's reason, for example `it has not listed its conversations for 20 seconds; still waiting`. An empty view says `No conversation of this workspace is running or has open rows.`

## Answer a question

Click a question in **Conversations** to open it in **Answer**, type your answer and click **Send**. Your answer reaches the conversation as your own message.

You can also click a row with an amber question mark in the **Work plan** view. Click `to decide` on a plan bar to open that plan's first question.

### Write and send your answer

Above the answer box, you see the conversation's title, `Row N: <row title> · asked <age> ago` and the question. Expand `Row details` to read the row's note and description. **Go to the conversation** opens the conversation.

You can send with Ctrl+Enter (Cmd+Enter on macOS). **Send** is disabled while the box is empty, while your answer is on its way or once the row no longer asks the question.

The conversation receives `My answer to row N ("<question>"):` with your answer on the next line. If the question contains Chinese, Japanese or Korean characters, the line before your answer is in Chinese.

### Your draft, and a question that changes

While the window is open, **Answer** keeps what you type for each question, up to 200 questions. Sending clears the box only if the answer is sent and the box still contains the text you sent.

If the question is reworded, you see the new wording and keep your text. If the row stops asking, you see `This row is no longer asking this. Look at the conversation to see what it needs now.`

### What the status line says

The status under the box shows what happens to your answer, with times in your time zone.

| Status | What it means |
| --- | --- |
| `Sent at 14:05.` | The conversation has your answer as a message |
| `Put in the conversation's input box at 14:05, not sent. Press Enter there to send it.` | Your answer waits in the conversation's message box |
| `Not sent: <reason>. Copied to the clipboard.` | It did not get there; the reason says why, and your answer is on the clipboard |
| `Handed over at 14:05, and whether it arrived is not known. Look in the conversation before sending it again; the answer is kept here.` | A window took it but did not report what happened. It may still arrive, so it is not copied |

## Answer a conversation that is in another window or not running

**Send** finds the VS Code window on this machine that shows the conversation. If the conversation isn't running, **Send** opens it first. The window that shows the conversation has 15 seconds to take your answer.

### A conversation that is not running

For a stopped conversation, the status says `Not running. Send opens the conversation first, then sends the answer.` The conversation opens in this window if this window shows it, or if this window's **Conversations** sidebar lists it and no other window shows it.

Otherwise, **Send** asks the other VS Code windows on this machine. A window that shows the conversation opens it. If none shows it, the first window that lists it in its **Conversations** sidebar opens it. That window stays in the background.

The window that opens the conversation waits up to 120 seconds for it to accept messages. Your answer goes through as soon as the conversation can take it.

If the conversation can't open, the status gives the reason, for example `no VS Code window on this machine has its project open; open the folder it was started in, then send the answer again`. Your answer is copied to the clipboard.

You can send answers only to [windows on this machine](known-limits.md).

## A supervisor's suggested answer

A [supervisor conversation](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) can fill the box with a suggested answer. You decide whether to send it.

While you leave the suggestion unchanged, `Suggested by supervisor "<title>".` appears above the box. A newer suggestion can replace one you haven't touched. It won't replace text you type or fill a box you empty.

Click **Send** to send the text in the box as your own answer.

## See where a conversation stands

Click a conversation whose agent keeps a brief to read it in the **Answer** view. The view's title becomes **Brief**.

At the top, you see the title and **Go to the conversation**. While the conversation's turn is running or the conversation is at a permission prompt, a blue `Now:` line names the rows it's working on and shows how long it's been working on each.

### What the brief shows

`Summary` shows the conversation's own summary with `written <age> ago`. If there's no summary, you see up to six top-level plan rows with their states.

`Where it stands` shows `Doing`, `Latest` and `Next` in the conversation's words, with `written <age> ago`. If the conversation's last activity is more than 5 minutes after it wrote the status, you see `May be out of date: the conversation has run since this was written.` If there's no status from the conversation, you see the rows it's working on and when it was last active.

The conversation can write each part up to a width in columns:

| Part | Columns |
| --- | --- |
| `Summary` | 400 |
| `Doing` | 80 |
| `Latest` | 100 |
| `Next` | 60 |

A Chinese, Japanese or Korean character takes two columns; any other character takes one. Text over its limit is refused, and the agent writes a shorter version.

Text drawn from the plan is marked `Put together from the work plan, not written by the conversation.` If the conversation leaves the list, its last brief stays visible with `This conversation is no longer in the list. This is how it stood when it last was.`

The conversation [uses tokens](token-costs.md) to write its own summary and status. The conversation brief is on in **All features**.

![A conversation's brief in the Answer view, with its summary and where it stands](../images/shots/brief.png)

## Restricted Mode

In an untrusted workspace, you can read questions in **Answer**, but the view sends nothing. It shows `Restricted Mode: this window does not send answers. Trust the workspace to send one.`

The answer box and **Send** are disabled, and the view refuses suggested answers. Once you trust the workspace, you can use the view without reloading the window.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.conversationsView` | `true` | Shows the Conversations and Answer views. Off hides both, and the status bar entry then [shows only while a conversation needs you](notifications.md#see-which-conversations-need-you) |

## Limits

- The envelope in the Conversations view is drawn like a file decoration badge, so it is hidden while `explorer.decorations.badges` is off.
- The two views are in Simplified Chinese when VS Code's display language is Simplified Chinese, and in English otherwise.
- Briefs and suggested answers are there only for agents whose extension supports them.

## See also

- [Work plan](work-plan.md)
- [Notifications and the status bar](notifications.md)
- [Conversations sidebar](conversations.md)
- [Settings and commands](settings.md)
