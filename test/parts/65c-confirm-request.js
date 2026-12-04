// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * confirmRequest(sourceId, sessionId, kind, text, details) (src/confirm-request.js, src/host.js): true only when the
 * conversation's source lists 'supervise' and its madeRequest answers true within 10 seconds for one of the four kinds,
 * with usable ids, a text of at most 20000 characters and a plain object of details, of which the source is handed a
 * frozen copy with only the scalar fields. Every other case, Restricted Mode and a closing window included, is false,
 * and the promise never rejects. The 10 seconds run on a stand-in clock.
 */
const path = require('path');
const { boot } = require('../boot');

module.exports = async ({ eq, tmp, root, wait }) => {
  const confirm = require(path.join(root, 'src', 'confirm-request.js'));
  const sources = require(path.join(root, 'src', 'sources.js'));
  const messages = require(path.join(root, 'src', 'messages.js'));
  const AT = 1767225600000;
  const S = 'thread-0199aaaa';

  /* The madeRequest asker that src/messages.js and src/confirm-request.js share. */
  {
    let reads = 0;
    const counted = Object.defineProperty({}, 'madeRequest', { get() { reads++; return () => true; } });
    const ask = messages.madeRequestOf(counted);
    const got = [await ask('s', 'send', 't', {}), await ask('s', 'send', 't', {})];
    eq([messages.madeRequestOf({}), messages.madeRequestOf({ madeRequest: 'yes' }),
      messages.madeRequestOf(Object.defineProperty({}, 'madeRequest', { get() { throw new Error('no'); } })), reads, got],
    [null, null, null, 1, [true, true]], 'madeRequestOf() reads the member once, and gives null for a source without one');
  }

  /* ── The function itself, against a registry and a stand-in clock ── */
  const registry = new sources.Registry();
  const calls = [];
  let answer = () => true;
  registry.add({ protocol: 1, id: 'codex', label: 'Codex', features: ['messages', 'supervise'],
    madeRequest(...args) { calls.push(args); return answer(...args); } });
  let plainAsked = 0;
  registry.add({ protocol: 1, id: 'plain', label: 'Plain', features: ['messages'], madeRequest: () => { plainAsked++; return true; } });
  registry.add({ protocol: 1, id: 'nomade', label: 'No madeRequest', features: ['supervise'] });
  let trusted = true, closing = false;
  const timers = [];
  const later = (fn, ms) => { const t = { fn, ms, cancelled: false }; timers.push(t); return t; };
  const cancel = (t) => { if (t) t.cancelled = true; };
  const said = [];
  const ask = confirm.create({ registry, trusted: () => trusted, closing: () => closing, later, cancel, say: (m) => said.push(m) });

  eq([confirm.KINDS, confirm.MAX_TEXT], [['relay', 'manage', 'take-lead', 'hand-over'], 20000], 'the four kinds and the longest text');

  /* The four kinds, each with the fields that kind's tool call has. */
  {
    const asked = [
      [S, 'relay', 'Please rerun the failing suite.', { to: 'opencode-plus:ses_ABC123', action: 'send', asked: false, at: AT, via: 'tool' }],
      [S, 'manage', '', { op: 'take', key: 'claude-code-title or key', value: '', at: AT, via: 'tool' }],
      [S, 'take-lead', '', { key: '0199bbbb-1111-7222-8333-444455556666', ask: true, at: AT, via: 'command' }],
      [S, 'hand-over', 'You lead it from here: the CR is ready for review.', { key: 'opencode-plus:ses_ABC123', at: AT, via: 'tool' }],
    ];
    const got = [];
    for (const [id, kind, text, details] of asked) got.push(await ask('codex', id, kind, text, details));
    eq(got, [true, true, true, true], 'each of the four kinds is confirmed when the source\'s madeRequest answers true');
    eq(JSON.stringify(calls), JSON.stringify(asked), 'and madeRequest was given the session id, the kind, the text and the details just as they were passed');
    eq([calls.every((c) => Object.isFrozen(c[3])), calls.every((c, i) => c[3] !== asked[i][3])], [true, true],
      'the details it was handed are a frozen copy, not the caller\'s object');
    eq([timers.length, timers.every((t) => t.ms === 10000), timers.every((t) => t.cancelled)], [4, true, true],
      'each answer is waited for 10 seconds, and the wait is put away once the answer is in');
    eq(said.some((m) => m === `confirm request relay from codex:${S}: confirmed`), true, 'the output channel says what was confirmed');
  }

  /* What madeRequest answers. */
  {
    const r = async (fn) => { answer = fn; return ask('codex', S, 'relay', 'x', { to: 'codex:y' }); };
    const got = [
      await r(() => Promise.resolve(true)),
      await r(() => ({ then: (ok) => ok(true) })),
      await r(() => false),
      await r(() => Promise.resolve(false)),
      await r(() => 'true'),
      await r(() => 1),
      await r(() => ({})),
      await r(() => undefined),
      await r(() => { throw new Error('the record cannot be read'); }),
      await r(() => Promise.reject(new Error('rejected'))),
    ];
    eq(got, [true, true, false, false, false, false, false, false, false, false],
      'a promise of true is true; false, a promise of false, a truthy value that is not true, nothing, a throw and a rejection are false');
    answer = () => new Promise(() => {});
    const before = timers.length;
    const pending = ask('codex', S, 'relay', 'x', { to: 'codex:y' });
    await wait(0);
    const t = timers[before];
    let settled = false;
    pending.then(() => { settled = true; });
    await wait(10);
    const early = settled;
    if (t) t.fn();
    eq([early, t && t.ms, await pending], [false, 10000, false], 'no answer within the 10 seconds is false, and not before they are up');
    answer = () => true;
  }

  /* Arguments it does not take, each false without asking the source. */
  {
    const n = calls.length;
    const no = async (...args) => ask(...args);
    const kinds = await Promise.all(['send', 'list', 'Relay', 'relay ', 'take_lead', 'handover', '', null, undefined, {}, 1]
      .map((k) => no('codex', S, k, 'x', {})));
    eq(kinds, kinds.map(() => false), 'a kind other than the four is false: send, list, another case, a space, an underscore, nothing, an object');
    const ids = await Promise.all([['', S], [' codex', S], ['x'.repeat(201), S], [5, S], [null, S], ['codex', ''], ['codex', ' s'], ['codex', 'a\uD800'],
      ['codex', 'y'.repeat(201)], ['codex', undefined], ['codex', 12]].map(([a, b]) => no(a, b, 'relay', 'x', {})));
    eq(ids, ids.map(() => false), 'a source id or session id that is empty, padded, too long, not a string or with a lone surrogate is false');
    const texts = await Promise.all([null, undefined, 5, {}, ['x'], 'x'.repeat(20001)].map((t) => no('codex', S, 'relay', t, {})));
    eq(texts, texts.map(() => false), 'a text that is not a string, or longer than 20000 characters, is false');
    const fine = [await ask('codex', S, 'manage', '', { op: 'all', key: '', value: 'on' }), await ask('codex', S, 'relay', 'x'.repeat(20000), {})];
    eq(fine, [true, true], 'an empty text and one of exactly 20000 characters are fine');
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const detailsNo = await Promise.all([null, undefined, 'to=x', 5, true, [], [{ to: 'x' }], new Date(), new Map([['to', 'x']]), () => ({}),
      Object.create({ to: 'x' }), new (class Details { constructor() { this.to = 'x'; } })(), revoked.proxy,
      new Proxy({}, { ownKeys() { throw new Error('no keys'); } }), new Proxy({}, { getPrototypeOf() { throw new Error('no prototype'); } })]
      .map((d) => no('codex', S, 'relay', 'x', d)));
    eq(detailsNo, detailsNo.map(() => false),
      'details that are not a plain object are false: nothing, a string, a number, an array, a date, a map, a function, a class instance, a proxy that throws');
    const nullProto = Object.assign(Object.create(null), { to: 'codex:y' });
    eq(await ask('codex', S, 'relay', 'x', nullProto), true, 'an object with no prototype is a plain object');
    eq(calls.length - n, 3, 'only the three that were fine reached madeRequest');
  }

  /* Who it asks. */
  {
    const n = calls.length;
    eq([await ask('opencode-plus', 'ses_1', 'relay', 'x', {}), await ask('plain', S, 'relay', 'x', {}), await ask('nomade', S, 'relay', 'x', {}),
      plainAsked, calls.length - n], [false, false, false, 0, 0],
    'false for a source not registered here, for one that does not list \'supervise\' (its madeRequest is not asked) and for one with no madeRequest');
  }

  /* The details the source is handed. */
  {
    const sym = Symbol('key');
    const given = { to: 'codex:abc', action: 'rename', asked: true, at: AT, via: 'tool', zero: 0, negative: -1.5, empty: '', nan: NaN, inf: Infinity,
      ninf: -Infinity, obj: { a: 1 }, arr: [1], fn() { return 1; }, nul: null, und: undefined, big: 10n, sym: Symbol('value'), [sym]: 'by symbol',
      get boom() { throw new Error('no'); } };
    calls.length = 0;
    eq(await ask('codex', S, 'relay', 'New title', given), true, 'details with fields of every type are taken');
    const passed = calls[0][3];
    eq([Object.keys(passed), passed, Object.getOwnPropertySymbols(passed).length, Object.isFrozen(passed)],
      [['to', 'action', 'asked', 'at', 'via', 'zero', 'negative', 'empty'],
        { to: 'codex:abc', action: 'rename', asked: true, at: AT, via: 'tool', zero: 0, negative: -1.5, empty: '' }, 0, true],
      'the source is handed only the fields whose values are strings, finite numbers or booleans, in their order, frozen; '
        + 'NaN, infinities, objects, arrays, functions, null, undefined, bigints, symbols, symbol keys and a getter that throws are left out');
    eq([typeof given.obj, given[sym], Object.isFrozen(given)], ['object', 'by symbol', false], 'the caller\'s object is left as it was');
    calls.length = 0;
    await ask('codex', S, 'relay', 'x', JSON.parse('{"__proto__":"p","to":"codex:y"}'));
    const odd = calls[0][3];
    eq([Object.keys(odd), odd.__proto__ === 'p', Object.getPrototypeOf(odd) === Object.prototype], [['__proto__', 'to'], true, true],
      'a field named __proto__ stays a field and does not change the copy\'s prototype');
  }

  /* Restricted Mode, a closing window, and parts that throw. */
  {
    const n = calls.length;
    trusted = false;
    const restricted = await ask('codex', S, 'relay', 'x', {});
    trusted = true;
    closing = true;
    const closed = await ask('codex', S, 'relay', 'x', {});
    closing = false;
    eq([restricted, closed, calls.length - n], [false, false, 0], 'in Restricted Mode and while the window is closing it is false, and the source is not asked');
    const broken = confirm.create({ registry: { get() { throw new Error('registry'); } }, trusted: () => true, closing: () => false });
    const throwingTrust = confirm.create({ registry, trusted: () => { throw new Error('trust'); }, closing: () => false });
    const badSay = confirm.create({ registry, trusted: () => true, closing: () => false, say: () => { throw new Error('log'); } });
    const odd = { message: undefined, toString() { throw new Error('cannot say'); } };
    const worse = confirm.create({ registry: { get() { throw odd; } }, trusted: () => true, closing: () => false });
    const out = [];
    for (const p of [broken('codex', S, 'relay', 'x', {}), throwingTrust('codex', S, 'relay', 'x', {}), badSay('codex', S, 'relay', 'x', {}),
      badSay('codex', S, 'send', 'x', {}), worse('codex', S, 'relay', 'x', {})]) {
      try { out.push(await p); } catch (e) { out.push(`rejected: ${e}`); }
    }
    eq(out, [false, false, true, false, false], 'it never rejects: a registry or trust check that throws, a log that throws and an error that cannot be put into words');
  }

  /* ── On the interface ── */
  {
    const b = boot(root, tmp, { views: false });
    const got = [];
    b.api.registerSource({ protocol: 1, id: 'opencode-plus', label: 'OpenCode Agent Plus', features: ['messages', 'supervise'],
      madeRequest: async (...args) => { got.push(args); return args[0] === 'ses_SUP' && args[1] === 'take-lead'; } });
    const p = b.api.confirmRequest('opencode-plus', 'ses_SUP', 'take-lead', '', { key: 'codex:0199cccc', ask: false, at: AT, via: 'tool', extra: { no: 1 } });
    const yes = await p;
    eq([typeof b.api.confirmRequest, p instanceof Promise, yes, JSON.stringify(got), Object.isFrozen(got[0][3])],
      ['function', true, true, JSON.stringify([['ses_SUP', 'take-lead', '', { key: 'codex:0199cccc', ask: false, at: AT, via: 'tool' }]]), true],
      'the interface has confirmRequest(); it asks the registered source and resolves to its answer, handing it the scalar details frozen');
    eq([await b.api.confirmRequest('opencode-plus', 'ses_SUP', 'manage', '', { op: 'drop', key: 'x', value: '' }), await b.api.confirmRequest(),
      await b.api.confirmRequest('codex', 'S', 'relay', 'x', {})], [false, false, false],
    'its source\'s false is false, as are no arguments at all and a source not registered in this window');
    b.close();
    eq(await b.api.confirmRequest('opencode-plus', 'ses_SUP', 'take-lead', '', {}), false, 'once the window is closing it is false');

    const r = boot(root, tmp, { views: false, trusted: false });
    let asked = 0;
    r.api.registerSource({ protocol: 1, id: 'codex', label: 'Codex', features: ['supervise'], madeRequest: () => { asked++; return true; } });
    const before = await r.api.confirmRequest('codex', S, 'hand-over', 'Over to you.', { key: 'claude-code-key' });
    r.control.grantTrust();
    const after = await r.api.confirmRequest('codex', S, 'hand-over', 'Over to you.', { key: 'claude-code-key' });
    eq([before, after, asked], [false, true, 1], 'in Restricted Mode it is false without asking the source; once the workspace is trusted it asks');
    r.close();
  }
};
