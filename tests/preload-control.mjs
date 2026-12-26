/*
 * The pretend model for the app-control checks, and a side door on port 5196 for seeding things and for a message
 * arriving from Telegram. Each reply is chosen by what the user said.
 */
import { createServer } from 'node:http';
import { script, text, tool } from './fake.mjs';

const APP = process.env.APP;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let plan = [];
/** The id in the result of the tool call just made ("Remembered, with id abc."), or one written in the message ("id:abc"). */
const lastResult = (body) => {
  const parts = body.messages.at(-1).content;
  const result = Array.isArray(parts) ? parts.find((p) => p.type === 'tool_result') : null;
  return typeof result?.content === 'string' ? result.content : JSON.stringify(result?.content ?? '');
};
const idIn = (words) => /\bid[: ]\s*([a-z0-9-]+)/i.exec(words)?.[1] ?? /"id":"([a-z0-9-]+)"/i.exec(words)?.[1] ?? '';
const show = (screen, asked, id) => (body) => tool('show_screen', { screen, asked, ...(id !== undefined && { id: typeof id === 'function' ? id(body) : id }) })(body);
const sound = (input) => tool('set_sound', input);
/** Says back what the last tool call returned, so a check can read it off the page. */
const echo = (body) => text(lastResult(body).slice(0, 400))(body);

const reply = async (body) => {
  const message = body.messages.at(-1);
  const parts = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;
  const fresh = !parts.some((p) => p.type === 'tool_result');
  const said = (parts.filter((p) => p.type === 'text').map((p) => p.text).at(-1) ?? '').replace(/^\[[^\]]*\]\s*/, '');
  if (fresh) {
    const screen = /\bopen (home|today|discuss|history|activity|memory|jobs|ideas|usage|voice|news)\b/i.exec(said)?.[1]?.toLowerCase();
    const id = idIn(said);
    if (/close that/i.test(said)) plan = [show('home', true), text('Closed.')];
    else if (/slow idea/i.test(said)) plan = [tool('remember', { kind: 'feature', text: 'A slow idea: a pomodoro timer on the Today board.' }), async (b) => (await sleep(2500), show('ideas', false, (x) => idIn(lastResult(x)))(b)), text('Saved, and it is on your Ideas screen.')];
    else if (/save an idea/i.test(said)) plan = [tool('remember', { kind: 'feature', text: 'A habit tracker: a card that counts streaks for daily habits.' }), show('ideas', false, (b) => idIn(lastResult(b))), text('Saved, and here it is.')];
    else if (/add a task and show/i.test(said)) plan = [tool('add_item', { kind: 'task', text: 'Restring the guitar', time: null, date: null, repeat: null, important: null }), show('today', true, (b) => idIn(lastResult(b))), text('Added, and there it is.')];
    else if (screen) plan = [show(screen, true, id || undefined), echo];
    else if (/go quiet/i.test(said)) plan = [sound({ voice: false }), echo];
    else if (/speak again/i.test(said)) plan = [sound({ voice: true }), echo];
    else if (/stop listening completely/i.test(said)) plan = [sound({ microphone: false, wake_word: false }), echo];
    else if (/stop listening/i.test(said)) plan = [sound({ microphone: false }), echo];
    else if (/start listening/i.test(said)) plan = [sound({ microphone: true }), text('I am listening.')];
    else if (/wake word on/i.test(said)) plan = [sound({ wake_word: true }), echo];
    else if (/wake word off/i.test(said)) plan = [sound({ wake_word: false }), echo];
    else if (/long idea (\d+)/i.test(said)) plan = [tool('remember', { kind: 'feature', text: 'x'.repeat(Number(/long idea (\d+)/i.exec(said)[1])) }), echo];
    else if (/long fact (\d+)/i.test(said)) plan = [tool('remember', { kind: 'about', text: 'y'.repeat(Number(/long fact (\d+)/i.exec(said)[1])) }), echo];
    else if (/lengthen (\S+) to (\d+)/i.test(said)) plan = [tool('update_memory', { id: /lengthen (\S+) to/i.exec(said)[1], text: 'z'.repeat(Number(/to (\d+)/i.exec(said)[1])) }), echo];
    else plan = [text(`You said: ${said.slice(0, 120)}.`)];
    await sleep(300);
  }
  return (plan.shift() ?? text('Done.'))(body);
};
for (let i = 0; i < 600; i++) script.push(reply);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/telegram') {
      const { think } = await import(`${APP}/server/mind.ts`);
      let said = '';
      await think(url.searchParams.get('text'), 'telegram', (delta) => (said += delta), { wait: true });
      return res.end(said);
    }
    if (url.pathname === '/seed') {
      const { topics } = await import(`${APP}/server/topics.ts`);
      const { applications } = await import(`${APP}/server/applications.ts`);
      const { memory } = await import(`${APP}/server/memory.ts`);
      const { store } = await import(`${APP}/server/store.ts`);
      await Promise.all([topics.ready, applications.ready, memory.ready, store.ready]);
      const topic = topics.add({ title: 'How wake words are trained', note: 'For a Hey Corvo model.', results: [{ title: 'openWakeWord', url: 'https://example.com/oww' }] });
      const other = topics.add({ title: 'Guitar chord detection', note: 'Chroma features.', results: [] });
      const found = applications.add({ company: 'Acme', role: 'Backend engineer', url: 'https://example.com/acme', posting: 'Build things.', resume: '', note: '', status: 'found' }, 'assistant');
      const applied = applications.add({ company: 'Globex', role: 'Platform engineer', url: 'https://example.com/globex', posting: 'Run things.', resume: '# Name\n\n## Experience\n- Did things', note: 'Hello.', status: 'applied' }, 'assistant');
      const fact = memory.add('about', 'Plays the guitar.');
      const idea = memory.add('feature', 'A guitar tuner in the browser.');
      for (let i = 0; i < 14; i++) memory.add('about', `Filler fact number ${i + 1}, to make the list long enough to scroll.`);
      const last = memory.add('preference', 'Prefers short answers.');
      const items = [];
      for (let i = 0; i < 9; i++) items.push(store.add({ kind: 'task', text: `Task number ${i + 1}` }, 'screen'));
      return res.end(JSON.stringify({ topic: topic.id, other: other.id, found: found.id, applied: applied.id, fact: fact.id, idea: idea.id, last: last.id, task: items.at(-1).id }));
    }
    res.statusCode = 404;
    res.end('no such door');
  } catch (error) {
    res.statusCode = 500;
    res.end(String(error?.stack ?? error));
  }
}).listen(5196, '127.0.0.1');
