// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * shared/host/text-width.js against plan_common.width in Python: the same count for a few titles, and, when a Python on
 * the table's Unicode version is here, the same count for every assigned code point.
 */
const cp = require('child_process');
const path = require('path');

module.exports = async ({ eq, note, root }) => {
  const { UNICODE, width } = require(path.join(root, 'shared', 'host', 'text-width.js'));
  eq(['Fix the build', '修好构建', 'ＡＢ', '😀', '\u{20000}', 'á', 'á', ''].map(width), [13, 8, 4, 2, 2, 1, 2, 0],
    'text-width counts a wide character as 2 and every other code point as 1');
  eq(width(42), 2, 'text-width counts a value that is not a string by its text');

  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: text-width was not compared with plan_common.width'); return; }
  const script = [
    'import sys, unicodedata',
    'sys.path.insert(0, sys.argv[1])',
    'import plan_common as C',
    'print(unicodedata.unidata_version)',
    "print(''.join(str(C.width(chr(c))) if unicodedata.category(chr(c)) != 'Cn' else '-'",
    '              for c in range(0x110000) if not 0xd800 <= c <= 0xdfff))',
  ].join('\n');
  const hooks = path.join(root, 'shared', 'plugin', 'hooks');
  const env = { ...process.env, PYTHONPATH: [hooks, path.join(root, 'shared', 'plugin', 'claude')].join(path.delimiter) };
  const run = cp.spawnSync(python, ['-B', '-c', script, hooks], { encoding: 'utf8', env, maxBuffer: 8 << 20 });
  if (run.status !== 0) { note(`plan_common did not load here (${(run.stderr || '').trim().split('\n').pop()})`); return; }
  const [version, counts] = run.stdout.split('\n');
  if (version !== UNICODE) {
    note(`this Python's Unicode is ${version}, the table's ${UNICODE}: the comparison over every code point was skipped`);
    return;
  }
  const differ = [];
  let i = 0;
  for (let c = 0; c < 0x110000; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    const py = counts[i++];
    if (py !== '-' && py !== String(width(String.fromCodePoint(c)))) differ.push(c.toString(16));
  }
  eq(differ.slice(0, 5), [], 'text-width and plan_common.width count every assigned code point the same');
};
