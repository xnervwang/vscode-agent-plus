# Agent Plus

The part that Claude Code Plus, Codex Plus and OpenCode Agent Plus share: the work plan view, one list of every agent's conversations, and the notifications when a conversation needs you. On its own it does nothing.

![The Agent Plus sidebar, a Claude Code conversation with its plan bar, and the Conversations panel](images/shots/overview.png)

## Install

- Install [Claude Code Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.claude-code-plus), [Codex Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.codex-plus) or [OpenCode Agent Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.opencode-agent-plus); VS Code installs Agent Plus with it. Agent Plus's own pages: [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.agent-plus), [Open VSX](https://open-vsx.org/extension/xnervwang/agent-plus).
- Agent Plus needs VS Code 1.96 or later. Over Remote-SSH, install it and the extension that uses it on the remote.
- Then click **Agent Plus - Conversations** in the activity bar: [Getting started](docs/getting-started.md).

## Handbook

- [Getting started](docs/getting-started.md): what you need, how to install, and what you see afterwards
- [Conversations sidebar](docs/conversations.md): this workspace's conversations from every agent, and how to start, find and open them
- [Organize conversations](docs/organize-conversations.md): pins, title colours, read marks and groups
- [Archive and delete conversations](docs/archive-and-delete.md): archiving and restoring, what the list archives and deletes on its own, and deleting by hand
- [Temporary conversations](docs/temporary-conversations.md): conversations deleted a few minutes after you close them
- [Work plan](docs/work-plan.md): the plan of the conversation in front, its rows and states
- [Plan bar](docs/plan-bar.md): the summary of the plan above an agent's message box
- [Conversations panel](docs/conversations-panel.md): the questions your plans ask, the Answer view where you answer them, and each conversation's brief
- [Notifications and the status bar](docs/notifications.md): the count of conversations that need you, and when and in which window a notification appears
- [Messages between conversations](docs/messages.md): how a message arrives, who can be messaged, and the limit on messages in a row
- [Skill search](docs/skill-search.md): a command the agent runs to find the skills its own list leaves out or cuts short
- [VS Code's request limit](docs/request-limit.md): the limit that can leave a webview tab blank
- [Settings and commands](docs/settings.md): every setting and command, with the chapter that explains it
- [Token costs](docs/token-costs.md): the token mode, which picks the features that may add to the agent's context, and what each one adds
- [Known limits](docs/known-limits.md): what only windows of one machine share, Restricted Mode, display languages
- [Uninstall](docs/uninstall.md): putting VS Code's request limit back if Agent Plus raised it, and what stays on disk
- [FAQ](docs/faq.md): questions such as why a conversation is missing from the list or a tab stays blank
- [For extension authors](docs/protocol.md): how an extension shows its agent's conversations in Agent Plus

## Contributing

Building, testing and running the window test: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

BSD 3-Clause; see [LICENSE](LICENSE).
