// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * plan_common.Tail.bytes_after: the bytes of a transcript after an offset, up to where the file ended when the tail was
 * opened, read through the same cached windows that lines() uses.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, note, tmp, root }) => {
  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: Tail.bytes_after was not checked'); return; }
  /* plan_common imports the agent's plan_agent, which each extension puts beside it. */
  const shared = path.join(root, 'shared', 'plugin');
  const hooks = path.join(tmp('tail-plugin'), 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const f of fs.readdirSync(path.join(shared, 'hooks')).filter((n) => n.endsWith('.py'))) fs.copyFileSync(path.join(shared, 'hooks', f), path.join(hooks, f));
  fs.copyFileSync(path.join(shared, 'claude', 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
  const file = path.join(tmp('tail-bytes'), 'transcript.jsonl');
  const script = `
import json, sys
sys.dont_write_bytecode = True
sys.path.insert(0, ${JSON.stringify(hooks)})
import plan_common
path = ${JSON.stringify(file)}
data = b"".join(b'{"n": %d}\\n' % i for i in range(40000))
with open(path, "wb") as fh:
    fh.write(data)
size = len(data)
out = {}
t = plan_common.Tail(path)
out["end"] = t.bytes_after(size) == b"" and t.bytes_after(size + 10) == b""
out["near"] = t.bytes_after(size - 7) == data[-7:]
out["held"] = t.size - t.start
out["far"] = t.bytes_after(1000) == data[1000:]
out["whole"] = t.bytes_after(0) == data and t.bytes_after(-5) == data
t2 = plan_common.Tail(path)
first = next(l for l in t2.lines() if l)
out["after_lines"] = t2.bytes_after(size - 100) == data[-100:] and first == '{"n": 39999}'
with open(path, "ab") as fh:
    fh.write(b'{"n": "later"}\\n')
out["opened_end"] = t2.bytes_after(size - 3) == data[-3:]
print(json.dumps(out))
`;
  const r = cp.spawnSync(python, ['-c', script], { encoding: 'utf8' });
  let got = {};
  try { got = JSON.parse(r.stdout); } catch (_) { got = { error: r.stderr || r.stdout }; }
  eq(got.end, true, 'Tail.bytes_after gives nothing at or past the end the file had when the tail was opened');
  eq(got.near && got.held > 0 && got.held < 400000, true, 'and the bytes after an offset near the end come from the first window it reads, not the whole file', got);
  eq(got.far, true, 'an offset far back is reached by growing the cached tail', got);
  eq(got.whole, true, 'offset 0, or below it, gives the whole file', got);
  eq(got.after_lines, true, 'it reuses the bytes lines() already read', got);
  eq(got.opened_end, true, 'bytes written after the tail was opened are not part of it', got);
};
