/*
 * The pretend model for the speech carry-over and animation checks. It keeps the text of every user turn it is sent,
 * so a check can read exactly what reached the model. A message with "slowly" in it adds a task at once and then
 * takes fifteen seconds over its answer, which leaves time to speak again before a word of it is heard.
 */
import { writeFileSync } from 'node:fs';
import { script, text, tool } from './fake.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = process.env.SEEN_LOG;
const seen = [];
const STORY = 'Here is a long story for you. Once there was a lighthouse keeper who counted ships every single night. One evening the lamp went out, and he had to climb all the way up in the dark. At the top he found a small bird asleep on the lens. He lit the lamp around it and let the bird stay until morning. After that the bird came back every evening at dusk, and the keeper never counted ships alone again.';
let plan = [];

const reply = async (body) => {
  const message = body.messages.at(-1);
  const parts = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;
  const fresh = !parts.some((p) => p.type === 'tool_result');
  if (fresh) {
    const words = parts.filter((p) => p.type === 'text').map((p) => p.text);
    const said = (words.at(-1) ?? '').replace(/^\[[^\]]*\]\s*/, '');
    const note = words.find((w) => /^\[(Just before this|This is the same message again|The user spoke|A sound on the user)/.test(w)) ?? null;
    seen.push({ said, note });
    if (LOG) writeFileSync(LOG, JSON.stringify(seen, null, 1));
    if (note && /same message again|their message again/.test(note)) plan = [text('Here is the answer you were waiting for.')];
    else if (/slowly/i.test(said)) plan = [tool('add_item', { kind: 'task', text: 'Buy milk', time: null, date: null, repeat: null, important: null }), async (b) => (await sleep(15000), text('That took a while. Milk is on your list.')(b))];
    else if (/long story/i.test(said)) plan = [text(STORY)];
    else if (/remember/i.test(said)) plan = [tool('remember', { kind: 'about', text: 'Has a cat called Biscuit.' }), text('I will remember that.')];
    else plan = [async (b) => (await sleep(300), text(`You said: ${said.slice(0, 120)}.`)(b))];
  }
  return (plan.shift() ?? text('Done.'))(body);
};
for (let i = 0; i < 600; i++) script.push(reply);
