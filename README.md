# Agent Plus

Agent Plus (`xnervwang.agent-plus`) drew the Work plan view, the Conversations list and the Answer view for Claude Code Plus, Codex Plus and OpenCode Agent Plus. It is now part of Agent Tower (`xnervwang.agent-tower`), available on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.agent-tower) and [Open VSX](https://open-vsx.org/extension/xnervwang/agent-tower). This release has no features of its own. Updating to this release installs Agent Tower as a dependency.

On startup, Agent Plus removes nothing, because everything it left outside its own folder is data or a change Agent Tower also makes (raising VS Code's webview request limit). Agent Tower copies Agent Plus's VS Code storage to its own storage and reads the groups, pins, colors and archive state of the Conversations list from the same file Agent Plus used, and Agent Plus leaves the originals untouched. You can accept Agent Tower's prompt to uninstall Agent Plus.
