# Uninstall

You can uninstall Agent Plus once you remove the extensions that depend on it. You choose whether to delete the files and settings it leaves behind.

## Before you uninstall

If you let Agent Plus raise VS Code's request limit, put it back before you uninstall. Uninstalling Agent Plus cannot restore the limit.

To [put the limit back](request-limit.md#put-the-limit-back), run **Agent Plus: Put Back VS Code's Request Limit** from the **Command Palette**. The command stays there after you uninstall the extensions that use Agent Plus.

Agent Plus has no uninstall script. In a remote window, an uninstall script would run on the remote machine where the extension is installed, but the limit is in VS Code on your own computer. By the time VS Code turns off an extension, the extension has already lost its connection to the window.

## Uninstall it

Uninstall Claude Code Plus, Codex Plus and OpenCode Agent Plus first. VS Code keeps Agent Plus installed while an installed extension depends on it. Uninstalling the last of those extensions leaves Agent Plus installed.

When no installed extension uses Agent Plus, you see this notice: `Agent Plus does nothing on its own, and no extension that uses it is installed here any more. You can uninstall it in the Extensions view.` If the request limit is still raised, the notice also says so and offers **Put Back the Request Limit**.

Then uninstall Agent Plus in the **Extensions** view.

## What stays on disk

Some files and settings stay on disk after you uninstall Agent Plus.

| Where | What is in it |
| --- | --- |
| `~/.agent-work-plan/session-list/` | The Conversations sidebar's records for each project: groups, archive marks, pins, title colours, read marks and temporary marks |
| `~/.agent-work-plan/attention/`, `open/`, `answers/`, `messages/` | What VS Code windows tell each other; most of it is removed as windows close or after a few minutes |
| `~/.agent-work-plan/asked/` | Small marker files, one for each VS Code build asked about the request limit |
| VS Code's `service-worker.js` | The raised request limit, until the next VS Code update or until you put it back |
| Your settings | The `agentPlus.*` entries in your settings.json |
| Agent Plus's storage folder in VS Code | Icons for the conversation lists; VS Code removes it with the extension |

`~/.agent-work-plan/` is on each machine where Agent Plus ran, remote machines included.

Work plans and the agents' plugin files belong to Claude Code Plus, Codex Plus and OpenCode Agent Plus. Each extension installs the plugin into its agent. See their handbooks for removal instructions.

Any temporary conversation that has not yet been deleted stays in its agent's storage. Archived conversations waiting for deletion also stay there. Nothing deletes them once Agent Plus is gone.

## Remove what is left

Delete `~/.agent-work-plan/` on each machine, including remotes, only after you uninstall Agent Plus, Claude Code Plus, Codex Plus and OpenCode Agent Plus from that machine. All four extensions use the directory. On Linux and macOS, run `rm -rf ~/.agent-work-plan`.

You can also remove the `agentPlus.*` entries from your settings.

## See also

- [VS Code's request limit](request-limit.md)
- [Known limits](known-limits.md)
