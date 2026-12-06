// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who supervises a conversation, from the core's stewardsOf() (src/host.js): the `supervisors` of its plan summary,
 * which the plan bar draws as a label (shared/page/plan-bar.js), and the line in its session list row's hover.
 */

/* `{ lead, observers, manages }`, or null when the conversation has no supervisor and manages none. `list` is a
   stewardsOf() answer, `manages` how many conversations name this one. */
function summaryPart(list, manages) {
  const all = Array.isArray(list) ? list : [];
  const pick = (s) => ({ sourceId: s.sourceId, sessionId: s.sessionId, title: s.title, open: s.open === true });
  const lead = all.find((s) => s && s.lead);
  const observers = all.filter((s) => s && !s.lead).map(pick);
  const n = Math.max(0, Math.floor(Number(manages) || 0));
  if (!lead && !observers.length && !n) return null;
  return { lead: lead ? pick(lead) : null, observers, manages: n };
}

/* How many conversations each supervisor looks after: `pairs` are [sourceId, sessionId] of the conversations, and
   the map's keys are keyOf(sourceId, sessionId) of the supervisors. */
function countManaged(pairs, stewardsOf, keyOf) {
  const out = new Map();
  for (const [sourceId, sessionId] of pairs) {
    for (const s of stewardsOf(sourceId, sessionId) || []) {
      const k = keyOf(s.sourceId, s.sessionId);
      out.set(k, (out.get(k) || 0) + 1);
    }
  }
  return out;
}

const WORDS = {
  en: { head: 'Supervisors: ', lead: 'lead', noLead: 'no lead', watch: 'observing: ', notOpen: 'not open', and: ', ', then: '; ', comma: ', ', mark: (w) => ` (${w})` },
  'zh-cn': { head: '主管：', lead: '领头', noLead: '无领头', watch: '观察：', notOpen: '未打开', and: '、', then: '；', comma: '，', mark: (w) => `（${w}）` },
};

/* The hover line naming a conversation's supervisors in `lang` ('zh-cn' or 'en'), or '' when it has none. */
function hoverLine(list, lang) {
  const w = WORDS[lang] || WORDS.en;
  const all = Array.isArray(list) ? list.filter((s) => s && s.sessionId) : [];
  if (!all.length) return '';
  /* A title, with its marks in one bracket: lead, and not open when no window shows it. */
  const name = (s, ...marks) => {
    const all = marks.concat(s.open === false ? [w.notOpen] : []);
    return (String(s.title || '').trim() || String(s.sessionId)) + (all.length ? w.mark(all.join(w.comma)) : '');
  };
  const lead = all.find((s) => s.lead);
  const others = all.filter((s) => s !== lead).map((s) => name(s));
  const parts = [lead ? name(lead, w.lead) : w.noLead];
  if (others.length) parts.push(w.watch + others.join(w.and));
  return w.head + parts.join(w.then);
}

module.exports = { summaryPart, countManaged, hoverLine };
