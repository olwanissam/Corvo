/* The pretend model for the tour checks. It asks for a tour, then speaks of each item the tool result lists, with its marker. */
import { writeFileSync } from 'node:fs';
import { script, text, tool } from './fake.mjs';

const sse = (events) => new Response(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const both = (words, name, input) => (body) =>
  sse([
    { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2, 10), name, input: {} } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 50 } },
    { type: 'message_stop' },
  ]);

let count = 0;
const reply = (body) => {
  count++;
  const last = body.messages.at(-1).content;
  /* The newest thing the user said, which on a second request is one turn further back. */
  const turns = body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  const said = turns.at(-1).content.filter((b) => b.type === 'text').at(-1).text;
  const answered = last.find((b) => b.type === 'tool_result');
  writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said: said.replace(/^\[[^\]]*\]\s*/, '') }));
  const given = answered ? (typeof answered.content === 'string' ? answered.content : answered.content.map((b) => b.text ?? '').join('')) : '';
  if (/walk me through my ideas$/.test(said)) {
    if (!answered || last.some((b) => b.type === 'text')) return tool('show_screen', { screen: 'ideas', tour: 'all', asked: true })(body);
    const items = [...given.matchAll(/^\[\[([\w-]+)\]\] (.*)$/gm)];
    return text('Here are your ideas. ' + items.map(([, id, about]) => '[[' + id + ']] This one is ' + about.split(' ').slice(0, 2).join(' ') + ', and it is worth a closer look some day.').join(' ') + ' That is all of them.')(body);
  }
  if (/show them without talking$/.test(said)) {
    if (!answered || last.some((b) => b.type === 'text')) return tool('show_screen', { screen: 'ideas', tour: 'all', asked: true })(body);
    return text('Here they are.')(body);
  }
  if (/scroll down$/.test(said)) return both('Scrolling down.', 'scroll_screen', { direction: 'down' })(body);
  if (/scroll to the top$/.test(said)) return both('Back to the top.', 'scroll_screen', { direction: 'top' })(body);
  return text('Okay.')(body);
};
for (let i = 0; i < 80; i++) script.push(reply);
