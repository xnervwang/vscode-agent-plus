# Contributing to Agent Plus

This guide is for people who change the Agent Plus code.

[docs/protocol.md](docs/protocol.md) describes how an extension shows its agent's conversations in Agent Plus.

## Tests

`node test/check.js` runs every check in `test/parts/`. There's nothing to install first.

The window test runs Agent Plus in real VS Code windows with a stand-in agent; to build the `.vsix` it takes, see [Build and try a package](#build-and-try-a-package). Outside continuous integration (CI), it requires `--local`:

```sh
node test/vscode/run.js <the Agent Plus .vsix> --local
```

Add `--look` to save a screenshot of each step for review. Use `--out <folder>` to choose where screenshots and logs go. When a step fails, the test saves a screenshot and the window's HTML and text in `<folder>/state/`.

To select steps by name, set `AGENT_PLUS_UI_STEPS` to a regular expression. The window test runs the matching steps in `test/vscode/ui.js` and follows `needs()` to include their direct and indirect dependencies. This command runs the first two steps:

```sh
AGENT_PLUS_UI_STEPS='^(alone|first-start)$' node test/vscode/run.js <the Agent Plus .vsix> --local --out <folder>
```

`.github/workflows/vscode.yml` runs `test/vscode/run.js` on Linux, macOS and Windows. To start a run on GitHub, open the `vscode` workflow and click "Run workflow". Choose one system or `all` in `os`. The `steps` field accepts a regular expression and runs every step when empty.

## Build and try a package

`bash build/pack.sh` builds `build/xnervwang.agent-plus-<version>.vsix`. To try the package, install it with `code --install-extension <file> --force` before installing the extension that uses it. A rebuilt `.vsix` has the same version number as the installed package, so you need `--force` to replace it.

If the rebuilt `.vsix` changes a view's `when` clause, quit VS Code and open it again. Reloading the window is not enough.

`bash build/pre-push.sh` runs `node test/check.js`, builds the package and installs it in a separate copy of VS Code to check that Agent Plus starts. Run `git config core.hooksPath .githooks` in your clone to run `build/pre-push.sh` before each `git push`.

## Screenshots

`test/vscode/readme-shots.js` takes the [handbook](docs/README.md) screenshots in `images/shots/`. It opens a separate copy of VS Code with Claude Code Plus and Codex Plus from the marketplace and the Agent Plus `.vsix` you supply. It copies the demo conversations from the demo pack (below) into a throwaway home folder. The script's header lists its requirements.

The demo pack contains a demo project and the Claude Code and Codex conversations listed in its `pack.json`. To take the screenshots, run:

```sh
xvfb-run -a -s '-screen 0 3200x2000x24' node test/vscode/readme-shots.js --pack <demo pack> --vsix <the Agent Plus .vsix> [--claude-code <version>] [--out <folder>] [<shot> ...]
```

If you specify `--claude-code`, choose a Claude Code build that Claude Code Plus supports. Without `--out`, the script saves the screenshots in `images/shots/`.
