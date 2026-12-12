# Work plan

Once your conversation's agent has work to record, it writes a plan with one row for each task it takes on and a state for each row. Click the **Agent Plus** icon in the activity bar to see the plan for the conversation in front in the **Work plan** view.

![The Work plan view with rows in several states and questions waiting for an answer](../images/shots/work-plan.png)

## Open the Work plan view

The **Work plan** view shows the plan for the conversation in front and follows you when you switch conversation tabs. It's the only view under the **Agent Plus** icon.

The view follows a conversation you open in an editor tab or bring to the front in an agent's side bar. This works across agents. If you switch to a tab that isn't a conversation, such as a file, the view keeps showing the same plan. You can also [use the plan bar](plan-bar.md#read-the-bar) to bring a conversation's plan into the view.

If the conversation is new or has no work to record yet, the view says `No work plan for the conversation in front.`

The badge on the **Agent Plus** icon counts rows in the [to do and discussing states](#rows-and-states). Turning off `agentPlus.workPlanView` hides both the view and the icon.

## Rows and states

Each row has a number for its place in the plan and an icon and colour for its state.

| State | Icon | What it means |
| --- | --- | --- |
| discussing | Amber speech bubbles | Being talked over, not agreed yet |
| to do | Purple circle | Agreed, not started |
| doing | Blue triangle | Under way |
| waiting | Grey clock | Held up: on you, a build, someone else, another conversation or something else |
| parked | Faint grey pause | Set aside, with the reason in its note |
| done | Green check | Finished |
| dropped | Grey slashed circle | Given up, with the reason |
| A waiting row with a question for you | Amber question mark | The question mark takes the place of the clock. A discussing row with a question for you keeps its speech bubbles; the Conversations panel and the plan bar still count it as a question for you |

Done and dropped rows are closed; the others are open.

The first two top-level rows have numbers `1` and `2`. The first row under row 2 is `2.1`. Work under a row has to finish before the row above it can finish. A row keeps its number when it's done or dropped.

At each level, open rows come first, newest first, followed by closed rows, also newest first. A branch with open work under it is expanded. Other branches are folded, but a branch you expand stays expanded.

After a waiting row's title, you see [what it waits for](#rows-that-wait-for-something). A doing or waiting row also shows how long it's been in that state, for example `for 10m`. Each row shows when it opened. A closed row also shows when it closed, as in `12/11 09:30 → 11:05`. Times are in your time zone, with the year shown only for dates outside this year.

## Look at a row

Hover over a row to read its full details. Click it to see those details and its place in the plan in a dialog.

The hover shows the title, state, time in that state and any state note, for example `waiting on you for 1m` or `doing for 10m`. It also shows what the row waits for, any question, its opening and closing times, and its description.

The dialog also shows the rows above it, for example `in: Release › Rewrite the parser`, and how many rows under it have to finish first. If the row has no description, you see `No description was written for this one.`

If the row waits for your answer, clicking it opens its question in the **Answer** view instead. [Type and send your answer](conversations-panel.md#answer-a-question) there to send it to the conversation.

![The dialog of a parked row, with its state, why it is parked and when](../images/shots/work-plan-dialog.png)

## Rows that wait for something

A waiting row can name the conversation or row in its own plan that it waits for. You can open either from the waiting row.

For a conversation, the row shows `waiting for "<title>"`. It uses the title the agent lists in this window, then the title recorded in the row if the conversation isn't listed, then the conversation's key if there's no recorded title. The hover adds `It is doing: ...` with up to three of that conversation's doing rows, or `Not listed now; the title is the one the row recorded.`

For a row in the same plan, you see `waiting for row 3 "<title>"`. Once that row closes, its title is followed by `(done)` or `(dropped)`. If the plan has no such row, you see `(no such row)`.

Follow the link in the hover or click the button in the dialog. `Open "<title>"` takes you to the conversation. `Open row 3` selects that row and opens its dialog.

## Write about a row in its conversation

Click the pen at the end of a row to put `About row N (title): ` in the conversation's message box. Finish the message and send it.

The pen appears when the conversation in front has started, its agent extension can put text in the message box, and you trust the workspace.

The agent's extension brings the conversation to the front and adds the text after anything already in the box, for example `About row 2.1 (Rewrite the parser): `. It cuts short titles over 80 characters. See Limits for the language of this text.

If the text can't go in the message box, it's copied to the clipboard and a notification tells you why.

## Open the plan file

From the **Work plan** title bar, you can open the plan file, read every plan again, or open the **Conversations** panel.

Choose **Agent Plus: Open the Work Plan File** to open the plan's JSON file in an editor. You can also right-click a row and choose the same command. If there's no plan, you see `The conversation in front has no work plan.`

When a row and all the rows under it have been closed for more than a day, the next change the agent writes moves them into `closed/<conversation id>.json` beside the plan file. The plan file keeps a placeholder with the row's state and up to the first 80 characters of its title, so row numbers stay the same. If the agent changes a moved row or adds a row under it, it first moves the row back into the plan. The **Work plan** view reads both files, so you see the moved rows in their places.

**Agent Plus: Refresh** reads every plan again, even if a rewrite leaves the file's size and modification time unchanged.

**Agent Plus: Show Conversations** opens the [**Conversations** view](conversations-panel.md) in the panel.

## Edit the plan by hand

Open the plan with **Agent Plus: Open the Work Plan File** to edit it yourself, for example to correct a row the agent got wrong. Before each change, the agent reads the file again and holds a lock from that read until it writes. This preserves edits you save before the agent reads the file.

The **Work plan** view reads the file again when it changes on disk. If the file is not valid JSON, you see `This work plan could not be read`. See [When the plan looks wrong](#when-the-plan-looks-wrong).

## When the plan looks wrong

The view marks what it can't show, and your agent's extension can add a row you can click to fix a problem it reports.

| What you see | What it means | What to do |
| --- | --- | --- |
| An orange warning row above the plan, such as `The work plan plugin is not installed` | The agent's extension reports a problem with the plugin it installs into the agent to keep plans | Click the row: it runs that extension's fix |
| `This plan is in a newer format` | A newer version of Agent Plus wrote the plan, and the rows are drawn as far as this version reads them | Update Agent Plus |
| `This work plan could not be read` | The file is not valid | Click the row to open the file |
| A grey question mark and `this version of Agent Plus does not know this state` on a row | A state from a newer version; the row is left out of every count | Update Agent Plus |
| The plan as it was a moment ago | The file was being written | Nothing: it is read again 2 seconds later |
| `No work plan for the conversation in front.` although the conversation has a plan file | The file is over 8 MB | See [Limits](#limits) |

## The plan bar

In Claude Code Plus, Codex Plus and OpenCode Agent Plus, you can see a summary of the plan in [the plan bar](plan-bar.md) above the message box.

## Steer the plan

Your agent keeps the plan by following instructions from the extension. You steer it through what you say in the conversation.

| When | The agent |
| --- | --- |
| You bring up a task | Adds a row in discussing |
| You agree to a discussed task | Moves it to to do |
| You ask for something to be done now | Adds it, or moves it, to doing |
| It starts work on a row | Moves the row to doing first |
| It is held up | Moves the row to waiting, saying on whom, with a question when it waits on you |
| It finishes or gives up a task | Marks the row done, or dropped with the reason |

Work the agent proposes starts in discussing and stays there until you agree. Only your agreement moves a row to to do. You also decide when to park or drop a row. If you say to leave something for later, the agent parks it. It records the reason in the note for a parked row or in the description for a dropped row. Once you agree to a task, the agent moves its row to doing, waiting or done on its own to report what happens.

You can refer to several rows by number in one message, in any order. The agent sees the same numbers in front of the open rows in its plan.

```text
2.1: not now
3: go ahead
```

Each conversation has one plan once there's work to record. Each row is a piece of work. The agent never deletes a row, even after it closes.

The agent also keeps a short summary and status for the conversation. You can read both in [the conversation's brief](conversations-panel.md#see-where-a-conversation-stands).

The instructions and the plan both [add to the agent's context](token-costs.md).

## How the agent changes a row

The agent changes the plan with `plan-row.py`, a command that comes with the work plan plugin. In Codex, the plugin's plan tools run the same command. It reads the clock and records the time with each change. If the agent names a row number your plan does not have, the command refuses the change and writes nothing.

Only discussing and waiting rows can wait on someone. To move a row to waiting, the agent must say who or what it waits for: you, a build, someone such as a reviewer, another conversation, or something else. A discussing row can wait on you when the agent needs your decision before you can agree to the task.

A row waiting on you must have one question. A question can have at most 200 characters and at most one question mark, whether ASCII or full-width. Each further decision goes on its own row, under the row it belongs to. If a change breaks any of these rules, the command writes nothing.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.workPlanView` | `true` | Shows the Work plan view; off hides it, and the Agent Plus icon with it |

## Limits

- The waiting words (`waiting for ...`) and the pen's text are in Simplified Chinese when VS Code's display language is Simplified Chinese, for example `关于第 2.1 行（Rewrite the parser）：`, and in English otherwise. The states, the hover and the dialog are in English.
- A plan file over 8 MB is read as no plan, with no notice.
- In a remote window, row times are in the remote machine's time zone until the **Answer** view or the agent's extension reports yours.

## See also

- [Plan bar](plan-bar.md)
- [Conversations panel](conversations-panel.md)
- [Conversations sidebar](conversations.md)
- [Token costs](token-costs.md)
- [Settings and commands](settings.md)
