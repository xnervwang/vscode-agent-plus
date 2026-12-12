// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The shared part of skill search. shared/vendor/skillfind/ holds skillfind as released, each file matching the sha256
 * that shared/vendor/skillfind.json records, and sync-shared.js copies vendored files byte for byte. The skill list and
 * the other files kept beside a plan have suffixes of their own, and the plugin reads skillSearch from config.json. The
 * search command, shared/plugin/hooks/skill-search.py, is run on a few made-up skills with each agent's plan_agent.py.
 */
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const AGENTS = ['claude', 'codex', 'opencode'];
const SIDS = { claude: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', codex: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  opencode: 'ses_df3c28ab2ffe0TYFbXAnoBpqy6' };
const VENDORED = ['LICENSE', 'skillfind/__init__.py', 'skillfind/__main__.py', 'skillfind/cli.py', 'skillfind/core.py',
  'skillfind/frontmatter.py', 'skillfind/reader.py', 'skillfind/store.py'];
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

module.exports = async ({ eq, note, tmp, root }) => {
  const vendor = path.join(root, 'shared', 'vendor');
  const sync = require(path.join(root, 'shared', 'build', 'sync-shared.js'));

  /* ── skillfind as released ── */
  {
    const record = JSON.parse(fs.readFileSync(path.join(vendor, 'skillfind.json'), 'utf8'));
    eq([record.repo, record.tag, /^[0-9a-f]{40}$/.test(record.commit || '')], ['https://github.com/xnervwang/skillfind', 'v0.1.0', true],
      'shared/vendor/skillfind.json names the repository, the release tag and its commit');
    const found = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(d, e.name)); else found.push(path.relative(path.join(vendor, 'skillfind'), path.join(d, e.name)).split(path.sep).join('/')); } };
    walk(path.join(vendor, 'skillfind'));
    eq([found.sort(), Object.keys(record.files || {}).sort()], [VENDORED.slice().sort(), VENDORED.slice().sort()],
      'shared/vendor/skillfind/ holds the license and the seven files of the skillfind package, and the record lists exactly those');
    eq(VENDORED.filter((f) => !fs.existsSync(path.join(vendor, 'skillfind', f)) || sha(path.join(vendor, 'skillfind', f)) !== record.files[f]), [],
      'and each is the file the record gives the sha256 of');
    eq(fs.readdirSync(vendor).sort(), ['skillfind', 'skillfind.json'], 'shared/vendor/ holds nothing else');
  }

  /* ── Vendored entries in sync-shared.js ── */
  {
    const core = tmp('vendor-core');
    const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(core, rel)), { recursive: true }); fs.writeFileSync(path.join(core, rel), data); };
    put('shared/vendor/tool/tool/run.py', 'print("hi")\n');
    put('shared/vendor/tool/LICENSE', 'MIT\n');
    put('shared/vendor/tool.json', JSON.stringify({ files: { 'tool/run.py': crypto.createHash('sha256').update('print("hi")\n').digest('hex'),
      LICENSE: crypto.createHash('sha256').update('MIT\n').digest('hex') } }));
    put('shared/plain.py', '# Source: vscode-agent-plus shared/plain.py; sync-shared.js copies it, so edit it there.\n');
    const ext = tmp('vendor-ext');
    const manifest = (files) => fs.writeFileSync(path.join(ext, 'shared.json'), JSON.stringify({ core: '', files }));
    const entries = [
      { path: 'plugin/vendor/tool/tool/run.py', from: 'shared/vendor/tool/tool/run.py', vendor: 'shared/vendor/tool.json' },
      { path: 'plugin/vendor/tool/LICENSE.txt', from: 'shared/vendor/tool/LICENSE', vendor: 'shared/vendor/tool.json' },
      { path: 'plugin/plain.py', from: 'shared/plain.py' },
    ];
    manifest(entries);
    let err = '';
    try { sync.sync(ext, core); } catch (e) { err = e.message; }
    eq([err, fs.readFileSync(path.join(ext, 'plugin/vendor/tool/tool/run.py'), 'utf8'), fs.readFileSync(path.join(ext, 'plugin/vendor/tool/LICENSE.txt'), 'utf8'),
      sync.checkCopies(ext), sync.checkCore(ext, core)], ['', 'print("hi")\n', 'MIT\n', [], []],
    'a vendored file is copied as it is, with no line naming its source, under the name the entry gives it, and checked like any other copy');
    const harness = { got: [], ok() {}, bad(m) { harness.got.push(m); }, note() {}, eq(g, w, m) { if (JSON.stringify(g) !== JSON.stringify(w)) harness.got.push(m); } };
    await require(path.join(root, 'shared', 'test', 'shared-copies.js'))(harness, ext, core);
    eq(harness.got.filter((m) => !/committed Agent Plus state/.test(m)), [], 'and the shared check of the copies does not ask a vendored file to name its source');
    put('shared/vendor/tool/tool/run.py', 'print("changed")\n');
    try { err = ''; sync.sync(ext, core); } catch (e) { err = e.message; }
    eq([/shared\/vendor\/tool\/tool\/run\.py is not the file shared\/vendor\/tool\.json records/.test(err),
      fs.readFileSync(path.join(ext, 'plugin/vendor/tool/tool/run.py'), 'utf8')], [true, 'print("hi")\n'],
    'a vendored file that is not the one its record pins stops the sync before anything is copied over it');
    put('shared/vendor/tool/tool/run.py', 'print("hi")\n');
    manifest([{ path: 'plugin/x.py', from: 'shared/vendor/tool/tool/run.py' }]);
    try { err = ''; sync.sync(ext, core); } catch (e) { err = e.message; }
    eq(/does not carry the line naming its source/.test(err), true, 'the same file listed without `vendor` still has to name its source');
    manifest([{ path: 'plugin/x.py', from: 'shared/vendor/tool/tool/run.py', vendor: 'shared/vendor/tool.json', fill: 'shared/plain.py' }]);
    try { err = ''; sync.sync(ext, core); } catch (e) { err = e.message; }
    eq(/is vendored, so it is copied as it is and takes no fill/.test(err), true, 'and a vendored entry takes no fill');
    manifest([{ path: 'plugin/x.py', from: 'shared/vendor/tool/tool/run.py', vendor: 'shared/vendor/gone.json' }]);
    try { err = ''; sync.sync(ext, core); } catch (e) { err = e.message; }
    eq(/shared\/vendor\/gone\.json is not in/.test(err), true, 'and a vendored entry whose record is missing stops the sync');
  }

  const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!python) { note('no Python 3.7 or later here: skill-search.py was not run'); return; }
  const run = (args, input, env) => cp.spawnSync(python, ['-B', ...args], { input, encoding: 'utf8', env: { ...process.env, ...env } });

  /* ── The files beside a plan ── */
  {
    const hooks = path.join(tmp('skill-suffixes'), 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const f of fs.readdirSync(path.join(root, 'shared', 'plugin', 'hooks'))) fs.copyFileSync(path.join(root, 'shared', 'plugin', 'hooks', f), path.join(hooks, f));
    fs.copyFileSync(path.join(root, 'shared', 'plugin', 'claude', 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
    const r = run(['-c', `
import json, os, sys
sys.path.insert(0, sys.argv[1])
import plan_common as C
plan = os.path.join("/d", "${SIDS.claude}.json")
names = [os.path.basename(C.side_file(plan, s)) for s in (C.SKILLS_SUFFIX, C.SKILLS_SEEN_SUFFIX, C.SKILL_SEARCH_TOLD_SUFFIX)]
suffixes = [v for k, v in vars(C).items() if k.endswith("_SUFFIX")]
print(json.dumps([names, [bool(C.PLAN_NAME.match(n)) for n in names], len(suffixes) == len(set(suffixes))]))`, hooks]);
    let got = null;
    try { got = JSON.parse(r.stdout); } catch (_) { got = r.stderr || r.stdout; }
    eq(got, [[`${SIDS.claude}.skills`, `${SIDS.claude}.skills-seen`, `${SIDS.claude}.skill-search-told`], [false, false, false], true],
      'the skill list, how far the extension has read to write it, and whether the model was told about skill search each sit beside the plan under a suffix of its own, none taken for a plan');
    const settingsOf = (config) => {
      const d = tmp('skill-settings');
      if (config) fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify(config));
      const s = run(['-c', 'import json, sys; sys.path.insert(0, sys.argv[1]); import plan_common as C; print(json.dumps(C.settings(sys.argv[2])["skillSearch"]))', hooks, d]);
      try { return JSON.parse(s.stdout); } catch (_) { return s.stderr; }
    };
    eq([settingsOf(null), settingsOf({ skillSearch: 'on' }), settingsOf({ skillSearch: 'off' }), settingsOf({ skillSearch: 'always' }),
      settingsOf({ skillSearch: true }), settingsOf({ skillSearch: 'on', extensionMarkers: [path.join(tmp('gone'), 'x')] })],
    ['auto', 'on', 'off', 'auto', 'auto', 'off'],
    'skillSearch is auto without config.json, takes on and off, ignores anything else, and is off once the extension is uninstalled everywhere');
  }

  /* ── The search command ── */
  const skills = tmp('skills');
  const skill = (name, description, body = '') => {
    fs.mkdirSync(path.join(skills, name), { recursive: true });
    fs.writeFileSync(path.join(skills, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n\n${body}\n`);
    return path.join(skills, name, 'SKILL.md');
  };
  const pdf = skill('pdf-tools', 'Extract text and tables from PDF files.', 'Run pdftotext on the file.');
  const logs = skill('log-rotate', 'Rotate log files and compress the old ones (回收旧日志).');
  const own = skill('skill-search', 'Search the skills for one that fits the task.');
  for (const agent of AGENTS) {
    const base = tmp(`skill-search-${agent}`);
    const hooks = path.join(base, 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const f of fs.readdirSync(path.join(root, 'shared', 'plugin', 'hooks'))) fs.copyFileSync(path.join(root, 'shared', 'plugin', 'hooks', f), path.join(hooks, f));
    fs.copyFileSync(path.join(root, 'shared', 'plugin', agent, 'plan_agent.py'), path.join(hooks, 'plan_agent.py'));
    for (const f of VENDORED) {
      const to = path.join(base, 'vendor', 'skillfind', f);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(vendor, 'skillfind', f), to);
    }
    /* The command takes no data directory: each agent's plan_common derives it from these variables, giving `data`. */
    const home = tmp(`skill-search-home-${agent}`);
    const env = { claude: { CLAUDE_CONFIG_DIR: home, CLAUDE_PLUGIN_DATA: '' }, codex: { CODEX_HOME: home, PLUGIN_DATA: '', CLAUDE_PLUGIN_DATA: '' },
      opencode: { OPENCODE_AGENT_PLUS_HOME: home } }[agent];
    const data = { claude: path.join(home, 'plugins', 'data', 'agent-work-plan-claude-code-extras'),
      codex: path.join(home, 'plugins', 'data', 'agent-work-plan-codex-extras'), opencode: path.join(home, 'plans') }[agent];
    fs.mkdirSync(data, { recursive: true });
    const cache = tmp(`skill-search-cache-${agent}`);
    const SID = SIDS[agent];
    /* Python writes \r\n for each line on Windows. */
    const search = (words, more = {}) => {
      const r = run([path.join(hooks, 'skill-search.py'), ...words], '', { ...env, SKILLFIND_CACHE_DIR: cache, SKILLFIND_NO_LOG: '', SKILLFIND_CONFIG: path.join(cache, 'none.json'), ...more });
      return { status: r.status, out: String(r.stdout).replace(/\r\n/g, '\n'), err: r.stderr };
    };
    const none = search([SID, 'pdf']);
    eq([none.status, /has no skill list yet/.test(none.out), none.out.includes(path.join(data, `${SID}.skills`))], [0, true, true],
      `${agent}: with no skill list, the command says there is nothing to search and where the list would be`);
    fs.writeFileSync(path.join(data, `${SID}.skills`), JSON.stringify({ format: 1, agent: agent === 'claude' ? 'claude-code' : agent, writtenAt: '2026-01-01T00:00:00Z',
      fits: false, why: 'made up', skills: [{ name: 'pdf-tools', path: pdf, invoke: 'docs:pdf-tools' }, { name: 'log-rotate', path: logs },
        { name: 'skill-search', path: own, invoke: 'agent-work-plan:skill-search' }, { name: 'gone', path: path.join(skills, 'gone', 'SKILL.md') }] }));
    const found = search([SID, 'pdf tables']);
    const lines = found.out.split('\n');
    eq([found.status, lines[0], lines[1], lines[2], lines[3], /gone.*not found/.test(found.err)],
      [0, 'Best matches for pdf tables among the 2 skills this conversation can use:', '1. docs:pdf-tools (named pdf-tools)',
        '   Extract text and tables from PDF files.', `   ${pdf}`, true],
      `${agent}: a search lists the best match first: the name to load it by and its own name, its description and its SKILL.md; a listed file that is gone is reported on standard error`);
    const chinese = search([SID, '日志'], { PYTHONIOENCODING: 'ascii' });
    eq([chinese.status, chinese.out.split('\n')[1], chinese.out.split('\n')[2]], [0, '1. log-rotate', '   Rotate log files and compress the old ones (回收旧日志).'],
      `${agent}: a Chinese keyword matches as a substring, a skill whose name is the one to load it by is named once, and its description comes out in UTF-8 whatever the pipe's encoding`);
    const self = search([SID, 'search', 'skills']);
    eq([self.status, /^No skill matched search skills among the 2 skills/.test(self.out)], [0, true], `${agent}: the skill-search skill itself is never a result`);
    const logged = fs.readFileSync(path.join(cache, 'searches.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    eq(logged.map((l) => [l.keywords, l.results.map((x) => x[0])]), [[['pdf', 'tables'], ['docs:pdf-tools']], [['日志'], ['log-rotate']], [['search', 'skills'], []]],
      `${agent}: each search goes into skillfind's search log`);
    search([SID, 'pdf'], { SKILLFIND_NO_LOG: '1' });
    eq(fs.readFileSync(path.join(cache, 'searches.jsonl'), 'utf8').trim().split('\n').length, 3, `${agent}: and none does while SKILLFIND_NO_LOG is set`);
    eq([search([SID]).status, search([]).status, search(['../x', 'pdf']).status], [2, 2, 2], `${agent}: without keywords or a valid session id the command stops and says how to run it`);
    const cached = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === '__pycache__') cached.push(path.join(d, e.name)); else if (e.isDirectory()) walk(path.join(d, e.name)); } };
    walk(base);
    eq(cached, [], `${agent}: and no bytecode is written beside the plugin's files`);
  }
};
