// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus shared/host/edits.js; sync-shared.js copies it, so edit it there.

'use strict';
/*
 * Choosing which shape of an edit fits the build in front of us.
 *
 * An edit anchors on a shape rather than on a name, because the bundle is minified and every name in it changes from
 * one build to the next. The agent also reshapes the code an edit anchors on, without notice and often.
 *
 * Where the old and the new shape share a stable substring, widening the single pattern covers both, and that is the
 * cheaper answer. Where they do not, the alternative belongs here as a second shape, because the remaining options are
 * both bad: a pattern loose enough to match both usually matches a third place as well, which fails the
 * matches-exactly-once rule and refuses the build outright; and picking one shape abandons every build that still
 * carries the other.
 *
 * Shapes are listed most current first and tried in order. Exactly one of them must match exactly once. Nothing is
 * written unless every edit found its shape - a half-patched bundle is worse than an unpatched one, since the panel
 * would then be neither what the agent shipped nor what this extension expects.
 *
 * Every patch target shares this file, so that rule is stated once rather than copied. `agent` is the name the error
 * gives the program whose build did not fit ("Codex", "Claude Code").
 */

/* How the error of an edit that fits no shape ends: the agent is a build this extension does not know yet. */
const NOT_SUPPORTED = 'build is not supported yet';

/** Whether a patch's failure message is that error. */
const notSupported = (message) => typeof message === 'string' && message.endsWith(` ${NOT_SUPPORTED}`);

/** An edit's alternative shapes. A single-shape edit is written inline without the wrapper, and is the common case. */
function shapesOf(edit) {
  return edit.shapes || [{ re: edit.re, to: edit.to, note: edit.note }];
}

/*
 * Find the one shape that matches `src` exactly once.
 *
 * Patterns must have the g flag: without it a match returns only the first match and its groups, so the count would be
 * the number of groups, not of matching places.
 */
function pickShape(src, edit, agent = 'agent') {
  const shapes = shapesOf(edit);
  const counts = [];
  for (let i = 0; i < shapes.length; i++) {
    const re = shapes[i].re;
    if (!(re instanceof RegExp) || !re.global) return { error: `"${edit.name}" has a pattern without the g flag, so its matches cannot be counted` };
    let at = null, n = 0;
    for (const m of src.matchAll(re)) { if (!n) at = m; n++; }
    if (n === 1) return { shape: shapes[i], index: i, note: shapes[i].note, total: shapes.length, at: at.index };
    counts.push(n);
  }
  const detail = counts.length === 1
    ? `matched ${counts[0]} times (expected 1)`
    : `matched ${counts.join(' / ')} times across its ${counts.length} known shapes (expected one of them to match once)`;
  return { error: `"${edit.name}" ${detail} - this ${agent} ${NOT_SUPPORTED}` };
}

/*
 * All edits or none; `chosen` says which shape each edit used.
 *
 * The replacement uses a sticky copy of the pattern at the offset the counting scan found, so the bundle (several
 * megabytes, on the editor's extension host) is not scanned a second time.
 */
function applyEdits(src, edits, agent = 'agent') {
  let out = src;
  const chosen = [];
  for (const e of edits) {
    const picked = pickShape(out, e, agent);
    if (picked.error) return { error: picked.error };
    const here = new RegExp(picked.shape.re.source, picked.shape.re.flags.replace(/[gy]/g, '') + 'y');
    here.lastIndex = picked.at;
    out = out.replace(here, picked.shape.to);
    chosen.push({ name: e.name, index: picked.index, note: picked.note, total: picked.total });
  }
  return { out, chosen };
}

/*
 * Applies edits by group. A group with an edit that fits no shape is skipped, and so is every group that needs it; the
 * other groups are applied.
 *
 *   applyGroups(src, edits, groups, agent)
 *     edits    each names its group in `group`; they are applied in this order, as in applyEdits
 *     groups   [{ name, needs, required }]: `needs` lists the groups this one cannot work without; if a `required`
 *              group is skipped, nothing is written
 *   returns { out, chosen, applied, stopped } or { error }
 *     applied  names of the groups applied
 *     stopped  the groups skipped: { name, edit, error } when one of its edits did not fit, { name, needs } when a group
 *              it needs was skipped; both lists follow the order of `groups`
 *     error    the error of the edit that stopped a required group (notSupported recognises it), or what is wrong with
 *              `groups`
 *
 * A group is all or nothing, for the reason applyEdits gives about a whole file. After a group is skipped, the
 * remaining groups are applied again from the original source, since an edit can match text another group's edit wrote.
 */
function applyGroups(src, edits, groups, agent = 'agent') {
  const byName = new Map();
  for (const g of groups || []) {
    if (!g || typeof g.name !== 'string' || !g.name || byName.has(g.name)) return { error: `group ${JSON.stringify(g && g.name)} has no name or the name of another group` };
    byName.set(g.name, g);
  }
  for (const g of byName.values()) {
    for (const n of g.needs || []) if (!byName.has(n)) return { error: `group "${g.name}" needs "${n}", which is not a group` };
  }
  for (const e of edits) if (!byName.has(e.group)) return { error: `"${e.name}" is in no group` };
  const state = new Map(), cycle = [];
  const visit = (name, path) => {
    if (state.get(name) === 'done') return;
    if (state.get(name) === 'open') { cycle.push(...path, name); return; }
    state.set(name, 'open');
    for (const n of byName.get(name).needs || []) if (!cycle.length) visit(n, [...path, name]);
    state.set(name, 'done');
  };
  for (const name of byName.keys()) if (!cycle.length) visit(name, []);
  if (cycle.length) return { error: `the groups need each other in a circle: ${cycle.join(' -> ')}` };

  const left = new Map();
  const leaveOut = () => {
    for (let changed = true; changed;) {
      changed = false;
      for (const g of byName.values()) {
        if (left.has(g.name)) continue;
        const gone = (g.needs || []).filter((n) => left.has(n));
        if (gone.length) { left.set(g.name, { name: g.name, needs: gone }); changed = true; }
      }
    }
  };
  for (;;) {
    leaveOut();
    const required = [...left.values()].find((s) => byName.get(s.name).required);
    if (required) {
      const first = [...left.values()].find((s) => s.error) || {};
      return { error: required.error || first.error || `required group "${required.name}" needs ${required.needs.map((n) => `"${n}"`).join(', ')}` };
    }
    let out = src, failed = null;
    const chosen = [];
    for (const e of edits) {
      if (left.has(e.group)) continue;
      const picked = pickShape(out, e, agent);
      if (picked.error) { failed = { name: e.group, edit: e.name, error: picked.error }; break; }
      const here = new RegExp(picked.shape.re.source, picked.shape.re.flags.replace(/[gy]/g, '') + 'y');
      here.lastIndex = picked.at;
      out = out.replace(here, picked.shape.to);
      chosen.push({ name: e.name, group: e.group, index: picked.index, note: picked.note, total: picked.total });
    }
    if (failed) { left.set(failed.name, failed); continue; }
    const names = [...byName.keys()];
    return { out, chosen, applied: names.filter((n) => !left.has(n)), stopped: names.filter((n) => left.has(n)).map((n) => left.get(n)) };
  }
}

module.exports = { shapesOf, pickShape, applyEdits, applyGroups, notSupported };
