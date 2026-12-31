/* The pretend model for the checks of the assistant's hand. "press a=on; b=G on guitar" works those controls in order ("press! x" with the user's yes), "see [within] [on screen]" lists them. Otherwise the pretend model for the habit checks: the named-parts one, and it marks two habits when told. "tour <screen>" asks for a tour and then speaks of each item with its marker; "point <screen> <id>" points at one thing. */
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

const many = (words, calls) => (body) =>
  sse([
    { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } },
    { type: 'content_block_stop', index: 0 },
    ...calls.flatMap(([name, input], i) => [
      { type: 'content_block_start', index: i + 1, content_block: { type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2, 10), name, input: {} } },
      { type: 'content_block_delta', index: i + 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
      { type: 'content_block_stop', index: i + 1 },
    ]),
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
  const given = answered ? (typeof answered.content === 'string' ? answered.content : answered.content.map((b) => b.text ?? '').join('')) : '';
  writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said, given: given.slice(0, 700) }));
  const pressing = /^press(!?) (.+?)(?: on (\w+))?$/.exec(said);
  if (pressing) {
    if (answered && !last.some((b) => b.type === 'text')) return text('It did not work.')(body);
    return many('On it.', pressing[2].split(';').map((one) => { const [id, value] = one.trim().split('='); return ['press_control', { id, ...(value !== undefined && { value }), ...(pressing[3] && { screen: pressing[3] }), ...(pressing[1] && { confirmed: true }) }]; }))(body);
  }
  const seeing = /^see(?: ([\w/-]+))?(?: on (\w+))?$/.exec(said);
  if (seeing && !(seeing[1] === 'on')) return answered && !last.some((b) => b.type === 'text') ? text('I see them.')(body) : tool('see_controls', { ...(seeing[1] && { within: seeing[1] }), ...(seeing[2] && { screen: seeing[2] }) })(body);
  const touring = /^tour (\w+)$/.exec(said);
  if (touring) {
    if (!answered || last.some((b) => b.type === 'text')) return tool('show_screen', { screen: touring[1], tour: 'all', asked: true })(body);
    const items = [...given.matchAll(/^\[\[([\w-]+)\]\] /gm)];
    /* Each is spoken of under a number, so the test can tell from the subtitle which one he is on. */
    return text('Here we go. ' + items.map(([, id], index) => '[[' + id + ']] Number ' + (index + 1) + ' is this part here, and there is a little more to say about it than that.').join(' ') + ' That is all.')(body);
  }
  const pointing = /^point (\w+) ([\w-]+)$/.exec(said);
  if (pointing) return both('Here it is.', 'show_screen', { screen: pointing[1], id: pointing[2], asked: true })(body);
  if (/^I did my duolingo$/.test(said)) return answered && !last.some((b) => b.type === 'text') ? text('Marked your Duolingo.')(body) : tool('log_habit', { id: 'duo001' })(body);
  if (/^I played guitar$/.test(said)) return answered && !last.some((b) => b.type === 'text') ? text('Marked your guitar.')(body) : tool('log_habit', { id: 'gtr001' })(body);
  const back = answered && !last.some((b) => b.type === 'text');
  /* A new version of one document, with a paragraph changed and one added: "rewrite <id>". */
  const rewriting = /^rewrite (\w+)$/.exec(said);
  if (rewriting) return back ? text('I made the second paragraph firmer and added a line asking for a visit.')(body) : tool('write_document', { id: rewriting[1], text: 'Dear landlord,\n\nThe heating has now been broken for nine days.\n\nIt has been cold for a week.\n\nPlease send someone before Friday.\n\nYours,\nA. Tenant' })(body);
  if (/practise speaking Spanish/.test(said)) return back ? text('¡Claro! ¿Cómo estás hoy?')(body) : tool('practise_language', { start: true })(body);
  if (/enough Spanish practice/.test(said)) return back ? text('Back to English. Nicely done.')(body) : tool('practise_language', { start: false, minutes: 3, corrections: [{ said: 'yo soy cansado', better: 'estoy cansado', why: 'estar for how you feel' }], words: [{ word: 'la bufanda', english: 'the scarf' }] })(body);
  if (/^scroll down$/.test(said)) return both('Scrolling down.', 'scroll_screen', { direction: 'down' })(body);
  return text('Okay.')(body);
};
for (let i = 0; i < 80; i++) script.push(reply);
