/* In the browser: first words on a page nobody has touched wait for the touch and are then heard; and a spoken message is not cut short while the recogniser starts again. A pretend model. PART: wait or touch. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'touch';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) + ')' : ''));
};
const DATA = V + '/' + COPY + '/data';
mkdirSync(DATA, { recursive: true });
writeFileSync(DATA + '/transcript.jsonl', JSON.stringify({ at: new Date(Date.now() - 5 * 3_600_000).toISOString(), channel: 'chat', heard: 'I will do my legs session today', said: 'Good. It is on your list.', did: [] }) + '\n');
execSync('bash ' + V + '/start-first.sh ' + COPY);
await sleep(2500);
const hour = new Date().getHours();
const waking = hour >= 7 && hour < 23;
const settings = { 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: false, delay: 0, wake: false }) };
const LINE = 'How did the legs session go?';
const HINT = 'Tap or click anywhere so you can hear me.';
const hint = (b) => b.q("$('.unheard')?.textContent.trim() ?? null");
const shows = (b, words) => b.q(`document.body.innerText.includes(${JSON.stringify(words)})`);
const voices = (b) => b.t('__t.speak.map((entry) => entry.text)');
const sounded = (b) => b.t('__t.sources.filter((source) => !source.loop && source.start !== null).length');

let b;
try {
  b = await browser({ port: PART === 'wait' ? 9861 : 9862 });
  await b.open(settings);
  if (!waking) console.log('note  run outside waking hours (' + hour + ':00 here), so he does not speak first and the first-words checks are skipped');

  if (waking && PART === 'touch') {
    console.log('== first words, with a touch');
    let hinted = null;
    for (let i = 0; i < 50 && !hinted; i++) { await sleep(200); hinted = await hint(b); }
    check('with the voice on and the page untouched, he says on screen why he cannot be heard', hinted === HINT, hinted);
    await sleep(1500);
    check('and holds his first words back meanwhile: nothing shown as said, no voice fetched', !(await shows(b, LINE)) && (await voices(b)).length === 0 && (await sounded(b)) === 0, await voices(b));
    await b.shot('unheard-1-waiting');
    await b.press('.unheard');
    let said = false;
    for (let i = 0; i < 40 && !said; i++) { await sleep(150); said = await shows(b, LINE); }
    check('a touch lets them out: the line is said from its start', said);
    check('with its voice fetched and sounded', (await voices(b)).includes(LINE) && (await sounded(b)) >= 1, { voices: await voices(b), sounded: await sounded(b) });
    check('and the notice is gone', (await hint(b)) === null);
  }

  if (waking && PART === 'wait') {
    console.log('== first words, with no touch');
    let hinted = null;
    for (let i = 0; i < 50 && !hinted; i++) { await sleep(200); hinted = await hint(b); }
    check('the notice shows', hinted === HINT, hinted);
    const began = Date.now();
    let said = false;
    for (let i = 0; i < 120 && !said; i++) { await sleep(200); said = await shows(b, LINE); }
    const waited = Date.now() - began;
    check('after a while with no touch the words pass in writing', said && waited > 8000 && waited < 15000, waited + ' ms');
    check('without a voice, and with the notice still up', (await voices(b)).length === 0 && (await hint(b)) === HINT);
    for (let i = 0; i < 40; i++) { await sleep(200); const v = await b.view(); if (v.said && !v.caption) break; }
    await b.type('hello');
    let answered = false;
    for (let i = 0; i < 60 && !answered; i++) { await sleep(150); answered = (await voices(b)).includes('Mm.'); }
    check('once the page is touched, what he says next is heard and the notice goes', answered && (await hint(b)) === null, await voices(b));
  }

  if (PART === 'touch') {
    console.log('\n== a message while the recogniser starts again');
    if (!waking) await b.press('.composer textarea');
    for (let i = 0; i < 60; i++) { await sleep(150); const v = await b.view(); if (!v.caption) break; }
    await sleep(600);
    const heardAs = async (limit, not = '') => { for (let i = 0; i < limit / 50; i++) { await sleep(50); const v = await b.view(); if (v.heard && v.heard !== not && !v.live) return v.heard; } return (await b.view()).heard; };
    await b.press('.composer .mic');
    for (let i = 0; i < 100 && !(await b.view()).live; i++) await sleep(50);
    await b.t("__t.say('remind me to call')");
    await sleep(500);
    /* The recogniser stops by itself, as a phone's does at every breath, and its successor takes a second to hear anything. */
    await b.t('__t.engineEnds()');
    await sleep(1100);
    check('the message is still open a second after the last word, while nothing could be heard', (await b.view()).live === true && (await b.view()).heard !== 'remind me to call', await b.view());
    await b.t('__t.sr.live.onstart?.()');
    await sleep(500);
    await b.t("__t.say('the dentist tomorrow')");
    const whole = await heardAs(4000);
    check('what is said once it listens again belongs to the same message', whole === 'remind me to call the dentist tomorrow', whole);
    /* Hands free: he listens again by himself once he has answered. */
    for (let i = 0; i < 200 && !((await b.view()).live && (await b.t('__t.sr.live?.state')) === 'on'); i++) await sleep(50);
    await sleep(300);
    await b.t("__t.say('add milk')");
    await sleep(300);
    await b.t('__t.engineEnds()');
    const began = Date.now();
    const short = await heardAs(6000, whole);
    check('a recogniser that never says it is listening does not hold the message for ever', short === 'add milk' && Date.now() - began < 4500, short + ' after ' + (Date.now() - began) + ' ms');
    await sleep(600);
    const log = readFileSync(V + '/server-' + COPY + '.log', 'utf8');
    const lines = log.split('\n').filter((line) => line.startsWith('[voice] message ended'));
    check('how each message ended is in the server\'s log, in numbers and without the words', lines.length >= 2 && /pause, 38 characters, \d+ ms after the last word/.test(lines[0]) && /1 restarts/.test(lines[0]) && !/dentist|milk/.test(log), lines);
  }

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
