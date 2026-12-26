/* A pretend model for the ideas checks. "own <screen>": opens that screen by its own choice, as after a change. "show <screen>": opens it as asked. Anything else: a short spoken answer. */
import { writeFileSync } from 'node:fs';
import { script, text } from './fake.mjs';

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
  const turns = body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  const said = turns.at(-1).content.filter((b) => b.type === 'text').at(-1).text.replace(/^\[[^\]]*\]\s*/, '');
  const answered = last.find((b) => b.type === 'tool_result');
  if (process.env.SEEN_LOG) writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said }));
  if (answered && !last.some((b) => b.type === 'text')) return text('Done.')(body);
  const own = /^own (\w+)$/.exec(said);
  if (own) return both('I have put it there.', 'show_screen', { screen: own[1], asked: false })(body);
  const showing = /^show (\w+)$/.exec(said);
  if (showing) return both('Here it is.', 'show_screen', { screen: showing[1], asked: true })(body);
  return text('Mm, that is fine by me.')(body);
};
for (let i = 0; i < 80; i++) script.push(reply);
