// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor skill's alarms: one every 15 to 30 minutes while a plan row waits on something that sends no notice,
 * deleted once none does; one every 5 minutes while the user is away, until the user says to stop; never two at once.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, root }) => {
  const skill = fs.readFileSync(path.join(root, 'shared', 'plugin', 'claude', 'steward-skill.md'), 'utf8');
  /* The section's words with each run of spaces and line breaks as one space, as the file wraps its lines. */
  const alarms = ((skill.split(/^## Alarms$/m)[1] || '').split(/^## /m)[0]).replace(/\s+/g, ' ');
  const want = ['Notices normally wake you', 'waiting on `build` or `other`', 'every 15 to 30 minutes', 'When the last one closes',
    '`CronDelete`', 'leaving or going to sleep', 'every 5 minutes', '`durable`', 'until the user tells you to stop',
    'create the 15-to-30-minute alarm again', 'Keep one alarm at a time', '`CronList`', '`CronCreate`', 'not a message from the user'];
  eq([!!alarms.trim(), want.filter((x) => !alarms.includes(x))], [true, []],
    'the supervisor skill has an Alarms section: an alarm every 15 to 30 minutes while a row waits on build or other, deleted when none does, '
      + 'one every 5 minutes while the user is away until told to stop, and one at a time, each saying it is not the user');
};
