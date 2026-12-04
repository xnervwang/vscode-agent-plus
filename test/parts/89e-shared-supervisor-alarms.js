// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor skill's alarms: for one result a command can check, a background command that exits when it is in
 * instead of an alarm; one every 15 to 30 minutes while a plan row waits on something no command checks, deleted once
 * none does; one every 5 minutes while the user is away, until the user says to stop and made again when it expires
 * before then; never two at once. Codex's fill says the same of its wake-up.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, root }) => {
  /* An agent's supervisor skill, rendered by sync-shared.js from the template and that agent's fill. */
  const plugin = path.join(root, 'shared', 'plugin');
  const rendered = (agent) => require(path.join(root, 'shared', 'build', 'sync-shared.js')).render(
    fs.readFileSync(path.join(plugin, 'skills', 'supervisor', 'SKILL.md'), 'utf8'), fs.readFileSync(path.join(plugin, agent, 'supervisor-skill.txt'), 'utf8'));
  /* The section's words with each run of spaces and line breaks as one space, as the file wraps its lines. */
  const section = (skill) => ((skill.split(/^## Alarms$/m)[1] || '').split(/^## /m)[0]).replace(/\s+/g, ' ');
  const alarms = section(rendered('claude'));
  const want = ['Notices normally wake you', 'waiting on `build` or `other`', 'one definite result that a command can check',
    'do not use an alarm', '`run_in_background`', 'exits as soon as the result is in', 'Claude Code wakes you', 'time limit',
    'only when you cannot write a command', 'empty tool calls', 'every 15 to 30 minutes', 'When the last one closes',
    '`CronDelete`', 'leaving or going to sleep', 'every 5 minutes', '`durable`', 'when the user tells you to stop',
    'create the 15-to-30-minute alarm again', 'its last run', 'a new 5-minute alarm', 'Keep one alarm at a time',
    '`CronList`', '`CronCreate`', 'not a message from the user'];
  eq([!!alarms.trim(), want.filter((x) => !alarms.includes(x))], [true, []],
    'the supervisor skill has an Alarms section: a background command for one awaited result, an alarm every 15 to 30 minutes '
      + 'for rows on build or other that no command checks, one every 5 minutes while the user is away, made again when Claude Code '
      + 'deletes it, when to delete each, one alarm at a time, and a prompt that says it is not the user');

  /* Codex Plus deletes a wake-up seven days after it is set and says nothing, so the fill says to set it again in time. */
  const wakeups = section(rendered('codex'));
  const codex = ['`set_wakeup`', '`clear_wakeup`', 'expires seven days after it was set', 'leaving or going to sleep',
    'every 5 minutes', 'when the user tells you to stop', 'set the 15-to-30-minute wake-up again', 'set it again before then'];
  eq([!!wakeups.trim(), codex.filter((x) => !wakeups.includes(x))], [true, []],
    "Codex's supervisor skill has an Alarms section with its wake-up: every 5 minutes while the user is away, until they say "
      + 'to stop, and set again before its seven days are up');
};
