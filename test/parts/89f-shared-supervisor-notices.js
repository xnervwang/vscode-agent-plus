// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor skill on what Claude Code Plus reports: a message queued because its panel did not answer, and the
 * notices for a queued message given up or of unclear fate, a conversation that has stopped with rows in progress,
 * a turn the user started by typing in a conversation directly, and a conversation idle while a row waits on something
 * outside it that nothing watches.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, root }) => {
  const skill = fs.readFileSync(path.join(root, 'shared', 'plugin', 'claude', 'steward-skill.md'), 'utf8');
  /* Words with each run of spaces and line breaks as one space, as the file wraps its lines. */
  const flat = (s) => s.replace(/\s+/g, ' ');
  const step6 = flat((/^6\. Tell the user in one line what you sent[\s\S]*?(?=^7\. )/m.exec(skill) || [''])[0]);
  const notices = flat((skill.split(/^## Notices$/m)[1] || '').split(/^## /m)[0]);
  eq([['"Queued, not sent yet:"', 'exits 0', 'Do not send it again by any means', 'A newer message replaces the queued one',
    '"Your earlier message to it, kept unsent until its panel answered, is dropped"', 'after 30 minutes, you get a notice']
    .filter((x) => !step6.includes(x)),
  ['the message you sent" and says the message "was not sent"', 'Send it again if it still applies',
    '"it is unclear whether the message you sent"', 'Send the message again only if it is missing',
    '"has been stopped for <N> minutes"', 'once per stop', 'Do not change its plan or close its rows',
    'Do not restart or close the conversation', '"finished a turn the user started by typing in it directly, not through you"',
    '"Its plan says:"', '"Its reply began:"', 'A question the user answered there is no longer waiting for the user',
    'Do not pass the user\'s words on to that conversation again'].filter((x) => !notices.includes(x)),
  ['"has been idle for <N> minutes', 'only to you as the conversation\'s lead', 'If the row waits for a person to act',
    'send nothing, do not tell the user and reply `[[quiet]]`', 'ask it to start one background command that exits when the event happens',
    'ask it to check once now', '"is still idle"', '"This is the last notice about this row."', 'do not set your own alarm or check on a schedule',
    '"Supervisor notice from OpenCode Agent Plus, not a message from the user"', '(opencode-plus:<session id>)', 'it cannot see detached commands there']
    .filter((x) => !notices.includes(x))],
  [[], [], []],
  'the supervisor skill says what to do with a queued message, and with the notices for a queued message given up or of unclear '
    + 'fate, a conversation stopped with rows in progress, a turn the user started by typing in a conversation directly, and a '
    + 'conversation idle while a row waits on something outside it with nothing watching');
};
