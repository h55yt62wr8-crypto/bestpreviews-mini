// Pure helpers shared by the Worker and the tests. No I/O here.

export const CONF = { 3: 'Extreme', 2: 'Highest', 1: 'High' };
export const COLS = ['reddit', 'potd', 'notes'];
const MINUS = '−';

const sign = (n, dp) => (n < 0 ? MINUS : '+') + Math.abs(n).toFixed(dp);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);
export const addDays = (day, n) => utcDay(new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5));
const dayDate = (day) => new Date(day + 'T12:00:00Z');
export const shortDate = (day) => { const d = dayDate(day); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

export function threadTitles(day) {
  const d = dayDate(day), wd = DAYS[d.getUTCDay()];
  const yy = String(d.getUTCFullYear()).slice(2);
  return {
    reddit: `Daily Picks Thread - ${wd} - ${ordinal(d.getUTCDate())} ${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    potd: `Pick of the Day - ${d.getUTCMonth() + 1}/${d.getUTCDate()}/${yy} (${wd})`,
  };
}

// Feed item -> compact pick {i,d,t,l,c,h,a,s,o,k,n,r,sc,ko}
export function toPick(x) {
  if (!x || !x.id || !x.kickoffAt || !x.home || !x.away) return null;
  const ko = Date.parse(x.kickoffAt);
  if (!Number.isFinite(ko)) return null;
  const m = /^(home win|away win|draw)\s*@\s*([\d.]+)/i.exec(String(x.tip || '').trim());
  const s = m ? ({ 'home win': 'H', 'away win': 'A', draw: 'D' })[m[1].toLowerCase()] : '';
  const o = m ? Number(m[2]) : null;
  const iso = new Date(ko).toISOString();
  const state = String(x.state || '').toLowerCase();
  const r = state === 'win' ? 'w' : state === 'loss' ? 'l' : state === 'void' || state === 'push' ? 'v' : '';
  return {
    i: String(x.id), d: iso.slice(0, 10), t: iso.slice(11, 16), ko,
    l: String(x.competition || ''), c: String(x.country || ''),
    h: String(x.home), a: String(x.away), s, o: Number.isFinite(o) ? o : null,
    k: Number(x.confidence?.level) || 0, n: String(x.url || ''), r,
    sc: Array.isArray(x.score) ? x.score.join('–') : x.score == null ? '' : String(x.score),
  };
}

export const sideText = (p) => (p.s === 'H' ? `${p.h} to win` : p.s === 'A' ? `${p.a} to win` : p.s === 'D' ? 'Draw' : '?');

// Strongest confidence first, then earliest kick-off; unsettled and >10 min away.
export function candidates(picks, now = Date.now()) {
  return picks
    .filter((p) => !p.r && p.s && p.o && p.ko > now + 10 * 60e3)
    .sort((a, b) => b.k - a.k || a.ko - b.ko || a.i.localeCompare(b.i));
}
export const potdOk = (p) => p.o >= 1.5 && p.o <= 3.0;

export function choose(picks, now) {
  const list = candidates(picks, now);
  return { reddit: list[0] || null, potd: list.find(potdOk) || null, list };
}

// Record for one column, using rows dated before `beforeDay` (or all if omitted).
export function record(rows, picksById = {}, beforeDay) {
  const used = rows.filter((r) => r && r.day && (!beforeDay || r.day < beforeDay)).sort((a, b) => a.day.localeCompare(b.day));
  let w = 0, l = 0, v = 0, units = 0, oddsSum = 0, priced = 0, pending = 0, streak = 0, streakType = '';
  const curve = [];
  for (const row of used) {
    const p = picksById[row.pid];
    const r = (p && p.r) || row.r || '';
    const o = Number((p && p.o) || row.o);
    if (!r) { pending++; continue; }
    if (r === 'v') { v++; curve.push({ day: row.day, units }); continue; }
    if (!Number.isFinite(o)) continue;
    priced++; oddsSum += o;
    if (r === 'w') { w++; units += o - 1; } else { l++; units -= 1; }
    if (streakType === r) streak++; else { streakType = r; streak = 1; }
    curve.push({ day: row.day, units: Math.round(units * 100) / 100 });
  }
  const roi = priced ? (units / priced) * 100 : 0;
  return {
    w, l, v, pending, priced, units, roi, avgOdds: priced ? oddsSum / priced : 0,
    since: used[0]?.day || null, streak, streakType, curve,
    unitsText: sign(units, 2) + 'u', roiText: sign(roi, 1) + '%', avgText: priced ? (oddsSum / priced).toFixed(2) : '',
  };
}

export function redditComment(p, rec) {
  const head = `⚽ ${p.h} vs ${p.a} · ${p.l}, ${p.c} · ${p.t} UTC`;
  const pick = `🎯 Pick: ${sideText(p)} @ ${p.o.toFixed(2)} · model confidence: ${CONF[p.k] || 'High'}`;
  const recLine = rec && rec.priced
    ? `📊 Record since ${shortDate(rec.since)}: ${rec.w}W-${rec.l}L · ${rec.unitsText} at 1u a pick · ROI ${rec.roiText} · avg odds ${rec.avgText}`
    : '📊 Record: tracking starts with this pick. Every result gets posted, wins and losses.';
  return [head, pick, recLine].join('\n\n');
}

export function potdComment(p, rec) {
  const first = rec && rec.priced
    ? `Record: ${rec.w}-${rec.l} | Net Units: ${rec.unitsText} | ROI: ${rec.roiText} | Avg Odds: ${rec.avgText}`
    : 'Record: 0-0, first POTD pick. Every result is tracked from today, no resets.';
  return [
    first,
    `Soccer | ${p.l} (${p.c}) | ${p.t} UTC`,
    `Pick: ${p.h} vs ${p.a} · ${sideText(p)} (match result, 90 min) @ ${p.o.toFixed(2)} · 1u`,
    `Write-Up: Model play. Today’s highest-confidence pick from my AI football model that fits the POTD odds (model confidence: ${CONF[p.k] || 'High'}). Every result is tracked, wins and losses.`,
  ].join('\n\n');
}

// Model-wide stats over every stored pick with a result (marketing numbers).
export function modelStats(picks, minK = 0) {
  return record(
    picks.filter((p) => p.k >= minK && p.r).map((p) => ({ day: p.d, pid: p.i, r: p.r, o: p.o })),
    {},
  );
}

// Riga local clock parts (handles DST).
export function rigaClock(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Riga', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function validRow(col, data) {
  if (!COLS.includes(col) || !data || typeof data !== 'object') return 'bad column or data';
  const json = JSON.stringify(data);
  if (json.length > 4000) return 'row too large';
  if (col === 'notes') return typeof data.text === 'string' && data.text.length >= 1 && data.text.length <= 1000 ? '' : 'note text must be 1–1000 characters';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.day || '')) return 'day must be YYYY-MM-DD';
  return '';
}
