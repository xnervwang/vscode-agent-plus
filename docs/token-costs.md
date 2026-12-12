# Token costs

Some features of Claude Code Plus, Codex Plus and OpenCode Agent Plus add text to your agent's context and use tokens. The text comes from the work plan plugin that each of these extensions sets up for its agent. You choose which features run with one Agent Plus setting, the token mode. Nothing the extensions show in VS Code uses tokens.

![The list of token modes, with All features current](../images/shots/token-mode.png)

## Choose a token mode

The token mode entry in the status bar shows your current mode. Hover over it to see what that mode adds, or click it to choose another.

The entry appears next to **Conversations** while an extension that uses Agent Plus is installed. Look for a dashboard icon beside the short name of your current mode, such as `All`.

When you hover over the entry, you see features only from extensions you have installed. The `Left out: <features>` line appears only in a mode that turns something off.

- `Token mode: <mode>`
- `Adds to the agent's context: <features>`
- `Left out: <features>`
- `What the extensions show in VS Code costs no tokens.`
- `Click to choose another mode.`

You can also open the list of modes with **Agent Plus: Choose the Token Mode**. Choosing **Custom** opens the **Settings** editor at the per-feature settings for your installed extensions. Your choice applies across workspaces: `agentPlus.tokenMode` is a user setting and defaults to `all`.

The features are described in [What each feature adds](#what-each-feature-adds).

| Mode | What it turns on |
| --- | --- |
| Interface features | Nothing: it adds nothing to the agent's context. Claude Code and Codex stop loading the work plan plugin in conversations started after the switch; in OpenCode the plugin stays loaded but gives the model no tools |
| Essential features | The work plan, the time-zone note, the image note, the supervisor note and the note on a message from another conversation |
| All features (default) | Essential features, plus the conversation brief, wake-ups and detached-command notices |
| Custom | Each feature with a setting follows it, and all are on until you turn one off; the notes without a setting stay on. The conversation brief comes with the work plan, so it needs the work plan on too |

![The token mode entry's hover, listing what the mode adds to the agent's context](../images/shots/token-mode-hover.png)

## The first time

When you first install an extension that uses Agent Plus, a trusted window shows this notice once:

`Some features add text to the agent's context and use tokens. Choose which <extensions> features run. You can change this later from the token mode entry in the status bar.`

**Choose a Mode...** opens the list of modes, and **Learn More** opens this chapter. If you close the notice, **All features** stays selected and the notice does not appear again.

After an upgrade from a version without token modes, Agent Plus selects **Custom** if you had changed a per-feature setting from its default, so that setting still applies.

## Custom: each feature's own setting

In other modes, per-feature settings have no effect. Switching modes keeps your values for the next time you choose **Custom**.

If you change a per-feature setting outside **Custom**, its extension shows a notice such as `Codex Plus: the token mode is All features, so codexPlus.wakeUps has no effect until the mode is Custom.` Select **Switch to Custom** to make the setting apply.

In **Custom**, the work plan plugin stays loaded even with every per-feature setting off, and the image and supervisor notes, which have no setting, stay on. In OpenCode Agent Plus, the work plan tells a supervised conversation which conversation leads it, so turning off `opencodeAgentPlus.workPlan` in **Custom** leaves out that part of the supervisor note. **Interface features** turns the plugin off, as in the table above, and both notes with it.

## What each feature adds

Sizes are in characters of English text, measured from the plugin code with a small plan. A token is roughly four characters.

| Feature | What it adds to the agent's context | About how much | Interface features | Essential features | All features | Custom |
| --- | --- | --- | --- | --- | --- | --- |
| Work plan | The plan's open rows (those not done or dropped) with each message: in full on the first message and after the context is compacted, shorter when rows changed, one line when nothing changed. Reminders to keep the plan up to date during and at the end of a turn, a note after compaction, one offer of a plan in a conversation with none, after your third message and a turn of at least 25 tool calls, and the plan tools and skills | In full 2,100 to 3,200 characters, shorter 900 to 1,200, unchanged 350, at most 6,000; 300 to 1,000 for each reminder | Off, with no plan tools | On | On | `claudeCodePlus.workPlan`, `codexPlus.workPlan`, `opencodeAgentPlus.workPlan` |
| Time-zone note | Your time zone, when it differs from the machine the agent runs on: on the first message, after compaction, when the offset or a date changes, and every 100,000 tokens of context | 300 | Off | On | On | `claudeCodePlus.tellClaudeYourTimeZone`, `codexPlus.tellCodexYourTimeZone`, `opencodeAgentPlus.tellOpenCodeYourTimeZone` |
| Conversation brief | A request to keep the conversation's summary and status up to date, and the brief itself, with the plan | 80 to 500 with each message, plus up to 640 for the brief; 400 to 700 at the end of a turn when an update of the brief is due | Off | Off | On | `claudeCodePlus.conversationBrief`, `codexPlus.conversationBrief`, `opencodeAgentPlus.conversationBrief` |
| Wake-ups (Codex Plus) | A prompt the model scheduled, sent to its conversation when it is due | The prompt | Off | Off | On | `codexPlus.wakeUps` |
| Detached-command notices (Claude Code Plus, Codex Plus) | A notice to the conversation that left a command running detached, once the command is no longer running | One short notice | Off | Off | On | `claudeCodePlus.detachedEndNotices`, `codexPlus.detachedEndNotices` |
| Image note | Where to save an image so that the extension's conversation page shows it in a reply: once in a conversation and after compaction, while the extension shows images in replies | 440 | Off | On | On | No setting: on |
| Supervisor note | In a supervisor, the conversations it looks after and what changed; in a supervised conversation, which conversation leads it. Only while supervisors are in use | 300, plus 160 for each conversation managed; 1,200 the first time in a supervised conversation, then 320 | Off | On | On | No setting: on |
| Note on a message from another conversation | Who sent the message, and that it is not your request; only on a turn that brings one | 450 | Off | On | On | No setting: on |
| [Skill search](skill-search.md) | A note with the command that searches every skill the conversation can use: once in a conversation, after compaction, and when search turns on. The `skill-search` skill's entry in the agent's list of skills: in Claude Code and Codex whenever the plugin is loaded (by default Codex lists it without its description), in OpenCode only while search is on. The results of each search the model runs | 420 for the note; 235 for the skill's description; 1,000 to 2,000 for each search | Off | `agentPlus.skillSearch` | `agentPlus.skillSearch` | `agentPlus.skillSearch` |

Each extension's handbook has the details of its own features, for example [Token costs for Claude Code Plus](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/token-costs.md).

## When a change applies

In a running conversation, the plan rows, reminders, time-zone note, conversation brief, wake-ups and detached-command notices follow your new mode from your next message, and in OpenCode so do the plugin's tools.

In Claude Code and Codex, the change loads or unloads the work plan plugin and its tool definitions only in conversations you start after you switch modes.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.tokenMode` | `all` | Which features may add to the agent's context: `interface`, `essential`, `all` or `custom`; a user setting |
| `agentPlus.skillSearch` | `auto` | Where skill search is on: `auto` (where the agent's list leaves skills out or cuts descriptions short), `on` or `off`; applies in every mode but **Interface features**, which turns search off; a user setting ([Skill search](skill-search.md)) |

## See also

- [Work plan](work-plan.md#steer-the-plan)
- [Conversations panel](conversations-panel.md#see-where-a-conversation-stands)
- [Settings and commands](settings.md)
