/*
 * Speaking over the assistant on a phone, the experiment. As an iPhone, with the real voice detector and a microphone
 * that is a recording: twelve seconds of silence, then four and a half seconds of a person talking. The speech
 * recogniser is stood in for, and so is the voice. Port 5199 must be serving a fresh copy whose log is
 * server-carry.log (start-carry.sh), where "tell me a long story" is answered at length.
 */
import { readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';
const V = process.env.TEST_WORK;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== '' ? `  (${String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)})` : ''}`); };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const kept = (more) => ({ 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: true, delay: 0, wake: false, first: false, fill: false, standby: false, ...more }) });
const lines = () => readFileSync(`${V}/server-carry.log`, 'utf8').split('\n').filter((line) => line.startsWith('[voice]'));

async function phone(port, more) {
  const b = await browser({ port, width: 390, height: 844, mic: `${V}/mic.wav` });
  await b.send('Emulation.setUserAgentOverride', { userAgent: IPHONE, platform: 'iPhone' });
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  /* The kind of sound the page asks the phone for, each time it changes. */
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { let type = 'auto'; window.__session = []; navigator.audioSession = { get type() { return type; }, set type(next) { type = next; window.__session.push(next); } }; })()` });
  await b.open(kept(more));
  const tracks = () => b.t('__t.tracks.map((track) => track.readyState)');
  const made = () => b.t('__t.sr.made.length');
  /** How much of the voice is sounding or still to sound. */
  const playing = () => b.t('__t.sources.filter((source) => !source.loop && source.start !== null && source.stopped === null && source.ended === null).length');
  const until = async (test, ms) => { for (let waited = 0; waited < ms; waited += 150) { const got = await test(); if (got) return got; await sleep(150); } return null; };
  const story = async () => {
    await b.press('.composer .mic');
    await sleep(600);
    const before = { made: await made(), tracks: await tracks() };
    await b.t('__t.say("tell me a long story")');
    await until(async () => (await b.view()).heard === 'tell me a long story', 8000);
    return before;
  };
  return { b, tracks, made, playing, until, story };
}

console.log('## switched off, as it is until asked for');
{
  const before = lines().length;
  const { b, tracks, story, until } = await phone(9885, {});
  const offered = await b.evaluate(`(async () => { document.querySelector('[data-control=menu]').click(); await new Promise((r) => setTimeout(r, 500)); [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Settings')).click(); await new Promise((r) => setTimeout(r, 900)); const set = document.querySelector('.settings fieldset[data-setting=over-phone]'); return JSON.stringify(set ? { there: true, on: set.querySelector('input').checked, words: set.querySelector('b').textContent } : { there: false }); })()`).then(JSON.parse);
  check('the Voice settings offer it on a phone, as an experiment, switched off', offered.there && offered.on === false && /experiment on a phone/.test(offered.words), offered);
  await b.evaluate(`document.querySelector('.settings fieldset[data-setting=over-phone] input').click()`);
  await sleep(300);
  const ticked = await b.t(`({ on: document.querySelector('.settings fieldset[data-setting=over-phone] input').checked, kept: JSON.parse(localStorage.getItem('companion.voiceSettings')) })`);
  check('ticking it keeps it for this phone', ticked.on && ticked.kept.overPhone === true && ticked.kept.interrupt === true, ticked.kept);
  await b.evaluate(`document.querySelector('.settings fieldset[data-setting=over-phone] input').click()`);
  await sleep(300);
  await b.key('Escape');
  await sleep(600);
  await story();
  await until(async () => (await b.view()).caption, 6000);
  await sleep(2500);
  const view = await b.view();
  check('switched off again, a reply is not armed and the microphone is not opened for a detector', !view.armed && (await tracks()).length === 0, { armed: view.armed, tracks: await tracks() });
  check('and the log says once that replies cannot be spoken over here', lines().slice(before).filter((line) => /replies cannot be spoken over: not possible in this browser/.test(line)).length === 1, lines().slice(before).join(' | ').slice(0, 300));
  await b.close();
}

console.log('\n## switched on: a voice that turns out to be nothing');
{
  const before = lines().length;
  const { b, tracks, made, playing, until, story } = await phone(9886, { overPhone: true });
  const start = await story();
  check('while he listens for the message, only the recogniser has the microphone', start.made === 1 && start.tracks.length === 0, start);
  const armed = await until(async () => ((await tracks()).includes('live') ? b.view() : null), 8000);
  check('while he answers, the detector has it, and no recogniser runs beside it', !!armed && armed.armed && !armed.live && (await made()) === 1 && (await b.t('__t.sr.live?.state ?? "none"')) !== 'on', { armed, made: await made() });
  check('the page asked the phone for sound that both plays and records', (await b.t('__session')).includes('play-and-record'), await b.t('__session'));
  /* Looked at until both are so at one moment: between two sentences nothing sounds for an instant. */
  const speaking = await until(async () => ((await playing()) > 0 && (await b.view()).caption ? true : null), 9000);
  check('he is speaking', speaking === true, { playing: await playing(), caption: (await b.view()).caption });
  /* The recording comes to its voice twelve seconds after the microphone was opened. */
  const paused = await until(async () => ((await b.view()).live ? b.view() : null), 20000);
  check('a voice is heard, and he pauses and listens', !!paused && paused.live && !paused.armed, paused);
  await sleep(500);
  check('the detector let go of the microphone before the recogniser was started', (await tracks()).every((state) => state === 'ended') && (await made()) === 2 && (await b.t('__t.sr.live?.state')) === 'on', { tracks: await tracks(), made: await made() });
  const held = { caption: (await b.view()).caption, aborted: await b.t('__t.speak.filter((entry) => entry.aborted).length'), sounding: await playing() };
  check('his voice is held, not dropped: nothing sounds, nothing is shown, and nothing of the reply was thrown away', !held.caption && held.aborted === 0, held);
  /* Nobody says a word. */
  const carried = await until(async () => { const view = await b.view(); return !view.live && view.caption ? view : null; }, 9000);
  check('no word follows, so within a few seconds he carries on where he stopped', !!carried, carried ?? (await b.view()));
  const again = await until(async () => ((await tracks()).filter((state) => state === 'live').length > 0 ? b.view() : null), 6000);
  check('and can be spoken over again: the detector has the microphone back', !!again && again.armed, again);
  check('the message is still the one he was answering', (await b.view()).heard === 'tell me a long story');
  await sleep(600);
  const said = lines().slice(before);
  check('the log says that he paused for a voice, with what the detector heard', said.some((line) => /reply paused for a voice, on a phone, \d+ ms into his speaking, detector open running \d+ frames peak \d+/.test(line)), said.join(' | ').slice(0, 400));
  check('and that he carried on', said.some((line) => /no word followed, so the reply carried on/.test(line)));
  check('no page errors', b.errors.length === 0, [...new Set(b.errors)].join(' | ').slice(0, 300));
  await b.close();
}

console.log('\n## switched on: a voice with something to say');
{
  const before = lines().length;
  const { b, tracks, made, until, story } = await phone(9887, { overPhone: true });
  await story();
  const paused = await until(async () => ((await b.view()).live && (await made()) === 2 ? b.view() : null), 26000);
  check('he pauses for the voice', !!paused, paused ?? (await b.view()));
  await sleep(300);
  await b.t('__t.say("what time is it")');
  const answered = await until(async () => { const view = await b.view(); return view.heard === 'what time is it' ? view : null; }, 8000);
  check('what is said then is sent as the next message', !!answered, answered ?? (await b.view()));
  const reply = await until(async () => { const view = await b.view(); return /You said: what time is it/.test(view.caption ?? view.said ?? '') ? view : null; }, 8000);
  check('and answered, with the story dropped', !!reply, reply ?? (await b.view()));
  check('the reply to it can be spoken over in its turn', !!(await until(async () => ((await tracks()).includes('live') ? true : null), 6000)));
  const seen = JSON.parse(readFileSync(`${V}/seen-${readFileSync(`${V}/carry.current`, 'utf8').trim()}.json`, 'utf8'));
  check('the model is told that he was spoken over, and what of his reply was heard', /The user spoke|Just before this/.test(seen.at(-1)?.note ?? ''), seen.at(-1));
  await sleep(600);
  const said = lines().slice(before);
  check('nothing says the reply carried on', !said.some((line) => /carried on/.test(line)) && said.some((line) => /reply paused for a voice/.test(line)), said.join(' | ').slice(0, 300));
  check('the log holds no words that were said', !said.join('\n').includes('what time') && !said.join('\n').includes('story'));
  await b.close();
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
