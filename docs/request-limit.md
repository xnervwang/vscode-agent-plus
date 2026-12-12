# VS Code's request limit

VS Code shares a limit of 32 requests in flight across all webview tabs in all your windows. A Claude Code or Codex tab can stay blank while it waits for a free request slot. Agent Plus can raise the limit to 1000000 in VS Code's own files.

## When Agent Plus asks

About 8 seconds after you open a window, Agent Plus checks the limit and, while `agentPlus.webviewRequestLimit` is `ask`, asks once per VS Code build on your computer whether to raise it. If you open several windows at once, only one asks. You see the notice only in a trusted workspace and only when VS Code's files contain the limit (VS Code 1.130 and later).

`Across all windows, VS Code lets webview tabs such as Claude Code's and Codex's have 32 requests in flight at once, and a tab can stay blank waiting for one. Raise the limit to 1000000 in VS Code's own files?`

- **Raise it, now and after updates** raises the limit and sets `agentPlus.webviewRequestLimit` to `raise`.
- **Raise it this time** raises the limit for this build.
- **Leave it** keeps the current limit and sets `agentPlus.webviewRequestLimit` to `leave`.

If you close the notice, nothing changes. Agent Plus does not ask again for this build.

On Linux, the notice adds: `VS Code added the limit for Linux, where too many open files can crash a window.` You can choose only **Raise it this time** or **Leave it**. Agent Plus asks after every update even if `agentPlus.webviewRequestLimit` is set to `raise`.

## What raising it changes

Agent Plus edits one line of VS Code's `service-worker.js`. The new limit applies once you quit and reopen VS Code.

The file is `out/vs/workbench/contrib/webview/browser/pre/service-worker.js` under VS Code's application folder. Agent Plus replaces `maxActiveHostResourceResponseBodies=32,` with `maxActiveHostResourceResponseBodies=1000000,`.

After the edit, you see: `VS Code's request limit is now 1000000. Quit and reopen VS Code for this to apply.` Reloading the window is not enough.

A VS Code update replaces the file and restores the limit of 32. With `agentPlus.webviewRequestLimit` set to `raise`, Agent Plus raises the limit again the next time you start VS Code. On Linux, it asks first.

Only one window on your computer can change the limit at a time. If another window is changing it, you see: `Another window is changing VS Code's request limit. Try again in a minute.`

## When Agent Plus cannot write the file

If you do not have permission to write to VS Code's application folder, Agent Plus gives you a command to run yourself:

`Could not change VS Code's request limit (no permission to write the file). To change it yourself: <command>`

Choose **Copy the command** to copy the `sudo sed -i ...` command on Linux or macOS, or the PowerShell command on Windows.

In a desktop window, you can also choose **Change It in an Editor**. The file opens with the number already changed. Save the file, choose **Retry as Root** or **Retry as Admin** when VS Code offers it, and enter your password. Then quit and reopen VS Code.

## Put the limit back

Run **Agent Plus: Put Back VS Code's Request Limit** to return the limit to 32 and stop Agent Plus from raising it again. The command first sets `agentPlus.webviewRequestLimit` to `leave`, then changes 1000000 back to 32. You see: `VS Code's request limit is back to 32 and will stay there. Quit and reopen VS Code for this to apply.`

In Restricted Mode, you see: `In Restricted Mode VS Code's files are left alone. Trust the workspace first.`

The command stays in the **Command Palette** after you uninstall the extensions that use Agent Plus. Uninstalling Agent Plus itself does not restore the limit. To restore it, run the command [before you uninstall](uninstall.md#before-you-uninstall).

## Remote windows

The limit belongs to the copy of VS Code on your computer. A remote window can change it only if that copy is in a usual install folder. In a local window, Agent Plus changes the copy you are running, wherever you install it.

In a Remote-SSH window, Agent Plus uses VS Code to reach files on your computer. It looks for a copy whose build matches your window's build in these locations:

- macOS: `/Applications`
- Linux: `/usr/share/code`, `/opt/visual-studio-code`, and the snap installation
- Windows: `Program Files` and `AppData\Local\Programs`

If Agent Plus cannot find a matching copy, you see no notice and the limit stays unchanged. The **Agent Plus** output shows `webview request limit: no installation found`. To raise the limit yourself, edit the `service-worker.js` line described above in that copy of VS Code, then quit and reopen it.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `agentPlus.webviewRequestLimit` | `ask` | `ask`: ask once for each VS Code build. `raise`: raise it without asking, again after each update; on Linux it still asks. `leave`: do not change it |

## See also

- [Uninstall](uninstall.md)
- [Known limits](known-limits.md)
- [Settings and commands](settings.md)
