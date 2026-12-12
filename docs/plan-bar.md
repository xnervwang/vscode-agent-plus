# Plan bar

Claude Code Plus, Codex Plus and OpenCode Agent Plus show a bar just above your conversation's message box with counts of work plan rows by state, the number of questions waiting for you and which conversation supervises yours. Agent Plus works out what the bar shows, and each extension draws it on its own page.

![The plan bar above Claude Code's message box, with 11 rows being discussed, 5 to do and 4 questions to decide](../images/shots/plan-bar.png)

## Read the bar

From left to right, you see the plan's states, then your questions, the supervisor label and an arrow.

| Part | What it shows | Hover | Click |
| --- | --- | --- | --- |
| The list icon and `Plan` | | The current row (see below the table), `N rows not done` (every open row, [parked](work-plan.md#rows-and-states) ones included) and the first 30 open rows, indented by level, then `and N more open` | Shows the plan in the [Work plan view](work-plan.md) |
| A bubble for doing, waiting, discussing or to do | The state's icon and how many rows are in it, for each of these states that has rows; rows that wait for your answer are counted in `to decide` instead | The state and its count, such as `N doing`, and up to 30 rows of that state, wherever they are in the plan, then `and N more` | Shows the plan in the Work plan view |
| `All rows done`, with a green check | No row is open | | Shows the plan in the Work plan view |
| `N to decide`, with a question mark, in a solid amber capsule | How many rows wait for your answer | `N questions for you` and each question with its row number | Opens the first question in the [Answer view](conversations-panel.md#answer-a-question) |
| The supervisor label | The lead supervisor, or in a supervisor what it leads and observes (see [The supervisor label](#the-supervisor-label)) | The supervisors, or the conversations it manages | Goes to the lead supervisor; with no lead, shows the plan in the Work plan view. In a supervisor, opens Claude Code Plus's Supervisor panel, where you choose the conversations it manages; in Codex Plus and OpenCode Agent Plus, shows the plan |
| The arrow | | | Shows the plan in the Work plan view |

You see state bubbles in this order: doing, waiting, discussing, to do. Parked rows have no bubble. The counts in the state bubbles and `to decide` add up to the number of open rows that are not parked. The `Plan` hover starts with the conversation's current row: the most deeply nested doing row, or the first in plan order if several are equally deep. If there's no doing row, the conversation has no current row and the list starts with `N rows not done`. Parked rows appear in a fainter grey in the hover lists.

A list opens after you rest your pointer on the bar for 350 ms, above the bar if there is room and below it otherwise.

The bar is hidden when the conversation has no plan or its plan file can't be read.

You can also use Enter or Space to activate the bar, a state bubble or the `to decide` capsule.

## Waiting rows in the hover lists

When a row waits for another conversation or another row, a second line in the hover list tells you which one. The second line starts under the row's title, in both its state bubble's list and the `Plan` list. A list with a link stays open briefly after your pointer leaves the bar so you can reach the link.

For a conversation, the line reads `waiting for "<title>"`, with the same title you see in the **Work plan** view (see [Rows that wait for something](work-plan.md#rows-that-wait-for-something)). Rest your pointer on the line to see `It is doing: <title>`, where `<title>` is the first doing row in that conversation's plan. If it has no doing row, nothing appears.

Click the conversation link to bring the window that shows it to the front, just as you do with the arrow on its row in the **Conversations** view. If no VS Code window on this machine shows the conversation, you see `"<title>" is not open in any VS Code window on this machine.` The message includes an **Open it here** button if the conversation's agent extension can open it in this window.

A row that waits for row 3 gets the line `waiting for row 3 "<title>"`. Once row 3 closes, the line ends with `(done)` or `(dropped)`. Click the row link to show this conversation's plan in the **Work plan** view, with row 3 selected and the rows it sits under expanded. A missing row shows as `waiting for row 3 (no such row)`, and clicking it shows the plan with nothing selected.

## The supervisor label

The grey capsule with a compass, before the arrow, names your conversation's lead supervisor.

The label reads `Supervisor: <title>`, followed by `not open` when no VS Code window shows the lead. With only observers, the label reads `No lead supervisor`.

Hover over the label to see `Supervisors of this conversation`. The lead comes first as `<title> (lead)`, then each observer as `<title> (observing)`. An entry for a supervisor that isn't open ends with `, not open`.

In a supervisor's own conversation, the label counts the conversations it leads and observes, for example `Leads 2 · Observes 1`. A count of zero is left out, and the hover lists the conversations under `Conversations this supervisor manages`.

[Supervisors](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) are a feature of Claude Code Plus.

## Narrow bars

When the bar gets narrower, the supervisor label gives way before anything else on it.

If the label does not fit, it drops `Supervisor:` and shows the lead's title, or shortens the counts to `Lead 2 · Obs 1`, then `L2 · O1`. After that, it cuts the text with an ellipsis, then hides `not open`. As the bar narrows further, the label shows only the compass until the compass no longer fits and the whole label disappears.

Below 400 pixels wide, the bar hides `Plan`, the arrow and the words `All rows done`. The `to decide` capsule shows only its question mark and number. The bar leaves this compact layout when its width goes back above 424 pixels, so that it does not switch back and forth around 400.

## Colours

The bubbles use the same icons and colours as the [rows in the **Work plan** view](work-plan.md#rows-and-states), so they follow your VS Code colour theme. The names in parentheses are the theme colours used.

| Part | Icon or text | Fill |
| --- | --- | --- |
| doing bubble | Blue icon (`charts.blue`) | A light tint of the icon's colour |
| waiting bubble | Grey icon (`descriptionForeground`) | A tint half as strong as the other bubbles' |
| discussing bubble | Amber icon (`charts.yellow`) | A light tint of the icon's colour |
| to do bubble | Purple icon (`charts.purple`) | A light tint of the icon's colour |
| `N to decide` | Dark text; white in the light high contrast theme | Solid amber (`charts.yellow`) |
| `All rows done` | Green check (`charts.green`) and grey text | |
| The supervisor label | Text colour, with `not open` in grey | A faint grey capsule |

The doing and discussing icons are darker in light themes, and in high contrast themes each bubble and the supervisor label have an outline.

## Turn the bar off

Each extension has its own setting for the bar, described in its handbook.

| Extension | Setting |
| --- | --- |
| Claude Code Plus | `claudeCodePlus.show.planBar` |
| Codex Plus | `codexPlus.planBar` |
| OpenCode Agent Plus | `opencodeAgentPlus.planBar` |

## Limits

- The supervisor label, `to decide` and the waiting words (`waiting for ...`) come in English, Simplified Chinese or Traditional Chinese, as set by the extension that draws the bar. `Plan`, `All rows done`, the headings of the plan, state and question lists, and `and N more` are in English.

## See also

- [Work plan](work-plan.md)
- [Conversations panel](conversations-panel.md)
- [Supervisors, in the Claude Code Plus handbook](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md)
