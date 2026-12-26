/* The keyboard's key for the microphone, in the browser. PART=f2 (MIC_KEY not set, hands free), hold (Alt+M, hold to talk), typing (a key that types) or off. COPY names a fresh copy of the app. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART;
const SETTING = { f2: '-', hold: 'alt + m', typing: '`', off: 'off' }[PART];
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) + ')' : ''));
};
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execFileSync('bash', [V + '/start-key.sh', COPY, SETTING]);
await sleep(2500);
const seen = () => { for (let i = 0; i < 5; i++) { try { return JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')); } catch { /* being written: again */ } } return {}; };
const until = async (probe, ok, tries = 80, gap = 100) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };

/* His voice is a short clip, and the server's own answer about the voice is passed on, with the key in it. */
const STUB = `(() => {
  const realFetch = window.fetch.bind(window);
  const wav = () => {
    const rate = 16000, n = rate * 0.3, view = new DataView(new ArrayBuffer(44 + n * 2));
    const put = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    put(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); put(36, 'data'); view.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 220) * 6000, true);
    return view.buffer;
  };
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.endsWith('/api/voice')) { const answer = await (await realFetch(input, init)).json(); window.__voice = answer; return new Response(JSON.stringify({ ...answer, hosted: true }), { headers: { 'Content-Type': 'application/json' } }); }
    if (url.endsWith('/api/speak')) return new Response(wav(), { headers: { 'Content-Type': 'audio/wav' } });
    return realFetch(input, init);
  };
})()`;

const KEYS = {
  F2: { key: 'F2', code: 'F2', windowsVirtualKeyCode: 113 },
  F3: { key: 'F3', code: 'F3', windowsVirtualKeyCode: 114 },
  m: { key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77 },
  '`': { key: '`', code: 'Backquote', windowsVirtualKeyCode: 192 },
  Alt: { key: 'Alt', code: 'AltLeft', windowsVirtualKeyCode: 18 },
};
const HELD = { alt: 1, ctrl: 2, meta: 4, shift: 8 };

let b;
try {
  b = await browser({ port: 9854, stubVoice: false, mic: true, motion: false });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
  const down = (name, held = [], more = {}) => b.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...KEYS[name], modifiers: held.reduce((sum, one) => sum + HELD[one], 0), ...more });
  const up = (name, held = []) => b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...KEYS[name], modifiers: held.reduce((sum, one) => sum + HELD[one], 0) });
  const tap = async (name, held = []) => { await down(name, held); await up(name, held); };
  /** A key that types: the press carries the character, as a real one does. */
  const typed = async (name) => { await b.send('Input.dispatchKeyEvent', { type: 'keyDown', ...KEYS[name], text: KEYS[name].key }); await up(name); };
  const state = () =>
    b.q(`({
      live: $('.composer .mic')?.dataset.live === 'true',
      title: $('.composer .mic')?.title ?? null,
      shortcut: $('.composer .mic')?.getAttribute('aria-keyshortcuts') ?? null,
      listening: window.__t.sr.live !== null,
      recognisers: window.__t.sr.made.length,
      box: $('.composer textarea').value,
      chat: !!$('.chat:not([data-leaving])'),
      voice: window.__voice?.micKey,
    })`);
  const listening = (want) => until(state, (s) => s.live === want && s.listening === want);
  const say = (words) => b.t('__t.say(' + JSON.stringify(words) + ')');
  const open = async (settings = {}) => {
    await b.open({ 'companion.voiceSettings': JSON.stringify({ standby: false, fill: false, first: false, interrupt: false, ...settings }) });
    await until(state, (s) => s.voice !== undefined);
    /* One real press on the page, as the browser asks before it will play or listen. */
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 300, button: 'left', clickCount: 1 });
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 700, y: 300, button: 'left', clickCount: 1 });
    await sleep(300);
  };

  if (PART === 'f2') {
    console.log('== MIC_KEY not set: F2, hands free');
    await open();
    let s = await state();
    check('the server names F2 when no key is set', s.voice === 'F2', s.voice);
    check('the microphone button says which key', /\(F2\)$/.test(s.title ?? '') && s.shortcut === 'F2', JSON.stringify({ title: s.title, shortcut: s.shortcut }));
    check('nothing is listening yet', !s.live && !s.listening);

    await tap('F2');
    s = await listening(true);
    check('F2 opens the microphone', s.live && s.listening, JSON.stringify(s));
    check('and the button says how to stop, with the key', /^Stop listening \(F2\)$/.test(s.title ?? ''), s.title);
    await say('what is on today');
    await sleep(200);
    await tap('F2');
    const sent = await until(seen, (now) => now.said === 'what is on today');
    check('F2 again stops and sends what was heard', sent.said === 'what is on today', JSON.stringify(sent));
    await until(state, (now) => !now.live || now.recognisers > 1, 60);

    /* Hands free listens again after the answer; that is put away before the next check. */
    await b.key('Escape');
    await sleep(1500);
    if ((await state()).live) { await tap('F2'); await listening(false); }
    await sleep(500);

    console.log('\n== other keys, and other places');
    const before = (await state()).recognisers;
    await tap('F3');
    await tap('F2', ['ctrl']);
    await tap('F2', ['shift']);
    await sleep(400);
    s = await state();
    check('another key, or F2 with Ctrl or Shift held, does nothing', !s.live && s.recognisers === before, JSON.stringify(s));

    await b.evaluate(`document.querySelector('.composer textarea').focus()`);
    await tap('F2');
    s = await listening(true);
    check('F2 works while the cursor is in the message box, since it types nothing', s.live && s.box === '', JSON.stringify(s));
    await tap('F2');
    await listening(false);
    await sleep(800);
    if ((await state()).live) { await tap('F2'); await listening(false); }

    console.log('\n== from the text chat');
    await b.press('.composer .chat-switch');
    s = await until(state, (now) => now.chat);
    check('the text chat is on, and the microphone button is away', s.chat && s.title === null, JSON.stringify(s));
    await tap('F2');
    s = await until(state, (now) => !now.chat && now.live);
    check('F2 leaves the chat and opens the microphone', !s.chat && s.live && s.listening, JSON.stringify(s));
    await tap('F2');
    await listening(false);

    console.log('\n== on the Voice screen');
    await b.evaluate(`document.querySelector('.composer .mic')?.blur()`);
    const words = await (async () => {
      await b.press('.more > button');
      await sleep(400);
      await b.press('.menu button', 'Settings');
      await sleep(900);
      return b.q(`[...document.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')?.textContent === 'Talking')?.innerText ?? null`);
    })();
    check('the Voice screen names the key under both ways of talking', words !== null && (words.match(/F2 on the keyboard/g) ?? []).length === 2, words);
  }

  if (PART === 'hold') {
    console.log('== MIC_KEY=alt + m, hold to talk');
    await open({ talk: 'hold' });
    let s = await state();
    check('the server writes the key the one way', s.voice === 'Alt+M', s.voice);
    check('the microphone button says which key', /\(Alt\+M\)$/.test(s.title ?? '') && s.shortcut === 'Alt+M', JSON.stringify({ title: s.title, shortcut: s.shortcut }));

    await tap('m');
    await tap('F2');
    await sleep(400);
    s = await state();
    check('M alone, or F2, does nothing', !s.live && s.recognisers === 0, JSON.stringify(s));

    await down('Alt', ['alt']);
    await down('m', ['alt']);
    s = await listening(true);
    check('holding Alt+M opens the microphone', s.live && s.listening, JSON.stringify(s));
    const made = s.recognisers;
    for (let i = 0; i < 5; i++) await down('m', ['alt'], { autoRepeat: true });
    await sleep(300);
    s = await state();
    check('the key repeating while held starts nothing new', s.live && s.recognisers === made, JSON.stringify(s));
    await say('hold on a second');
    await sleep(200);
    /* Alt is let go first, as often happens: the letter coming up is what ends it. */
    await up('Alt');
    await sleep(200);
    s = await state();
    check('letting go of Alt alone does not end it', s.live, JSON.stringify(s));
    await up('m');
    const sent = await until(seen, (now) => now.said === 'hold on a second');
    check('letting go of the key sends what was heard', sent.said === 'hold on a second', JSON.stringify(sent));
    s = await listening(false);
    check('and the microphone is shut, with no listening again by itself', !s.live && !s.listening, JSON.stringify(s));

    await sleep(1500);
    await down('Alt', ['alt']);
    await down('m', ['alt']);
    await listening(true);
    await b.evaluate(`window.dispatchEvent(new Event('blur'))`);
    s = await listening(false);
    check('leaving the window with the key down lets go of it', !s.live, JSON.stringify(s));
    await up('m');
    await up('Alt');
  }

  if (PART === 'typing') {
    console.log('== MIC_KEY=` : a key that types');
    await open();
    let s = await state();
    check('the server names the key', s.voice === '`' && /\(`\)$/.test(s.title ?? ''), JSON.stringify({ voice: s.voice, title: s.title }));
    await b.evaluate(`document.querySelector('.composer textarea').focus()`);
    await typed('`');
    await sleep(400);
    s = await state();
    check('in the message box it is typed, and nothing listens', s.box === '`' && !s.live && s.recognisers === 0, JSON.stringify(s));
    await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(i, ''); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
    await typed('`');
    s = await listening(true);
    check('away from a box it opens the microphone', s.live && s.listening && s.box === '', JSON.stringify(s));
    await typed('`');
    s = await listening(false);
    check('and again shuts it', !s.live, JSON.stringify(s));
  }

  if (PART === 'off') {
    console.log('== MIC_KEY=off');
    await open();
    let s = await state();
    check('the server names no key', s.voice === null, JSON.stringify(s.voice));
    check('the microphone button names none either', s.title === 'Talk to Corvo' && s.shortcut === null, JSON.stringify({ title: s.title, shortcut: s.shortcut }));
    await tap('F2');
    await sleep(500);
    s = await state();
    check('F2 does nothing', !s.live && s.recognisers === 0, JSON.stringify(s));
    await b.press('.composer .mic');
    s = await listening(true);
    check('the button itself still works', s.live, JSON.stringify(s));
  }

  console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
} catch (error) {
  failed++;
  console.log('FAIL  the run itself  (' + (error?.stack ?? error) + ')');
} finally {
  await b?.close();
  try { process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim())); } catch { /* gone */ }
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
