/* The server's side of the assistant's hand, with the pretend model and a pretend page that answers. */
import { requests, script, state, text, tool } from './fake.mjs';

const APP = process.env.APP;
const { think } = await import(APP + '/server/mind.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { hands } = await import(APP + '/server/hands.ts');
const SYSTEM_PROMPT = (await import(APP + '/server/persona.ts')).instructions();

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 460) + ']' : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, tries = 100, gap = 20) => { for (let i = 0; i < tries && !ok(); i++) await sleep(gap); return ok(); };

/* A page that does as it is told and says so. */
let asked = [];
let pageSays = (change) => ({ ok: true, text: 'Pressed ' + change.press?.id + '.' });
const onPage = { origin: 'assistant', heard: '', pages: [], control: () => {}, ask: async (change) => { asked.push(change); return pageSays(change); }, page: { voice: true, hears: true, wake: 'off' } };
const run = async (name, input, as = onPage) => { asked = []; return runTool(name, input, as); };

console.log('== the tools');
let out = await run('press_control', { id: 'guitar-tuner-go', value: 'on', screen: 'guitar' });
check('a press goes to the page with its value, and with the screen to open first', !out.is_error && out.content === 'Pressed guitar-tuner-go.' && JSON.stringify(asked[0]) === '{"open":"guitar","asked":true,"press":{"id":"guitar-tuner-go","value":"on"}}', asked[0]);
out = await run('press_control', { id: 'top/close-guitar' });
check('a plain button needs nothing but its id, and no screen is opened for it', !out.is_error && JSON.stringify(asked[0]) === '{"press":{"id":"top/close-guitar"}}', asked[0]);
out = await run('press_control', { id: 'guitar-play-calls', value: false });
check('true and false are taken as on and off, and numbers as words', asked[0].press.value === 'off' && (await run('press_control', { id: 'guitar-play-tempo', value: 80 })) && asked[0].press.value === '80', asked[0]);
out = await run('press_control', { id: 'x/remove', confirmed: true });
check('the user\'s yes is passed on, and only when it is truly given', asked[0].press.confirmed === true && (await run('press_control', { id: 'x/remove', confirmed: 'yes' })) && asked[0].press.confirmed === undefined);
pageSays = () => ({ ok: false, text: 'No control with the id nope is on the Guitar screen.' });
out = await run('press_control', { id: 'nope' });
check('what the page could not do comes back as a failure, in the page\'s words', out.is_error && out.content === 'No control with the id nope is on the Guitar screen.');
out = await run('press_control', { value: 'on' });
check('no id is refused before the page is asked', out.is_error && asked.length === 0 && /see_controls/.test(out.content), out.content);
out = await run('press_control', { id: 'a', screen: 'kitchen' });
check('a screen that does not exist is refused', out.is_error && asked.length === 0 && /screen must be one of/.test(out.content));
pageSays = (change) => ({ ok: true, text: 'On the Guitar screen, 2 controls: ...' + JSON.stringify(change.see) });
out = await run('see_controls', { screen: 'guitar', within: 'guitar-play' });
check('see_controls asks the page what is in front, within a part when told', !out.is_error && JSON.stringify(asked[0]) === '{"open":"guitar","asked":true,"see":{"within":"guitar-play"}}' && /2 controls/.test(out.content), asked[0]);
out = await run('see_controls', {});
check('and for the whole screen in front when not', JSON.stringify(asked[0]) === '{"see":{}}');
const phone = { origin: 'telegram', heard: '', pages: [] };
check('on Telegram there is no screen to press anything on', (await run('press_control', { id: 'a' }, phone)).is_error && (await run('see_controls', {}, phone)).is_error);
const sent = TOOLS.find((t) => t.name === 'press_control');
check('the model is told the Guitar screen\'s ids in the tool itself', ['guitar-tuner-go', 'guitar-check-go', 'guitar-changes-go', 'guitar-freestyle-go', 'guitar-play-go', 'guitar-check-chord', 'guitar-changes-first', 'guitar-play-tempo', 'guitar-play-calls', 'guitar-aim'].every((id) => sent.description.includes(id)) && sent.input_schema.required.join() === 'id');
check('and in its instructions that words alone press nothing', /Never say that you opened, started, pressed or changed anything on the screen unless a tool call in this same turn did it/.test(SYSTEM_PROMPT) && /press_control/.test(SYSTEM_PROMPT));

console.log('\n== waiting for the page');
const order = [];
let tokens = [];
const first = hands.ask((token) => { order.push('sent 1'); tokens.push(token); });
const second = hands.ask((token) => { order.push('sent 2'); tokens.push(token); });
await sleep(20);
check('the second request is not sent until the first has been answered', order.join() === 'sent 1' && tokens.length === 1, order.join());
check('an answer under the wrong token reaches nobody', hands.answer('nobody', { ok: true, text: 'x' }) === false && hands.answer(undefined, {}) === false);
check('the answer reaches whoever asked', hands.answer(tokens[0], { ok: true, text: ' Pressed. ' }) === true && JSON.stringify(await first) === '{"ok":true,"text":"Pressed."}');
await sleep(20);
check('and then the next is sent', order.join() === 'sent 1,sent 2');
hands.answer(tokens[1], { ok: false });
check('an answer with no words still says whether it worked', JSON.stringify(await second) === '{"ok":false,"text":"It could not be done."}');
check('an answer comes once only', hands.answer(tokens[1], { ok: true, text: 'again' }) === false);
const late = await hands.ask(() => {}, 120);
check('a page that never answers is not taken to have done it', late.ok === false && /did not answer/.test(late.text), late.text);

console.log('\n== in a conversation');
const chats = () => requests.filter((r) => r.kind === 'chat');
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const both = (words, ...calls) => (body) => sse([
  { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } }, { type: 'content_block_stop', index: 0 },
  ...calls.flatMap(([name, input], i) => [
    { type: 'content_block_start', index: i + 1, content_block: { type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name, input: {} } },
    { type: 'content_block_delta', index: i + 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: i + 1 },
  ]),
  { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 50 } },
  { type: 'message_stop' },
]);
/* The page answers each request a moment after it arrives, as a browser would. */
let pageWill = (event) => ({ ok: true, text: 'Did ' + event.press.id + '.' });
const ask = async (words) => {
  const events = [];
  let reply = '';
  const start = chats().length;
  await think(words, 'assistant', (d) => (reply += d), { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => { events.push(e); if (e.type === 'control' && e.token) setTimeout(() => hands.answer(e.token, pageWill(e)), 15); } });
  return { reply, events, requests: chats().length - start };
};
script.length = 0;
script.push(both('Checking your G chord.', ['press_control', { id: 'guitar-check-chord', value: 'G', screen: 'guitar' }], ['press_control', { id: 'guitar-check-go', value: 'on', screen: 'guitar' }]));
let answer = await ask('check my G chord');
const pressed = answer.events.filter((e) => e.type === 'control');
check('"check my G chord" is one request to the model, and two presses sent to the page in order', answer.requests === 1 && answer.reply === 'Checking your G chord.' && pressed.map((e) => e.press.id).join() === 'guitar-check-chord,guitar-check-go' && pressed.every((e) => e.token && e.open === 'guitar'), JSON.stringify({ requests: answer.requests, pressed }));
pageWill = () => ({ ok: false, text: 'Microphone access is blocked for this page.' });
script.push(both('Starting the tuner.', ['press_control', { id: 'guitar-tuner-go', value: 'on' }]), text('I could not start it: the microphone is blocked.'));
answer = await ask('start the tuner');
const told = chats().at(-1).body.messages.at(-1).content.find((b) => b.type === 'tool_result');
check('when the page says it failed, the model is asked again and told why', answer.requests === 2 && told.is_error === true && JSON.stringify(told.content).includes('Microphone access is blocked') && /could not start it/.test(answer.reply), JSON.stringify({ requests: answer.requests, told }));
pageWill = () => ({ ok: true, text: 'On the Guitar screen, 30 controls: ...' });
script.push(tool('see_controls', { screen: 'guitar' }), text('The tempo is set to 60.'));
answer = await ask('what is the tempo set to');
check('looking at the controls is followed by the answer', answer.requests === 2 && answer.reply === 'The tempo is set to 60.');

console.log('\n== spoken over while the page is being waited for');
/* As it happened: the user spoke over a reply whose presses the page had not answered, twice, and every message after that was refused. */
const turn = (words, onEvent = () => {}, more = {}) => {
  let reply = '';
  const events = [];
  const done = think(words, 'assistant', (d) => (reply += d), { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => { events.push(e); onEvent(e); }, ...more }).then(() => ({ reply, events }), (error) => ({ reply, events, error }));
  return { done, events };
};
const sentTo = (events) => events.filter((e) => e.type === 'control' && e.token);
const checkEm = () => both('Checking your E minor. Pick each string in turn.', ['press_control', { id: 'guitar-check-chord', value: 'Em', screen: 'guitar' }], ['press_control', { id: 'guitar-check-go', value: 'on', screen: 'guitar' }]);
const refusedBefore = state.misshapen ?? 0;
script.length = 0;
script.push(checkEm(), checkEm(), checkEm());
const one = turn('let us try the E minor chord');
await until(() => sentTo(one.events).length === 1);
/* The page says nothing: the user is talking, and their next message cuts this reply. */
const cutAt = Date.now();
const two = turn('I have my guitar with me', () => {}, { spokenOver: 'Checking your E minor.' });
const cutOne = await one.done;
check('a reply cut while it waits for the page ends at once, not when the page gives up', cutOne.error !== undefined && sentTo(one.events).length === 1 && Date.now() - cutAt < 1500, cutOne.error?.name + ' after ' + (Date.now() - cutAt) + ' ms, ' + sentTo(one.events).length + ' sent');
await until(() => sentTo(two.events).length === 1, 60);
check('and the next reply\'s first press goes to the page straight away, not behind the dead ones', sentTo(two.events).length === 1 && sentTo(two.events)[0].press.id === 'guitar-check-chord', sentTo(two.events).length);
const three = turn('okay start it', (e) => e.type === 'control' && e.token && setTimeout(() => hands.answer(e.token, { ok: true, text: 'Did ' + e.press.id + '.' }), 15), { spokenOver: '' });
await two.done;
const third = await three.done;
check('the third try reaches the page and is done', !third.error && third.reply === 'Checking your E minor. Pick each string in turn.' && sentTo(three.events).length === 2, third.error?.message ?? sentTo(three.events).length);
const saidOfCut = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
check('it is told the cut reply pressed nothing, so it presses again', /cut off/.test(saidOfCut) && !/press_control[^.]*which returned/.test(saidOfCut), saidOfCut.slice(0, 300));
/* Long enough for anything left over from the cut replies to turn up. */
await sleep(400);
script.push(text('It is listening.'));
const after = await turn('can you check it again').done;
check('and the message after that is answered: nothing from the cut replies is left in the conversation', !after.error && after.reply === 'It is listening.' && (state.misshapen ?? 0) === refusedBefore, after.error?.message ?? after.reply);

console.log('\n== the page has gone');
const gone = new AbortController();
script.push(both('Starting the tuner.', ['press_control', { id: 'guitar-tuner-go', value: 'on' }]), text('I could not reach the page.'));
const lost = turn('start the tuner', () => {}, { gone: gone.signal });
await until(() => sentTo(lost.events).length === 1);
const before = Date.now();
gone.abort();
const lostDone = await lost.done;
const toldGone = chats().at(-1).body.messages.at(-1).content.find((b) => b.type === 'tool_result');
check('when the page stops listening to a reply, its press is given up at once and reported as not done', Date.now() - before < 1500 && toldGone?.is_error === true && /cut off/.test(JSON.stringify(toldGone.content)), JSON.stringify(toldGone)?.slice(0, 200));
check('and the conversation is still in order', !lostDone.error && (state.misshapen ?? 0) === refusedBefore, lostDone.error?.message ?? '');

console.log('\n== a start that waited for the end of a reply that was spoken over');
script.push(both('Starting the tuner.', ['press_control', { id: 'guitar-tuner-go', value: 'on' }]), text('Starting it now.'));
pageWill = () => ({ ok: true, text: '"Tuner: start listening" (guitar-tuner-go) will start listening the moment you stop speaking, so end your reply now, in one short sentence. Your own microphone is closed while it listens.' });
await ask('start the tuner');
const again = await turn('yes go on', () => {}, { spokenOver: 'Starting' }).done;
const note = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
check('the model is told that what waited for it to stop speaking was never started', !again.error && /was not started/.test(note) && /guitar-tuner-go/.test(note), note.slice(0, 400));
script.push(text('Fine.'));
await turn('never mind', () => {}, { spokenOver: 'Starting' }).done;
const noteAfter = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
check('and only once', !/was not started/.test(noteAfter), noteAfter.slice(0, 200));

console.log('\n== a conversation the model refuses');
script.length = 0;
state.fail = 'messages.4.content.1: unexpected `tool_use_id` found in `tool_result` blocks: toolu_x.';
const refusedTurn = await turn('hello').done;
state.fail = null;
script.push(text('Hello again.'));
const fresh = await turn('hello').done;
check('a conversation refused for its shape is started afresh, so the next message is answered', refusedTurn.error !== undefined && !fresh.error && fresh.reply === 'Hello again.' && chats().at(-1).body.messages.length === 1, chats().at(-1).body.messages.length);
check('no request left the machine', requests.every((r) => r.kind), requests.length + ' requests captured');

console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED');
process.exit(failed === 0 ? 0 : 1);
