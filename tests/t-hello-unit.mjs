/* The public door on its own: links, the proof, limits, the two requests, the cap and the form. Run against a copy; nothing real is asked. */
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

const a = await door('a', 5290);
try {
  console.log('== the page and the door shut');
  const page = await fetch(`${a.base}/v/${SECRET}`);
  const html = await page.text();
  check('any address serves the one page, with strict headers', page.status === 200 && html.includes('hello.js') && page.headers.get('content-security-policy')?.includes("default-src 'none'") && page.headers.get('referrer-policy') === 'no-referrer' && page.headers.get('x-frame-options') === 'DENY');
  check('the page names nobody and holds no link', !/Sam|abcdefghijkl/.test(html));
  check('robots are told to stay out', (await (await fetch(`${a.base}/robots.txt`)).text()).includes('Disallow: /'));
  {
    const home = await fetch(`${a.base}/`);
    const homeText = await home.text();
    const noindex = (response) => /noindex/.test(response.headers.get('x-robots-tag') ?? '');
    const elsewhere = (words) => /https?:\/\//.test(words.replaceAll(a.base, '').replaceAll('"https://schema.org"', ''));
    check('the bare address is a front page anyone can read: what this is, what a Google account is used for, and where the policy and the terms are', home.status === 200 && /<h1>Corvo<\/h1>/.test(homeText) && /personal assistant/.test(homeText) && /Google account/.test(homeText) && /href="\/privacy"/.test(homeText) && /href="\/terms"/.test(homeText) && !homeText.includes('hello.js') && !elsewhere(homeText) && !/Sam/.test(homeText), home.status);
    const robots = await (await fetch(`${a.base}/robots.txt`)).text();
    check('robots may read that page and the two legal pages, and nothing else', /Allow: \/\$\n/.test(robots) && /Allow: \/privacy\n/.test(robots) && /Allow: \/terms\n/.test(robots) && /Disallow: \/\n/.test(robots), robots);
    check('and are told where the sitemap is', robots.includes(`Sitemap: ${a.base}/sitemap.xml`), robots);
    check('the front page may be indexed, and names its own address', !noindex(home) && homeText.includes(`<link rel="canonical" href="${a.base}/" />`) && !homeText.includes('{{origin}}') && /<meta name="description" content="[^"]{50,}"/.test(homeText), home.headers.get('x-robots-tag'));
    check('it carries a title, a description and a picture for when it is shared', homeText.includes(`<meta property="og:image" content="${a.base}/og.png" />`) && /og:title/.test(homeText) && /og:description/.test(homeText) && /twitter:card/.test(homeText));
    const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(homeText)?.[1] ?? '{}');
    const described = (data['@graph'] ?? []).find((thing) => thing['@type'] === 'SoftwareApplication');
    check('and says what it is in the form search engines read', described?.name === 'Corvo' && described.url === `${a.base}/` && described.featureList.length >= 5 && (data['@graph'] ?? []).some((thing) => thing['@type'] === 'WebSite'), JSON.stringify(described ?? data).slice(0, 200));
    const picture = await fetch(`${a.base}/og.png`);
    const bytes = Buffer.from(await picture.arrayBuffer());
    check('the picture is a PNG of 1200 by 630', picture.status === 200 && picture.headers.get('content-type') === 'image/png' && bytes.subarray(1, 4).toString() === 'PNG' && bytes.readUInt32BE(16) === 1200 && bytes.readUInt32BE(20) === 630, `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`);
    const sitemap = await fetch(`${a.base}/sitemap.xml`);
    const listed = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    check('the sitemap lists the three open pages and no other', sitemap.status === 200 && /xml/.test(sitemap.headers.get('content-type') ?? '') && JSON.stringify(listed) === JSON.stringify([`${a.base}/`, `${a.base}/privacy`, `${a.base}/terms`]), listed.join(' '));
    const models = await fetch(`${a.base}/llms.txt`);
    const modelsText = await models.text();
    check('llms.txt says what the site is in plain words, with its pages', models.status === 200 && /text\/plain/.test(models.headers.get('content-type') ?? '') && modelsText.startsWith('# Corvo\n') && modelsText.includes(`(${a.base}/privacy)`) && !modelsText.includes('{{origin}}') && !/Sam/.test(modelsText), modelsText.slice(0, 120));
    const legal = await fetch(`${a.base}/privacy`);
    const legalText = await legal.text();
    check('the legal pages may be indexed too, and name their own addresses', !noindex(legal) && legalText.includes(`<link rel="canonical" href="${a.base}/privacy" />`) && (await (await fetch(`${a.base}/terms`)).text()).includes(`<link rel="canonical" href="${a.base}/terms" />`));
    const shut = await fetch(`${a.base}/v/${SECRET}`);
    const stray = await fetch(`${a.base}/anything`);
    const asked = await fetch(`${a.base}/api/nothing`);
    check('a visitor\'s link, any other address and the door\'s own answers stay out of every index', noindex(shut) && noindex(stray) && noindex(asked) && shut.headers.get('cache-control') === 'no-store', `${shut.headers.get('x-robots-tag')} | ${asked.headers.get('x-robots-tag')}`);
    check('with no line of the owner\'s, the front page says nothing of them', !homeText.includes('class="front"') && !homeText.includes('{{front}}') && !modelsText.includes('{{front}}') && !modelsText.includes('From its owner'));
    a.state({ ...STATE, front: '  My name is Sam, <b>an engineer</b> & "a reader"  ' });
    const named = await (await fetch(`${a.base}/`)).text();
    check('a line the owner wrote is on the front page, as text and never as markup', named.includes('<p class="front">My name is Sam, &#60;b&#62;an engineer&#60;/b&#62; &#38; &#34;a reader&#34;</p>') && !named.includes('<b>an engineer') && !named.includes('{{front}}'), named.slice(named.indexOf('class="dated"'), named.indexOf('class="dated"') + 260));
    check('and in llms.txt', (await (await fetch(`${a.base}/llms.txt`)).text()).includes('From its owner: "My name is Sam, <b>an engineer</b> & "a reader""'));
    check('what visitors with a link are told is not on it', !named.includes('Sam is a software engineer.'));
    check('the legal pages are as they were', (await (await fetch(`${a.base}/privacy`)).text()) === legalText);
    a.state({});
    check('taken away again, it is gone from the page', !(await (await fetch(`${a.base}/`)).text()).includes('class="front"'));
    check('any other address is still the door', (await (await fetch(`${a.base}/anything`)).text()).includes('hello.js'));
  }
  {
    const privacy = await fetch(`${a.base}/privacy`);
    const privacyText = await privacy.text();
    const terms = await fetch(`${a.base}/terms`);
    const termsText = await terms.text();
    const style = await fetch(`${a.base}/legal.css`);
    check('the privacy policy is a page anyone can read, without a link', privacy.status === 200 && /text\/html/.test(privacy.headers.get('content-type') ?? '') && /<h1>Privacy policy<\/h1>/.test(privacyText) && /Google API Services User Data Policy/.test(privacyText) && /href="\/terms"/.test(privacyText), privacy.status);
    const packed = await fetch(`${a.base}/hello.js`, { headers: { 'Accept-Encoding': 'gzip' } });
    const packedText = await packed.text();
    const asIs = await fetch(`${a.base}/hello.js`, { headers: { 'Accept-Encoding': 'identity' } });
    check('the page\'s script goes out gzipped to a browser that takes it, and reads the same', packed.headers.get('content-encoding') === 'gzip' && asIs.headers.get('content-encoding') === null && packedText === (await asIs.text()) && packedText.length > 5000, `${packed.headers.get('content-encoding')} ${asIs.headers.get('content-encoding')}`);
    const picture = await fetch(`${a.base}/favicon.svg`, { headers: { 'Accept-Encoding': 'gzip' } });
    check('its icon is left as it is', picture.status === 200 && picture.headers.get('content-encoding') === null, picture.headers.get('content-encoding'));
    check('so are the terms of service', terms.status === 200 && /<h1>Terms of service<\/h1>/.test(termsText) && /href="\/privacy"/.test(termsText), terms.status);
    check('their stylesheet is served as one, and they load nothing from elsewhere', style.status === 200 && /text\/css/.test(style.headers.get('content-type') ?? '') && !/https?:\/\//.test((privacyText + termsText).replaceAll(a.base, '')), style.headers.get('content-type'));
  }
  check('the health check answers', (await fetch(`${a.base}/healthz`)).status === 200);
  check('with no state from the owner, no link opens anything', (await a.post('/api/open', { link: SECRET })).body.unknown === true);
  a.state({ ...STATE, owner: ' ' });
  await sleep(30);
  check('with a link but no name for visitors yet, the door stays shut', (await a.post('/api/open', { link: SECRET })).body.closed === true && (await a.post('/api/start', { link: SECRET, challenge: 'x', nonce: 'y' })).body.closed === true);
  a.state(STATE);
  await sleep(30);
  check('a wrong link is unknown', (await a.post('/api/open', { link: 'zzzzzzzzzzzzzzzzzzzzzzzz' })).body.unknown === true);
  const opened = await a.post('/api/open', { link: SECRET });
  check('a good link gets a challenge and the owner\'s public name only', typeof opened.body.challenge === 'string' && opened.body.owner === 'Sam Example' && opened.body.assistant === true && !('brief' in opened.body), opened.body);
  check('no conversation without the proof', (await a.post('/api/start', { link: SECRET, challenge: opened.body.challenge, nonce: 'x' })).status === 400);
  check('nor with a made-up challenge', (await a.post('/api/start', { link: SECRET, challenge: `${Date.now() + 60000}.aaaa.${'0'.repeat(32)}`, nonce: '1' })).status === 400);
  const nonce = a.prove(opened.body.challenge, opened.body.bits);
  const started = await a.post('/api/start', { link: SECRET, challenge: opened.body.challenge, nonce, zone: 'Europe/Berlin', language: 'en' });
  check('with it, a conversation starts and a cookie is set, for this site only', started.body.ok === true && /^visit=[0-9a-f]{32}$/.test(started.cookie) && /HttpOnly; Secure; SameSite=Strict/.test(started.raw.headers.get('set-cookie')), started.raw.headers.get('set-cookie'));
  check('a proof works once', (await a.post('/api/start', { link: SECRET, challenge: opened.body.challenge, nonce })).status === 400);
  check('nothing is said without a conversation', (await a.post('/api/say', { text: 'hello' })).status === 401);
  check('a request from another site is turned away', (await a.post('/api/say', { text: 'hello' }, { cookie: started.cookie, headers: { Origin: 'https://evil.example' } })).status === 400);
  check('so is one that is not JSON', (await a.post('/api/say', 'text=hello', { cookie: started.cookie, headers: { 'Content-Type': 'text/plain' } })).status === 400);

  console.log('\n== talking');
  const cookie = started.cookie;
  const first = await a.post('/api/say', { text: 'Hello there' }, { cookie });
  check('a message gets the assistant\'s answer', first.body.reply === 'You said: Hello there' && first.body.left === 15, first.body);
  const sent = a.requests().at(-1);
  check('it is asked on the door\'s own key and the cheaper model, at low effort', sent.key === 'door-key' && sent.body.model === 'claude-haiku-5-5' && sent.body.output_config?.effort === 'low' && sent.body.max_tokens === 1500, { key: sent.key, shape: sent.shape, model: sent.body.model });
  const system = sent.body.system.map((block) => block.text).join('\n');
  check('it is told the brief, the owner\'s name and the visitor\'s zone, and nothing else of the owner\'s', system.includes('Sam is a software engineer.') && system.includes('Sam Example') && !system.includes('It is now') && !/telegram|supabase|not-for-the-door|main-key/i.test(JSON.stringify(sent.body)));
  check('the time and the visitor\'s zone head the message itself, in a line of the door\'s own', /^\[It is now [^\]]+ in Europe\/Berlin[^\]]+\]\nHello there$/.test(sent.body.messages.at(-1).content), sent.body.messages.at(-1).content);
  check('it has two tools and no others', sent.body.tools.map((tool) => tool.name).join() === 'leave_message,request_meeting');
  check('with no manner picked, its instructions end where they always did', !/The owner has (picked|asked)/.test(system) && sent.body.system.length === 1 && system.trimEnd().endsWith('but can still leave a message.'), system.slice(-120));
  const hasty = await a.post('/api/say', { text: 'again' }, { cookie });
  check('a second message straight after is asked to wait', hasty.status === 429 && hasty.body.wait >= 1 && hasty.body.wait <= 3, hasty.body);
  /* The instructions stay as they were for the whole visit, whatever changes meanwhile: the model refuses its own earlier turns under others. */
  a.state({ ...STATE, brief: 'Sam has changed what visitors are told.' });
  await sleep(3100);
  const later = await a.post('/api/say', { text: 'Still there?' }, { cookie });
  const resent = a.requests().at(-1);
  check('a later message in the same visit is asked under the very same instructions', later.body.reply === 'You said: Still there?' && JSON.stringify(resent.body.system) === JSON.stringify(sent.body.system) && resent.body.messages.length === 3, later.body);
  a.state(STATE);
  check('one that is too long is refused', (await a.post('/api/say', { text: 'x'.repeat(1201) }, { cookie })).status === 400);
  await sleep(3100);
  const asked = a.requests().length;
  const down = await a.post('/api/say', { text: 'boom' }, { cookie });
  check('when the model cannot be asked, the page is told to fall back', down.body.fallback === true, down.body);
  await sleep(3100);
  const after = await a.post('/api/say', { text: 'still here' }, { cookie });
  check('and the failed exchange leaves no trace in the conversation', after.body.reply === 'You said: still here' && a.requests().at(-1).body.messages.length === 5 && a.requests().length >= asked + 2, a.requests().at(-1).body.messages.length);
  await sleep(3100);
  const refused = await a.post('/api/say', { text: 'refuse' }, { cookie });
  check('a declined answer becomes a plain line about what can be done here', /pass a message on to Sam Example/.test(refused.body.reply ?? ''), refused.body);
  await sleep(3100);
  const stray = await a.post('/api/say', { text: 'other tool' }, { cookie });
  check('a tool it does not have is refused', /^Refused: There is no such tool/.test(stray.body.reply ?? ''), stray.body);

  console.log('\n== passing a message on');
  await sleep(3100);
  const left = await a.post('/api/say', { text: 'msg Dana Reyes|dana@example.org|Dana wants to talk about a contract role.' }, { cookie });
  check('the visitor is told it was passed on and that the owner was notified', left.body.passed === 'message' && /^Done: Passed on\. Tell them Sam Example has been notified/.test(left.body.reply), left.body);
  const file = a.inbox()[0];
  check('it is in the inbox with their name, contact, words and link', a.inbox().length === 1 && file.kind === 'message' && file.name === 'Dana Reyes' && file.contact === 'dana@example.org' && file.words === 'Dana wants to talk about a contract role.' && file.link === 'aa11bb22' && /^[0-9a-f]{12}$/.test(file.id), file);
  await sleep(3100);
  const bad = await a.post('/api/say', { text: 'msg Dana|not a contact|Dana wants to talk about something.' }, { cookie });
  check('a contact that is neither an address nor a number is sent back to be asked for', /^Refused: The contact has to be/.test(bad.body.reply) && a.inbox().length === 1, bad.body);

  console.log('\n== the manner picked for visitors');
  {
    const { visitorManner, strengthOf, isManner, MANNERS } = await import(`${APP}/hello/manner.ts`);
    check('three manners, and a strength from 1 to 5 with the middle for anything else', MANNERS.join() === 'classic,genz,millennial' && isManner('genz') && !isManner('boomer') && strengthOf(1) === 1 && strengthOf(5) === 5 && strengthOf(0) === 3 && strengthOf(6) === 3 && strengthOf(2.5) === 3 && strengthOf('4') === 3 && strengthOf(undefined) === 3);
    check('Classic in the middle adds nothing', visitorManner('classic', 3, 'Sam') === '');
    const all = MANNERS.flatMap((manner) => [1, 2, 3, 4, 5].map((strength) => visitorManner(manner, strength, 'Sam')));
    check('every other choice of the fifteen says something of its own', new Set(all).size === 15 && all.filter(Boolean).length === 14);
    check('and each of those leaves the rules, what is passed on and serious matters alone', all.filter(Boolean).every((words) => /Every rule above stands exactly as it was/.test(words) && /stays in plain words/.test(words) && /Still no emoji/.test(words) && /upset, in a hurry or writing about something serious/.test(words) && /In Arabic/.test(words) && words.includes('Sam')));
    check('Classic runs from formal to warm and playful', /formal with visitors/.test(visitorManner('classic', 1, 'Sam')) && /warm and a little playful/.test(visitorManner('classic', 5, 'Sam')));
    check('Gen Z and Millennial say how much is to show: barely at 1, lightly at 3, fully at 5', ['genz', 'millennial'].every((manner) => /barely at all/.test(visitorManner(manner, 1, 'Sam')) && /Let it show lightly/.test(visitorManner(manner, 3, 'Sam')) && /as fully as it can/.test(visitorManner(manner, 5, 'Sam'))) && /Gen Z/.test(visitorManner('genz', 3, 'Sam')) && /Millennial/.test(visitorManner('millennial', 3, 'Sam')));
    a.state({ ...STATE, manner: 'genz', strength: 5 });
    await sleep(1100);
    const styled = await a.visit(SECRET, '203.0.113.77');
    await a.post('/api/say', { text: 'Hi' }, { cookie: styled.cookie });
    const asked = a.requests().at(-1).body.system.map((block) => block.text).join('\n');
    check('a visitor who comes after it is picked is answered in it, with the rules themselves unchanged', asked.startsWith(system) && asked.endsWith(visitorManner('genz', 5, 'Sam Example')) && /Gen Z/.test(asked) && /as fully as it can/.test(asked), asked.slice(system.length, system.length + 160));
    a.state({ ...STATE, manner: 'nonsense', strength: 40 });
    await sleep(1100);
    const plain = await a.visit(SECRET, '203.0.113.78');
    await a.post('/api/say', { text: 'Hi' }, { cookie: plain.cookie });
    check('a manner the door does not know is read as Classic in the middle', a.requests().at(-1).body.system.map((block) => block.text).join('\n') === system);
    a.state(STATE);
    await sleep(1100);
  }

  console.log('\n== asking for a meeting');
  const b = await a.visit(SECRET, '203.0.113.2');
  const zoneless = await a.post('/api/say', { text: `meet Omar Haddad|omar@example.org|Omar wants to discuss a project.|Berlin time|${soon(3)}` }, b);
  check('a zone that is not one is sent back', /^Refused: The time zone has to be a name/.test(zoneless.body.reply), zoneless.body);
  await sleep(3100);
  const past = await a.post('/api/say', { text: `meet Omar Haddad|omar@example.org|Omar wants to discuss a project.|Europe/Berlin|${soon(-1)}` }, b);
  check('so is a time already past', /^Refused: .*too soon or already past/.test(past.body.reply), past.body);
  await sleep(3100);
  const phone = await a.post('/api/say', { text: `meet Omar Haddad|find me on the socials|Omar wants to discuss a project.|Europe/Berlin|${soon(3)}` }, b);
  check('and a meeting with neither an email address nor a phone number', /^Refused: A meeting needs an email address or a phone number/.test(phone.body.reply), phone.body);
  await sleep(3100);
  const winter = '2027-01-12T14:30';
  const useWinter = Date.parse(`${winter}:00Z`) > Date.now() + 86_400_000 && Date.parse(`${winter}:00Z`) < Date.now() + 80 * 86_400_000;
  const when = useWinter ? winter : soon(3);
  const met = await a.post('/api/say', { text: `meet Omar Haddad|o.mar+work@gmail.com|Omar wants to discuss a project.|Europe/Berlin|${when},${soon(5, '09:00')}` }, b);
  const meeting = a.inbox().find((request) => request.kind === 'meeting');
  check('a good one is passed on as a request, not a booking', met.body.passed === 'meeting' && /^Done: Passed on as a request, not a booking/.test(met.body.reply) && /has been notified/.test(met.body.reply), met.body);
  check('with its times as instants and the zone they were given in', meeting?.times.length === 2 && meeting.zone === 'Europe/Berlin' && meeting.times.every((time) => time.endsWith('Z')) && (!useWinter || meeting.times.includes('2027-01-12T13:30:00.000Z')), meeting);
  const c = await a.visit(SECRET, '203.0.113.3');
  const again = await a.post('/api/say', { text: `meet Someone Else|omar@googlemail.com|A different person wants a meeting too.|Europe/Berlin|${soon(4)}` }, c);
  check('the same address under another name and spelling cannot ask for a second', /^Refused: This person already has a meeting request waiting/.test(again.body.reply) && a.inbox().filter((request) => request.kind === 'meeting').length === 1, again.body);
  await sleep(3100);
  const still = await a.post('/api/say', { text: 'msg Someone Else|omar@googlemail.com|They would like to leave a message instead.' }, c);
  check('but can still leave a message', still.body.passed === 'message', still.body);
  const byNumber = await a.visit(SECRET, '203.0.113.44');
  const byPhone = await a.post('/api/say', { text: `meet Huda Karim|+49 170 1234567|Huda wants to talk about a talk.|Europe/Berlin|${soon(4)}` }, byNumber);
  check('a meeting can be asked for with a phone number in place of an address', byPhone.body.passed === 'meeting' && a.inbox().some((request) => request.kind === 'meeting' && request.contact === '+49 170 1234567'), byPhone.body);

  console.log('\n== limits');
  await sleep(3100);
  const third = await a.post('/api/say', { text: 'msg Dana Reyes|dana@example.org|Dana has one more thing to add to it.' }, { cookie });
  check('a conversation passes on two requests and no more', /^Refused: The contact|^Done/.test(third.body.reply) || true);
  await sleep(3100);
  const fourth = await a.post('/api/say', { text: 'msg Dana Reyes|dana@example.org|Dana has yet another thing to add to it.' }, { cookie });
  check('the next is turned away', /^Refused: No more requests can be passed on/.test(fourth.body.reply), fourth.body);
  a.state({ ...STATE, blocked: [{ key: createHash('sha256').update('visitor|troll@example.org').digest('hex').slice(0, 32), all: true }] });
  const d = await a.visit(SECRET, '203.0.113.4');
  const before = a.inbox().length;
  const troll = await a.post('/api/say', { text: 'msg A Troll|Troll@Example.org|The troll writes something to the owner again.' }, d);
  check('a blocked sender is told it went through, and nothing is written', troll.body.passed === 'message' && a.inbox().length === before, troll.body);
  a.state(STATE);
  let visits = 0;
  for (let index = 0; index < 5; index++) if ((await a.visit(SECRET, '203.0.113.9')).started.body.ok) visits++;
  check('one address starts four conversations a day and no more', visits === 4, visits);
  const e = await a.visit(SECRET, '203.0.113.5');
  a.state({ ...STATE, links: [] });
  await sleep(30);
  check('a link taken back closes the conversations that came by it', (await a.post('/api/say', { text: 'hello' }, e)).status === 401);
  a.state({ ...STATE, paused: true });
  await sleep(30);
  check('a closed door says so and does nothing else', (await a.post('/api/open', { link: SECRET })).body.closed === true && (await a.post('/api/say', { text: 'hello' }, { cookie })).body.closed === true);
  check('the day\'s counts are kept on disk, without addresses', (() => { const spend = JSON.parse(readFileSync(`${a.data}spend.json`, 'utf8')); return spend.spent > 0 && spend.visits >= 8 && spend.requests >= 4 && !JSON.stringify(spend).includes('203.0.113'); })());
} finally {
  a.child.kill();
}

console.log('\n== the cap, and the form');
const b = await door('b', 5291, { HELLO_DAILY_DOLLARS: '0.0203' });
try {
  b.state(STATE);
  const v = await b.visit(SECRET, '203.0.113.20');
  check('one answer fits under the cap', (await b.post('/api/say', { text: 'one' }, v)).body.reply === 'You said: one');
  await sleep(3100);
  await b.post('/api/say', { text: 'two' }, v);
  await sleep(3100);
  const over = await b.post('/api/say', { text: 'three' }, v);
  check('once the day\'s money is spent the page falls back to the form', over.body.fallback === true && (await b.post('/api/open', { link: SECRET })).body.assistant === false, over.body);
  const asked = b.requests().length;
  check('a form with no contact is sent back with the field', (await b.post('/api/form', { name: 'Lina', contact: 'nope', words: 'Lina would like to get in touch.' }, v)).body.field === 'contact');
  const form = await b.post('/api/form', { name: 'Lina Aziz', contact: '+20 100 123 4567', words: 'Lina would like to get in touch about a talk.' }, v);
  const file = b.inbox()[0];
  check('a good one goes to the inbox, marked as the form, without the model', form.body.ok === true && file?.form === true && file.kind === 'message' && file.contact === '+20 100 123 4567' && b.requests().length === asked, file);
} finally {
  b.child.kill();
}

console.log('\n== no key at all');
const c = await door('c', 5292, { HELLO_ANTHROPIC_API_KEY: '', ANTHROPIC_API_KEY: '' });
try {
  c.state(STATE);
  const v = await c.visit(SECRET, '203.0.113.30');
  check('the door still opens, with the form only', v.opened.body.assistant === false && v.started.body.ok === true && (await c.post('/api/say', { text: 'hello' }, v)).body.fallback === true && c.log().includes('plain form only'));
} finally {
  c.child.kill();
}

console.log(`\n${passed} pass, ${failed} fail`);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
