# Plan bar

Claude Code Plus, Codex Plus and OpenCode Agent Plus show a bar just above your conversation's message box with counts of work plan rows by state, the number of questions waiting for you and who supervises the conversation. Agent Plus works out what the bar shows, and each extension draws it on its own page.

![The plan bar above Claude Code's message box, with 11 rows being discussed, 5 to do and 4 questions to decide](../images/shots/plan-bar.png)

## Read the bar

From left to right, you see the plan's states, then your questions, the supervisor label and an arrow. You can hover for details or click a part of the bar to open its destination.

| Part | What it shows | Hover | Click |
| --- | --- | --- | --- |
| The list icon and `Plan` | | The row being done, `N rows not done` and the first 30 open rows, indented by level, then `and N more open` | Shows the plan in the [Work plan view](work-plan.md) |
| A bubble for doing, waiting, discussing or to do | The state's icon and how many rows are in it, for each of these states that has rows; rows that wait for your answer are counted in `to decide` instead | `N doing` and up to 30 rows of that state, wherever they are in the plan, then `and N more` | Shows the plan in the Work plan view |
| `All rows done`, with a green check | No row is open | | Shows the plan in the Work plan view |
| `N to decide`, in a solid amber capsule | How many rows wait for your answer | `N questions for you` and each question with its row number | Opens the first question in the [Answer view](conversations-panel.md#answer-a-question) |
| The supervisor label | The lead supervisor, or in a supervisor what it leads and observes (see [The supervisor label](#the-supervisor-label)) | The supervisors, or the conversations it manages | Goes to the lead supervisor; in a supervisor, shows the conversations it manages where the extension can |
| The arrow | | | Shows the plan in the Work plan view |

You see no bar if the conversation has no plan or its plan file is unreadable. The counts in the state bubbles and `to decide` add up to the number of open rows that are not parked.

You can also use Enter or Space to activate the bar, a state bubble or the `to decide` capsule.

## Rows that wait in the hover lists

When a row waits for another conversation or another row, a second line in the hover list tells you which one.

For a conversation, the line reads `waiting for "<title>"`. Rest your pointer on it to see `It is doing: <row>`. For a row, the line reads `waiting for row 3 "<title>"` and can include `(done)`, `(dropped)` or `(no such row)`.

Where your extension supports links, you can click the line to go to the conversation or select the row in the **Work plan** view.

A list opens after you rest your pointer on the bar for a moment. It opens above the bar if there is room, or below it otherwise. A list with a link stays open briefly after your pointer leaves the bar so you can reach the link.

## The supervisor label

The grey capsule before the arrow names your conversation's lead supervisor. In a supervisor's own conversation, it shows how many conversations the supervisor leads and observes.

The label reads `Supervisor: <title>`, followed by `not open` when no VS Code window shows the lead. If your conversation has only observers, you see `No lead supervisor`.

Hover over the label to see `Supervisors of this conversation`. The list shows the lead first as `<title> (lead)`, followed by each observer as `<title> (observing)`. An entry ends with `, not open` when no VS Code window shows that supervisor.

In a supervisor's own conversation, the label reads `Leads 2 · Observes 1` for a supervisor that leads two conversations and observes one. The label leaves out a count when it is zero. Hover to see `Conversations this supervisor manages`.

[Supervisors](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) are a feature of Claude Code Plus.

## Narrow bars

As the bar gets narrower, its parts get shorter. The supervisor label gives way first.

If the label does not fit, it shows the lead's title alone or shortens the counts to `Lead 2 · Obs 1`, then `L2 · O1`. If it still does not fit, the label cuts the text with an ellipsis, then hides `not open`. You can still see `not open` when you hover. Next, only the compass remains. If the compass does not fit, the whole label disappears.

Below 400 pixels wide, the bar hides `Plan`, the arrow and the words `All rows done`. The `to decide` capsule shows only its number. The bar leaves this compact layout when its width goes back above 424 pixels.

## Colours

The state bubbles use the same colours as the [rows in the **Work plan** view](work-plan.md#rows-and-states): blue for doing, grey for waiting, amber for discussing and purple for to do. The `to decide` capsule is solid amber.

In light themes, the doing and discussing icons are darker. In high contrast themes, each bubble and the supervisor label have an outline.

## Turn the bar off

To hide the bar, turn off the setting for your extension, as described in its handbook.

| Extension | Setting |
| --- | --- |
| Claude Code Plus | `claudeCodePlus.show.planBar` |
| Codex Plus | `codexPlus.planBar` |
| OpenCode Agent Plus | `opencodeAgentPlus.planBar` |

## Limits

- The supervisor label, `to decide` and the waiting words come in English, Simplified Chinese or Traditional Chinese, as the extension that draws the bar asks. `Plan`, `All rows done`, the hover headings and `and N more` are in English.

## See also

- [Work plan](work-plan.md)
- [Conversations panel](conversations-panel.md)
- [Supervisors, in the Claude Code Plus handbook](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md)
