/* In the browser, as an iPhone: a recogniser that stops with nothing is started again for a while, a message ends when the page goes out of sight, a blocked output says so and plays at the next touch, and both kinds of failure reach the server's log. A pretend model. PART: listen or speak. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'listen';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) + ')' : ''));
};
execSync('bash ' + V + '/start-ideas.sh ' + COPY);
await sleep(2500);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const settings = { 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: false, delay: 0, wake: false, first: false, fill: false, standby: false }) };
const log = () => readFileSync(`${V}/server-${COPY}.log`, 'utf8').split('\n').filter((line) => line.startsWith('[voice]'));
const HINT = 'Tap or click anywhere so you can hear me.';

let b;
try {
  b = await browser({ port: PART === 'listen' ? 9883 : 9884, width: 390, height: 844 });
  await b.send('Emulation.setUserAgentOverride', { userAgent: IPHONE, platform: 'iPhone' });
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  /* The output can be taken away, as a phone does at a call or while it listens: it then says it is not running and will not start. */
  await b.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state');
      window.__taken = false;
      Object.defineProperty(BaseAudioContext.prototype, 'state', { configurable: true, get() { return window.__taken ? 'interrupted' : real.get.call(this); } });
      const resume = AudioContext.prototype.resume;
      AudioContext.prototype.resume = function () { return window.__taken ? Promise.reject(new DOMException('not allowed', 'NotAllowedError')) : resume.call(this); };
      navigator.audioSession = { type: 'auto' };
      window.__synth = [];
      const speak = speechSynthesis.speak.bind(speechSynthesis);
      speechSynthesis.speak = (u) => { if (window.__dumb) return void setTimeout(() => u.onerror?.(new Event('error')), 50); window.__synth.push('speak'); for (const e of ['start', 'boundary', 'end', 'error']) u.addEventListener(e, (ev) => window.__synth.push(e + (ev.error ? ':' + ev.error : ''))); speak(u); };
    })()`,
  });
  await b.open(settings);
  const made = () => b.t('__t.sr.made.length');
  const live = async () => (await b.view()).live;
  const sounded = () => b.t('__t.sources.filter((source) => !source.loop && source.start !== null).length');
  const hint = () => b.q("$('.unheard')?.textContent.trim() ?? null");
  const quiet = async () => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.said && !v.caption) return; } };

  if (PART === 'listen') {
    console.log('== a first try that hears nothing');
    await b.press('.composer .mic');
    await sleep(400);
    check('on a phone the recogniser hears one stretch at a time', (await b.t('__t.sr.log.find((entry) => entry[0] === "start")'))?.[3] === false && (await live()));
    await b.t('__t.engineEnds()');
    await sleep(700);
    check('one that stops at once with nothing is started again, and the listening goes on', (await live()) && (await made()) === 2, await made());
    await b.t('__t.engineEnds("audio-capture")');
    await sleep(700);
    check('and so is one that fails for a moment', (await live()) && (await made()) === 3, await made());
    await b.t('__t.say("what is on today")');
    let heard = null;
    for (let i = 0; i < 80 && !heard; i++) { await sleep(100); const v = await b.view(); if (v.heard && !v.live) heard = v.heard; }
    check('what is then said is taken as the message', heard === 'what is on today', heard);
    await sleep(500);
    const ended = log().findLast((line) => line.includes('message ended')) ?? '';
    check('how it went is in the log, with the browser', /message ended: pause, 16 characters/.test(ended) && /3 runs over \d+ ms, error audio-capture, phone, detector (not possible here|switched off), Safari on iPhone$/.test(ended), ended);
    const cannot = log().filter((line) => line.includes('cannot be spoken over'));
    check('and, once, why a reply cannot be spoken over on a phone', cannot.length === 1 && /replies cannot be spoken over: (the setting is off|not possible in this browser), detector not possible here, Safari on iPhone$/.test(cannot[0]), cannot.join(' | '));

    console.log('\n== nothing said at all');
    await quiet();
    for (let i = 0; i < 40 && !(await live()); i++) await sleep(150);
    check('after the answer he listens again, hands free', await live());
    const from = Date.now();
    await sleep(3000);
    await b.t('__t.engineEnds()');
    await sleep(600);
    check('three seconds in, a recogniser that gives up is still started again', await live());
    await sleep(Math.max(0, 8400 - (Date.now() - from)));
    await b.t('__t.engineEnds()');
    await sleep(600);
    check('past eight seconds of nothing, the listening ends', !(await live()));
    check('and that is logged as heard nothing', /message ended: engine, 0 characters/.test(log().at(-1) ?? ''), log().at(-1));

    console.log('\n== the page goes out of sight');
    await b.press('.composer .mic');
    await sleep(400);
    await b.t('__t.say("remind me to call the bank")');
    await sleep(200);
    await b.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));");
    let sent = null;
    for (let i = 0; i < 40 && !sent; i++) { await sleep(100); const v = await b.view(); if (v.heard === 'remind me to call the bank' && !v.live) sent = v.heard; }
    check('the message ends there, with what was heard', sent === 'remind me to call the bank', (await b.view()).heard);
    check('and the log says why', /message ended: hidden/.test(log().at(-1) ?? ''), log().at(-1));
    await b.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange'));");
  }

  if (PART === 'speak') {
    console.log('== the output is taken away');
    await b.press('.composer textarea');
    await b.type('hello');
    await quiet();
    const first = await sounded();
    check('to begin with his answer is heard', first >= 1, first);
    check('and the output is never put to sleep on a phone', (await b.q('window.__taken')) === false);
    await b.evaluate('window.__taken = true');
    await b.type('and again');
    let hinted = null;
    for (let i = 0; i < 60 && !hinted; i++) { await sleep(150); hinted = await hint(); }
    check('with the output taken away, he says on screen that he cannot be heard', hinted === HINT, hinted);
    await sleep(1200);
    check('and holds the answer back for a touch', (await sounded()) === first && !(await b.view()).caption, await b.view());
    await b.shot('phonevoice-1-blocked');
    await b.evaluate('window.__taken = false');
    await b.press('.unheard');
    let played = false;
    for (let i = 0; i < 40 && !played; i++) { await sleep(150); played = (await sounded()) > first; }
    check('a touch brings it back: the answer is heard from its start', played && (await hint()) === null, await sounded());
    await quiet();

    console.log('\n== and nobody touches the page');
    const before = await sounded();
    await b.evaluate('window.__taken = true');
    await b.type('once more');
    const began = Date.now();
    let said = false;
    for (let i = 0; i < 120 && !said; i++) { await sleep(200); const v = await b.view(); said = Boolean(v.said && /fine by me/.test(v.said) && !v.caption && Date.now() - began > 3000); }
    check('the answer passes in writing after the wait', said && (await sounded()) === before && Date.now() - began > 9000, Date.now() - began + ' ms');
    await sleep(600);
    const line = log().findLast((entry) => /reply/.test(entry)) ?? '';
    check("there the browser's own voice speaks it, which is in the log with the state of the output and the browser", /reply spoken in the browser's own voice, output interrupted, Safari on iPhone$/.test(line), { log: log().slice(-3), synth: await b.q('window.__synth') });
    await quiet();
    await b.evaluate('window.__dumb = true');
    await b.type('one last time');
    let noted = '';
    for (let i = 0; i < 100 && !/not heard/.test(noted); i++) { await sleep(200); noted = log().at(-1) ?? ''; }
    check('and with no voice of the browser either, the reply is logged as not heard', /reply not heard: output not running, output interrupted, Safari on iPhone$/.test(noted), log().slice(-3));
    await quiet();
    await b.evaluate('window.__dumb = false');

    console.log('\n== the silent switch');
    await b.evaluate('window.__taken = false');
    await b.press('.composer textarea');
    await sleep(300);
    await b.evaluate(`(() => { const kept = JSON.parse(localStorage.getItem('companion.voiceSettings')); localStorage.setItem('companion.voiceSettings', JSON.stringify({ ...kept, loud: true })); })()`);
    await b.open({ ...settings, 'companion.voiceSettings': JSON.stringify({ ...JSON.parse(settings['companion.voiceSettings']), loud: true }) });
    await b.press('.composer textarea');
    await b.type('hello');
    let kind = null;
    for (let i = 0; i < 60 && kind !== 'playback'; i++) { await sleep(100); kind = await b.q('navigator.audioSession.type'); }
    check('with the setting on, his voice is played as music is while he speaks', kind === 'playback', kind);
    await quiet();
    await sleep(400);
    check('and that is taken back when he has finished', (await b.q('navigator.audioSession.type')) === 'auto', await b.q('navigator.audioSession.type'));
  }

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(`${V}/server-${COPY}.pid`, 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
