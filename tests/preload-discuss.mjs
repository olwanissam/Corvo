/* The pretend model for the checks of a discussion that turns out to be about an idea. It notes an idea, writes its page, searches and saves, and reads an idea, each on set words. What it was shown with each message is written to SEEN_LOG. */
import { writeFileSync } from 'node:fs';
import { script, text, tool } from './fake.mjs';

const sse = (events) => new Response(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const PAGES = [{ title: 'What Cairo watches', url: 'https://example.org/cairo' }, { title: 'Short video trends', url: 'https://example.org/trends' }];
const searchThen = (query, name, input) => (body) =>
  sse([
    { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query }) } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: PAGES.map((page) => ({ type: 'web_search_result', title: page.title, url: page.url, encrypted_content: 'x', page_age: null })) } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2, 10), name, input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: 2 },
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
  const everything = body.messages.filter((m) => m.role === 'user').flatMap((m) => m.content.filter((b) => b.type === 'text').map((b) => b.text)).join('\n');
  const loaded = [...everything.matchAll(/In discussion, loaded from the To consider board[^\n]*\n\[([0-9a-f]+)\]/g)].at(-1)?.[1] ?? null;
  writeFileSync(process.env.SEEN_LOG, JSON.stringify({ count, said, stamp, messages: body.messages.length, given: given.slice(0, 1500), loaded, shown: blocks.join('\n').slice(0, 12000) }));

  const building = /^I want to build (.+)$/.exec(said);
  if (building) return after ? text('It is on your board as a seed. What is it for?')(body) : tool('set_idea', { title: building[1].replace(/^./, (c) => c.toUpperCase()), note: said })(body);
  const about = /^it is about (.+)$/.exec(said);
  if (about) {
    if (!loaded) return text('No idea is in discussion.')(body);
    return after ? text('I have written that on its page.')(body) : tool('set_idea', { id: loaded, what: 'It is about ' + about[1] + '.', why: 'To find out what works.', questions: ['Which comes first?'] })(body);
  }
  if (/^search /.test(said)) return after ? text('I have saved what I found with your idea.')(body) : searchThen(said.replace(/^search /, ''), 'save_to_dig_into', { title: 'Findings on trends', note: 'Comedy and everyday skits lead.' })(body);
  const reading = /^read ([0-9a-f]+)$/.exec(said);
  if (reading) return after ? text('I have it in front of me.')(body) : tool('get_idea', { id: reading[1] })(body);
  const task = /^task (.+)$/.exec(said);
  if (task) return after ? text('Added.')(body) : tool('add_item', { kind: 'task', text: task[1] })(body);
  const keep = /^remember (.+)$/.exec(said);
  if (keep) return after ? text('Noted.')(body) : tool('remember', { kind: 'preference', text: keep[1] })(body);
  const decide = /^on ([0-9a-f]+) decide (.+)$/.exec(said);
  if (decide) return after ? text('Decided.')(body) : tool('set_idea', { id: decide[1], decided: [decide[2]] })(body);
  const letter = /^write a letter to (.+)$/.exec(said);
  if (letter) return after ? text('It is on your screen: a short letter to ' + letter[1] + '.')(body) : tool('write_document', { title: 'Letter to ' + letter[1], text: 'Dear ' + letter[1] + ',\n\nThank you for the book. I read it in two days.\n\nYours,\nA. Person' })(body);
  const shorter = /^shorten ([0-9a-f]+)$/.exec(said);
  if (shorter) return after ? text('Shortened.')(body) : tool('write_document', { id: shorter[1], text: 'Thank you for the book.' })(body);
  const slow = /^take (\d+(?:\.\d+)?) seconds?$/.exec(said);
  if (slow) return new Promise((resolve) => setTimeout(resolve, Number(slow[1]) * 1000)).then(() => text('Here it is, after a wait.')(body));
  return text('Mm.')(body);
};
for (let i = 0; i < 120; i++) script.push(reply);
