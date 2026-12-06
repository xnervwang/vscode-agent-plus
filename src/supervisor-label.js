// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who supervises a conversation, from the core's stewardsOf() (src/host.js): the `supervisors` of its plan summary,
 * which the plan bar draws as a label (shared/page/plan-bar.js), and a line in the hover of its row in the
 * session list.
 */

/* At most this many conversations in each of `leading` and `observing`. */
const MAX_MANAGED = 100;
const MAX_TITLE = 200;

/* `{ lead, observers, leading, observing, manages, self }` for the plan summary of conversation `self`, or null when
   all four lists are empty. `list` is a stewardsOf() answer; `managed` is `{ leads, observes }`, the conversations
   this one leads and observes as a supervisor, or null. */
function summaryPart(list, managed, self) {
  const all = Array.isArray(list) ? list : [];
  const pick = (s) => ({ sourceId: s.sourceId, sessionId: s.sessionId, title: s.title, open: s.open === true });
  const lead = all.find((s) => s && s.lead);
  const observers = all.filter((s) => s && !s.lead).map(pick);
  const m = managed && typeof managed === 'object' ? managed : {};
  const take = (v) => (Array.isArray(v) ? v.filter((s) => s && s.sessionId).slice(0, MAX_MANAGED).map(pick) : []);
  const leading = take(m.leads), observing = take(m.observes);
  if (!lead && !observers.length && !leading.length && !observing.length) return null;
  return { lead: lead ? pick(lead) : null, observers, leading, observing, manages: leading.length + observing.length,
    self: { sourceId: self.sourceId, sessionId: self.sessionId } };
}

/* For each supervisor named in the stewardsOf() answers of a list pass, the conversations it leads and observes, as
   key -> { leads, observes } of { sourceId, sessionId, title }. `pairs` are the pass's [sourceId, sessionId, title]. */
function managedFromPass(pairs, stewardsOf, keyOf) {
  const out = new Map();
  for (const [sourceId, sessionId, title] of pairs) {
    const c = { sourceId, sessionId, title: typeof title === 'string' ? title.trim().slice(0, MAX_TITLE) : '' };
    for (const s of stewardsOf(sourceId, sessionId) || []) {
      const k = keyOf(s.sourceId, s.sessionId);
      if (!out.has(k)) out.set(k, { leads: [], observes: [] });
      const into = s.lead ? out.get(k).leads : out.get(k).observes;
      if (into.length < MAX_MANAGED) into.push(c);
    }
  }
  return out;
}

const WORDS = {
  en: { head: 'Supervisors: ', lead: 'lead', noLead: 'no lead', watch: 'observing: ', notOpen: 'not open', and: ', ', then: '; ', comma: ', ', mark: (w) => ` (${w})` },
  'zh-cn': { head: '主管：', lead: '监督', noLead: '无人监督', watch: '旁观：', notOpen: '未打开', and: '、', then: '；', comma: '，', mark: (w) => `（${w}）` },
  'zh-tw': { head: '主管：', lead: '監督', noLead: '無人監督', watch: '旁觀：', notOpen: '未打開', and: '、', then: '；', comma: '，', mark: (w) => `（${w}）` },
};

/* The WORDS for VS Code's display language `editor`: Traditional Chinese for Taiwan, Hong Kong, Macau and zh-Hant,
   Simplified Chinese for any other Chinese, English otherwise; the plan bar's langOf() (shared/page/plan-bar.js) picks
   the same way. */
function languageOf(editor) {
  const s = String(editor || '');
  if (!/^(zh|chinese)/i.test(s)) return 'en';
  return /^zh[-_](tw|hk|mo|hant)\b/i.test(s) ? 'zh-tw' : 'zh-cn';
}

function hoverLine(list, lang) {
  const w = WORDS[languageOf(lang)];
  const all = Array.isArray(list) ? list.filter((s) => s && s.sessionId) : [];
  if (!all.length) return '';
  /* A title and its marks in one bracket, as in "Plus supervisor (lead, not open)". */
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

module.exports = { summaryPart, managedFromPass, hoverLine, languageOf, MAX_MANAGED };
