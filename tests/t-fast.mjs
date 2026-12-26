/* A reply said along with a screen call takes one request, not two; and the conversation stays well formed around it. */
import { requests, script, state, text, tool } from './fake.mjs';
import { readFileSync, existsSync } from 'node:fs';
const APP = process.env.APP;
const { think } = await import(`${APP}/server/mind.ts`);
const { store } = await import(`${APP}/server/store.ts`);

let failed = 0;
const check = (label, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
/** One message from the model: words, then any number of tool calls. */
const both = (words, ...calls) => (body) => sse([
  { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
  ...(words ? [{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } }, { type: 'content_block_stop', index: 0 }] : []),
  ...calls.flatMap(([name, input], i) => [
    { type: 'content_block_start', index: i + 1, content_block: { type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name, input: {} } },
    { type: 'content_block_delta', index: i + 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: i + 1 },
  ]),
  { type: 'message_delta', delta: { stop_reason: calls.length ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } },
  { type: 'message_stop' },
]);
const chats = () => requests.filter((r) => r.kind === 'chat');
const usageLines = () => (existsSync(`${APP}/data/usage.jsonl`) ? readFileSync(`${APP}/data/usage.jsonl`, 'utf8').split('\n').filter(Boolean).length : 0);
const PAGE = { voice: true, hears: true, wake: 'off' };
const ask = async (words, options = {}) => {
  const events = [];
  let reply = '';
  const before = chats().length;
  await think(words, options.origin ?? 'assistant', (d) => (reply += d), { screen: true, page: PAGE, onEvent: (e) => events.push(e), ...options });
  return { reply, events, requests: chats().length - before };
};
/** Whether a conversation is one the API accepts: turns alternate, and every tool call is answered at the start of the very next turn. */
function wellFormed(messages) {
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (i > 0 && messages[i - 1].role === m.role) return `two ${m.role} turns in a row at ${i}`;
    if (i === 0 && m.role !== 'user') return 'does not start with the user';
    const prev = messages[i - 1];
    const owed = prev && prev.role === 'assistant' && Array.isArray(prev.content) ? prev.content.filter((b) => b.type === 'tool_use').map((b) => b.id) : [];
    const blocks = Array.isArray(m.content) ? m.content : [];
    const given = blocks.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id);
    if (m.role === 'user') {
      if (owed.join() !== given.join()) return `turn ${i} answers [${given}] but [${owed}] was called`;
      const firstOther = blocks.findIndex((b) => b.type !== 'tool_result');
      if (firstOther >= 0 && blocks.slice(firstOther).some((b) => b.type === 'tool_result')) return `turn ${i} has a tool result after other content`;
    }
  }
  return messages.at(-1).role === 'user' ? '' : 'does not end with the user';
}
const lastUser = () => chats().at(-1).body.messages.at(-1).content;
const words = (content) => content.filter((b) => b.type === 'text').map((b) => b.text);

console.log('== said with the call');
script.push(both("Here's your activity log.", ['show_screen', { screen: 'activity', asked: true }]));
const lines = usageLines();
let r = await ask('open the activity log');
check('one request, not two', r.requests === 1, `${r.requests}`);
check('the words are the whole reply', r.reply === "Here's your activity log.", r.reply);
check('the screen was opened', r.events.some((e) => e.type === 'control' && e.open === 'activity' && e.asked === true), JSON.stringify(r.events));
check('and the one request is in the usage log', usageLines() === lines + 1, `${usageLines() - lines}`);

console.log('\n== the next message');
script.push(text('You are welcome.'));
r = await ask('thanks');
check('one request', r.requests === 1);
let body = chats().at(-1).body;
check('the conversation is well formed', wellFormed(body.messages) === '', wellFormed(body.messages));
let content = lastUser();
check('the screen call is answered first, then the new message, in one turn', content[0].type === 'tool_result' && /The Activity screen is open\./.test(JSON.stringify(content[0].content)) && /\] thanks$/.test(words(content).at(-1)), JSON.stringify(content.map((b) => b.type)));
check('what was sent before is untouched', JSON.stringify(body.messages.slice(0, 2)) === JSON.stringify(chats().at(-2).body.messages.concat([{ role: 'assistant', content: body.messages[1].content }]).slice(0, 2)));

console.log('\n== when the call fails');
script.push(both('Here is that task.', ['show_screen', { screen: 'today', id: 'nope', asked: true }]), text('I could not find that task.'));
r = await ask('show me the dentist task');
check('he is asked again', r.requests === 2, `${r.requests}`);
check('and says what went wrong after what he had said', r.reply === 'Here is that task. I could not find that task.', r.reply);

console.log('\n== when nothing was said first');
script.push(tool('show_screen', { screen: 'ideas', asked: true }), text('Your ideas are up.'));
r = await ask('open ideas');
check('the second request is made as before', r.requests === 2 && r.reply === 'Your ideas are up.', `${r.requests} ${r.reply}`);

console.log('\n== with another tool in the same turn');
script.push(both('Added, and here it is.', ['add_item', { kind: 'task', text: 'Buy stamps', time: null, date: null, repeat: null, important: null }], ['show_screen', { screen: 'today', asked: false }]), text('It is on your list.'));
r = await ask('add buy stamps');
check('the second request is made: the other tool has something to report', r.requests === 2 && store.list().some((i) => i.text === 'Buy stamps'), `${r.requests}`);

console.log('\n== on Telegram, where there is no screen');
script.push(both('Here you go.', ['show_screen', { screen: 'usage', asked: true }]), text('I can only do that on the screen.'));
r = await ask('open usage', { origin: 'telegram', screen: false });
check('the call fails and he is asked again', r.requests === 2 && /only do that on the screen/.test(r.reply), `${r.requests}`);

console.log('\n== a turn cut off while joined to waiting results');
script.push(both('Here are your ideas.', ['show_screen', { screen: 'ideas', asked: true }]));
r = await ask('open my ideas');
check('(a reply that ended on its call)', r.requests === 1);
script.push(async (b) => (await sleep(1500), text('A slow answer.')(b)), text('The second answer.'));
const slow = ask('tell me something slowly').catch((e) => e);
await sleep(300);
r = await ask('never mind, what day is it');
await slow;
body = chats().at(-1).body;
content = lastUser();
check('the conversation is still well formed', wellFormed(body.messages) === '', wellFormed(body.messages));
check('the waiting result is there once, with only the newer message after it', content.filter((b) => b.type === 'tool_result').length === 1 && words(content).filter((w) => /^\[\d{4}|^\[[A-Z][a-z]{2} /.test(w) || /\] /.test(w)).every((w) => !/tell me something slowly$/.test(w)) && /what day is it$/.test(words(content).at(-1)), JSON.stringify(words(content).map((w) => w.slice(0, 70))));
check('and the model is told what was cut off', words(content).some((w) => /^\[Just before this the user said: "tell me something slowly"/.test(w)));

console.log('\n== a turn that fails while joined to waiting results');
script.push(both('Here is your memory.', ['show_screen', { screen: 'memory', asked: true }]));
await ask('open memory');
state.fail = 'boom';
const error = await ask('this one fails').catch((e) => e);
state.fail = null;
check('(the request failed)', error instanceof Error);
script.push(text('Back again.'));
r = await ask('are you there');
body = chats().at(-1).body;
content = lastUser();
check('the conversation is well formed afterwards', wellFormed(body.messages) === '', wellFormed(body.messages));
check('with nothing left of the failed message', !JSON.stringify(content).includes('this one fails') && /are you there$/.test(words(content).at(-1)) && content[0].type === 'tool_result');

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
