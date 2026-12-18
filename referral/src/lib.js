// Pure logic: no network, no DB. Tested in test/lib.test.js.

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const IN = ['member', 'administrator', 'creator', 'restricted'];

// A chat_member update -> {type:'join', member, link} | {type:'leave', member} | null
export function memberEvent(u) {
  const cm = u?.chat_member;
  if (!cm) return null;
  const was = IN.includes(cm.old_chat_member?.status) && cm.old_chat_member?.is_member !== false;
  const now = IN.includes(cm.new_chat_member?.status) && cm.new_chat_member?.is_member !== false;
  const member = cm.new_chat_member?.user?.id;
  if (!member || cm.new_chat_member.user.is_bot) return null;
  if (!was && now) return { type: 'join', member, link: cm.invite_link?.invite_link || null };
  if (was && !now) return { type: 'leave', member };
  return null;
}

// A private /command -> {cmd, user, chat} | null
export function command(u) {
  const m = u?.message;
  if (!m || m.chat?.type !== 'private' || !m.from || typeof m.text !== 'string') return null;
  const cmd = m.text.trim().split(/[\s@]/)[0].toLowerCase();
  return { cmd, user: m.from, chat: m.chat.id };
}

export const displayName = (user) => (user.first_name || user.username || 'Fan').slice(0, 40);

export function myText(link, count, rank) {
  return `⚽ <b>Your personal invite link</b>\n${esc(link)}\n\n` +
    `Friends who joined through it: <b>${count}</b>${rank ? ` · rank #${rank}` : ''}\n` +
    `Only friends who stay subscribed count.\n\n/top — leaderboard`;
}

export function topText(rows) {
  if (!rows.length) return '🏆 No invites yet — be the first! Send /start to get your link.';
  const medal = ['🥇', '🥈', '🥉'];
  return '🏆 <b>Top inviters</b>\n\n' + rows.map((r, i) => `${medal[i] || `${i + 1}.`} ${esc(r.name)} — ${r.n}`).join('\n');
}

export const shareUrl = (link, text) => `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
