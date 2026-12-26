/* The pretend model for the To consider checks. It notes, writes to and plans ideas when told in set words, loads one for discussion, tours and points. What it was shown with each message is written to SEEN_LOG. */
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
  const blocks = turns.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text);
  const said = blocks.at(-1).replace(/^\[[^\]]*\]\s*/, '');
  const stamp = /^\[([^\]]*)\]/.exec(blocks.at(-1))?.[1] ?? '';
  const answered = last.find((b) => b.type === 'tool_result');
  const given = answered ? (typeof answered.content === 'string' ? answered.content : answered.content.map((b) => b.text ?? '').join('')) : '';
  const after = Boolean(answered) && !last.some((b) => b.type === 'text');
  /* Everything this conversation has been shown, to find the idea in discussion; and what came with this message alone. */
  const everything = body.messages.filter((m) => m.role === 'user').flatMap((m) => m.content.filter((b) => b.type === 'text').map((b) => b.text)).join('\n');
  const loaded = [...everything.matchAll(/In discussion, loaded from the To consider board[^\n]*\n\[([0-9a-f]+)\]/g)].at(-1)?.[1];
  writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said, stamp, model: body.model, effort: body.output_config?.effort, messages: body.messages.length, given: given.slice(0, 1500), shown: blocks.slice(0, -1).join('\n').slice(0, 30000), loaded: loaded ?? null, tools: body.tools.map((t) => t.name) }));

  const touring = /^tour (\w+)$/.exec(said);
  if (touring) {
    if (!answered || last.some((b) => b.type === 'text')) return tool('show_screen', { screen: touring[1], tour: 'all', asked: true })(body);
    const items = [...given.matchAll(/^\[\[([\w-]+)\]\] /gm)];
    return text('Here we go. ' + items.map(([, id], index) => '[[' + id + ']] Number ' + (index + 1) + ' is this one here, and there is a little more to say about it than that.').join(' ') + ' That is all.')(body);
  }
  const pointing = /^point (\w+) ([\w-]+)$/.exec(said);
  if (pointing) return both('Here it is.', 'show_screen', { screen: pointing[1], id: pointing[2], asked: true })(body);
  const noting = /^I have been thinking I could (.+)$/.exec(said);
  if (noting) return after ? text('That is on your board now.')(body) : tool('set_idea', { title: noting[1].replace(/^./, (c) => c.toUpperCase()), note: 'I have been thinking I could ' + noting[1] })(body);
  const adding = /^add to ([0-9a-f]+): (.+)$/.exec(said);
  if (adding) return after ? text('Added.')(body) : tool('set_idea', { id: adding[1], note: adding[2] })(body);
  if (/^it is a weekend stall/.test(said)) {
    return after
      ? text('I have written that down. The open question is where you would bake.')(body)
      : tool('set_idea', { id: loaded, what: 'A weekend stall selling sourdough and flatbread at the local market, run by one person.', why: 'It would test whether baking could pay before any shop is rented.', questions: ['Where would the bread be baked?', 'What does a market pitch cost?'], decided: ['Start with two kinds of bread only.'] })(body);
  }
  if (/^at home, in my own oven$/.test(said)) {
    return after ? text('Home oven it is.')(body) : tool('set_idea', { id: loaded, questions: ['What does a market pitch cost?'], decided: ['Bake at home to begin with.'] })(body);
  }
  if (/^let us make it a project$/.test(said)) {
    return after
      ? text('It is a project now, with five tasks in three phases.')(body)
      : tool('set_idea', { id: loaded, tasks: [{ text: 'Ask the market what a pitch costs', phase: 'Research' }, { text: 'Price flour for a month', phase: 'Research' }, { text: 'Bake a trial batch of forty loaves', phase: 'Trial' }, { text: 'Book a pitch for one Saturday', phase: 'Trial' }, { text: 'Decide whether to carry on', phase: 'Review' }] })(body);
  }
  const relating = /^relate ([0-9a-f]+) to ([0-9a-f]+)$/.exec(said);
  if (relating) return after ? text('Tied together.')(body) : tool('set_idea', { id: relating[1], related: [{ id: relating[2], how: 'the same customers' }] })(body);
  const dropping = /^drop ([0-9a-f]+)$/.exec(said);
  if (dropping) return after ? text('Dropped.')(body) : tool('set_idea', { id: dropping[1], dropped_because: 'No time for it this year.' })(body);
  const reading = /^read ([0-9a-f]+)$/.exec(said);
  if (reading) return after ? text('I have read it.')(body) : tool('get_idea', { id: reading[1] })(body);
  const loading = /^let us discuss ([0-9a-f]+)$/.exec(said);
  if (loading) return both('Let us think it through.', 'show_screen', { screen: 'discuss', id: loading[1], asked: true })(body);
  if (/^what is on my plate$/.test(said)) return text(/Left untouched for \d+ days: \[[0-9a-f]+\]/.test(everything) ? 'One thing has been sitting a while. Grow it or let it go?' : 'Nothing is waiting.')(body);
  return text('Okay.')(body);
};
for (let i = 0; i < 120; i++) script.push(reply);
