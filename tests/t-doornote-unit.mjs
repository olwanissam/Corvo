/* The public door: a word about the page itself, and the day's counts by link. Run against a copy; nothing real is asked. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const V = process.env.TEST_WORK;
const APP = process.env.HELLO_APP ?? process.env.APP ?? `${V}/devw`;
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'pass' : 'FAIL '} ${name}${detail ? `  (${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300)})` : ''}`);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const stamp = Date.now();

async function door(name, port, env = {}) {
  const data = `${V}/hello-data-${name}-${stamp}/`;
  mkdirSync(data, { recursive: true });
  const seen = `${data}seen.jsonl`;
  writeFileSync(seen, '');
  const child = spawn('node', ['--import', `${V}/preload-hello.mjs`, `${APP}/hello/server.ts`], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, HELLO_PORT: String(port), HELLO_DATA: data, HELLO_SEEN: seen, HELLO_ANTHROPIC_API_KEY: 'door-key', ANTHROPIC_API_KEY: 'main-key', TELEGRAM_BOT_TOKEN: 'not-for-the-door', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));
  for (let tries = 0; tries < 50 && !log.includes('public door is on'); tries++) await sleep(100);
  const base = `http://localhost:${port}`;
  const post = async (path, body, { cookie, from = '203.0.113.1', headers = {} } = {}) => {
    const answer = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from, ...(cookie && { Cookie: cookie }), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: answer.status, body: await answer.json().catch(() => ({})), cookie: (answer.headers.get('set-cookie') ?? '').split(';')[0], raw: answer };
  };
  const state = (value) => writeFileSync(`${data}state.json`, JSON.stringify(value));
  const prove = (challenge, bits) => {
    for (let nonce = 0; ; nonce++) {
      const digest = createHash('sha256').update(`${challenge}.${nonce}`).digest();
      let zero = true;
      for (let bit = 0; bit < bits && zero; bit++) if (digest[bit >> 3] & (0x80 >> (bit & 7))) zero = false;
      if (zero) return String(nonce);
    }
  };
  /** A visitor through the door: resolves with their cookie. */
  const visit = async (link, from, more = {}) => {
    const opened = await post('/api/open', { link }, { from });
    const started = await post('/api/start', { link, challenge: opened.body.challenge, nonce: prove(opened.body.challenge, opened.body.bits), zone: 'Europe/Berlin', language: 'en', ...more }, { from });
    return { cookie: started.cookie, started, opened, from };
  };
  const inbox = () => (existsSync(`${data}inbox`) ? readdirSync(`${data}inbox`).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(`${data}inbox/${name}`, 'utf8'))) : []);
  const requests = () => readFileSync(seen, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return { child, data, base, post, state, prove, visit, inbox, requests, log: () => log };
}

const SECRET = 'abcdefghijklmnopqrstuvwx';
const LINK = { id: 'aa11bb22', hash: createHash('sha256').update(SECRET).digest('hex') };
const STATE = { owner: 'Sam Example', brief: 'Sam is a software engineer.', links: [LINK] };
const soon = (days, hour = '14:30') => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T${hour}`;

const OTHER = 'zyxwvutsrqponmlkjihgfedc';
const LINK2 = { id: 'cc33dd44', hash: createHash('sha256').update(OTHER).digest('hex') };
const a = await door('note', 5290);
try {
  a.state({ ...STATE, links: [LINK, LINK2] });
  const spend = () => JSON.parse(readFileSync(`${a.data}spend.json`, 'utf8'));
  const notes = () => a.inbox().filter((entry) => entry.kind === 'feedback');

  console.log('== the day\'s counts, by link');
  const one = await a.visit(SECRET, '203.0.113.10');
  const two = await a.visit(SECRET, '203.0.113.11');
  const three = await a.visit(OTHER, '203.0.113.12');
  check('each conversation begun is counted under the link it came by', JSON.stringify(spend().links) === '{"aa11bb22":{"visits":2,"requests":0},"cc33dd44":{"visits":1,"requests":0}}' && spend().visits === 3, spend().links);
  await a.post('/api/say', { text: 'msg Dana Reyes|dana@example.org|Dana wants to talk about a contract role.' }, one);
  check('and so is each request passed on by the assistant', spend().links.aa11bb22.requests === 1 && spend().links.cc33dd44.requests === 0 && spend().requests === 1, spend().links);
  check('a message alone is not', (await a.post('/api/say', { text: 'Hello there' }, three)).status === 200 && JSON.stringify(spend().links.cc33dd44) === '{"visits":1,"requests":0}', spend().links);
  check('the counts hold numbers and link ids, and no address or name', !/203\.0\.113|Dana|example\.org/.test(JSON.stringify(spend().links)));

  console.log('\n== a word about the page');
  check('nobody without a conversation can leave one', (await a.post('/api/feedback', { rating: 'good' })).status === 401 && notes().length === 0);
  check('it needs a rating', (await a.post('/api/feedback', { rating: 'fine' }, one)).status === 400 && (await a.post('/api/feedback', { words: 'No rating at all.' }, one)).status === 400 && notes().length === 0);
  const rated = await a.post('/api/feedback', { rating: 'good', name: 'Dana Reyes', contact: 'dana@example.org' }, one);
  let note = notes()[0];
  check('a rating is written for the private app at the press, saying what it followed and which link, with no name on it', rated.status === 200 && rated.body.ok === true && notes().length === 1 && JSON.stringify(Object.keys(note).sort()) === '["after","at","id","kind","language","link","rating","words"]' && note.rating === 'good' && note.after === 'message' && note.link === 'aa11bb22' && note.words === '' && /^[0-9a-f]{12}$/.test(note.id), note);
  check('a rating alone cannot be sent twice', (await a.post('/api/feedback', { rating: 'bad' }, one)).status === 429 && notes().length === 1 && notes()[0].rating === 'good');
  const worded = await a.post('/api/feedback', { rating: 'good', words: `  It was   clear in Arabic too. ${'x'.repeat(400)}` }, one);
  note = notes()[0];
  check('what they add goes on the same note, tidied and cut to length', worded.status === 200 && notes().length === 1 && note.id === notes()[0].id && note.words.startsWith('It was clear in Arabic too. xxx') && note.words.length === 300, note.words);
  check('and that is the end of it for this conversation', (await a.post('/api/feedback', { rating: 'good', words: 'One more thing.' }, one)).status === 429 && notes()[0].words.startsWith('It was clear'));
  const plain = await a.post('/api/feedback', { rating: 'bad', words: 'I could not tell what to do first.' }, two);
  note = notes().find((entry) => entry.rating === 'bad');
  check('someone who left nothing can still say how the page was, in one go', plain.status === 200 && note.after === 'nothing' && note.words === 'I could not tell what to do first.' && notes().length === 2, note);
  check('the day counts the notes', spend().feedback === 2, spend().feedback);
  check('a note is not a request, and is not counted as one', spend().requests === 1 && a.inbox().filter((entry) => entry.kind !== 'feedback').length === 1);
  a.state({ ...STATE, links: [LINK, LINK2], paused: true });
  check('with the door closed nothing is taken', (await a.post('/api/feedback', { rating: 'good' }, three)).body.closed === true && notes().length === 2);
} finally {
  a.child.kill();
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
