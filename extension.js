// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Agent Plus is now part of Agent Tower (xnervwang.agent-tower). This release only lists Agent Tower in
 * extensionDependencies, so VS Code installs it alongside. Agent Tower brings over this extension's data and offers to
 * uninstall it.
 *
 * Activation removes nothing:
 *   - The work plan plugin, its hooks and their registration in Claude Code and Codex were never in this package
 *     (shared/ was left out of it). Each extension that depends on Agent Plus ships and registers its own copy.
 *   - Agent Tower raises VS Code's webview request limit in service-worker.js too, with identical lock, backup and
 *     temporary file names, and keeps it raised. Putting 32 back would undo Agent Tower's change.
 *   - ~/.agent-work-plan, ~/.agent-plus, the agentPlus.* settings, globalState, workspaceState and globalStorage are
 *     data.
 *
 * Earlier releases of Claude Code Plus, Codex Plus and OpenCode Agent Plus register with Agent Plus when they start.
 * The agentPlus interface returned here refuses them, and those releases log it without showing anything. With no
 * interface at all, Codex Plus would warn the user to install or update Agent Plus.
 */

const REASON = 'Agent Plus is now part of Agent Tower and takes no registrations';

function retired(version) {
  return Object.freeze({
    family: 'agent-plus', version, protocol: 1, accepts: [1], features: [],
    registerSource: () => Object.freeze({ accepted: false, code: 'retired', reason: REASON, registration: null }),
  });
}

function activate(context) {
  let version = '';
  try { version = String(context.extension.packageJSON.version || ''); } catch (_) { version = ''; }
  try {
    const vscode = require('vscode');
    const log = vscode.window.createOutputChannel('Agent Plus');
    context.subscriptions.push(log);
    log.appendLine(`Agent Plus ${version} is now part of Agent Tower. Earlier releases left nothing outside this`
      + ' extension\'s folder for it to remove; its data stays where it is for Agent Tower.');
  } catch (_) { /* no output channel to report to */ }
  return { agentPlus: retired(version) };
}

function deactivate() {}

module.exports = { activate, deactivate, retired, REASON };
