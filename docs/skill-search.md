# Skill search

When you have many skills installed, the agent's skill list may leave out a skill or cut its description short. Skill search lets the model search by keyword and load a skill that fits your task.

## How the model finds a skill

Claude Code Plus, Codex Plus and OpenCode Agent Plus each install a work plan plugin in their agent. The plugin includes the `skill-search` skill, which tells the model when to search, how to pick keywords and how to read the results.

When skill search is on, the model gets a note with the full search command. The command includes the path to the Python interpreter that runs the work plan plugin, the path to the plugin's search script and the conversation's session ID. The model runs the command with its shell tool when it starts a new task or before it uses a procedure it does not know well. The command searches the skills the extension lists for your conversation, which include any that the list the agent sent to the model leaves out. It ranks them against a few keywords the model chooses and returns up to five of the best matches. Each result gives the name the model uses to load the skill, its description and the path to the `SKILL.md` file that holds its instructions.

Each extension ships [skillfind](https://github.com/xnervwang/skillfind) version `0.1.0` in its plugin to rank the matches. skillfind checks each skill's name, description, headings and remaining text. A Chinese keyword can match anywhere in the text. Other keywords match whole words.

## The default setting, `auto`

With `auto`, skill search turns on only when the agent's list for your conversation leaves out skills or cuts descriptions short.

| Extension | Behavior with `auto` |
| --- | --- |
| [Claude Code Plus](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/token-costs.md#skill-search) | On in a conversation whose list, as Claude Code sent it to the model, gives a skill only its name or cuts a description short. |
| [Codex Plus](https://github.com/xnervwang/vscode-codex-plus/blob/main/docs/skills.md#skill-search) | With Codex's default settings, the list leaves out every description, so skill search is on. A new conversation's first message usually comes before Codex Plus has written the conversation's skill list, so the note comes with a later message. |
| [OpenCode Agent Plus](https://github.com/xnervwang/vscode-opencode-agent-plus/blob/main/docs/token-costs.md#skill-search) | OpenCode lists every skill with its full description, so `auto` leaves search off. Set `agentPlus.skillSearch` to `on` to use it. OpenCode 1 gives the plugin no skill list, so search does nothing there. |

## What skill search adds to your conversation

If search is on when you start a conversation, the model gets the command note with your first message. If you turn search on later, or `auto` turns it on because the agent's list starts leaving skills out or cutting descriptions short, the note comes with your next message. Switching search off leaves the note in place. If you switch it back on before the next context compaction, the model already has the note and gets no duplicate. Each compaction replaces the conversation with a summary that omits the note, so the model gets it again afterward if search is on.

| What the model sees | When it appears | Approximate size |
| --- | --- | --- |
| Command note | With the first message that finds search on, and after each compaction | About 270 characters plus the command, about 420 characters in total; on Windows, 58 more for a sentence on PowerShell |
| `skill-search` name and one-line description in the agent's skill list | In Claude Code and Codex, every conversation that loads the work plan plugin, because the skill comes with the plugin; Codex lists the description only when its `omit_skill_descriptions` feature is off, and by default it is on. In OpenCode, only while search is on. | About 235 characters for the description |
| Search results | Each time the model runs a search | 1,000 to 2,000 characters for five matches |
| Full `skill-search` text | Only when the model loads the `skill-search` skill itself | About 2,600 characters, not counting the header with the skill's name and description |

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

All three extensions use the same user setting. You cannot set it for a single workspace.

If you set `agentPlus.tokenMode` to `interface` (**Interface features**), skill search is off regardless of `agentPlus.skillSearch`. In every other token mode, `agentPlus.skillSearch` controls skill search. The other per-feature settings apply only in **Custom**. See [Token costs](token-costs.md#custom-each-features-own-setting).

## Limits

Search covers only the skills the extension lists for your conversation. OpenCode does not filter that list by the conversation's permissions. A result can name a skill that OpenCode refuses to load in your conversation.

Skill search requires Python 3, as does the work plan.

## See also

- [Token costs](token-costs.md)
- [Settings and commands](settings.md)
