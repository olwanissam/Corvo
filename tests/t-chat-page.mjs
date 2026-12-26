/* The text chat, in the browser: typed and read, nothing spoken. PART=desk or PART=phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) + ')' : ''));
};
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-chat.sh ' + COPY);
await sleep(2500);
const until = async (probe, ok, tries = 100, gap = 100) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
/* The file may be read while it is being written; such a read is simply tried again. */
const seen = () => { for (let i = 0; i < 5; i++) { try { return JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')); } catch { /* again */ } } return {}; };

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9851, motion: false }) : await browser({ port: 9852, width: 390, height: 844, motion: false });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.open({ 'companion.voiceSettings': JSON.stringify({ standby: false, fill: false, first: false }) });
  const state = () =>
    b.q(`({
      on: !!$('.chat:not([data-leaving])'),
      pressed: $('.composer .chat-switch')?.getAttribute('aria-pressed') ?? null,
      lines: $$('.chat ol li[data-who]').filter((e) => !e.classList.contains('typing')).map((e) => (e.dataset.earlier !== undefined ? '~' : '') + e.dataset.who + ': ' + e.innerText.trim()),
      hint: $('.chat li.hint')?.innerText ?? null,
      speaker: !!$('.composer button.quiet'),
      mic: !!$('.composer button.mic'),
      voice: localStorage.getItem('companion.voice'),
      kept: localStorage.getItem('companion.textChat'),
      placeholder: $('.composer textarea').placeholder,
      focused: document.activeElement === $('.composer textarea'),
      exchange: !!$('.exchange'),
      said: $('.exchange .said p')?.innerText ?? null,
      spoken: window.__t.speak.length,
    })`);
  /** Type a message and wait until the model has been asked it and its reply is over. */
  const tell = async (words) => {
    await b.type(words);
    await until(async () => seen(), (s) => s.said === words, 100, 100);
    await sleep(1200);
  };
  const box = (selector) => b.q(`(() => { const e = $(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) }; })()`);

  if (PART === 'desk') {
    const first = await state();
    check('the page opens on voice: no chat, its switch in the message box and not pressed', !first.on && first.pressed === 'false' && first.speaker && first.exchange, first);
    await b.shot('chat-desk-0-voice');

    await b.press('.composer .chat-switch');
    await sleep(500);
    let s = await state();
    check('pressing the switch opens the chat and lights the switch', s.on && s.pressed === 'true', s);
    check('the voice goes off, and what it was is kept for the way back', s.voice === 'off' && s.kept === 'voice', s);
    check('the buttons for his voice and the microphone stand aside', !s.speaker && !s.mic, s);
    check('the box is ready to be typed into and says so', s.focused && s.placeholder === 'Type to Corvo', s);
    check('an empty chat says what it is for', /answers here in writing/.test(s.hint ?? '') && s.lines.length === 0, s);
    check('the subtitles and the last exchange stand aside for it', !s.exchange, s);
    await b.shot('chat-desk-1-empty');

    const spokenBefore = s.spoken;
    await tell('hello there');
    s = await state();
    check('a typed message and its answer are two lines, each on its side', JSON.stringify(s.lines) === JSON.stringify(['you: hello there', 'them: You said: hello there.']), s.lines);
    check('the model is told the message came by text chat', /text chat/.test(seen().brackets ?? ''), seen());
    check('and its instructions say what that means', seen().system === true, seen());
    check('nothing was spoken', s.spoken === spokenBefore, { before: spokenBefore, after: s.spoken });

    /* The drawn mouth, frame by frame, while a long answer is written out: the two curves of the mouth are 72 apart when it is fully open. */
    await b.evaluate(`(() => { window.__mouth = []; const watch = () => { requestAnimationFrame(watch); const d = document.querySelector('svg path[fill="#5a2323"]')?.getAttribute('d'); if (!d) return; const n = d.match(/-?[0-9.]+/g).map(Number); window.__mouth.push((n[7] - n[3]) / 72); }; requestAnimationFrame(watch); })()`);
    await tell('long');
    await sleep(2500);
    const mouth = await b.t('window.__mouth');
    check('his mouth stays shut while the answer is written: nothing is being said', mouth.length > 30 && Math.max(...mouth) - Math.min(...mouth) < 0.03, { frames: mouth.length, least: Math.min(...mouth), most: Math.max(...mouth) });
    s = await state();
    check('a second exchange follows the first', s.lines.length === 4 && s.lines[2] === 'you: long' && /^them: Here is the longer answer/.test(s.lines[3]), s.lines);
    const fit = await b.q(`(() => { const p = $('.chat').getBoundingClientRect(), c = $('.composer').getBoundingClientRect(), o = $('.chat ol'); return { top: Math.round(p.top), bottom: Math.round(p.bottom), composer: Math.round(c.top), width: Math.round(p.width), composerWidth: Math.round(c.width), atFoot: o.scrollHeight - o.scrollTop - o.clientHeight < 3 }; })()`);
    check('the chat sits over the message box, as wide as it, inside the screen and at its latest line', fit.top >= 0 && fit.bottom <= fit.composer && fit.width === fit.composerWidth && fit.atFoot, fit);
    const sides = await b.q(`(() => { const o = $('.chat ol').getBoundingClientRect(); const mid = (o.left + o.right) / 2; return $$('.chat ol li[data-who] p').map((p) => { const r = p.getBoundingClientRect(); return (r.left + r.right) / 2 > mid ? 'right' : 'left'; }); })()`);
    check('yours are on the right and his on the left', sides.join() === 'right,left,right,left', sides);
    await b.shot('chat-desk-2-talk');

    /* Come back to the page: the chat is as it was left, with today's conversation above. */
    await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: b.settings });
    b.settings = null;
    await b.send('Page.reload');
    await sleep(4500);
    s = await until(state, (v) => v.lines.length >= 4, 60, 100);
    check('opening the page again finds the chat still on and the voice still off', s.on && s.pressed === 'true' && s.voice === 'off' && s.kept === 'voice', s);
    check('with today\'s conversation above, marked as earlier', JSON.stringify(s.lines.slice(0, 3)) === JSON.stringify(['~you: hello there', '~them: You said: hello there.', '~you: long']) && /^~them: Here is the longer/.test(s.lines[3]) && s.lines.length === 4, s.lines);
    await tell('again');
    s = await state();
    check('a new message goes under it, with a line between the earlier ones and it', s.lines.length === 6 && s.lines[4] === 'you: again' && (await b.q("$$('.chat li[data-first-new]').map((e) => e.innerText.trim())")).join() === 'again', s.lines);
    await b.shot('chat-desk-3-earlier');

    await b.press('.chat header button', 'Back to voice');
    await sleep(600);
    s = await state();
    check('Back to voice closes the chat and gives him his voice again', !s.on && s.pressed === 'false' && s.voice === 'on' && s.kept === null, s);
    check('and the speaker button and the subtitles are back', s.speaker && s.exchange && s.mic === first.mic, s);

    const spokenThen = s.spoken;
    await tell('still here');
    s = await until(state, (v) => v.spoken > spokenThen, 60, 100);
    check('on voice a reply is spoken again', s.spoken > spokenThen, { then: spokenThen, now: s.spoken });
    await b.press('.composer .chat-switch');
    await sleep(600);
    s = await state();
    check('what was said by voice is in the chat when it is opened again', s.on && s.lines.includes('you: still here') && s.lines.includes('them: You said: still here.'), s.lines);

    await tell('back to voice');
    s = await until(state, (v) => !v.on, 60, 100);
    check('asked to, he leaves the chat himself', !s.on && s.voice === 'on' && /The text chat is off/.test(seen().given ?? ''), { on: s.on, voice: s.voice, given: seen().given });
    await sleep(1500);
    await tell('switch to text');
    s = await until(state, (v) => v.on, 60, 100);
    check('and asked to, he switches it on', s.on && s.voice === 'off' && /The text chat is on/.test(seen().given ?? ''), { on: s.on, voice: s.voice, given: seen().given });
    check('his answer to that is read in the chat', s.lines.at(-1) === 'them: Text chat is on. Type away.' || (await until(state, (v) => v.lines.at(-1) === 'them: Text chat is on. Type away.', 40, 100)).lines.at(-1) === 'them: Text chat is on. Type away.', s.lines.slice(-3));
    await tell('unmute');
    s = await until(state, (v) => !v.on, 60, 100);
    check('giving him his voice back ends the chat, since the chat is for reading', !s.on && s.voice === 'on' && s.kept === null, s);
  } else {
    let s = await state();
    const row = await b.q(`(() => { const r = $('.composer .row').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), buttons: $$('.composer .row > button').map((e) => { const x = e.getBoundingClientRect(); return [Math.round(x.left), Math.round(x.right), Math.round(x.width)]; }), box: Math.round($('.composer textarea').getBoundingClientRect().width), view: innerWidth }; })()`);
    check('phone: on voice the message box holds its buttons and still leaves room to type', row.view === 390 && row.buttons.every(([left, right]) => left >= row.left && right <= row.right) && row.box >= 105, row);
    await b.shot('chat-phone-0-voice');
    await b.press('.composer .chat-switch');
    await sleep(500);
    await tell('long');
    s = await state();
    const panel = await box('.chat');
    const composer = await box('.composer');
    check('phone: the chat is inside the screen, over the message box', s.on && panel.left >= 0 && panel.right <= 390 && panel.top >= 0 && panel.bottom <= composer.top, { panel, composer });
    const back = await box('.chat header button');
    check('phone: the way back is in view, and the note gives way to it', back.left >= panel.left && back.right <= panel.right && (await b.q("getComputedStyle($('.chat header small')).visibility")) === 'hidden', back);
    check('phone: the answer is read whole', s.lines.length === 2 && /several lines of the chat\.$/.test(s.lines[1]), s.lines);
    const wide = await box('.composer textarea');
    check('phone: with two buttons aside there is more room to type', wide.width > row.box, { before: row.box, now: wide.width });
    await b.shot('chat-phone-1-talk');
    await b.press('.tabs > button', 'Today');
    await sleep(1200);
    const withCards = await box('.chat');
    check('phone: with the day\'s cards open the chat is still inside the screen', withCards.left >= 0 && withCards.right <= 390 && withCards.top >= 0, withCards);
    await b.shot('chat-phone-2-cards');
  }
  const errors = [...new Set(b.errors ?? [])].filter((e) => !/worklet|AudioContext|favicon/i.test(e));
  check('the page reported no errors', errors.length === 0, errors);
} catch (error) {
  failed++;
  console.log('FAIL  the suite stopped: ' + (error?.stack ?? error));
} finally {
  await b?.close();
  try { process.kill(Number(readFileSync(`${V}/server-${COPY}.pid`, 'utf8').trim())); } catch { /* gone */ }
}
console.log(failed === 0 ? 'ALL PASS' : failed + ' FAILED');
process.exit(0);
