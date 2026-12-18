import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPick, choose, record, redditComment, potdComment, threadTitles, rigaClock, validRow } from '../src/lib.js';

const item = (id, ko, tip, level, state = 'upcoming') => ({ id, kickoffAt: ko, home: 'Home' + id, away: 'Away' + id, competition: 'L', country: 'C', tip, confidence: { level }, state });

test('toPick parses tip, side, odds and result', () => {
  const p = toPick(item('1', '2026-12-10T17:45:00Z', 'Away win @1.98', 3, 'win'));
  assert.equal(p.s, 'A'); assert.equal(p.o, 1.98); assert.equal(p.t, '17:45'); assert.equal(p.d, '2026-12-10'); assert.equal(p.r, 'w');
  assert.equal(toPick({ id: 'x' }), null);
});

test('choose: strongest first, then earliest; POTD odds 1.5–3.0; skips started', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const picks = [
    item('a', '2026-12-10T20:00:00Z', 'Home win @2.10', 3),
    item('b', '2026-12-10T17:45:00Z', 'Home win @1.30', 3),
    item('c', '2026-12-10T15:00:00Z', 'Home win @2.00', 2),
    item('d', '2026-12-10T12:05:00Z', 'Home win @2.00', 3),
  ].map(toPick);
  const c = choose(picks, now);
  assert.equal(c.reddit.i, 'b');
  assert.equal(c.potd.i, 'a');
});

test('record: units, ROI, avg odds, before-day filter, pending', () => {
  const rows = [
    { day: '2026-12-01', pid: '1', r: 'w', o: 2.0 },
    { day: '2026-12-02', pid: '2', r: 'l', o: 1.8 },
    { day: '2026-12-03', pid: '3', r: '', o: 2.2 },
    { day: '2026-12-04', pid: '4', r: 'w', o: 3.0 },
  ];
  const r = record(rows, {}, '2026-12-04');
  assert.equal(r.w, 1); assert.equal(r.l, 1); assert.equal(r.pending, 1);
  assert.equal(r.unitsText, '+0.00u'); assert.equal(r.avgText, '1.90'); assert.equal(r.since, '2026-12-01');
  const all = record(rows, { 3: { r: 'l', o: 2.2 } });
  assert.equal(all.unitsText, '+1.00u'); assert.equal(all.roiText, '+25.0%');
  const neg = record([{ day: '2026-12-01', r: 'l', o: 2 }]);
  assert.equal(neg.unitsText, '−1.00u');
});

test('comments match the templates', () => {
  const p = toPick(item('1', '2026-12-10T17:45:00Z', 'Away win @1.98', 3));
  assert.match(redditComment(p, record([])), /tracking starts with this pick/);
  const rec = record([{ day: '2026-12-01', r: 'w', o: 2 }]);
  const rc = redditComment(p, rec);
  assert.match(rc, /Record since 1 Dec: 1W-0L · \+1\.00u at 1u a pick · ROI \+100\.0% · avg odds 2\.00/);
  assert.equal(rc.split('\n\n').length, 3);
  const pc = potdComment(p, rec);
  assert.match(pc, /^Record: 1-0 \| Net Units: \+1\.00u/);
  assert.match(pc, /AwayHome1|Away1 to win \(match result, 90 min\) @ 1\.98 · 1u/);
});

test('thread titles', () => {
  const t = threadTitles('2026-12-10');
  assert.equal(t.reddit, 'Daily Picks Thread - Thursday - 10th December 2026');
  assert.equal(t.potd, 'Pick of the Day - 12/10/26 (Thursday)');
  assert.match(threadTitles('2026-12-01').reddit, /1st December/);
  assert.match(threadTitles('2026-12-12').reddit, /12th December/);
});

test('riga clock handles winter time', () => {
  assert.deepEqual(rigaClock(new Date('2026-12-10T06:30:00Z')), { day: '2026-12-10', hour: 8, minute: 30 });
});

test('validRow', () => {
  assert.equal(validRow('notes', { text: 'hi' }), '');
  assert.notEqual(validRow('notes', { text: '' }), '');
  assert.notEqual(validRow('reddit', { day: 'x' }), '');
  assert.notEqual(validRow('bad', {}), '');
});
