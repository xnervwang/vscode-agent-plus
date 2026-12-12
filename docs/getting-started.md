# Getting started

Agent Plus gives you a work plan, conversation lists and notifications in Claude Code Plus, Codex Plus and OpenCode Agent Plus.

## What you need

- VS Code 1.96 or later on Linux, macOS or Windows.
- At least one of [Claude Code Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.claude-code-plus), [Codex Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.codex-plus) or [OpenCode Agent Plus](https://marketplace.visualstudio.com/items?itemName=xnervwang.opencode-agent-plus), with its agent (Claude Code, Codex or OpenCode).
- If you use Remote-SSH, install both Agent Plus and the extension that uses it on the remote machine. Both run there.

## Install

Install one of the three extensions above from the Visual Studio Marketplace or Open VSX. VS Code installs Agent Plus with it.

Agent Plus also has its own pages on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.agent-plus) and [Open VSX](https://open-vsx.org/extension/xnervwang/agent-plus). If you install Agent Plus on its own, no view appears. You see this notice once, with one install button for each extension it names: `Agent Plus is used by Claude Code Plus, Codex Plus and OpenCode Agent Plus, which install it themselves. On its own it does nothing.`

If you install from `.vsix` files, start with Agent Plus, then the extension that uses it. To build a `.vsix` file, follow [the build instructions](../CONTRIBUTING.md).

## What you see after installing

Agent Plus adds two activity bar icons, a tab in the bottom panel and two status bar entries.

| Where | What | Chapter |
| --- | --- | --- |
| Activity bar | **Agent Plus - Conversations**: the conversations of every agent in one list | [Conversations sidebar](conversations.md) |
| Activity bar | **Agent Plus**: the Work plan view, with the plan of the conversation in front, the one you last brought to the front in a tab or an agent's sidebar | [Work plan](work-plan.md) |
| Bottom panel | The **Conversations** tab, with the Conversations and Answer views | [Conversations panel](conversations-panel.md) |
| Status bar | `Conversations 2` (running conversations), or `1 conversation needs you` | [Notifications and the status bar](notifications.md) |
| Status bar | The token mode, for example `All` | [Token costs](token-costs.md) |
| Above each agent's message box | The plan bar, drawn by that agent's extension | [Plan bar](plan-bar.md) |

On first start, you may see two notices. One asks you to [choose a token mode](token-costs.md#the-first-time). The other asks whether to [raise VS Code's request limit](request-limit.md).

## Start your first conversation

Use the New bar in the **Conversations** sidebar to [start a conversation](conversations.md#start-a-conversation) in a tab or in the sidebar. When the agent has work to record, it writes a plan you can follow in the [**Work plan** view](work-plan.md).

If the plan asks you a question, you can [answer it in the **Conversations** panel](conversations-panel.md#answer-a-question). The [status bar count](notifications.md) shows how many conversations need you.

## Check that it works

Run **Agent Plus: Show Status** to see the report in the **Agent Plus** output channel:

- Agent Plus version and the protocol version it uses with the extensions that use it
- VS Code's trust status for the workspace
- Extensions that use Agent Plus and their versions
- Token mode and what it adds to the agent's context
- Paths to the folders where windows pass answers and messages to each other
- Conversation in front
- Each registered agent, with the extension that registers it and where its plans are
- Project shown in the **Conversations** sidebar, and whether the sidebar archives and deletes conversations on its own in this window

If no extension in the window uses Agent Plus, the output says `The views are not built: nothing here uses this extension.`

## Updates

VS Code updates Agent Plus like any other extension. Agent Plus stays at the same version when you update Claude Code Plus, Codex Plus or OpenCode Agent Plus.

Your window keeps running the version of Agent Plus it starts with until you reload it. In a trusted workspace, if your window still runs an older version of Agent Plus, you see this notice once for each newer version installed, with a **Reload Window** button: `Agent Plus <new> is installed. Reload the window once to start it; until then this window runs <old>.`

If an extension needs a newer version, you see the warning `<extension> needs a newer Agent Plus: ... Its conversations stay out of the work plan views until Agent Plus is updated.` Select **Update Agent Plus** to install the newest release from the Visual Studio Marketplace (Open VSX in other editors). If the button cannot install the release, it opens the Agent Plus page and gives you the reason.

## See also

- [Known limits](known-limits.md)
- [Uninstall](uninstall.md)
- [FAQ](faq.md)
