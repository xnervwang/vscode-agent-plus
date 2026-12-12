# Uninstall

Before you can uninstall Agent Plus, you must remove the extensions that depend on it.

## Before you uninstall

If you let Agent Plus raise [VS Code's request limit](request-limit.md), put it back.

Run [**Agent Plus: Put Back VS Code's Request Limit**](request-limit.md#put-the-limit-back) from the **Command Palette**. The command stays there after you uninstall the extensions that use Agent Plus.

Agent Plus has no uninstall script. In a remote window, an uninstall script would run on the remote machine where the extension is installed, but the limit is in VS Code on your own computer. By the time VS Code turns off an extension, the extension has already lost its connection to the window.

## Uninstall it

Uninstall Claude Code Plus, Codex Plus and OpenCode Agent Plus first.

Agent Plus then shows this notice: `Agent Plus does nothing on its own, and no extension that uses it is installed here any more. You can uninstall it in the Extensions view.` If the request limit is still raised, the notice also says so and offers **Put Back the Request Limit**.

Then uninstall Agent Plus in the **Extensions** view.

## What stays on disk

| Where | What is in it |
| --- | --- |
| `~/.agent-work-plan/session-list/` | The Conversations sidebar's records for each project: groups, archive marks, pins, title colours, read marks, and which conversations are temporary |
| `~/.agent-work-plan/attention/`, `open/`, `answers/`, `messages/` | What VS Code windows tell each other; most of it is removed as windows close or after a few minutes |
| `~/.agent-work-plan/asked/` | Small marker files, one for each VS Code build asked about the request limit |
| VS Code's `service-worker.js` | The raised request limit, until the next VS Code update or until you put it back |
| Your settings | The `agentPlus.*` entries in your settings.json |

VS Code removes Agent Plus's own storage folder, which holds the icons for the conversation lists, with the extension.

Work plans and the work plan plugin files belong to the extensions that use Agent Plus. See those extensions' handbooks for removal instructions.

When you uninstall Agent Plus, any remaining temporary conversations and any archived conversations waiting for deletion stay in their agent's storage. Nothing deletes them after that.

## Remove what is left

On each machine, including remote machines, uninstall Agent Plus, Claude Code Plus, Codex Plus and OpenCode Agent Plus before you delete `~/.agent-work-plan/`. On Linux and macOS, run `rm -rf ~/.agent-work-plan`; on Windows, run `Remove-Item -Recurse -Force ~\.agent-work-plan` in PowerShell.

You can also remove the `agentPlus.*` entries from your settings.

## See also

- [VS Code's request limit](request-limit.md)
- [Known limits](known-limits.md)
