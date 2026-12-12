# VS Code's request limit

VS Code shares a limit of 32 requests in flight across all webview tabs in all your windows. A Claude Code or Codex tab can stay blank while it waits for a free request slot. Agent Plus can raise the limit to 1000000.

## When Agent Plus asks

About 8 seconds after you open a window, Agent Plus checks the limit. While the setting `agentPlus.webviewRequestLimit` is `ask`, its default, Agent Plus offers to raise it once for each VS Code build on your computer. If you open several windows at once, only one asks. You see the notice only in a trusted workspace and only when VS Code's files contain the limit (VS Code 1.130 and later).

`Across all windows, VS Code lets webview tabs such as Claude Code's and Codex's have 32 requests in flight at once, and a tab can stay blank waiting for one. Raise the limit to 1000000 in VS Code's own files?`

- **Raise it, now and after updates** also sets `agentPlus.webviewRequestLimit` to `raise`.
- **Raise it this time** raises the limit for this build only, and Agent Plus asks again after the next update.
- **Leave it** keeps the current limit and sets `agentPlus.webviewRequestLimit` to `leave`.

Closing the notice changes nothing, and Agent Plus does not ask again for this build.

On Linux, the notice adds: `VS Code added the limit for Linux, where too many open files can crash a window.` You can choose only **Raise it this time** or **Leave it**. Agent Plus asks after every update even if `agentPlus.webviewRequestLimit` is set to `raise`.

## What raising it changes

Agent Plus edits one line of VS Code's `service-worker.js`.

The file is `out/vs/workbench/contrib/webview/browser/pre/service-worker.js` under VS Code's application folder. Agent Plus replaces `maxActiveHostResourceResponseBodies=32,` with `maxActiveHostResourceResponseBodies=1000000,`.

After the edit, you see: `VS Code's request limit is now 1000000. Quit and reopen VS Code for this to apply.` Reloading the window is not enough.

A VS Code update replaces the file and restores the limit of 32. With `agentPlus.webviewRequestLimit` set to `raise`, Agent Plus raises the limit again the next time you start VS Code, except on Linux, where it asks first.

Only one window on your computer can change the limit at a time. A window that tries while another is changing it shows `Another window is changing VS Code's request limit. Try again in a minute.`

## When Agent Plus cannot write the file

If you do not have permission to write to VS Code's application folder, Agent Plus shows:

`Could not change VS Code's request limit (no permission to write the file). To change it yourself: <command>`

**Copy the command** puts the `sudo sed -i ...` command on the clipboard on Linux or macOS, or the PowerShell command on Windows.

In a desktop window, you can also choose **Change It in an Editor**. The file opens with the number already changed. Save the file, choose **Retry as Root** or **Retry as Admin** when VS Code offers it, and enter your password. Then quit and reopen VS Code.

## Put the limit back

Run **Agent Plus: Put Back VS Code's Request Limit** to return the limit to 32 and stop Agent Plus from raising it again. The command first sets `agentPlus.webviewRequestLimit` to `leave`, then shows `VS Code's request limit is back to 32 and will stay there. Quit and reopen VS Code for this to apply.`

In Restricted Mode, the command only shows `In Restricted Mode VS Code's files are left alone. Trust the workspace first.`

The command stays in the **Command Palette** after you uninstall the extensions that use Agent Plus. Uninstalling Agent Plus itself does not restore the limit, so run the command [before you uninstall](uninstall.md#before-you-uninstall).

## Remote windows

The limit belongs to the copy of VS Code on your computer. A remote window can change it only if that copy is installed in one of the standard folders listed below. In a local window, Agent Plus changes the copy you are running, wherever you install it.

From a Remote-SSH window, Agent Plus reaches files on your computer through VS Code. It looks for a copy of the same build as your window in these locations:

- macOS: `/Applications` and each user's `~/Applications`, for both VS Code and VS Code Insiders
- Linux: `/usr/share/code`, `/usr/share/code-insiders`, `/opt/visual-studio-code`, and the snap installation (`/snap/code/current`)
- Windows: `Program Files` and each user's `AppData\Local\Programs`, for both VS Code and VS Code Insiders

If Agent Plus finds no matching copy, it doesn't ask and leaves the limit alone. The **Agent Plus** channel of the **Output** panel shows `webview request limit: no installation found`. To raise the limit yourself, edit the `service-worker.js` line described above in the VS Code on your computer, then quit and reopen it.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.webviewRequestLimit` | `ask` | `ask`: ask once for each VS Code build. `raise`: raise it without asking, again after each update; on Linux it still asks. `leave`: do not change it |

## See also

- [Uninstall](uninstall.md)
- [Known limits](known-limits.md)
- [Settings and commands](settings.md)
