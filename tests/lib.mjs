/* Shared by the voice checks: a headless browser with a stand-in recogniser, a stand-in server voice, and a record of every sound played. */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const V = process.env.TEST_WORK;

/* Runs in the page before any of its own scripts. */
export const INIT = (stubVoice) => `(() => {
  const now = () => Math.round(performance.now());
  const t = (window.__t = { speak: [], sources: [], captions: [], sr: { made: [], live: null, log: [] }, vad: [] });

  if (${stubVoice}) {
    const realFetch = window.fetch.bind(window);
    const wav = (seconds) => {
      const rate = 16000, n = Math.round(seconds * rate), view = new DataView(new ArrayBuffer(44 + n * 2));
      const put = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
      put(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); put(36, 'data'); view.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 220) * 6000, true);
      return view.buffer;
    };
    window.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.endsWith('/api/voice')) return new Response(JSON.stringify({ hosted: true, speed: 1 }), { headers: { 'Content-Type': 'application/json' } });
      if (url.endsWith('/api/speak')) {
        const entry = { text: JSON.parse(init.body).text, asked: now(), done: null, aborted: false };
        t.speak.push(entry);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 500);
          init.signal?.addEventListener('abort', () => { clearTimeout(timer); entry.aborted = true; reject(new DOMException('Aborted', 'AbortError')); });
        });
        entry.done = now();
        return new Response(wav(Math.max(1, entry.text.length * 0.05)), { headers: { 'Content-Type': 'audio/wav' } });
      }
      return realFetch(input, init);
    };
  }

  /* Tones made on the spot, and every microphone track the page opens. */
  t.oscillators = 0;
  t.tracks = [];
  for (const Kind of [AudioContext, typeof BaseAudioContext === 'function' ? BaseAudioContext : null]) {
    if (!Kind || !Object.prototype.hasOwnProperty.call(Kind.prototype, 'createOscillator')) continue;
    const makeTone = Kind.prototype.createOscillator;
    Kind.prototype.createOscillator = function () { t.oscillators++; return makeTone.call(this); };
  }
  if (navigator.mediaDevices?.getUserMedia) {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => { const stream = await open(...args); t.tracks.push(...stream.getTracks()); return stream; };
  }

  /* Every sound the page plays. */
  const make = AudioContext.prototype.createBufferSource;
  AudioContext.prototype.createBufferSource = function () {
    const source = make.call(this), ctx = this;
    const entry = { loop: false, start: null, seconds: null, stopped: null, ended: null, latency: null };
    t.sources.push(entry);
    const start = source.start.bind(source), stop = source.stop.bind(source);
    source.start = (when = 0, ...rest) => {
      entry.loop = source.loop;
      entry.seconds = source.buffer?.duration ?? null;
      entry.start = now() + Math.max(0, Math.round((when - ctx.currentTime) * 1000));
      entry.latency = Math.round((ctx.outputLatency || ctx.baseLatency || 0) * 1000);
      return start(when, ...rest);
    };
    source.stop = (...args) => { entry.stopped = now(); return stop(...args); };
    source.addEventListener('ended', () => { entry.ended = now(); });
    return source;
  };

  /* A speech recogniser that hears what the test tells it to. */
  class Fake {
    constructor() { this.id = t.sr.made.length; t.sr.made.push(this); this.state = 'new'; }
    start() { this.state = 'on'; t.sr.live = this; t.sr.log.push(['start', this.id, now(), this.continuous]); }
    stop() { if (this.state !== 'on') return; this.state = 'stopping'; t.sr.log.push(['stop', this.id, now()]); setTimeout(() => this.end(), 40); }
    abort() { if (this.state === 'ended') return; t.sr.log.push(['abort', this.id, now()]); setTimeout(() => this.end(), 10); }
    end() { if (this.state === 'ended') return; this.state = 'ended'; if (t.sr.live === this) t.sr.live = null; t.sr.log.push(['end', this.id, now()]); this.onend?.(); }
    hear(text) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: false })] }); }
  }
  window.webkitSpeechRecognition = Fake;
  try { delete window.SpeechRecognition; } catch {}
  window.SpeechRecognition = undefined;
  t.say = (text) => { const live = t.sr.live; if (!live || live.state !== 'on') return false; live.hear(text); t.sr.log.push(['heard', live.id, now(), text]); return true; };
  t.engineEnds = (error) => { const live = t.sr.live; if (!live) return false; if (error) live.onerror?.({ error }); live.end(); return true; };

  /* The subtitles, with when each appeared. */
  const watch = setInterval(() => {
    const bubble = document.querySelector('.bubble');
    if (!bubble) return;
    clearInterval(watch);
    let last = '';
    const note = () => { const text = bubble.hidden ? '' : bubble.textContent; if (text !== last) { last = text; t.captions.push([now(), text]); } };
    new MutationObserver(note).observe(bubble, { childList: true, characterData: true, subtree: true, attributes: true });
  }, 50);
})()`;

/** `mic`: true for silence, or the path of a recording the pretend microphone plays. `autoplay`: false to keep the browser's usual rule that sound waits for a click. */
/** `motion`: false (the default) asks the page for reduced motion, as a user's system setting would, so nothing lingers while it leaves; true lets the animations run. */
export async function browser({ stubVoice = true, mic = false, port = 9351, width = 1440, height = 900, autoplay = true, motion = false } = {}) {
  const profile = `${V}/profile-${port}`;
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(`${V}/shots`, { recursive: true });
  const args = [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, `--window-size=${width},${height}`,
    ...(autoplay ? ['--autoplay-policy=no-user-gesture-required'] : []), `--user-data-dir=${profile}`,
    ...(mic ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${mic === true ? `${V}/silence.wav` : mic}`] : []),
    'about:blank',
  ];
  const chrome = spawn('google-chrome', args, { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    } catch {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  const errors = [];
  const requests = [];
  const urls = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && (d.params.type === 'error' || d.params.type === 'warning')) errors.push(`${d.params.type}: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`.slice(0, 400));
    if (d.method === 'Network.requestWillBeSent') urls.set(d.params.requestId, d.params.request.url.replace(/^https?:\/\/[^/]+/, ''));
    if (d.method === 'Network.loadingFailed') requests.push(`FAILED ${urls.get(d.params.requestId)} ${d.params.errorText} ${d.params.blockedReason ?? ''} ${d.params.corsErrorStatus?.corsError ?? ''}`);
    if (d.method === 'Network.responseReceived') requests.push(`${d.params.response.status} ${d.params.response.url.replace(/^https?:\/\/[^/]+/, '')}`);
    waiting.get(d.id)?.(d.result);
  };
  const send = (method, params = {}) =>
    new Promise((r) => {
      const id = ++n;
      waiting.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const q = (expression) =>
    evaluate(`(() => { const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)]; return JSON.stringify(${expression}); })()`).then((v) => (v === undefined ? undefined : JSON.parse(v)));
  await send('Runtime.enable');
  await send('Page.enable');
  if (!motion) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Network.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: INIT(stubVoice) });

  const place = async (selector, text) => {
    const at = await q(`(() => { const b = $$(${JSON.stringify(selector)}).find((e) => ${text ? `e.textContent.trim().startsWith(${JSON.stringify(text)})` : 'true'}); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!at) throw new Error(`nothing matches ${selector} ${text ?? ''}`);
    return at;
  };
  const api = {
    send, evaluate, q, errors, requests,
    /** Load the page with the voice on and the morning briefing already given. */
    async open(storage = {}) {
      /* The settings are put in place before the page's own scripts run, so one load is enough. */
      if (api.settings) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: api.settings });
      const source = `try { if (location.origin === 'http://localhost:5199') { localStorage.clear(); localStorage.setItem('companion.briefedOn', new Date().toDateString()); ${Object.entries(storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')} } } catch {}`;
      api.settings = (await send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
      /*
       * In this headless browser, a second page load in a row is followed a couple of seconds later by the
       * cancelling of whatever request is then in flight (seen with a plain file server and no app code).
       * Checks that fetch large files therefore load the page once per browser.
       */
      await send('Page.navigate', { url: 'http://localhost:5199/' });
      await sleep(api.settle ?? Number(process.env.SETTLE ?? 2000));
    },
    /** A real press of the mouse, which the browser asks for before it plays sound. */
    async press(selector, text) {
      const at = await place(selector, text);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    },
    async down(selector) {
      const at = await place(selector);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      return at;
    },
    up: (at) => send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 }),
    key: async (k) => {
      const code = k === 'Enter' ? 13 : k === 'Escape' ? 27 : 32;
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, ...(k === 'Enter' && { text: '\r' }) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code });
    },
    async type(words) {
      await evaluate(`(() => { const i = document.querySelector('.composer textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await api.press('.composer button[type=submit]');
    },
    shot: async (name) => writeFileSync(`${V}/shots/${name}.png`, Buffer.from((await send('Page.captureScreenshot')).data, 'base64')),
    now: () => evaluate('Math.round(performance.now())'),
    /** What the page shows of the conversation right now. */
    view: () =>
      q(`{ live: $('.composer .mic')?.dataset.live === 'true', armed: $('.composer .mic')?.dataset.armed === 'true', box: $('.composer textarea').value, placeholder: $('.composer textarea').placeholder, heard: $('.exchange .heard')?.innerText ?? null, caption: $('.bubble') && !$('.bubble').hidden ? $('.bubble').textContent : null, said: $('.exchange .said p')?.innerText ?? null, mic: $('.composer .mic')?.getAttribute('aria-label') ?? null }`),
    t: (expression) => evaluate(`JSON.stringify(${expression})`).then((v) => (v === undefined ? undefined : JSON.parse(v))),
    /* The profile is thrown away with the browser, so the disk does not fill with them. */
    async close() {
      ws.close();
      chrome.kill();
      await sleep(400);
      rmSync(profile, { recursive: true, force: true });
    },
  };
  return api;
}

export function checker() {
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`);
  };
  check.done = (errors = []) => {
    console.log(errors.length ? `\npage messages:\n${[...new Set(errors)].join('\n')}` : '\nno page errors');
    console.log(failed ? `${failed} FAILED` : 'ALL PASS');
  };
  return check;
}
