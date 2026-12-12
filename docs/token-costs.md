# Token costs

Some features of Claude Code Plus, Codex Plus and OpenCode Agent Plus add text to your agent's context and use tokens. You choose which features run with one Agent Plus setting, the token mode. What the extensions show in VS Code costs no tokens.

![The list of token modes, with All features current](../images/shots/token-mode.png)

## Choose a token mode

The token mode entry in the status bar shows your current mode. Hover over it to see what the mode adds, or click it to choose a mode.

The entry appears next to **Conversations** while something uses Agent Plus. Look for a dashboard icon beside `All` or the short name of your current mode.

When you hover over the entry, you see features only from extensions you have installed. The `Left out: <features>` line appears only if the mode leaves out a feature.

- `Token mode: <mode>`
- `Adds to the agent's context: <features>`
- `Left out: <features>`
- `What the extensions show in VS Code costs no tokens.`
- `Click to choose another mode.`

You can also open the list of modes with **Agent Plus: Choose the Token Mode**. Choosing **Custom** opens the **Settings** editor at the per-feature settings for your installed extensions. Your choice applies across workspaces: `agentPlus.tokenMode` is a user setting and defaults to `all`.

Choose a mode based on the features you want to run.

| Mode | What it turns on |
| --- | --- |
| Interface features | Nothing: it adds nothing to the agent's context, and unloads the work plan plugin from the agent |
| Essential features | The work plan, the time-zone note, the image note and the supervisor note |
| All features (default) | Essential features, plus the conversation brief, wake-ups and detached-command notices |
| Custom | Each feature follows its own setting; all are on until you turn one off |

![The hover of the token mode entry, listing what the mode adds to the agent's context](../images/shots/token-mode-hover.png)

## The first time

When you first install an extension that uses Agent Plus, a notice in a trusted window asks once which features you want to run:

`Some features add text to the agent's context and use tokens. Choose which <extensions> features run. You can change this later from the token mode entry in the status bar.`

Select **Choose a Mode...** to pick a mode or **Learn More** to open this chapter. If you close the notice, **All features** stays selected and the notice does not appear again.

If you upgrade from a version without token modes and any per-feature setting has a value you chose instead of its default, Agent Plus selects **Custom** so your setting still applies.

## Custom: each feature's own setting

In **Custom**, each feature with its own setting follows that setting in its extension. In other modes, per-feature settings have no effect. Switching modes keeps your values for the next time you choose **Custom**.

If you change a per-feature setting outside **Custom**, its extension shows a notice such as `Codex Plus: the token mode is All features, so codexPlus.wakeUps has no effect until the mode is Custom.` Select **Switch to Custom** to make the setting apply.

Even if you turn off every per-feature setting in **Custom**, the work plan plugin stays loaded. The image and supervisor notes have no per-feature settings and stay on in **Custom**. **Interface features** unloads the plugin and turns off both notes.

## What each feature adds

For each feature, you can see what it adds to the agent's context, when it adds it and about how much text it uses. Sizes are in characters of English text, measured from the plugin code with a small plan. A token is roughly four characters.

| Feature | What it adds to the agent's context | About how much | Interface features | Essential features | All features | Custom |
| --- | --- | --- | --- | --- | --- | --- |
| Work plan | The plan's open rows with each message: in full on the first message and after the context is compacted, shorter when rows changed, one line when nothing changed. Reminders to keep the plan up to date during and at the end of a turn, a note after compaction, one offer of a plan after 25 tool calls, and the plan tools and skills | In full 2,100 to 3,200 characters, shorter 900 to 1,200, unchanged 350, at most 6,000; 300 to 1,000 for each reminder | Off, plugin unloaded | On | On | `claudeCodePlus.workPlan`, `codexPlus.workPlan`, `opencodeAgentPlus.workPlan` |
| Time-zone note | Your time zone, when it differs from the machine the agent runs on: on the first message, after compaction, when the offset or a date changes, and every 100,000 tokens of context | 300 | Off | On | On | `claudeCodePlus.tellClaudeYourTimeZone`, `codexPlus.tellCodexYourTimeZone`, `opencodeAgentPlus.tellOpenCodeYourTimeZone` |
| Conversation brief | A request to keep the conversation's summary and status up to date, and the brief itself, with the plan | 80 to 500 with each message, plus up to 640 for the brief; 400 to 700 at the end of a turn when one is due | Off | Off | On | `claudeCodePlus.conversationBrief`, `codexPlus.conversationBrief`, `opencodeAgentPlus.conversationBrief` |
| Wake-ups (Codex Plus) | A prompt the model scheduled, sent to its conversation when it is due | The prompt | Off | Off | On | `codexPlus.wakeUps` |
| Detached-command notices (Claude Code Plus, Codex Plus) | A notice to the conversation that left a command running detached, once the command is no longer running | One short notice | Off | Off | On | `claudeCodePlus.detachedEndNotices`, `codexPlus.detachedEndNotices` |
| Image note | Where to save an image so that the panel shows it in a reply: once in a conversation and after compaction, while the extension shows images in replies | 440 | Off | On | On | No setting: on |
| Supervisor note | In a supervisor, the conversations it looks after and what changed; in a supervised conversation, who its lead is. Only while supervisors are in use | 300, plus 160 for each conversation managed; 1,200 the first time in a supervised conversation, then 320 | Off | On | On | No setting: on |
| Note on a message from another conversation | Who sent the message, and that it is not your request; only on a turn that brings one | 450 | Off | On | On | No setting: on |
| [Skill search](skill-search.md) | A note with the command that searches every skill the conversation can use: once in a conversation, after compaction, and when search turns on. The `skill-search` skill's entry in the agent's list of skills: always in Claude Code and Codex, only while search is on in OpenCode. The results of each search the model runs | 410 for the note; 235 for the skill's entry; 1,000 to 2,000 for each search | Off | `agentPlus.skillSearch` | `agentPlus.skillSearch` | `agentPlus.skillSearch` |

For details on the features your extension adds, see its handbook, such as [Token costs for Claude Code Plus](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/token-costs.md).

## When a change applies

In a running conversation, the plan rows, reminders, time-zone note, conversation brief, wake-ups and detached-command notices follow your new mode from your next message.

The change loads or unloads the work plan plugin and its tool definitions only in conversations you start after you switch modes. Agent Plus itself adds no text to your conversation. The text comes from the plugin that Claude Code Plus, Codex Plus and OpenCode Agent Plus install in their respective agents.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.tokenMode` | `all` | Which features may add to the agent's context: `interface`, `essential`, `all` or `custom`; a user setting |
| `agentPlus.skillSearch` | `auto` | Where skill search is on: `auto`, `on` or `off`; off in **Interface features**; a user setting ([Skill search](skill-search.md)) |

## See also

- [Work plan](work-plan.md#steer-the-plan)
- [Conversations panel](conversations-panel.md#see-where-a-conversation-stands)
- [Settings and commands](settings.md)
