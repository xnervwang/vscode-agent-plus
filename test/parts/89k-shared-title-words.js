// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What the skills say about titles: the supervisor skill's Renaming subsection, the retitle skill, and each agent's
 * part of the retitle skill.
 */
const fs = require('fs');
const path = require('path');
const { render } = require('../../shared/build/sync-shared');

module.exports = async ({ eq, root }) => {
  const plugin = path.join(root, 'shared', 'plugin');
  const flat = (s) => s.replace(/\s+/g, ' ');
  const steward = render(fs.readFileSync(path.join(plugin, 'skills', 'supervisor', 'SKILL.md'), 'utf8'),
    fs.readFileSync(path.join(plugin, 'claude', 'supervisor-skill.txt'), 'utf8'));
  const renaming = flat((steward.split(/^### Renaming$/m)[1] || '').split(/^## /m)[0]);
  const want = ['a notice about the conversation arrives', 'Do not look for titles to change', 'If you observe the conversation, do not rename it',
    'The title started out generic or as a placeholder', 'clearly turned to different work', 'sums up the conversation\'s work as a whole',
    'at most 32 wide', 'Leave a user-set title in place', '24 hours', 'within the past 30 minutes, ask the user in your reply before renaming',
    '--suggest-title <session id>', 'Suggest the title to the user once in your reply', '--said-at "<time>"', 'steward-peek.py --said <your own session id>',
    'only the width limit of 32 applies', 'OpenCode Agent Plus conversation'];
  eq([!!renaming.trim(), want.filter((x) => !renaming.includes(x)), /at most 200 characters/.test(steward), /It refuses `--rename`/.test(steward)], [true, [], false, false],
    'the supervisor skill\'s Renaming subsection says when to consider a rename and for what reasons, to ask the user within 30 minutes '
      + 'of the last one, to suggest rather than rename the user\'s title, and how to use --said-at');

  const template = fs.readFileSync(path.join(plugin, 'skills', 'retitle', 'SKILL.md'), 'utf8');
  const body = flat(template);
  const shared = ['the supervisor looks after its title', 'still generic or a placeholder',
    'clearly turned to different work', 'record it as a suggestion first', 'at most once in 24 hours', 'Sum up the work as a whole',
    'width at or below 32', 'refuses a wider title without cutting it', 'progress counts such as (3/5)', 'no more than 30 minutes',
    'is kept as a suggestion", suggest the title', 'Any other "Not renamed" answer gives the reason'];
  eq([shared.filter((x) => !body.includes(x)), /80 characters|Fewer than 40|It may be shorter/.test(body), template.split(/^\{\{how\}\}$/m).length - 1],
    [[], false, 1], 'the retitle skill gives the width limit of 32 and says a wider title is refused without being cut, and covers suggestions and the 30 minutes for a rename the user asked for');
  const parts = { claude: ['hooks/retitle.py', '--asked', '--suggest', 'the reason on the following lines'], codex: ['`set_title`', '`asked`', '`suggest`', 'Do not set `asked` and `suggest` together'],
    opencode: ['`set_title`', '`asked`', 'no more than 30 minutes', '`suggest`', 'Do not set `asked` and `suggest` together'] };
  const missing = {};
  for (const [agent, words] of Object.entries(parts)) {
    let made = '';
    try { made = flat(render(template, fs.readFileSync(path.join(plugin, agent, 'retitle-skill.txt'), 'utf8'))); } catch (e) { made = String(e.message); }
    const gone = words.filter((x) => !made.includes(x)).concat(made.includes('{{how}}') ? ['{{how}} left in'] : []);
    if (gone.length) missing[agent] = gone;
  }
  eq(missing, {}, 'each agent\'s part of the retitle skill says how to mark a rename the user asked for and how to record a suggestion');
};
