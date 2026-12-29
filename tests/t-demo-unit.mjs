/* The demo page's server on its own: the page files, the live questions with their limits and cap, and the waiting list. Run against a copy; nothing real is asked. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const V = process.env.TEST_WORK;
const APP = process.env.HELLO_APP ?? `${V}/app`;
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'pass' : 'FAIL '} ${name}${detail ? `  (${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300)})` : ''}`);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const stamp = Date.now();

async function demo(name, port, env = {}) {
  const data = `${V}/demo-data-${name}-${stamp}/`;
  mkdirSync(data, { recursive: true });
  const seen = `${data}seen.jsonl`;
  writeFileSync(seen, '');
  const child = spawn('node', ['--import', `${V}/preload-hello.mjs`, `${APP}/demo/server.ts`], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DEMO_PORT: String(port), DEMO_DATA: data, HELLO_SEEN: seen, HELLO_ANTHROPIC_API_KEY: 'door-key', ANTHROPIC_API_KEY: 'main-key', TELEGRAM_BOT_TOKEN: 'never-used', DEMO_PROOF_BITS: '8', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => (log += chunk));
  child.stderr.on('data', (chunk) => (log += chunk));
  for (let tries = 0; tries < 50 && !log.includes('The demo is on'); tries++) await sleep(100);
  const base = `http://localhost:${port}`;
  const post = async (path, body, { cookie, from = '203.0.113.1', headers = {} } = {}) => {
    const answer = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from, ...(cookie && { Cookie: cookie }), ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: answer.status, body: await answer.json().catch(() => ({})), cookie: (answer.headers.get('set-cookie') ?? '').split(';')[0], raw: answer };
  };
  const get = async (path, headers = {}) => {
    const answer = await fetch(base + path, { headers: { Host: `localhost:${port}`, ...headers } });
    return { status: answer.status, text: await answer.text(), headers: answer.headers };
  };
  const prove = (challenge, bits) => {
    for (let nonce = 0; ; nonce++) {
      const digest = createHash('sha256').update(`${challenge}.${nonce}`).digest();
      let zero = true;
      for (let bit = 0; bit < bits && zero; bit++) if (digest[bit >> 3] & (0x80 >> (bit & 7))) zero = false;
      if (zero) return String(nonce);
    }
  };
  /** The sum, worked out: what a first question or a place on the list has to carry. */
  const proof = async (from) => {
    const opened = await post('/api/open', {}, { from });
    return { challenge: opened.body.challenge, nonce: prove(opened.body.challenge, opened.body.bits) };
  };
  const inbox = () => (existsSync(`${data}inbox`) ? readdirSync(`${data}inbox`).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(`${data}inbox/${file}`, 'utf8'))) : []);
  const requests = () => readFileSync(seen, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const counted = () => JSON.parse(readFileSync(`${data}spend.json`, 'utf8'));
  return { child, data, base, post, get, prove, proof, inbox, requests, counted, log: () => log };
}

const a = await demo('a', 5296);
const started = [a];
try {
  console.log('== the page');
  check('it says how it answers when it starts', /The demo is on http:\/\/localhost:5296 \(live questions on claude-haiku-5-5, up to \$1 a day\)/.test(a.log()), a.log());
  const home = await a.get('/', { 'X-Forwarded-Proto': 'https' });
  check('the front page is served, and says what this is', home.status === 200 && /text\/html/.test(home.headers.get('content-type')) && home.text.includes('The assistant that keeps your whole day.') && home.text.includes('Join the waiting list'));
  check('it names its own address, which is not written into the code', home.text.includes('<link rel="canonical" href="https://localhost:5296/" />') && !home.text.includes('{{origin}}'));
  check('it may be found by a search engine, and is framed and scripted by nobody else', home.headers.get('x-robots-tag') === 'all' && /default-src 'none'; script-src 'self'; style-src 'self'/.test(home.headers.get('content-security-policy')) && home.headers.get('x-frame-options') === 'DENY');
  check('so it carries no style or script of its own in the page, which that rule would stop', !/ style="/.test(home.text) && !/<style/.test(home.text) && [...home.text.matchAll(/<script([^>]*)>/g)].every(([, attributes]) => /src="\/demo\.js"/.test(attributes) || /application\/ld\+json/.test(attributes)) && !/ on[a-z]+="/.test(home.text));
  check('it loads nothing from any other site', ![...home.text.matchAll(/(?:src|href)="(https?:)?\/\/[^"]+"/g)].some(([whole]) => !whole.includes('localhost:5296')));
  check('it says plainly that the day is made up and that it is not on sale', /made up/.test(home.text) && /does not exist/.test(home.text) && /Not yet\./.test(home.text) && /no price to show/.test(home.text));
  check('it makes no promise it cannot keep: no price, no date, no praise from users', !/\$\d|€\d+ ?(?:\/|per|a month)|testimonial|trusted by|\d+[,.]?\d* (?:users|customers)|free trial|money-back/i.test(home.text));
  for (const [path, type] of [['/privacy', 'text/html'], ['/demo.css', 'text/css'], ['/demo.js', 'text/javascript'], ['/tokens.css', 'text/css'], ['/world.json', 'application/json'], ['/corvo.svg', 'image/svg+xml'], ['/favicon.svg', 'image/svg+xml'], ['/llms.txt', 'text/plain']]) {
    const file = await a.get(path);
    check(`${path} is served`, file.status === 200 && file.headers.get('content-type').startsWith(type) && file.text.length > 100 && !file.text.includes('{{origin}}'), `${file.status} ${file.headers.get('content-type')}`);
  }
  const world = JSON.parse((await a.get('/world.json?who=sam')).text);
  check('the made-up day adds up', world.person.name === 'Sam' && world.money.month.byCategory.reduce((sum, category) => sum + category.amount, 0) === world.money.month.spent && world.calendar.length === 3);
  check('the line that greets a visitor by name is there, hidden and empty until a link carries one', /<p class="welcome" data-welcome hidden>Welcome, <bdi data-guest><\/bdi>\.<\/p>/.test(home.text) && !/[?&]for=/.test(home.text));
  const privacy = (await a.get('/privacy')).text;
  check('the privacy page says the name in a link is shown and not stored', /If the link you were given has your name in it/.test(privacy) && /does not store it/.test(privacy));
  check('the privacy page says what is kept: the address, for one message, and no questions', /Your email address/.test(privacy) && /does not store your questions/.test(privacy) && /no analytics/.test(privacy) && /cookie named "demo"/.test(privacy));
  const robots = (await a.get('/robots.txt')).text;
  check('robots may read the pages and not the calls', /Allow: \/\n/.test(robots) && /Disallow: \/api\//.test(robots) && /Sitemap: http:\/\/localhost:5296\/sitemap\.xml/.test(robots), robots);
  check('the sitemap lists the two pages', /<loc>http:\/\/localhost:5296\/<\/loc>/.test((await a.get('/sitemap.xml')).text) && /\/privacy<\/loc>/.test((await a.get('/sitemap.xml')).text));
  check('anything else is not found, and nothing above the page folder is reached', (await a.get('/server.ts')).status === 404 && (await a.get('/../server.ts')).status === 404 && (await a.get('/page/index.html')).status === 404 && (await a.get('/%2e%2e/mind.ts')).status === 404);
  check('it says it is up', (await a.get('/healthz')).text === 'ok');

  console.log('\n== asking');
  const opened = await a.post('/api/open', {});
  check('the page is told there is a live answer to be had, how many questions and how long', typeof opened.body.challenge === 'string' && opened.body.bits === 8 && opened.body.live === true && opened.body.left === 5 && opened.body.most === 300, opened.body);
  check('a question without the sum is turned away', (await a.post('/api/ask', { text: 'What is left today?' })).status === 400 && a.requests().length === 0);
  check('so is a made-up sum', (await a.post('/api/ask', { text: 'hello', challenge: `${Date.now() + 60000}.aaaa.${'0'.repeat(32)}`, nonce: '1' })).status === 400);
  check('a call from another site is turned away', (await a.post('/api/ask', { text: 'hello', ...(await a.proof()) }, { headers: { Origin: 'https://evil.example' } })).status === 400);
  check('so is one that is not JSON', (await a.post('/api/ask', 'text=hello', { headers: { 'Content-Type': 'text/plain' } })).status === 400);
  const sum = await a.proof();
  const first = await a.post('/api/ask', { text: '  What is\nleft today?  ', world: 'sam', ...sum });
  check('with it, the question is answered', first.status === 200 && first.body.reply === 'You said: What is left today?' && first.body.left === 4, first.body);
  check('and a cookie marks the visit, for this site\'s calls only', /^demo=[0-9a-f]{32}$/.test(first.cookie) && /Path=\/api; HttpOnly; Secure; SameSite=Strict; Max-Age=1800/.test(first.raw.headers.get('set-cookie')), first.raw.headers.get('set-cookie'));
  check('a sum works once', (await a.post('/api/ask', { text: 'again', ...sum })).status === 400);
  const sent = a.requests().at(-1);
  check('the model is asked on the door\'s key, the cheaper model, at low effort, with no tools', sent.key === 'door-key' && sent.body.model === 'claude-haiku-5-5' && sent.body.output_config?.effort === 'low' && sent.body.max_tokens === 600 && sent.body.tools === undefined, { key: sent.key, model: sent.body.model });
  const system = sent.body.system.map((block) => block.text).join('\n');
  check('it is given the made-up day, and told the person does not exist', system.includes('a person who does not exist') && system.includes('16:00 Dentist (Clínica Alfama)') && system.includes('Groceries €212') && system.includes('Allergy tablet: 08:00 taken, 20:00 not taken yet'));
  check('it is told what it may claim to do, that it can change nothing, and that it is not on sale', /say it from this list and nothing beyond it/.test(system) && /You can change nothing in this demonstration/.test(system) && /You are not on sale yet/.test(system) && /Promise nothing else/.test(system));
  check('and nothing of the owner\'s or of the machine is in what it is given', !/telegram_bot|supabase|never-used|main-key|door-key|\/home\//i.test(JSON.stringify(sent.body)));
  check('the visitor\'s words are the message, tidied, and nowhere in the instructions', sent.body.messages.length === 1 && sent.body.messages[0].content === 'What is left today?' && !system.includes('What is left today?'));
  const cookie = first.cookie;
  const hasty = await a.post('/api/ask', { text: 'again' }, { cookie });
  check('a second question straight after is asked to wait', hasty.status === 429 && hasty.body.error === 'wait' && hasty.body.wait >= 1 && hasty.body.wait <= 2, hasty.body);
  await sleep(2100);
  const second = await a.post('/api/ask', { text: 'And tomorrow?' }, { cookie });
  check('after the wait it rides on the cookie, with the conversation behind it', second.body.reply === 'You said: And tomorrow?' && second.body.left === 3 && a.requests().at(-1).body.messages.length === 3 && JSON.stringify(a.requests().at(-1).body.system) === JSON.stringify(sent.body.system), second.body);
  check('one that is too long is refused, and an empty one', (await a.post('/api/ask', { text: 'x'.repeat(301) }, { cookie })).status === 400 && (await a.post('/api/ask', { text: '   ' }, { cookie })).status === 400);
  await sleep(2100);
  const declined = await a.post('/api/ask', { text: 'refuse' }, { cookie });
  check('what the model will not answer gets a line of the page\'s own', /^I can't help with that here\. Ask me about Sam's day/.test(declined.body.reply) && declined.body.left === 2, declined.body);
  await sleep(2100);
  const down = await a.post('/api/ask', { text: 'boom' }, { cookie });
  check('when the model cannot be reached the page is told the live part is resting, and the question is not counted', down.status === 200 && down.body.resting === true && down.body.reply === undefined, down.body);
  for (let index = 0; index < 2; index++) {
    await sleep(2100);
    await a.post('/api/ask', { text: `more ${index}` }, { cookie });
  }
  await sleep(2100);
  const before = a.requests().length;
  const over = await a.post('/api/ask', { text: 'one too many' }, { cookie });
  check('after five answers the visit has had its questions, and the model is not asked again', over.body.over === true && over.body.left === 0 && a.requests().length === before, over.body);
  check('which the page is told when it opens again', (await a.post('/api/open', {}, { cookie })).body.left === 0);
  const counted = a.counted();
  check('the day\'s cost and answers are counted, by a scrambled address and never the address itself', counted.answers === 5 && counted.spent > 0.001 && counted.spent < 0.002 && Object.keys(counted.by).length === 1 && /^[0-9a-f]{16}$/.test(Object.keys(counted.by)[0]) && Object.values(counted.by)[0].questions === 5 && !JSON.stringify(counted).includes('203.0.113'), counted);
  check('no question was written to the disk', !readdirSync(a.data).some((file) => !['seen.jsonl', 'spend.json'].includes(file)) && !readFileSync(`${a.data}spend.json`, 'utf8').includes('tomorrow'), readdirSync(a.data));

  console.log('\n== the waiting list');
  check('an address without the sum is not taken', (await a.post('/api/join', { email: 'ada@example.org' })).status === 400 && a.inbox().length === 0);
  for (const email of ['', 'nobody', 'a@b', 'two words@example.org', 'a@b.c', '<x>@example.org', `${'x'.repeat(250)}@example.org`]) {
    const bad = await a.post('/api/join', { email, ...(await a.proof()) });
    check(`"${email.slice(0, 24)}" is not an address`, bad.status === 400 && bad.body.error === 'email', bad.body);
  }
  check('nothing was written for any of those', a.inbox().length === 0);
  const joined = await a.post('/api/join', { email: '  Ada@Example.ORG ', note: ' Keeping my\nmedication  straight ', website: '', ...(await a.proof()) });
  const left = a.inbox();
  check('a good one is taken and written for the app to collect', joined.status === 200 && joined.body.ok === true && left.length === 1 && /^[0-9a-f]{12}$/.test(left[0].id) && left[0].email === 'ada@example.org' && left[0].note === 'Keeping my medication straight' && !Number.isNaN(Date.parse(left[0].at)), left);
  check('with nothing in it about where it came from', Object.keys(left[0]).sort().join() === 'at,email,id,note' && !JSON.stringify(left).includes('203.0.113'));
  const again = await a.post('/api/join', { email: 'ada@example.org', ...(await a.proof()) });
  check('the same address again gets the same answer, so the page tells nobody who is on the list', again.status === 200 && JSON.stringify(again.body) === JSON.stringify(joined.body));
  const trapped = await a.post('/api/join', { email: 'bot@example.org', website: 'http://spam.example', ...(await a.proof()) });
  check('what fills in the field no person sees is thanked and forgotten', trapped.status === 200 && trapped.body.ok === true && !a.inbox().some((entry) => entry.email === 'bot@example.org'));
  check('a note far too long is refused', (await a.post('/api/join', { email: 'long@example.org', note: 'x'.repeat(601), ...(await a.proof()) })).status === 400);
  await a.post('/api/join', { email: 'third@example.org', ...(await a.proof()) });
  const full = await a.post('/api/join', { email: 'fourth@example.org', ...(await a.proof()) });
  check('one address is taken three times in a day and no more', full.status === 429 && full.body.error === 'full' && a.inbox().length === 3, a.inbox().length);
  const other = await a.post('/api/join', { email: 'grace@example.org', ...(await a.proof('203.0.113.50')) }, { from: '203.0.113.50' });
  check('somebody else still can', other.body.ok === true && a.inbox().length === 4 && a.counted().joins === 4);
  check('a call from another site cannot join for anyone', (await a.post('/api/join', { email: 'x@example.org', ...(await a.proof('203.0.113.60')) }, { from: '203.0.113.60', headers: { Origin: 'https://evil.example' } })).status === 400);
  check('only a POST is a call, and an unknown one is not found', (await a.get('/api/open')).status === 405 && (await a.post('/api/nothing', {})).status === 404);

  console.log('\n== the cap, and no key');
  const b = await demo('b', 5297, { DEMO_DAILY_DOLLARS: '0.0052', DEMO_ANTHROPIC_API_KEY: 'demo-key' });
  started.push(b);
  check('a cap is said when it starts', /up to \$0\.0052 a day/.test(b.log()), b.log());
  const one = await b.post('/api/ask', { text: 'first', ...(await b.proof()) });
  check('with a key of its own, that is the key it asks on', one.body.reply === 'You said: first' && b.requests().at(-1).key === 'something-else' && b.requests().length === 1, b.requests().at(-1)?.key);
  await sleep(2100);
  const two = await b.post('/api/ask', { text: 'second' }, { cookie: one.cookie });
  check('once the day\'s money would not cover another answer, the live part rests', two.body.resting === true && b.requests().length === 1 && (await b.post('/api/open', {})).body.live === false, two.body);
  check('the waiting list is still open then', (await b.post('/api/join', { email: 'late@example.org', ...(await b.proof()) })).body.ok === true && b.inbox().length === 1);
  const c = await demo('c', 5298, { DEMO_DAILY_DOLLARS: '0' });
  started.push(c);
  check('a cap of nothing switches the live questions off', /live questions switched off/.test(c.log()) && (await c.post('/api/open', {})).body.live === false && (await c.post('/api/ask', { text: 'hello', ...(await c.proof()) })).body.resting === true && c.requests().length === 0, c.log());
  const d = await demo('d', 5299, { HELLO_ANTHROPIC_API_KEY: '', ANTHROPIC_API_KEY: '' });
  started.push(d);
  check('with no key there are the scenes only, and the page is told', /no key, so the scenes only/.test(d.log()) && (await d.post('/api/open', {})).body.live === false && (await d.get('/')).status === 200, d.log());

  console.log('\n== more than one made-up day');
  const e = await demo('e', 5294);
  started.push(e);
  const day = async (query = '') => { const answer = await e.get(`/world.json${query}`); return { ...JSON.parse(answer.text), kept: answer.headers.get('cache-control'), found: answer.headers.get('x-robots-tag') }; };
  const any = await day();
  check('a day is handed out with how many there are, and no browser keeps it', any.count >= 8 && typeof any.id === 'string' && any.kept === 'no-store' && any.found === 'noindex', { id: any.id, count: any.count, kept: any.kept });
  const ids = new Set();
  for (let tries = 0; tries < 400 && ids.size < any.count; tries++) ids.add((await day()).id);
  check('asked often enough, every one of them comes up', ids.size === any.count, [...ids]);
  const days = [];
  for (const id of ids) days.push(await day(`?who=${id}`));
  check('one can be asked for by name', days.every((one, index) => one.id === [...ids][index]));
  check('each is a different person in a different place, with different work', new Set(days.map((one) => one.person.name)).size === days.length && new Set(days.map((one) => one.person.city)).size === days.length && new Set(days.map((one) => one.person.work)).size === days.length);
  const sums = (one) => one.money.month.byCategory.reduce((sum, category) => sum + category.amount, 0) === one.money.month.spent;
  const whole = (one) => one.calendar.length === 3 && one.tasks.length === 3 && one.reminders.length === 2 && one.habits.length === 3 && one.medications.length >= 2 && one.ideas.some((idea) => idea.state === 'open') && typeof one.hero === 'string' && one.hero.includes(one.person.name);
  check('each adds up and has a whole day in it', days.every((one) => sums(one) && whole(one)), days.filter((one) => !(sums(one) && whole(one))).map((one) => one.id));
  /* What the scenes say must be true of the day they are played on: the page changes the board by these names. */
  const told = (one) => {
    const scenes = one.scenes;
    const bought = scenes.receipt;
    const slip = Math.round(bought.items.reduce((sum, [, cost]) => sum + Number(cost.replace(/,/g, '')), 0) * 100) / 100;
    return [
      ['morning', scenes.morning.lines.length === 3 && scenes.morning.lines[0].includes(one.person.name) && scenes.morning.lines[0].includes(one.person.city) && scenes.morning.tick.every(([name, at]) => one.medications.some((medication) => medication.name === name && medication.doses.some((dose) => dose.at === at)))],
      ['tell', one.tasks.some((task) => task.text === scenes.tell.done && !task.done) && scenes.tell.reply1.includes(scenes.tell.reminder.at) && one.reminders.every((reminder) => reminder.at > scenes.tell.reminder.at)],
      ['receipt', slip === bought.total && Number(bought.totalText.replace(/,/g, '')) === bought.total && one.money.month.byCategory.some((category) => category.name === bought.category) && one.money.accounts.some((account) => account.name === bought.account && account.balance >= bought.total) && bought.answer.includes('{after}')],
      ['idea', one.ideas.some((idea) => idea.title === scenes.idea.title && idea.state === 'open' && idea.open?.length === 2)],
      ['voice', one.reminders.some((reminder) => reminder.text === scenes.voice.move.text && reminder.at !== scenes.voice.move.at) && scenes.voice.say1.startsWith('Hey Corvo.')],
      ['door', scenes.door.say.includes(one.person.name) && scenes.door.say.includes(scenes.door.request.name) && scenes.door.request.contact.endsWith('.example') && scenes.door.request.times.length === 2 && scenes.door.request.times.every((time) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d\d:\d\d$/.test(time))],
    ].filter(([, ok]) => !ok).map(([scene]) => `${one.id}:${scene}`);
  };
  check('and what its six scenes say is true of that day', days.flatMap(told).length === 0, days.flatMap(told));
  check('no day carries a real address, a price for Corvo or a long dash', days.every((one) => !/—|@(?![a-z0-9.-]+\.example)/.test(JSON.stringify(one))));
  const others = new Set();
  for (let tries = 0; tries < 60; tries++) others.add((await day('?not=sam')).id);
  check('told which one was seen last, the server picks another', !others.has('sam') && others.size >= 4, [...others]);
  check('a name it does not know gets a day all the same, and reaches no file', typeof (await day('?who=../server')).id === 'string' && typeof (await day('?who=nobody&not=nobody')).id === 'string');
  const maya = await e.post('/api/ask', { text: 'What is on?', world: 'maya', ...(await e.proof('203.0.113.70')) }, { from: '203.0.113.70' });
  const mayas = e.requests().at(-1).body.system.map((block) => block.text).join('\n');
  check('a question is answered about the day that is on the page', maya.body.reply === 'You said: What is on?' && mayas.includes('Maya lives in Manchester') && mayas.includes('19:30 Night shift, Ward 12 (Royal Infirmary)') && mayas.includes('Groceries £248') && !/Sam|Lisbon|Dentist/.test(mayas), mayas.slice(0, 200));
  await sleep(2100);
  const kept = await e.post('/api/ask', { text: 'And after that?' }, { cookie: maya.cookie, from: '203.0.113.70' });
  check('a question that names no day stays with the one the visit is on', kept.body.left === 3 && e.requests().at(-1).body.messages.length === 3 && e.requests().at(-1).body.system[0].text.includes('Maya lives in Manchester'), kept.body);
  await sleep(2100);
  /* Worded differently from the first: the pretend model tells conversations apart by how they open. */
  const moved = await e.post('/api/ask', { text: 'What is on today?', world: 'kenji' }, { cookie: maya.cookie, from: '203.0.113.70' });
  const kenjis = e.requests().at(-1).body;
  check('another day shown, the talk starts over about that one, and the questions asked still count', moved.body.reply === 'You said: What is on today?' && moved.body.left === 2 && kenjis.messages.length === 1 && kenjis.system[0].text.includes('Kenji lives in Osaka') && !kenjis.system[0].text.includes('Maya'), moved.body);
  await sleep(2100);
  const lost = await e.post('/api/ask', { text: 'refuse', world: 'kenji' }, { cookie: maya.cookie, from: '203.0.113.70' });
  check('the page\'s own line names the person of that day', /Ask me about Kenji's day/.test(lost.body.reply), lost.body);
  const odd = await e.post('/api/ask', { text: 'hello', world: '../../etc/passwd', ...(await e.proof('203.0.113.71')) }, { from: '203.0.113.71' });
  check('a day that does not exist is not looked for: the first one is answered about', odd.body.reply === 'You said: hello' && days.some((one) => e.requests().at(-1).body.system[0].text.includes(`${one.person.name} lives in ${one.person.city}`)), odd.body);
} finally {
  for (const one of started) one.child.kill();
}

console.log(`\n${passed} pass, ${failed} fail`);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
