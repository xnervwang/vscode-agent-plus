# Skill search

Skill search helps the model find a skill for your task even when the agent's skill list leaves it out or cuts its description short. The model can search by keyword and load the skill that fits.

## How the model finds a skill

Each agent gives the model a list of skills. If you have many skills installed, the model may not see a skill's name or enough of its description to know when to use it.

When skill search is on, the conversation gets a note with a search command. The model runs the command with its shell tool when it starts a new task or before it uses a procedure it does not know well. The command ranks the skills listed for the conversation against a few keywords. It returns the five best matches, each with its description and the path to its `SKILL.md`.

Claude Code Plus, Codex Plus and OpenCode Agent Plus each install a work plan plugin in their agent. The plugin includes the `skill-search` skill, which tells the model when to search, how to pick keywords and how to read the results.

Each extension ships [skillfind](https://github.com/xnervwang/skillfind) version `0.1.0` in its plugin to rank the matches. It checks each skill's name, description, headings and remaining text. A Chinese keyword can match anywhere in the text. Other keywords match whole words.

## When the default turns search on

With `auto`, skill search turns on only when the agent's list for your conversation leaves out skills or cuts descriptions short.

| Extension | Behavior with `auto` |
| --- | --- |
| [Claude Code Plus](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/token-costs.md) | The extension checks the conversation record for the list Claude Code sent to the model. If you use Claude Code's `skillOverrides` setting to show only a skill's name, that entry does not count as cut short. |
| [Codex Plus](https://github.com/xnervwang/vscode-codex-plus/blob/main/docs/token-costs.md) | With Codex's default settings, the list does not fit, so skill search is on. |
| [OpenCode Agent Plus](https://github.com/xnervwang/vscode-opencode-agent-plus/blob/main/docs/token-costs.md) | OpenCode lists every skill with its full description, so `auto` leaves search off. Set `agentPlus.skillSearch` to `on` to use it. |

## What skill search adds to your conversation

When search is on, the model gets the command note on your first message and again after each context compaction. If you turn search on during a conversation, the note appears once on your next message. The same happens when `auto` turns search on because the agent's list no longer fits. Turning search off adds no further note. A note already in the conversation stays until the next compaction.

| What the model sees | When it appears | Approximate size |
| --- | --- | --- |
| Command note | On the first message, after compaction or when search turns on | 260 characters plus the paths to Python and the plugin script, about 410 characters in total |
| `skill-search` name and one-line description in the agent's skill list | In every Claude Code and Codex conversation because the skill comes with the plugin. In OpenCode, only while search is on. | About 235 characters for the description |
| Search results | Each time the model runs a search | 1,000 to 2,000 characters for five matches |
| Full `skill-search` text | Only when the model loads the skill | 2,600 characters |

## Where search data is stored

skillfind caches the skill files it has read and keeps a log of the last 1,000 searches. Each log entry contains the time, the keywords and the names and scores of the top results. To turn off search logging, set `SKILLFIND_NO_LOG=1` in the agent's environment.

| System | Cache and log directory |
| --- | --- |
| Linux | `$XDG_CACHE_HOME/skillfind` if `XDG_CACHE_HOME` is set; otherwise `~/.cache/skillfind` |
| macOS | `~/Library/Caches/skillfind` |
| Windows | `%LOCALAPPDATA%\skillfind` |

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.skillSearch` | `auto` | `auto` turns search on when the agent's list omits skills or cuts descriptions short. `on` enables search in every conversation. `off` disables it in every conversation. |

All three extensions use this user setting. It applies across your workspaces and cannot be set for one workspace.

If you set `agentPlus.tokenMode` to `interface` (**Interface features**), skill search is off regardless of `agentPlus.skillSearch`. The **Essential features**, **All features** and **Custom** modes follow `agentPlus.skillSearch`. See [Token costs](token-costs.md).

## Limits

Search covers only the skills the extension lists for your conversation. OpenCode does not filter that list by the conversation's permissions. A result can include a skill your conversation cannot load; OpenCode refuses the load.

Skill search requires Python 3, as does the work plan.

## See also

- [Token costs](token-costs.md)
- [Settings and commands](settings.md)
