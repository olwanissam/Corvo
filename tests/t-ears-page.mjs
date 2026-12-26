/*
 * The voice detector says how it is doing, and starts a second way when the file it normally runs in cannot be loaded.
 * The microphone is a recording: twelve seconds of silence, then four and a half seconds of a person talking. The
 * detector is the real one; the speech recogniser is stood in for. Port 5199 must be serving a fresh copy whose log
 * is server-carry.log (start-carry.sh).
 */
import { readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';
const V = process.env.TEST_WORK;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`); };
const ON = { 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: true, delay: 0, wake: false }) };
const lines = () => readFileSync(`${V}/server-carry.log`, 'utf8').split('\n').filter((line) => line.startsWith('[voice]'));

async function spoken(port, script, again = true) {
  const before = lines().length;
  const b = await browser({ port, mic: `${V}/mic.wav`, autoplay: false });
  if (script) await b.send('Page.addScriptToEvaluateOnNewDocument', { source: script });
  await b.open(ON);
  /* The detector's code is fetched a few seconds after the page opens, before anything is pressed. */
  await sleep(5500);
  const early = b.requests.filter((r) => /\/assets\/real-time-vad-/.test(r));
  await b.press('.composer .mic');
  await sleep(14000);
  await b.t(`__t.say("what time is it")`);
  for (let i = 0; i < 80 && (await b.view()).heard !== 'what time is it'; i++) await sleep(100);
  const view = await b.view();
  await sleep(1500);
  const errors = [...new Set(b.errors)];
  const asked = await b.evaluate('window.__asked ?? null');
  await b.close();
  const said = lines().slice(before);
  /* This headless browser now and then cancels a request in flight just after a page loads (seen with a plain file server too). A part that met that is run once more. */
  if (again && said.some((line) => /detector failed TypeError Failed to fetch/.test(line))) {
    console.log('note  a request was cancelled by the test browser; this part is run again');
    return spoken(port + 10, script, false);
  }
  return { view, said, errors, asked, early };
}

console.log('## as it normally starts');
{
  const { view, said, errors, early } = await spoken(9674, '');
  check('the detector\'s code is fetched as the page opens, before anything is pressed', early.length === 1 && early[0].startsWith('200 '), early.join(' | '));
  const ended = said.find((line) => line.includes('message ended')) ?? '';
  const numbers = /detector open running (\d+) frames peak (\d+)/.exec(ended);
  check('the message is sent and the reply can be spoken over', view.heard === 'what time is it' && view.armed, JSON.stringify({ heard: view.heard, armed: view.armed }));
  check('the log says the detector was open and its sound running', numbers !== null, ended.slice(0, 260));
  check('it went through sound, and took some of it for a voice', numbers !== null && Number(numbers[1]) > 100 && Number(numbers[2]) >= 60, numbers ? `${numbers[1]} frames, peak ${numbers[2]}` : '');
  check('the voice was heard while the message was spoken', / voice \d+ ms ago/.test(ended));
  check('it started the usual way', !ended.includes('in the page'));
  check('the log line holds no words that were said', !said.join('\n').includes('what time'));
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 300));
}

console.log('\n## when the file it runs in cannot be loaded');
{
  /* As the browser reports it when the file cannot be fetched or read. */
  const { view, said, errors } = await spoken(9675, `AudioWorklet.prototype.addModule = () => Promise.reject(new DOMException("Unable to load a worklet's module.", 'AbortError'));`);
  const ended = said.find((line) => line.includes('message ended')) ?? '';
  const numbers = /detector open running (\d+) frames peak (\d+) in the page after (.+), Chrome$/.exec(ended);
  check('the message is sent and the reply can still be spoken over', view.heard === 'what time is it' && view.armed, JSON.stringify({ heard: view.heard, armed: view.armed }));
  check('the log says it runs in the page, and why', numbers !== null, ended.slice(0, 300));
  check('it still went through sound and heard the voice', numbers !== null && Number(numbers[1]) > 50 && Number(numbers[2]) >= 60 && / voice \d+ ms ago/.test(ended), numbers ? `${numbers[1]} frames, peak ${numbers[2]}` : '');
  check('nothing says replies cannot be spoken over', !said.some((line) => line.includes('cannot be spoken over')));
  console.log(`note  page messages: ${errors.length}\n${errors.join("\n").slice(0, 900)}`);
}

console.log('\n## when one request fails on the way');
{
  /* The detector's model cannot be fetched the first two times it is asked for, which is one whole try. */
  const { view, said } = await spoken(9676, `(() => { const real = window.fetch; let n = 0; window.__failed = 0; window.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; if (url.includes('silero_vad_v5.onnx') && n++ < 2) { window.__failed++; return Promise.reject(new TypeError('Failed to fetch')); } return real(input, init); }; })()`);
  const ended = said.find((line) => line.includes('message ended')) ?? '';
  const numbers = /detector open running (\d+) frames peak (\d+)/.exec(ended);
  check('it is tried again, and the detector is open', numbers !== null && view.armed, ended.slice(0, 300));
  check('it heard the voice', numbers !== null && Number(numbers[2]) >= 60 && / voice \d+ ms ago/.test(ended), numbers ? `${numbers[1]} frames, peak ${numbers[2]}` : '');
  check('nothing says replies cannot be spoken over', !said.some((line) => line.includes('cannot be spoken over')));
}

console.log('\n## when the microphone is refused');
{
  const { view, said, asked } = await spoken(9677, `(() => { window.__asked = 0; navigator.mediaDevices.getUserMedia = () => { window.__asked++; return Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); }; })()`);
  const ended = said.find((line) => line.includes('message ended')) ?? '';
  const cannot = said.filter((line) => line.includes('cannot be spoken over'));
  check('the message is still heard and sent', view.heard === 'what time is it', view.heard);
  check('the log says the detector failed, and why', /detector failed NotAllowedError Permission denied, Chrome$/.test(ended), ended.slice(0, 300));
  check('and, once, that replies cannot be spoken over', cannot.length === 1 && /the voice detector did not start, detector failed NotAllowedError/.test(cannot[0]), cannot.join(' | ').slice(0, 300));
  check('the microphone is not asked for over and over', asked !== null && asked <= 2, `${asked} times`);
  check('no reply is counted as heard out with the detector listening', !said.some((line) => line.includes('reply heard out with the detector listening')));
}

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
