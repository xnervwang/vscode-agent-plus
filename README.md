# Agent Plus

The part that Claude Code Plus, Codex Plus and OpenCode Agent Plus share: the work plan view, one list of every agent's conversations, and the notifications when a conversation needs you. Installing any of them installs Agent Plus; on its own it does nothing.

![The Agent Plus sidebar, a Claude Code conversation with its plan bar, and the Conversations panel](images/shots/overview.png)

## Install

- Install [Claude Code Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.claude-code-plus), [Codex Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.codex-plus) or [OpenCode Agent Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.opencode-agent-plus); VS Code installs Agent Plus with it. Its own pages: [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.agent-plus), [Open VSX](https://open-vsx.org/extension/xnervwang/agent-plus).
- It needs VS Code 1.96 or later. Over Remote-SSH, install it and the extension that uses it on the remote.
- Then click **Agent Plus - Conversations** in the activity bar: [Getting started](docs/getting-started.md).

## Handbook

- [Getting started](docs/getting-started.md): what you need, installing, and what you see afterwards
- [Conversations sidebar](docs/conversations.md): every agent's conversations of this workspace in one list
- [Organize conversations](docs/organize-conversations.md): pins, title colours, read marks and groups
- [Archive and delete conversations](docs/archive-and-delete.md): archiving by hand and on its own, and deleting
- [Temporary conversations](docs/temporary-conversations.md): conversations deleted a few minutes after you close them
- [Work plan](docs/work-plan.md): the plan of the conversation in front, its rows and states
- [Plan bar](docs/plan-bar.md): the summary of the plan above an agent's message box
- [Conversations panel](docs/conversations-panel.md): questions from the plans, the Answer view, and briefs
- [Notifications and the status bar](docs/notifications.md): the count of conversations that need you, and notifications
- [Messages between conversations](docs/messages.md): one conversation messaging another
- [Skill search](docs/skill-search.md): a command the agent runs to find the skills its own list leaves out
- [VS Code's request limit](docs/request-limit.md): the limit that can leave a webview tab blank
- [Settings and commands](docs/settings.md): every setting and command, with the chapter that explains it
- [Token costs](docs/token-costs.md): what each feature adds to the agent's context, and the token mode
- [Known limits](docs/known-limits.md): windows of one machine, Restricted Mode, languages
- [Uninstall](docs/uninstall.md): putting the request limit back, and what stays on disk
- [FAQ](docs/faq.md): common questions, each with the chapter to read
- [For extension authors](docs/protocol.md): how an extension shows its agent's conversations in Agent Plus

## Contributing

Building, testing and running the window test: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

BSD 3-Clause; see [LICENSE](LICENSE).
