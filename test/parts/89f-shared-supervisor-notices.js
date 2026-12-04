// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor skill on what Claude Code Plus reports: a message queued because its panel did not answer, and the
 * notices for a queued message given up or whose delivery is unclear, a conversation that has stopped with rows in progress,
 * a turn the user started by typing in a conversation directly, and a conversation idle while a row waits on something
 * outside it that nothing watches.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, root }) => {
  /* Claude Code's supervisor skill, made as sync-shared.js makes it from the template and Claude Code's fill. */
  const plugin = path.join(root, 'shared', 'plugin');
  const skill = require(path.join(root, 'shared', 'build', 'sync-shared.js')).render(
    fs.readFileSync(path.join(plugin, 'skills', 'supervisor', 'SKILL.md'), 'utf8'), fs.readFileSync(path.join(plugin, 'claude', 'supervisor-skill.txt'), 'utf8'));
  /* The file wraps its lines. */
  const flat = (s) => s.replace(/\s+/g, ' ');
  const step7 = flat((/^7\. Tell the user in one line what you sent[\s\S]*?(?=^8\. )/m.exec(skill) || [''])[0]);
  const notices = flat((skill.split(/^## Notices$/m)[1] || '').split(/^## /m)[0]);
  eq([['"Queued, not sent yet:"', 'exits 0', 'Do not send it again by any means', 'When a newer message replaces it',
    '"This message replaces your earlier one, which the panel had not taken yet"', 'after 30 minutes, you get a notice']
    .filter((x) => !step7.includes(x)),
  ['the message you sent" and says the message "was not sent"', 'Send it again if it still applies',
    '"it is unclear whether the message you sent"', 'send the message again only if it is missing',
    '"has been stopped for <N> minutes"', 'once per stop', 'Do not change its plan, close its rows, or restart or close the conversation',
    '"finished a turn the user started by typing in it directly, not through you"',
    '"Its plan says:"', '"Its reply began:"', 'Do not pass on a question the user answered there',
    'Do not send the user\'s words to that conversation again'].filter((x) => !notices.includes(x)),
  ['"has been idle for <N> minutes', 'only to you as the conversation\'s lead', 'If the row waits for a person to act',
    'send nothing, do not tell the user and reply `[[quiet]]`', 'ask it to start one background command that exits when the event happens',
    'ask it to check once now', '"is still idle"', '"This is the last notice about this row."', 'do not set your own alarm or check on a schedule',
    '"Supervisor notice from OpenCode Agent Plus, not a message from the user"', '(opencode-plus:<session id>)', 'lists only background commands and subagents', 'it cannot see detached commands or `opencode run` there']
    .filter((x) => !notices.includes(x))],
  [[], [], []],
  'the supervisor skill covers a queued message and the notices about it, a conversation stopped with rows in progress, a turn '
    + 'the user typed into a conversation directly, and a conversation idle while a row waits on something nothing watches');
};
