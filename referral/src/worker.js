import { memberEvent, command, displayName, myText, topText, shareUrl } from './lib.js';

const SHARE_TEXT = 'Free football predictions every day — join me here ⚽';

async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`${method}: ${j.description || 'HTTP ' + r.status}`);
  return j.result;
}

async function linkFor(env, user) {
  const row = await env.DB.prepare('SELECT link FROM links WHERE user_id = ?').bind(user.id).first();
  if (row) return row.link;
  const inv = await tg(env, 'createChatInviteLink', { chat_id: env.CHANNEL_ID, name: `ref ${user.id}`.slice(0, 32) });
  // INSERT OR IGNORE: a double /start race keeps the first link; read back whichever won.
  await env.DB.prepare('INSERT OR IGNORE INTO links (user_id, name, link, created) VALUES (?, ?, ?, ?)')
    .bind(user.id, displayName(user), inv.invite_link, Date.now()).run();
  return (await env.DB.prepare('SELECT link FROM links WHERE user_id = ?').bind(user.id).first()).link;
}

const countSql = 'SELECT COUNT(*) AS n FROM joins WHERE referrer_id = ? AND left_at IS NULL';

async function onCommand(env, c) {
  if (c.cmd === '/top') {
    const { results } = await env.DB.prepare(
      `SELECT l.name, COUNT(*) AS n FROM joins j JOIN links l ON l.user_id = j.referrer_id
       WHERE j.left_at IS NULL GROUP BY j.referrer_id ORDER BY n DESC, MIN(j.joined) LIMIT 10`).all();
    return tg(env, 'sendMessage', { chat_id: c.chat, text: topText(results), parse_mode: 'HTML' });
  }
  // /start, /me, /link and anything else: show the personal link.
  const link = await linkFor(env, c.user);
  const n = (await env.DB.prepare(countSql).bind(c.user.id).first()).n;
  const rank = n ? (await env.DB.prepare(
    `SELECT COUNT(*) + 1 AS r FROM (SELECT referrer_id FROM joins WHERE left_at IS NULL GROUP BY referrer_id HAVING COUNT(*) > ?)`).bind(n).first()).r : 0;
  await env.DB.prepare('UPDATE links SET name = ? WHERE user_id = ?').bind(displayName(c.user), c.user.id).run();
  return tg(env, 'sendMessage', {
    chat_id: c.chat, text: myText(link, n, rank), parse_mode: 'HTML', disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: '📤 Share with friends', url: shareUrl(link, SHARE_TEXT) }]] },
  });
}

async function onMember(env, e) {
  if (e.type === 'leave') {
    return env.DB.prepare('UPDATE joins SET left_at = ? WHERE member_id = ? AND left_at IS NULL').bind(Date.now(), e.member).run();
  }
  // Rejoining clears the leave mark, whatever link was used; the original referrer keeps the credit.
  await env.DB.prepare('UPDATE joins SET left_at = NULL WHERE member_id = ?').bind(e.member).run();
  if (!e.link) return;
  const owner = await env.DB.prepare('SELECT user_id FROM links WHERE link = ?').bind(e.link).first();
  if (!owner || owner.user_id === e.member) return; // not ours, or self-referral
  await env.DB.prepare('INSERT OR IGNORE INTO joins (member_id, referrer_id, joined) VALUES (?, ?, ?)')
    .bind(e.member, owner.user_id, Date.now()).run();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    // One-time: open /setup?key=WEBHOOK_SECRET in a browser to point Telegram at this worker.
    if (url.pathname === '/setup') {
      if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
      await tg(env, 'setWebhook', {
        url: `${url.origin}/webhook`, secret_token: env.WEBHOOK_SECRET, allowed_updates: ['message', 'chat_member'],
      });
      const bot = await tg(env, 'getMe', {});
      const chat = await tg(env, 'getChat', { chat_id: env.CHANNEL_ID });
      const me = await tg(env, 'getChatMember', { chat_id: env.CHANNEL_ID, user_id: bot.id });
      const who = `\n\nBot: @${bot.username} · Chat: ${chat.title} (${chat.type}, @${chat.username})`;
      const ok = me.status === 'administrator' && me.can_invite_users;
      return new Response(ok ? 'Webhook set. Bot is a channel admin with invite rights. ✅' + who
        : 'Webhook set, but the bot is NOT a channel admin with "Invite users via link". Fix that in the channel settings.\n\nTelegram says: status=' + me.status + ', can_invite_users=' + me.can_invite_users + who);
    }
    if (url.pathname !== '/webhook' || req.method !== 'POST') return new Response('ok');
    if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
    const u = await req.json().catch(() => null);
    try {
      const e = memberEvent(u);
      if (e) await onMember(env, e);
      const c = command(u);
      if (c) await onCommand(env, c);
    } catch (err) { console.error(err.message); } // always 200, or Telegram retries the same update forever
    return new Response('ok');
  },
};
