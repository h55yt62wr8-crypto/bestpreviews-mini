import {
  COLS, CONF, addDays, choose, escapeHtml, modelStats, potdComment, record, redditComment,
  rigaClock, shortDate, sideText, threadTitles, toPick, utcDay, validRow,
} from './lib.js';
import { appHtml, loginHtml, markHtml } from './ui.js';

const enc = new TextEncoder();
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...SEC_HEADERS } });
const page = (html, status = 200, extra = {}) => new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS, ...extra } });

// ---------- crypto ----------
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
const secret = (env) => env.SESSION_SECRET || '';
async function sessionOk(req, env) {
  const m = /(?:^|;\s*)bp_s=(\d+)\.([a-f0-9]{64})/.exec(req.headers.get('Cookie') || '');
  if (!m || !secret(env) || Number(m[1]) < Date.now()) return false;
  return sameHex(m[2], await hmac(secret(env), 'session|' + m[1]));
}
const markSig = (env, c, d, p) => hmac(secret(env), `mark|${c}|${d}|${p}`).then((h) => h.slice(0, 40));

// ---------- storage ----------
async function loadPicks(env, where = '', args = []) {
  const { results } = await env.DB.prepare(`SELECT data, r FROM picks ${where}`).bind(...args).all();
  return results.map((x) => ({ ...JSON.parse(x.data), r: x.r || '' }));
}
async function loadRows(env, col) {
  const q = col ? env.DB.prepare('SELECT id, col, data, created FROM rows WHERE col = ? ORDER BY created').bind(col)
    : env.DB.prepare('SELECT id, col, data, created FROM rows ORDER BY created');
  const { results } = await q.all();
  return results.map((x) => ({ id: x.id, col: x.col, ...JSON.parse(x.data) }));
}
async function kvGet(env, k) { return (await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first())?.v ?? null; }
async function kvSet(env, k, v) { await env.DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v)).run(); }

async function writeRow(env, { op, col, id, data }) {
  if (!COLS.includes(col)) return { status: 400, error: 'unknown column' };
  if (op === 'delete') {
    if (!id) return { status: 400, error: 'id required' };
    await env.DB.prepare('DELETE FROM rows WHERE id = ? AND col = ?').bind(String(id), col).run();
    return { ok: true };
  }
  const err = validRow(col, data);
  if (err) return { status: 400, error: err };
  if (op === 'add') {
    if (col !== 'notes') {
      const dup = await env.DB.prepare('SELECT id FROM rows WHERE col = ? AND day = ?').bind(col, data.day).first();
      if (dup) return { status: 409, error: `already a ${col} row for ${data.day}`, id: dup.id };
    }
    const newId = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO rows (id, col, day, data, created) VALUES (?, ?, ?, ?, ?)')
      .bind(newId, col, col === 'notes' ? null : data.day, JSON.stringify(data), Date.now()).run();
    return { ok: true, id: newId };
  }
  if (op === 'update') {
    if (!id) return { status: 400, error: 'id required' };
    const res = await env.DB.prepare('UPDATE rows SET data = ?, day = ? WHERE id = ? AND col = ?')
      .bind(JSON.stringify(data), col === 'notes' ? null : data.day, String(id), col).run();
    return res.meta.changes ? { ok: true } : { status: 404, error: 'row not found' };
  }
  return { status: 400, error: 'op must be add, update or delete' };
}

// ---------- telegram (send only: never touches the bot's webhook) ----------
async function tg(env, text, buttons) {
  if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) return { ok: false, error: 'Telegram not configured' };
  const body = { chat_id: env.TG_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true };
  if (buttons?.length) body.reply_markup = { inline_keyboard: buttons.map((b) => [b]) };
  const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  return j.ok ? { ok: true } : { ok: false, error: j.description || `HTTP ${r.status}` };
}
const baseUrl = (env, req) => (env.PUBLIC_URL || (req ? new URL(req.url).origin : '')).replace(/\/$/, '');

// ---------- sync ----------
async function sync(env) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 20000);
  let feed;
  try {
    const r = await fetch(env.FEED_URL, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('feed HTTP ' + r.status);
    feed = await r.json();
  } finally { clearTimeout(timer); }
  const picks = (Array.isArray(feed?.items) ? feed.items : []).map(toPick).filter(Boolean);
  const now = Date.now();
  const stmts = picks.map((p) => {
    const { r, ...data } = p;
    return env.DB.prepare(`INSERT INTO picks (i, d, ko, r, data, updated) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(i) DO UPDATE SET d = excluded.d, ko = excluded.ko, data = excluded.data, updated = excluded.updated,
      r = CASE WHEN excluded.r != '' THEN excluded.r ELSE picks.r END`).bind(p.i, p.d, p.ko, r, JSON.stringify(data), now);
  });
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await kvSet(env, 'lastSync', now);
  await kvSet(env, 'lastSyncCount', picks.length);
  const settled = await settleRows(env);
  return { ok: true, picks: picks.length, settled: settled.length };
}

// Copy finished results onto posted rows and announce them.
async function settleRows(env) {
  const rows = (await loadRows(env)).filter((r) => r.col !== 'notes' && !r.r && r.pid);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.pid))];
  const picks = await loadPicks(env, `WHERE i IN (${ids.map(() => '?').join(',')})`, ids);
  const byId = Object.fromEntries(picks.map((p) => [p.i, p]));
  const done = [];
  for (const row of rows) {
    const p = byId[row.pid];
    if (!p?.r) continue;
    const { id, col, ...data } = row;
    await writeRow(env, { op: 'update', col, id, data: { ...data, r: p.r, sc: p.sc || data.sc || '', settled: new Date().toISOString() } });
    done.push({ col, row: { ...data, r: p.r, sc: p.sc }, p });
  }
  for (const d of done) {
    const all = await loadRows(env, d.col);
    const rec = record(all, {}, undefined);
    const icon = d.p.r === 'w' ? '✅' : d.p.r === 'l' ? '❌' : '➖';
    const label = d.col === 'potd' ? 'r/sportsbook POTD' : 'r/SoccerBetting';
    await tg(env, `${icon} <b>${label}</b>\n${escapeHtml(d.p.h)} vs ${escapeHtml(d.p.a)}${d.p.sc ? ' · ' + escapeHtml(d.p.sc) : ''}\nPick: ${escapeHtml(sideText(d.p))} @ ${d.p.o?.toFixed(2)}\n\n📊 Record: ${rec.w}W-${rec.l}L · ${rec.unitsText} · ROI ${rec.roiText}`);
  }
  return done;
}

// ---------- board model ----------
async function boardData(env, day, override = {}) {
  const [allPicks, reddit, potd, notes] = await Promise.all([loadPicks(env), loadRows(env, 'reddit'), loadRows(env, 'potd'), loadRows(env, 'notes')]);
  const byId = Object.fromEntries(allPicks.map((p) => [p.i, p]));
  const dayPicks = allPicks.filter((p) => p.d === day).sort((a, b) => a.ko - b.ko || b.k - a.k);
  const auto = choose(dayPicks, Date.now());
  const merge = (row) => { const p = byId[row.pid]; return { ...row, r: (p && p.r) || row.r || '', sc: (p && p.sc) || row.sc || '' }; };
  const cols = {};
  for (const [col, rows] of [['reddit', reddit], ['potd', potd]]) {
    const posted = rows.find((r) => r.day === day) || null;
    const ov = override[col] && byId[override[col]] && byId[override[col]].d === day ? byId[override[col]] : null;
    let pick = posted ? (byId[posted.pid] || posted) : ov || auto[col];
    if (pick && col === 'potd' && !posted && !(pick.o >= 1.5 && pick.o <= 3)) pick = auto.potd;
    const rec = record(rows, byId, day);
    const recAll = record(rows, byId);
    const pickFull = pick ? { ...pick, i: pick.i || pick.pid } : null;
    cols[col] = {
      posted: posted ? merge(posted) : null,
      pick: pickFull,
      comment: pickFull && pickFull.o ? (col === 'reddit' ? redditComment(pickFull, rec) : potdComment(pickFull, rec)) : '',
      record: rec, recordAll: recAll,
      pendingBefore: rows.some((r) => r.day < day && !merge(r).r),
      history: rows.map(merge).sort((a, b) => b.day.localeCompare(a.day)),
      options: (col === 'potd' ? auto.list.filter((p) => p.o >= 1.5 && p.o <= 3) : auto.list).slice(0, 25),
    };
  }
  const days = [...new Set(allPicks.map((p) => p.d))].sort().slice(-21);
  const last30 = addDays(utcDay(), -30);
  return {
    today: utcDay(), day, days, threads: threadTitles(day), cols,
    picks: dayPicks,
    model: {
      all: modelStats(allPicks), extreme: modelStats(allPicks, 3),
      last30: modelStats(allPicks.filter((p) => p.d >= last30)),
      tracked: allPicks.filter((p) => p.r).length, since: allPicks.length ? allPicks.map((p) => p.d).sort()[0] : null,
    },
    notes: notes.sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))),
    sync: { at: Number(await kvGet(env, 'lastSync')) || null, count: Number(await kvGet(env, 'lastSyncCount')) || 0 },
    telegram: Boolean(env.TG_BOT_TOKEN && env.TG_CHAT_ID),
  };
}

async function digest(env, req, day, force = false) {
  const key = 'digest:' + day;
  if (!force && (await kvGet(env, key))) return { ok: true, skipped: 'already sent' };
  const b = await boardData(env, day);
  const base = baseUrl(env, req);
  const parts = [`<b>📋 Reddit picks · ${shortDate(day)}</b>`];
  const buttons = [];
  for (const [col, label] of [['reddit', 'r/SoccerBetting'], ['potd', 'r/sportsbook POTD']]) {
    const c = b.cols[col];
    if (c.posted) { parts.push(`\n✅ <b>${label}</b>: already posted`); continue; }
    if (!c.pick) { parts.push(`\n⚠️ <b>${label}</b>: no pick fits today${col === 'potd' ? ' (odds 1.5–3.0)' : ''}`); continue; }
    parts.push(`\n<b>${label}</b> · <i>${escapeHtml(b.threads[col])}</i>\n<pre>${escapeHtml(c.comment)}</pre>`);
    if (c.pendingBefore) parts.push('⏳ An earlier pick is still unsettled: the record line may change.');
    if (base && secret(env)) {
      const sig = await markSig(env, col, day, c.pick.i);
      buttons.push({ text: `✅ Mark ${col === 'potd' ? 'POTD' : 'SoccerBetting'} posted`, url: `${base}/m?c=${col}&d=${day}&p=${encodeURIComponent(c.pick.i)}&s=${sig}` });
    }
  }
  if (b.cols.reddit.posted && b.cols.potd.posted && !force) return { ok: true, skipped: 'both posted' };
  parts.push('\nLeave 10–15 min between the two comments.');
  if (base) buttons.push({ text: '📊 Open board', url: base + '/' });
  const res = await tg(env, parts.join('\n'), buttons);
  if (res.ok && !force) await kvSet(env, key, Date.now());
  return res;
}

// ---------- routing ----------
async function handle(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;

  if (path === '/login' && req.method === 'POST') {
    const form = await req.formData().catch(() => null);
    const pw = String(form?.get('password') || '');
    if (!env.BOARD_PASSWORD || !secret(env)) return page(loginHtml('Board secrets are not set yet.'), 500);
    const ok = sameHex(await hmac(secret(env), 'pw|' + pw), await hmac(secret(env), 'pw|' + env.BOARD_PASSWORD));
    if (!ok) { await new Promise((r) => setTimeout(r, 800)); return page(loginHtml('Wrong password.'), 401); }
    const exp = Date.now() + 30 * 864e5;
    const cookie = `bp_s=${exp}.${await hmac(secret(env), 'session|' + exp)}; Path=/; Max-Age=${30 * 86400}; HttpOnly; Secure; SameSite=Lax`;
    return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': cookie } });
  }
  if (path === '/logout' && req.method === 'POST') {
    return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': 'bp_s=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax' } });
  }

  // Signed "mark posted" links from Telegram: GET shows a confirm page (link previews can't mark), POST marks.
  if (path === '/m') {
    const q = req.method === 'POST' ? Object.fromEntries(await req.formData()) : Object.fromEntries(url.searchParams);
    const { c, d, p, s } = q;
    if (!['reddit', 'potd'].includes(c) || !/^\d{4}-\d{2}-\d{2}$/.test(d || '') || !p || !sameHex(String(s || ''), await markSig(env, c, d, p))) return page(markHtml({ error: 'This link is invalid or expired.' }), 400);
    const pick = (await loadPicks(env, 'WHERE i = ?', [p]))[0];
    if (!pick) return page(markHtml({ error: 'Pick not found.' }), 404);
    const existing = await env.DB.prepare('SELECT id FROM rows WHERE col = ? AND day = ?').bind(c, d).first();
    if (req.method !== 'POST') return page(markHtml({ c, d, p, s, pick, side: sideText(pick), done: Boolean(existing) }));
    if (!existing) await writeRow(env, { op: 'add', col: c, data: rowFromPick(c, d, pick) });
    return page(markHtml({ c, d, pick, side: sideText(pick), done: true, just: !existing }));
  }

  if (path === '/favicon.ico') return new Response(null, { status: 204 });
  const authed = await sessionOk(req, env);
  if (path === '/' && req.method === 'GET') return authed ? page(appHtml()) : page(loginHtml(''));
  if (!path.startsWith('/api/')) return new Response('Not found', { status: 404 });
  if (!authed) return json({ error: 'sign in first' }, 401);
  if (req.method === 'POST' && !(req.headers.get('Content-Type') || '').includes('application/json')) return json({ error: 'JSON only' }, 415);

  if (path === '/api/picks' && req.method === 'GET') {
    const picks = await loadPicks(env, 'WHERE d >= ?', [addDays(utcDay(), -14)]);
    const days = {};
    for (const p of picks) (days[p.d] ||= []).push(p);
    return json({ today: utcDay(), days: Object.keys(days).sort().map((d) => ({ d, items: days[d].sort((a, b) => a.ko - b.ko) })) });
  }
  if (path === '/api/state' && req.method === 'GET') {
    const cols = { reddit: {}, potd: {}, notes: {} };
    for (const r of await loadRows(env)) { const { id, col, ...data } = r; cols[col][id] = data; }
    return json({ cols });
  }
  if (path === '/api/board' && req.method === 'GET') {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('day') || '') ? url.searchParams.get('day') : utcDay();
    return json(await boardData(env, day, { reddit: url.searchParams.get('r'), potd: url.searchParams.get('p') }));
  }
  if (path === '/api/write' && req.method === 'POST') {
    const body = await req.json().catch(() => null);
    if (!body) return json({ error: 'bad JSON' }, 400);
    const res = await writeRow(env, body);
    return json(res, res.status || 200);
  }
  if (path === '/api/mark' && req.method === 'POST') {
    const { col, day, pid } = (await req.json().catch(() => ({}))) || {};
    const pick = (await loadPicks(env, 'WHERE i = ?', [String(pid || '')]))[0];
    if (!['reddit', 'potd'].includes(col) || !pick) return json({ error: 'bad column or pick' }, 400);
    const res = await writeRow(env, { op: 'add', col, data: rowFromPick(col, day || pick.d, pick) });
    return json(res, res.status || 200);
  }
  if (path === '/api/sync' && req.method === 'POST') {
    try { return json(await sync(env)); } catch (e) { return json({ error: 'sync failed: ' + e.message }, 502); }
  }
  if (path === '/api/telegram/test' && req.method === 'POST') {
    const { day } = (await req.json().catch(() => ({}))) || {};
    return json(await digest(env, req, /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : utcDay(), true));
  }
  return json({ error: 'not found' }, 404);
}

function rowFromPick(col, day, p) {
  const data = { day, pid: p.i, h: p.h, a: p.a, s: p.s, o: p.o, t: p.t, l: p.l, c: p.c, k: p.k, n: p.n, r: '', posted: new Date().toISOString() };
  if (col === 'potd') data.u = 1;
  return data;
}

export default {
  async fetch(req, env) {
    try { return await handle(req, env); } catch (e) { console.error(e); return json({ error: 'server error' }, 500); }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try { await sync(env); } catch (e) { console.error('sync', e.message); }
      const riga = rigaClock(new Date(event.scheduledTime));
      if (riga.hour === 8 && riga.minute >= 30 && riga.minute < 45) {
        try { await digest(env, null, utcDay(new Date(event.scheduledTime))); } catch (e) { console.error('digest', e.message); }
      }
    })());
  },
};

