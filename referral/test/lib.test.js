import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memberEvent, command, topText, myText, esc, shareUrl } from '../src/lib.js';

const cm = (oldS, newS, link, extra = {}) => ({ chat_member: {
  old_chat_member: { status: oldS, user: { id: 7 } },
  new_chat_member: { status: newS, user: { id: 7, ...extra } },
  ...(link ? { invite_link: { invite_link: link } } : {}),
} });

test('memberEvent: join with link, leave, no-op, bots ignored', () => {
  assert.deepEqual(memberEvent(cm('left', 'member', 'https://t.me/+abc')), { type: 'join', member: 7, link: 'https://t.me/+abc' });
  assert.deepEqual(memberEvent(cm('kicked', 'member')), { type: 'join', member: 7, link: null });
  assert.deepEqual(memberEvent(cm('member', 'left')), { type: 'leave', member: 7 });
  assert.equal(memberEvent(cm('member', 'administrator')), null);
  assert.equal(memberEvent(cm('left', 'member', 'x', { is_bot: true })), null);
  assert.equal(memberEvent({ message: {} }), null);
});

test('command: private only, strips @botname and args', () => {
  const m = (text, type = 'private') => ({ message: { text, chat: { id: 1, type }, from: { id: 2 } } });
  assert.equal(command(m('/top@MyBot')).cmd, '/top');
  assert.equal(command(m('/start ref')).cmd, '/start');
  assert.equal(command(m('/top', 'group')), null);
  assert.equal(command({ message: { chat: { type: 'private' }, from: {} } }), null);
});

test('texts escape names and show counts', () => {
  assert.match(topText([{ name: '<b>x</b>', n: 3 }]), /&lt;b&gt;x&lt;\/b&gt; — 3/);
  assert.match(topText([]), /No invites yet/);
  assert.match(myText('https://t.me/+a', 2, 1), /<b>2<\/b> · rank #1/);
  assert.equal(esc('a&"'), 'a&amp;&quot;');
  assert.match(shareUrl('https://t.me/+a', 'hi there'), /url=https%3A%2F%2Ft\.me%2F%2Ba&text=hi%20there/);
});
