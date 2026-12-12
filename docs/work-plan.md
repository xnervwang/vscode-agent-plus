# Work plan

Once your conversation's agent has work to record, it writes a plan with a row for each task it takes on, and gives each row a state. The plan is kept in a file, so it lasts from turn to turn and survives compaction, when the agent replaces older turns with a summary. Click the **Agent Plus** icon in the activity bar to see the plan in the **Work plan** view.

![The Work plan view with rows in several states and questions waiting for an answer](../images/shots/work-plan.png)

## Open the Work plan view

The **Work plan** view shows the plan for the conversation in front. It's the only view under the **Agent Plus** icon.

The view follows a conversation you open in an editor tab or bring to the front in an agent's side bar. This works across agents. If you switch to a tab that isn't a conversation, such as a file, the view keeps showing the same plan. You can also [use the plan bar](plan-bar.md#read-the-bar) to bring a conversation's plan into the view.

If the conversation is new or has no work to record yet, the view says `No work plan for the conversation in front.`

The badge on the **Agent Plus** icon counts the rows of the plan shown that are in the [to do and discussing states](#rows-and-states). Turning off `agentPlus.workPlanView` hides both the view and the icon.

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
| A waiting row with a question for you | Amber question mark | The question mark takes the place of the clock. A discussing row with a question for you keeps its speech bubbles; the [Conversations panel](conversations-panel.md) and the plan bar still count it as a question for you |

Done and dropped rows are closed; the others are open.

Top-level rows are numbered `1`, `2` and so on, and the first row under row 2 is `2.1`. A row can't finish until the rows under it have. A row keeps its number when it's done or dropped.

At each level, open rows come before closed rows, and within each group the newest is at the top. A branch with open work under it is expanded. Other branches are folded, but a branch you expand stays expanded.

After a waiting row's title, you see [what it waits for](#rows-that-wait-for-something). A doing or waiting row also shows how long it's been in that state, for example `for 10m`. Each row shows when it opened, and a closed row also when it closed, as in `12/11 09:30 → 11:05` (month/day). Times are in your time zone (in a remote window, see [Limits](#limits)), with the year shown only for dates outside this year.

## Look at a row

Hover over a row to read its full details. Click it to see those details and its place in the plan in a dialog.

The hover shows the title, the state with how long the row has been in it and any note, for example `waiting on you for 1m` or `doing for 10m`. It also shows what the row waits for, any question, its opening and closing times, and its description.

The dialog adds the rows above it, for example `in: Release › Rewrite the parser`, and how many rows sit directly under it, as `2 of its own to finish first`. If the row has no description, you see `No description was written for this one.`

If the row waits for your answer, clicking it opens its question in the **Answer** view instead. [Type and send your answer](conversations-panel.md#answer-a-question) there.

![The dialog of a parked row, with its state, why it is parked and when](../images/shots/work-plan-dialog.png)

## Rows that wait for something

If a row points to another conversation or to another row in the same plan, you can see what it's waiting for and open it from the row's hover or dialog.

For a conversation, the row shows `waiting for "<title>"`. The title comes from the agent's list of conversations in this window. For an unlisted conversation, the row shows the title it recorded or, without a recorded title, the conversation's key (`<agent id>:<session id>`). The hover adds `It is doing: ...` with up to three of that conversation's doing rows, or `Not listed now; the title is the one the row recorded.`

For a row in the same plan, you see `waiting for row 3 "<title>"`. Once that row closes, its title is followed by `(done)` or `(dropped)`. A row number the plan doesn't have shows as `waiting for row 3 (no such row)`.

Follow the link in the hover or click the button in the dialog. `Open "<title>"` takes you to the conversation. `Open row 3` selects that row and opens its dialog.

## Write about a row in its conversation

Click the pen at the end of a row to put `About row N (title): ` in the conversation's message box.

The pen appears only in a trusted workspace. The conversation in front must have started, and its agent extension must be able to put text in that conversation's message box.

The agent's extension brings the conversation to the front and adds the text after anything already in the box, for example `About row 2.1 (Rewrite the parser): `. Titles longer than 80 characters are cut to 80, ending in an ellipsis. The text is in English or Simplified Chinese, as described in [Limits](#limits).

If the text can't go in the message box, it's copied to the clipboard and a notification tells you why.

## Open the plan file

From the **Work plan** title bar, you can open the plan file, refresh, or open the **Conversations** panel.

Choose **Agent Plus: Open the Work Plan File** to open the plan's JSON file in an editor. You can also right-click a row and choose the same command. With no plan, a notice says `The conversation in front has no work plan.`

When a row and all the rows under it have been closed for more than a day, the agent moves them into `closed/<conversation id>.json` beside the plan file the next time it changes the plan. The plan file keeps a placeholder with the row's state and up to the first 80 characters of its title, so row numbers stay the same. If the agent changes a moved row or adds a row under it, it first moves the row back into the plan. The **Work plan** view reads both files and shows the moved rows in their places.

**Agent Plus: Refresh** reads every plan again, even if a rewrite leaves the file's size and modification time unchanged.

**Agent Plus: Show Conversations** opens the [**Conversations** view](conversations-panel.md) in the panel.

## Edit the plan by hand

You can edit the plan file yourself, for example to correct a row the agent got wrong. Before each change, the agent reads the file again and holds a lock until it writes, so edits you saved before that read are kept.

The **Work plan** view reads the file again when it changes on disk. If the file is not valid JSON, you see `This work plan could not be read`. See [When the plan looks wrong](#when-the-plan-looks-wrong).

## When the plan looks wrong

The view marks what it can't show. Your agent's extension can also add a warning row for a problem it finds; clicking the row runs its fix.

| What you see | What it means | What to do |
| --- | --- | --- |
| An orange warning row above the plan, such as `The work plan plugin is not installed` | The agent's extension reports a problem with the plugin it installs into the agent to keep plans | Click the row: it runs that extension's fix |
| `This plan is in a newer format` | A newer version of Agent Plus wrote the plan, and the rows are drawn as far as this version reads them | Update Agent Plus |
| `This work plan could not be read` | The file is not valid | Click the row to open the file |
| A grey question mark and `this version of Agent Plus does not know this state` on a row | A state from a newer version; the row is left out of the counts by state | Update Agent Plus |
| The plan as it was a moment ago | The file was being written | Nothing: it is read again 2 seconds later |
| `No work plan for the conversation in front.` although the conversation has a plan file | The file is over 8 MB | See [Limits](#limits) |

## Steer the plan

Your agent keeps the plan by following instructions from the extension.

| When | The agent |
| --- | --- |
| You bring up a task | Adds a row in discussing |
| You agree to a discussed task | Moves it to to do |
| You ask for something to be done now | Adds it, or moves it, to doing |
| It starts work on a row | Moves the row to doing first |
| It is held up | Moves the row to waiting, saying on whom, with a question when it waits on you |
| It finishes a task | Marks the row done |
| You decide against a task | Moves it to dropped, with the reason |

Work the agent proposes starts in discussing and stays there until you agree to it or decide against it. Rows are parked or dropped only when you say so; telling the agent to leave something for later parks it. The agent records the reason in the note for a parked row or in the description for a dropped row. Once you agree to a task, the agent moves its row to doing, waiting or done on its own to report what happens.

You can refer to several rows by number in one message, in any order. The agent sees the same numbers in front of the open rows in its plan.

```text
2.1: not now
3: go ahead
```

The agent never deletes a row, even after it closes.

In the **All features** [token mode](token-costs.md#choose-a-token-mode), the agent also keeps a short summary and status for the conversation. You can read both in [the conversation's brief](conversations-panel.md#see-where-a-conversation-stands).

The instructions and the plan both [add to the agent's context](token-costs.md).

## How the agent changes a row

The agent changes the plan with `plan-row.py`, a command that comes with the work plan plugin. In Codex, the plugin's plan tools run the same command. It stamps each change with the current time. If the agent names a row number your plan does not have, the command refuses the change and writes nothing.

To move a row to waiting, the agent must say who or what it waits for: you, a build, someone such as a reviewer, another conversation, or something else. A discussing row can wait only on you, for a decision the agent needs before you agree to the task.

A row waiting on you must ask you one question of 200 characters or fewer. It can contain a single question mark, either `?` or the full-width `？`, or none. Each further decision goes on its own row, under the row it belongs to. The command rejects any change that breaks these rules.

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
