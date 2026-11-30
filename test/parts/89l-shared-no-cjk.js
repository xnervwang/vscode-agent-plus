// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The files under shared/ that the extensions copy and ship carry no CJK characters: Claude Code Plus refuses to ship a
 * text file with one, so that no Chinese, Japanese or Korean reaches its interface. Code spells such a character as a
 * \u escape and a comment describes it in English. shared/test is left out, since its files are not shipped.
 */
const fs = require('fs');
const path = require('path');

const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯！-｠]/;

module.exports = async ({ eq, root }) => {
  const base = path.join(root, 'shared');
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(base, p).split(path.sep).join('/');
      if (e.isDirectory()) { if (rel !== 'test' && e.name !== '__pycache__' && e.name !== 'node_modules') walk(p); continue; }
      let text;
      try { text = fs.readFileSync(p, 'utf8'); } catch (_) { continue; }
      if (text.includes('\u0000')) continue;
      text.split('\n').forEach((l, i) => { if (CJK.test(l)) hits.push(`${rel}:${i + 1}`); });
    }
  };
  walk(base);
  eq(hits.slice(0, 8), [], 'no file the extensions copy from shared/ has a CJK character in it');
};
