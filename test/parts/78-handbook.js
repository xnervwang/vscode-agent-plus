// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The handbook in docs/: every setting and command of package.json has its row in docs/settings.md, and every relative
 * link in the README, CONTRIBUTING.md and docs/ reaches a file, and a heading of it when the link names one.
 */
const fs = require('fs');
const path = require('path');

/* A heading's anchor as GitHub makes it: lower case, punctuation dropped, spaces turned into hyphens. */
const slug = (heading) => heading.trim().toLowerCase().replace(/`/g, '').replace(/[^\p{L}\p{N}_\- ]/gu, '').replace(/ /g, '-');

module.exports = async ({ eq, root }) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const nls = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.json'), 'utf8'));
  const settingsDoc = fs.readFileSync(path.join(root, 'docs', 'settings.md'), 'utf8');

  const settings = Object.keys(pkg.contributes.configuration.properties);
  eq(settings.filter((k) => !settingsDoc.includes(`| \`${k}\` |`)), [], 'docs/settings.md has a row for every setting');
  const titles = pkg.contributes.commands.map((c) => (/^%(.+)%$/.test(c.title) ? nls[c.title.slice(1, -1)] : c.title));
  eq(titles.filter((t) => !settingsDoc.includes(`| **${t}** |`)), [], 'and for every command, by its title');

  const docs = fs.readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => path.join('docs', f));
  const files = ['README.md', 'CONTRIBUTING.md', ...docs];
  const anchors = new Map();
  const anchorsOf = (rel) => {
    if (!anchors.has(rel)) {
      const text = fs.readFileSync(path.join(root, rel), 'utf8').replace(/```[\s\S]*?```/g, '');
      anchors.set(rel, new Set([...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1]))));
    }
    return anchors.get(rel);
  };
  const broken = [];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const link = m[1];
      if (/^[a-z]+:/i.test(link)) continue;
      const [file, anchor] = link.split('#');
      const target = file ? path.normalize(path.join(path.dirname(rel), file)) : rel;
      if (!fs.existsSync(path.join(root, target))) { broken.push(`${rel}: ${link}`); continue; }
      if (anchor && target.endsWith('.md') && !anchorsOf(target).has(anchor)) broken.push(`${rel}: ${link}`);
    }
  }
  eq(broken, [], 'every relative link in the README, CONTRIBUTING.md and docs/ reaches its file and heading');
};
