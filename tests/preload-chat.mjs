/* The pretend model for the text chat checks. "switch to text" and "back to voice" work the chat through set_sound, "unmute" gives the voice back, "long" answers at length; anything else is answered with what was said. The square brackets in front of each message are kept for the test to read. */
import { writeFileSync } from 'node:fs';
import { script, text, tool } from './fake.mjs';

let count = 0;
const reply = (body) => {
  count++;
  const last = body.messages.at(-1).content;
  const turns = body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  const raw = turns.at(-1).content.filter((b) => b.type === 'text').at(-1).text;
  const said = raw.replace(/^\[[^\]]*\]\s*/, '');
  const answered = last.find((b) => b.type === 'tool_result');
  const given = answered ? (typeof answered.content === 'string' ? answered.content : answered.content.map((b) => b.text ?? '').join('')) : '';
  const after = Boolean(answered) && !last.some((b) => b.type === 'text');
  writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said, brackets: /^\[([^\]]*)\]/.exec(raw)?.[1] ?? '', given: given.slice(0, 400), system: JSON.stringify(body.system).includes('Some messages say \\"text chat\\"') }));
  if (/^switch to text$/.test(said)) return after ? text('Text chat is on. Type away.')(body) : tool('set_sound', { text_chat: true })(body);
  if (/^back to voice$/.test(said)) return after ? text('Back to talking.')(body) : tool('set_sound', { text_chat: false })(body);
  if (/^unmute$/.test(said)) return after ? text('You can hear me again.')(body) : tool('set_sound', { voice: true })(body);
  if (/^long$/.test(said)) return text('Here is the longer answer you asked for. It has a first part that sets things out plainly. Then a second part that goes into the reasons, one after another, at some length. And it ends with what to do next, so that it runs over several lines of the chat.')(body);
  return text('You said: ' + said + '.')(body);
};
for (let i = 0; i < 80; i++) script.push(reply);
