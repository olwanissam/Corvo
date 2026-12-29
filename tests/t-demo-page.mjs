/* In the browser, end to end: the demo page's scenes, its question box and its waiting list, then the owner's Visitors screen where the address turns up and is taken off. Pretend models. PART: desk or phone. */
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, openSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) + ')' : ''));
};
const DATA = `${V}/${COPY}/data`;
const DEMO_DATA = `${DATA}/demo/`;
mkdirSync(DEMO_DATA, { recursive: true });
writeFileSync(`${DEMO_DATA}seen.jsonl`, '');
execSync(`bash ${V}/start-visitors.sh ${COPY}`);
const log = openSync(`${V}/demo-${COPY}.log`, 'a');
const demo = spawn('node', ['--import', `${V}/preload-hello.mjs`, `${V}/${COPY}/demo/server.ts`], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, DEMO_PORT: '5295', DEMO_DATA, HELLO_SEEN: `${DEMO_DATA}seen.jsonl`, HELLO_ANTHROPIC_API_KEY: 'door-key', DEMO_PROOF_BITS: '8' },
  stdio: ['ignore', log, log],
});
await sleep(2500);
const inbox = () => (existsSync(`${DEMO_DATA}inbox`) ? readdirSync(`${DEMO_DATA}inbox`).filter((name) => name.endsWith('.json')) : []);
const asked = () => readFileSync(`${DEMO_DATA}seen.jsonl`, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9873, motion: true }) : await browser({ port: 9874, width: 390, height: 844, motion: true });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const wide = () => b.q('document.documentElement.scrollWidth - document.documentElement.clientWidth');
  const click = async (selector) => { await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center', behavior: 'instant' })`); await sleep(250); await b.press(selector); };
  const done = async (scene) => { for (let i = 0; i < 120; i++) { if ((await b.q("document.querySelector('[data-stage]').dataset.done")) === scene) return true; await sleep(150); } return false; };
  const stage = () => b.q(`({ scene: $('[data-stage]').dataset.scene, where: $('[data-where]').textContent, said: $$('[data-thread] .bubble.said:not(.typing)').map((e) => e.innerText.trim()), heard: $$('[data-thread] .bubble.heard').map((e) => e.innerText.trim()), panel: $('[data-panel]').innerText, fresh: $$('[data-panel] .fresh').map((e) => e.innerText.replace(/\\s+/g, ' ').trim()), ticked: $$('[data-panel] li.done').length, caption: $('[data-caption]').textContent, selected: $$('[data-tabs] [aria-selected=true]').map((e) => e.dataset.scene) })`);

  console.log('== the page');
  /* The page shows one of several made-up days; a link can name the one, which is how this run knows what to expect. */
  await b.send('Page.navigate', { url: 'http://localhost:5295/?day=sam' });
  await sleep(2500);
  const top = await b.q(`({ ready: document.documentElement.dataset.ready, h1: $('h1').innerText, cta: $$('a.button').filter((e) => e.getAttribute('href') === '#join').length, tabs: $$('[data-tabs] [role=tab]').map((e) => e.innerText.replace(/\\s+/g, ' ').trim()), hero: $('[data-hero-board]').innerText, line: $('[data-hero-line]').innerText, of: $('#scenes .heading').innerText, figure: $('.showcase .figure').naturalWidth > 0, sections: $$('main > section').map((e) => e.id) })`);
  check('it opens with what Corvo is, and the one thing to do next in three places', top.ready === 'true' && /The assistant that keeps your whole day\./.test(top.h1) && top.cta === 2 && top.sections.join() === 'top,scenes,ask,features,yours,faq,join', top);
  check('the made-up day is on a board beside the figure', /Stand-up with the studio/.test(top.hero) && /Send the invoice to Harbour Studio/.test(top.hero) && /^Morning, Sam\./.test(top.line) && /the day of Sam, who does not exist/.test(top.of) && /Thursday 12 March, Lisbon\. Sam is a freelance product designer\./.test(top.of) && /Show someone else's day/.test(top.of) && top.figure, top);
  check('six moments of the day to pick from', top.tabs.length === 6 && top.tabs[0] === '07:30 The morning briefing' && top.tabs[5] === 'Any time Your front door', top.tabs);
  check('nothing is wider than the screen', (await wide()) <= 1, await wide());
  await b.shot(`demo-${PART}-1-top`);

  console.log('\n== a link with a name in it');
  const welcome = async (query) => { await b.send('Page.navigate', { url: `http://localhost:5295/?day=sam${query}` }); await sleep(1500); return b.q("({ shown: !$('[data-welcome]').hidden, text: $('[data-welcome]').innerText.trim(), tags: $$('[data-welcome] *').length, day: document.documentElement.dataset.day, ready: document.documentElement.dataset.ready })"); };
  check('without one the page greets nobody', top.ready === 'true' && (await b.q("$('[data-welcome]').hidden")) === true);
  let greeted = await welcome('&for=Ahmed');
  check('with one, the visitor is welcomed by it above the headline', greeted.shown && greeted.text === 'Welcome, Ahmed.' && greeted.day === 'sam' && greeted.ready === 'true' && (await b.q("$('[data-welcome]').getBoundingClientRect().bottom <= $('h1').getBoundingClientRect().top")), greeted);
  check('and nothing is wider than the screen with it', (await wide()) <= 1, await wide());
  await b.shot(`demo-${PART}-0-welcome`);
  greeted = await welcome('&for=Dr.%20Layla%20Al-Sayed');
  check('a title and a family name are taken', greeted.text === 'Welcome, Dr. Layla Al-Sayed.', greeted);
  greeted = await welcome('&for=%D8%A3%D8%AD%D9%85%D8%AF');
  check('so is a name in Arabic, kept in its own direction inside the line', greeted.shown && greeted.text.includes('أحمد') && greeted.tags === 1, greeted);
  const refused = [];
  for (const bad of ['%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E', 'evil.example', 'Go%20to%20evil.example', 'You%20won%20a%20prize%20today', 'Ahmed2', 'x'.repeat(31), '%20', 'A--B']) if ((await welcome(`&for=${bad}`)).shown) refused.push(bad);
  check('what is not a name shows nothing: markup, a web address, a sentence, digits, or too long', refused.length === 0, refused);
  await b.send('Page.navigate', { url: 'http://localhost:5295/?day=sam' });
  await sleep(2000);

  console.log('\n== the scenes');
  await b.evaluate("document.querySelector('[data-stage]').scrollIntoView({ block: 'center', behavior: 'instant' })");
  /* It waits finished until it is seen, then starts over: give that a moment to begin. */
  await sleep(800);
  await done('morning');
  let now = await stage();
  check('the first moment plays by itself once it is scrolled to', now.scene === 'morning' && now.selected.join() === 'morning' && now.said.length === 4 && /Good morning, Sam/.test(now.said[0]) && /Taken at 08:02/.test(now.said[3]) && /Gym\s+2 of 3/.test(now.panel), now);
  await click('[data-scene=tell]');
  check('pressing another plays it to its end', await done('tell'));
  now = await stage();
  check('told once, the reminder and the task are on the board and the invoice is ticked off', now.where === 'In the app, typed' && now.heard.length === 2 && now.said.length === 2 && /12:30\s*Water the plants/.test(now.panel) && /Book the train to Porto/.test(now.panel) && now.fresh.some((line) => /Send the invoice to Harbour Studio/.test(line)) && now.ticked === 4, now);
  await click('[data-scene=receipt]');
  await done('receipt');
  now = await stage();
  check('the receipt is read and the money moves: groceries up, cash down, and the entry listed', /Mercado Fresco/i.test(now.heard[0]) && /€23\.40 at Mercado Fresco/.test(now.said[0]) && /Groceries[\s\S]*€235\.40/.test(now.panel) && /Cash\s*€61\.60/.test(now.panel) && /Spent this month: €1,263\.40/.test(now.panel) && now.fresh.length === 3, now);
  await b.shot(`demo-${PART}-2-receipt`);
  await click('[data-scene=idea]');
  await done('idea');
  now = await stage();
  check('the idea is kept with what is still open', /A weekend ceramics class/.test(now.panel) && /what it costs/.test(now.panel) && /which evening is free/.test(now.panel) && /A newsletter for clients/.test(now.panel) && now.said.length === 2, now.panel);
  await click('[data-scene=voice]');
  await done('voice');
  now = await stage();
  check('spoken to, he answers and moves the reminder', /19:00\s*Guitar practice/.test(now.panel) && /Moved to seven\./.test(now.panel) && now.heard.length === 2, now.panel);
  await click('[data-scene=door]');
  await done('door');
  now = await stage();
  check('a visitor\'s request is passed on, and only the owner\'s yes puts it on the calendar', /passed that on to Sam as a request, not a booking/.test(now.said[0]) && /Accepted/.test(now.panel) && /14:00\s*Lena: Half an hour about the next project/.test(now.panel) && /Nothing was promised before you said yes/.test(now.panel), now);
  await click('[data-replay]');
  await sleep(400);
  const midway = await b.q("({ bubbles: document.querySelectorAll('[data-thread] > *').length, panel: document.querySelector('[data-panel]').innerText })");
  check('Play again starts the moment over', midway.bubbles < 3 && /No requests waiting/.test(midway.panel), midway);
  await done('door');
  await b.evaluate("document.querySelector('[data-scene=door]').focus()");
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(300);
  check('the arrow keys move along the moments', (await b.q("document.querySelector('[data-stage]').dataset.scene")) === 'morning' && (await b.q('document.activeElement.dataset.scene')) === 'morning');
  check('still nothing wider than the screen', (await wide()) <= 1, await wide());

  console.log('\n== asking');
  await click('[data-chips] button');
  for (let i = 0; i < 60 && (await b.q("document.querySelectorAll('[data-answers] .bubble.said:not(.typing)').length")) < 2; i++) await sleep(150);
  let box = await b.q("({ bubbles: $$('[data-answers] .bubble:not(.typing)').map((e) => e.innerText), note: $('[data-ask-note]').innerText, closed: $('[data-asker]').dataset.closed ?? null })");
  check('a suggested question is asked of the model and its answer shown', box.bubbles.length === 3 && box.bubbles[1] === 'What\'s left today?' && box.bubbles[2] === 'You said: What\'s left today?' && /^4 questions left\./.test(box.note) && /Privacy/.test(box.note) && box.closed === null, box);
  check('the model was given the made-up day and the question, and nothing else', asked().length === 1 && asked()[0].body.messages.at(-1).content === 'What\'s left today?' && /a person who does not exist/.test(asked()[0].body.system[0].text) && /Sam lives in Lisbon/.test(asked()[0].body.system[0].text));
  await sleep(2200);
  await b.evaluate(`(() => { const input = document.getElementById('question'); input.value = 'How much is in <b>Cash</b>?'; document.querySelector('[data-ask-form]').requestSubmit(); })()`);
  for (let i = 0; i < 60 && (await b.q("document.querySelectorAll('[data-answers] .bubble.said:not(.typing)').length")) < 3; i++) await sleep(150);
  box = await b.q("({ bubbles: $$('[data-answers] .bubble:not(.typing)').map((e) => e.innerText), note: $('[data-ask-note]').innerText, tags: $$('[data-answers] b').length, input: $('#question').value })");
  check('a typed one too, shown as text and never as markup', box.bubbles.at(-1) === 'You said: How much is in <b>Cash</b>?' && box.tags === 0 && /^3 questions left\./.test(box.note) && box.input === '', box);
  await b.shot(`demo-${PART}-3-ask`);

  console.log('\n== another day');
  const seen = () => b.q(`({ day: document.documentElement.dataset.day, kept: localStorage.getItem('corvo.demo.day'), top: $('#top').innerText, of: $('#scenes .heading').innerText, tabs: $$('[data-tabs] [role=tab]').map((e) => e.innerText.replace(/\\s+/g, ' ').trim()), scene: $('[data-stage]').dataset.scene, ask: $('#ask').innerText, answers: $$('[data-answers] .bubble').map((e) => e.innerText), hold: $('#question').placeholder, said: $$('[data-thread] .bubble.said:not(.typing)').map((e) => e.innerText.trim()) })`);
  await click('[data-another]');
  for (let i = 0; i < 60 && (await b.q('document.documentElement.dataset.day')) === 'sam'; i++) await sleep(150);
  await sleep(300);
  let other = await seen();
  const who = await (await fetch(`http://localhost:5295/world.json?who=${other.day}`)).json();
  check('Show someone else\'s day brings a different person', other.day !== 'sam' && other.kept === other.day && who.person.name !== 'Sam' && other.of.includes(`the day of ${who.person.name}, who does not exist`) && other.of.includes(`${who.today.weekday} ${who.today.date}, ${who.person.city}`), { day: other.day, of: other.of });
  check('with that person\'s board, their six moments, and the first of them playing', other.top.includes(who.hero) && other.top.includes(who.calendar[0].what) && other.tabs.length === 6 && other.tabs[0] === `${who.scenes.morning.at} The morning briefing` && other.scene === 'morning' && !/Sam|Harbour Studio|Lisbon/.test(other.top + other.of), other.tabs);
  check('and the question box starts over about them', other.answers.length === 1 && other.answers[0] === `I have ${who.person.name}'s ${who.today.weekday} in front of me. What would you like to know?` && other.hold === `Ask about ${who.person.name}'s day` && other.ask.includes(`Ask Corvo about ${who.person.name}'s day`) && !/Sam/.test(other.ask), other.answers);
  check('their morning plays to its end in their own words', (await done('morning')) && (await seen()).said[0] === who.scenes.morning.lines[0]);
  await click('[data-scene=receipt]');
  await done('receipt');
  now = await stage();
  check('their receipt is read in their own money', now.said[0].includes(`${who.money.currency}${who.scenes.receipt.totalText} at ${who.scenes.receipt.shop}`) && now.panel.includes(who.scenes.receipt.shop) && now.fresh.length === 3, now);
  await click('[data-scene=door]');
  await done('door');
  now = await stage();
  check('and their visitor asks for them by name', now.said[0].includes(`passed that on to ${who.person.name} as a request`) && now.panel.includes(who.scenes.door.request.times[0].split(' ')[1]) && /Accepted/.test(now.panel), now.panel);
  await sleep(2200);
  await click('[data-chips] button');
  for (let i = 0; i < 60 && (await b.q("document.querySelectorAll('[data-answers] .bubble.said:not(.typing)').length")) < 2; i++) await sleep(150);
  const later = asked().at(-1).body;
  check('a question now is answered about the day on the page, with nothing of the last one behind it', asked().length === 3 && later.messages.length === 1 && later.system[0].text.includes(`${who.person.name} lives in ${who.person.city}`) && !/Sam lives/.test(later.system[0].text) && /^2 questions left\./.test(await b.q("document.querySelector('[data-ask-note]').innerText")), later.messages);
  check('nothing is wider than the screen with this day either', (await wide()) <= 1, await wide());
  await b.shot(`demo-${PART}-6-another`);
  await b.send('Page.navigate', { url: 'http://localhost:5295/' });
  await sleep(2500);
  const back = await seen();
  check('coming back, the page opens on yet another day than the last one seen', back.day !== other.day && typeof back.day === 'string' && back.tabs.length === 6 && back.kept === back.day, { was: other.day, now: back.day });

  console.log('\n== the waiting list');
  const fill = (email, note = '') => b.evaluate(`(() => { const form = document.querySelector('[data-join-form]'); form.elements.email.value = ${JSON.stringify(email)}; form.elements.note.value = ${JSON.stringify(note)}; form.scrollIntoView({ block: 'center', behavior: 'instant' }); })()`);
  await fill('not an address');
  await click('[data-join-form] button');
  await sleep(500);
  check('what is not an address is said to be none, and nothing is sent', (await b.q("document.querySelector('[data-join-problem]').hidden")) === false && /does not look like an email address/.test(await b.q("document.querySelector('[data-join-problem]').textContent")) && inbox().length === 0);
  await fill('Ada@Example.org', 'Keeping my medication straight');
  await click('[data-join-form] button');
  for (let i = 0; i < 60 && inbox().length === 0; i++) await sleep(150);
  await sleep(400);
  const joined = await b.q("({ form: document.querySelector('[data-join-form]').hidden, thanks: document.querySelector('[data-join-thanks]').hidden ? null : document.querySelector('[data-join-thanks]').innerText })");
  check('a real one is taken: the form gives way to a line saying what will happen', inbox().length === 1 && joined.form === true && /You are on the list\. You will get one message when Corvo opens, and nothing before that\./.test(joined.thanks), joined);
  await b.shot(`demo-${PART}-4-joined`);
  const faults = b.errors.filter((error) => !/Failed to fetch/.test(error));
  check('the page raised no error and broke none of its own rules about scripts and styles', faults.length === 0, faults);

  console.log('\n== on the owner\'s Visitors screen');
  await b.open({ 'companion.voice': 'off' });
  await b.press('[data-control=menu]');
  await sleep(400);
  await b.press('.menu button', 'Visitors');
  await sleep(900);
  const screen = () => b.q("$('.visitors:not([data-leaving])')?.innerText ?? null");
  for (let i = 0; i < 80 && !/ada@example\.org/.test((await screen()) ?? ''); i++) await sleep(150);
  let text = await screen();
  check('the address turns up there by itself, with what they wrote', /The demo page's waiting list/.test(text) && /1 person is waiting to hear/.test(text) && /ada@example\.org/.test(text) && /Keeping my medication straight/.test(text) && inbox().length === 0, text?.slice(text.indexOf('The demo page'), text.indexOf('The demo page') + 500));
  check('with what the demo did today', /Today it answered 3 questions for \$0\.00 of \$1\.00, and 1 address was left\./.test(text), text?.match(/Today it answered[^\n]*/)?.[0]);
  check('and nothing there is wider than the screen', (await wide()) <= 1, await wide());
  await b.evaluate("document.querySelector('[data-waiting]').scrollIntoView({ block: 'center', behavior: 'instant' })");
  await sleep(300);
  await b.shot(`demo-${PART}-5-waitlist`);
  await b.press('[data-waiting] [data-control^=delete-waiting-]');
  for (let i = 0; i < 40 && /ada@example\.org/.test((await screen()) ?? ''); i++) await sleep(150);
  text = await screen();
  check('Remove takes the address off the list for good', !/ada@example\.org/.test(text) && /Nobody yet\./.test(text) && JSON.parse(readFileSync(`${DATA}/waitlist.json`, 'utf8')).length === 0, text?.slice(text.indexOf('The demo page'), text.indexOf('The demo page') + 200));
} finally {
  await b?.close();
  demo.kill();
  process.kill(Number(readFileSync(`${V}/server-${COPY}.pid`, 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
