/* The pretend model for the shown-by-itself checks: as for the named parts, and also "show <screen>", "scroll <direction>" and "press <id> [value]". The pretend model for the named-parts checks. "tour <screen>" asks for a tour and then speaks of each item with its marker; "point <screen> <id>" points at one thing; "parts <screen> <id,id>" shows several parts together. */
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
  const turns = body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  const whole = turns.at(-1).content.filter((b) => b.type === 'text').at(-1).text;
  const said = whole.replace(/^\[[^\]]*\]\s*/, '');
  /* What the message was stamped with: the time, and what the page said of itself. */
  const stamp = /^\[([^\]]*)\]/.exec(whole)?.[1] ?? '';
  const answered = last.find((b) => b.type === 'tool_result');
  const given = answered ? (typeof answered.content === 'string' ? answered.content : answered.content.map((b) => b.text ?? '').join('')) : '';
  writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said, stamp, given: given.slice(0, 300) }));
  const touring = /^tour (\w+)$/.exec(said);
  if (touring) {
    if (!answered || last.some((b) => b.type === 'text')) return tool('show_screen', { screen: touring[1], tour: 'all', asked: true })(body);
    const items = [...given.matchAll(/^\[\[([\w-]+)\]\] /gm)];
    /* Each is spoken of under a number, so the test can tell from the subtitle which one he is on. */
    return text('Here we go. ' + items.map(([, id], index) => '[[' + id + ']] Number ' + (index + 1) + ' is this part here, and there is a little more to say about it than that.').join(' ') + ' That is all.')(body);
  }
  /* A result that comes alone is answered; one that arrives joined to the next message is not what that message is about. */
  if (answered && !last.some((b) => b.type === 'text')) return text('Done.')(body);
  const pointing = /^point (\w+) ([\w-]+)$/.exec(said);
  if (pointing) return both('Here it is.', 'show_screen', { screen: pointing[1], id: pointing[2], asked: true })(body);
  const several = /^parts (\w+) ([\w,-]+)$/.exec(said);
  if (several) return both('Here they are.', 'show_screen', { screen: several[1], parts: several[2].split(','), asked: true })(body);
  const showing = /^show (\w+)$/.exec(said);
  if (showing) return both('Here it is.', 'show_screen', { screen: showing[1], asked: true })(body);
  const scrolling = /^scroll (\w+)$/.exec(said);
  if (scrolling) return both('Scrolling.', 'scroll_screen', { direction: scrolling[1] })(body);
  const pressing = /^press ([\w\/-]+)(?: (.+))?$/.exec(said);
  if (pressing) return tool('press_control', { id: pressing[1], ...(pressing[2] && { value: pressing[2] }) })(body);
  return text('Okay.')(body);
};
for (let i = 0; i < 80; i++) script.push(reply);
