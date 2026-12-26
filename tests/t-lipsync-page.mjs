/* His mouth following his voice, in the browser: a clip with a known shape is played and the drawn mouth is read frame by frame. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900) + ')' : ''));
};
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);

/*
 * The clip, whatever the words: loud, a pause, loud, a pause, quiet, each 0.4 s.
 * And every frame's mouth, as far as it is open (the two curves of the drawn mouth, apart by 72 at fully open).
 */
const SHAPE = [0.5, 0, 0.5, 0, 0.12];
const PART_MS = 400;
const STUB = `(() => {
  const realFetch = window.fetch.bind(window);
  const wav = () => {
    const rate = 16000, shape = ${JSON.stringify(SHAPE)}, per = rate * ${PART_MS / 1000}, n = shape.length * per, view = new DataView(new ArrayBuffer(44 + n * 2));
    const put = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    put(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); put(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); put(36, 'data'); view.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 220) * 32000 * shape[Math.floor(i / per)], true);
    return view.buffer;
  };
  window.__spoken = 0;
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.endsWith('/api/voice')) return new Response(JSON.stringify({ hosted: window.__hosted !== false, speed: 1 }), { headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/api/speak')) { window.__spoken++; return new Response(wav(), { headers: { 'Content-Type': 'audio/wav' } }); }
    return realFetch(input, init);
  };
  window.__frames = [];
  const watch = () => {
    requestAnimationFrame(watch);
    const d = document.querySelector('svg path[fill="#5a2323"]')?.getAttribute('d');
    if (!d) return;
    const n = d.match(/-?[0-9.]+/g).map(Number);
    window.__frames.push({ at: performance.now(), open: (n[7] - n[3]) / 72 });
  };
  requestAnimationFrame(watch);
})()`;

const mean = (list) => (list.length ? list.reduce((sum, n) => sum + n, 0) / list.length : NaN);
const round = (n) => Math.round(n * 100) / 100;

let b;
try {
  b = await browser({ port: 9853, stubVoice: false, motion: false });
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });

  /** Say something, wait for the clip to play out, and give back the frames with their time counted from when the clip was heard. */
  const speak = async (words, delay) => {
    const before = await b.q('window.__t.sources.length');
    await b.type(words);
    let played = null;
    for (let i = 0; i < 100 && !played; i++) {
      await sleep(100);
      played = await b.q(`window.__t.sources.slice(${before}).find((source) => source.ended !== null && !source.loop) ?? null`);
    }
    await sleep(600 + delay);
    if (!played) return { played: null, frames: [] };
    const heard = played.start + played.latency + delay;
    const frames = await b.q(`window.__frames.filter((frame) => frame.at > ${heard - 600} && frame.at < ${heard + 2900}).map((frame) => ({ at: Math.round(frame.at - ${heard}), open: Math.round(frame.open * 1000) / 1000 }))`);
    return { played, frames };
  };
  /** The mouth over a stretch of the clip, in milliseconds from when it was heard; the edges of each part are left out, where the mouth is on its way. */
  const over = (frames, from, to) => frames.filter((frame) => frame.at >= from && frame.at < to).map((frame) => frame.open);
  const part = (frames, index) => over(frames, index * PART_MS + 150, (index + 1) * PART_MS - 20);

  console.log('== with his own voice');
  await b.open({ 'companion.voiceSettings': JSON.stringify({ standby: false, fill: false, first: false }) });
  /* He smiles as the page opens, mouth a little open: that is let pass before anything is measured. */
  await sleep(4000);
  let { played, frames } = await speak('what now', 0);
  check('his reply is played as a clip', played !== null && Math.abs(played.seconds - 2) < 0.05, JSON.stringify(played));
  check('the mouth was read on every frame', frames.length > 100, frames.length);
  const loud = [mean(part(frames, 0)), mean(part(frames, 2))];
  const pauses = [Math.max(...over(frames, 650, 780)), Math.max(...over(frames, 1450, 1580))];
  const quiet = mean(part(frames, 4));
  check('it is open on the loud sounds', loud.every((open) => open > 0.5), loud.map(round));
  check('and shut in the pauses between them, a quarter of a second in', pauses.every((open) => open < 0.03), pauses.map(round));
  const closing = over(frames, 400, 560);
  check('it shuts more slowly than it opens, and is most of the way within a tenth of a second', closing[0] > 0.4 && over(frames, 500, 560).every((open) => open < 0.2), closing.map(round).join(' '));
  check('a quieter sound opens it part of the way', quiet > 0.12 && quiet < loud[0] - 0.15, round(quiet));
  check('it holds still on a steady sound, where the old movement went up and down by itself', Math.max(...part(frames, 0)) - Math.min(...part(frames, 0)) < 0.06, round(Math.max(...part(frames, 0)) - Math.min(...part(frames, 0))));
  const opening = over(frames, 0, 150);
  check('it opens within a tenth of a second of the sound', over(frames, 90, 150).every((open) => open > 0.4) && opening[0] < 0.35, opening.map(round).join(' '));
  check('it is shut before the sound and after it', Math.max(...over(frames, -500, -20)) < 0.05 && Math.max(...over(frames, 2250, 2800)) < 0.05, [round(Math.max(...over(frames, -500, -20))), round(Math.max(...over(frames, 2250, 2800)))]);

  console.log('\n== with headphones that play late');
  await b.open({ 'companion.voiceSettings': JSON.stringify({ standby: false, fill: false, first: false, delay: 300 }) });
  await sleep(4000);
  ({ played, frames } = await speak('and then', 300));
  check('his reply is played as a clip', played !== null, JSON.stringify(played));
  const lateLoud = [mean(part(frames, 0)), mean(part(frames, 2))];
  const latePauses = [Math.max(...over(frames, 650, 780)), Math.max(...over(frames, 1450, 1580))];
  check('the mouth keeps to the sound as it is heard, 0.3 s later: open on the loud sounds', lateLoud.every((open) => open > 0.5), lateLoud.map(round));
  check('and shut in the pauses', latePauses.every((open) => open < 0.03), latePauses.map(round));
  check('it does not move while the sound is still on its way to the ears', Math.max(...over(frames, -500, -20)) < 0.05, round(Math.max(...over(frames, -500, -20))));

  console.log('\n== where there is nothing to measure');
  await b.open({ 'companion.voiceSettings': JSON.stringify({ standby: false, fill: false, first: false }), 'companion.voice': 'off' });
  await sleep(600);
  const muted = await b.q(`document.querySelector('.composer .quiet')?.getAttribute('aria-pressed') ?? document.querySelector('.composer .quiet')?.getAttribute('aria-label') ?? null`);
  const mark = await b.q('performance.now()');
  const clipsBefore = await b.q('window.__t.sources.filter((source) => !source.loop && source.seconds > 1).length');
  await b.type('and once more');
  let seen = [];
  for (let i = 0; i < 60; i++) {
    await sleep(100);
    seen = await b.q(`window.__frames.filter((frame) => frame.at > ${mark}).map((frame) => Math.round(frame.open * 1000) / 1000)`);
    if (seen.some((open) => open > 0.3) && seen.slice(-10).every((open) => open < 0.02) && seen.length > 60) break;
  }
  const clipsAfter = await b.q('window.__t.sources.filter((source) => !source.loop && source.seconds > 1).length');
  check('with his voice off no clip is played', clipsAfter === clipsBefore, JSON.stringify({ clipsBefore, clipsAfter }));
  const moving = seen.filter((open) => open > 0.1);
  check('with his voice off the mouth still moves as the words are shown, on its own as before', moving.length > 10 && Math.max(...moving) - Math.min(...moving) > 0.15, JSON.stringify({ muted, frames: seen.length, moving: moving.length, top: round(Math.max(0, ...seen)) }));
  check('and comes to rest afterwards', seen.slice(-5).every((open) => open < 0.05), seen.slice(-5).join(' '));

  console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
} catch (error) {
  failed++;
  console.log('FAIL  the run itself  (' + (error?.stack ?? error) + ')');
} finally {
  await b?.close();
  try { process.kill(Number(execSync('cat ' + V + '/server-' + COPY + '.pid').toString().trim())); } catch { /* already gone */ }
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
