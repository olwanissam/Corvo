/* App control in a headless browser: the assistant opens screens, highlights things, and switches its voice, its listening and the wake word. */
import { execSync } from 'node:child_process';
import { browser, sleep } from './lib.mjs';
const V = process.env.TEST_WORK;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`); };
const door = (path) => fetch(`http://127.0.0.1:5196${path}`).then((r) => r.text());
import { existsSync, readFileSync } from 'node:fs';
/* The wake word needs its model files (.wake/, not in the repository). Without them it cannot start listening, and the checks that it is listening are left out. */
const HEARS = existsSync(`${V}/app/.wake/melspectrogram.onnx`);
let serverPid = null;
const stopServer = () => { if (serverPid) { try { process.kill(serverPid); } catch {} serverPid = null; } };
const restart = () => { stopServer(); execSync(`sleep 1; bash ${V}/start-control.sh; sleep 5`, { shell: '/bin/bash' }); serverPid = Number(readFileSync(`${V}/server-control.pid`, 'utf8').trim()); };
const only = process.env.ONLY;
/** Which screens are open, and what is lit. */
const screen = (b) => b.q(`({ open: $$('.history').map((e) => e.className.replace('history', '').trim() || 'history'), board: !!$('[data-card]'), mode: localStorage.getItem('companion.mode'), saved: !!$('.findings.saved'), spot: $$('[data-spot=true]').map((e) => ({ id: e.dataset.id, tag: e.tagName, text: e.textContent.slice(0, 50), open: e.tagName === 'DETAILS' ? e.open : null, top: Math.round(e.getBoundingClientRect().top), bottom: Math.round(e.getBoundingClientRect().bottom), left: Math.round(e.getBoundingClientRect().left), right: Math.round(e.getBoundingClientRect().right) })), offer: $('.toast.offer')?.innerText.replace(/\\s+/g, ' ') ?? null, h: innerHeight, w: innerWidth })`);
const answered = async (b, tries = 80) => { for (let i = 0; i < tries; i++) { await sleep(150); const v = await b.view(); if (v.said && !v.caption) return v; } return b.view(); };
const tell = async (b, words) => { await b.type(words); return heard(b, words); };
/* With a screen open the message box is covered, so the user speaks: a hands-free conversation, with the speech recogniser stood in for. */
const speak = async (b, words) => { for (let i = 0; i < 200 && !(await b.view()).live; i++) await sleep(100); if (!(await b.t(`__t.say(${JSON.stringify(words)})`))) throw new Error(`not listening for: ${words}`); };
const heard = async (b, words, tries = 120) => { for (let i = 0; i < tries; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
const voice = async (b, words) => { await speak(b, words); return heard(b, words); };
const inView = (s) => s.spot.length === 1 && s.spot[0].top >= 0 && s.spot[0].bottom <= s.h && s.spot[0].left >= 0 && s.spot[0].right <= s.w;

for (const [name, width, height] of [['desktop', 1440, 900], ['phone', 390, 844]]) {
  if (only && only !== name) continue;
  console.log(`## screens, ${name} ${width}x${height}`);
  restart();
  const ids = JSON.parse(await door('/seed'));
  const b = await browser({ port: name === 'desktop' ? 9651 : 9652, width, height, mic: `${V}/silence.wav` });
  if (name === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  await b.open({ 'companion.voice': 'off', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: false, delay: 0, wake: false }) });
  await b.press('.composer .mic');

  let said = await voice(b, 'open jobs');
  let s = await screen(b);
  check('"open jobs" opens the Jobs screen', s.open.join() === 'applications' || s.open.join() === 'jobs', `${s.open.join()} :: ${said.said}`);
  check('and he is told it is open', /The Jobs screen is open\./.test(said.said ?? ''), said.said);

  said = await voice(b, `open jobs id:${ids.applied}`);
  await sleep(900);
  s = await screen(b);
  check('an application is unfolded, lit and in view', s.spot[0]?.id === ids.applied && s.spot[0].open === true && inView(s), JSON.stringify(s.spot));
  check('he is told which', /with Platform engineer at Globex highlighted/.test(said.said ?? ''), said.said);
  await b.shot(`jobs-spot-${name}`);
  said = await voice(b, `open jobs id:${ids.found}`);
  await sleep(900);
  s = await screen(b);
  check('a job the search found, likewise, and the earlier one is no longer lit', s.spot.length === 1 && s.spot[0].id === ids.found && s.spot[0].open === true && inView(s), JSON.stringify(s.spot));

  said = await voice(b, `open memory id:${ids.last}`);
  await sleep(1200);
  s = await screen(b);
  check('Memory replaces Jobs, and a memory far down the list is scrolled to and lit', s.open.join() === 'memory' && s.spot[0]?.id === ids.last && inView(s), `${s.open.join()} ${JSON.stringify(s.spot)}`);
  await b.shot(`memory-spot-${name}`);
  await sleep(4600);
  check('the light goes out after a few seconds', (await screen(b)).spot.length === 0);

  said = await voice(b, `open memory id:${ids.idea}`);
  await sleep(900);
  s = await screen(b);
  check('asked for Memory with the id of an idea, he is taken to Ideas instead', s.open.join() === 'ideas' && s.spot[0]?.id === ids.idea && /which the user sees as Corvo's ideas, is open, with your idea/.test(said.said ?? ''), `${s.open.join()} :: ${said.said}`);

  said = await voice(b, 'open jobs id:nothere');
  s = await screen(b);
  check('an id that does not exist changes nothing and is explained to him', s.open.join() === 'ideas' && /No application has the id "nothere"\. The ids in use are:/.test(said.said ?? ''), `${s.open.join()} :: ${said.said}`);
  said = await voice(b, `open usage id:${ids.fact}`);
  check('an id where nothing can be highlighted is refused', /Nothing on usage has the id/.test(said.said ?? '') && (await screen(b)).open.join() === 'ideas', said.said);

  for (const [word, cls] of [['history', 'history'], ['activity', 'activity'], ['usage', 'usage'], ['voice', 'settings'], ['news', 'news'], ['ideas', 'ideas']]) {
    await voice(b, `open ${word}`);
    s = await screen(b);
    check(`"open ${word}" shows ${word === cls ? 'that screen' : 'the ' + cls + ' screen'} and only that`, s.open.length === 1 && (s.open[0] === cls || s.open[0].includes(cls)), s.open.join());
    if (word === 'voice') {
      /* The voice settings are a part of Settings now: asked for by their old name, Settings opens with that part in view. */
      await sleep(900);
      const at = await b.q("(() => { const part = $('.settings section.voice'); const body = part?.closest('.history-body'); if (!part || !body) return null; const p = part.getBoundingClientRect(); const o = body.getBoundingClientRect(); return { top: Math.round(p.top - o.top), room: Math.round(o.height) }; })()");
      check('and it opens at the voice settings', !!at && at.top >= -4 && at.top < at.room / 2, JSON.stringify(at));
    }
  }

  said = await voice(b, `open today id:${ids.task}`);
  await sleep(1000);
  s = await screen(b);
  check('Today: the screen closes, the cards come up and the task is lit', s.open.length === 0 && s.board && s.spot[0]?.id === ids.task && s.spot[0].tag === 'LI', `${s.open.join()} board ${s.board} ${JSON.stringify(s.spot)}`);
  await b.shot(`today-spot-${name}`);

  said = await voice(b, `open discuss id:${ids.topic}`);
  await sleep(1000);
  s = await screen(b);
  check('Discuss: discussion mode, the saved topics listed, and the topic unfolded and lit', s.mode === 'discuss' && s.saved && !s.board && s.spot[0]?.id === ids.topic && s.spot[0].open === true, `${s.mode} saved ${s.saved} ${JSON.stringify(s.spot)}`);
  check('he is told the discussion starts with the next message', /Their next message starts the discussion\./.test(said.said ?? ''), said.said);
  await b.shot(`discuss-spot-${name}`);
  await b.press('.tabs > button', 'Discuss');
  await sleep(300);
  check('(back to everyday mode for the rest)', (await screen(b)).mode === 'assist');

  await voice(b, 'open activity');
  said = await voice(b, 'close that');
  s = await screen(b);
  check('"close that" leaves just him', s.open.length === 0 && !s.board && !s.saved, JSON.stringify({ open: s.open, board: s.board, saved: s.saved }));

  /* Shown on his own account. */
  await voice(b, 'please save an idea for a habit tracker');
  await sleep(900);
  s = await screen(b);
  check('an idea he saved is shown on the Ideas screen, lit, when the user is just waiting', s.open.join() === 'ideas' && s.spot.length === 1 && /habit tracker/.test(s.spot[0].text) && s.offer === null, `${s.open.join()} ${JSON.stringify(s.spot)} offer ${s.offer}`);
  await voice(b, 'open history');
  await speak(b, 'here is a slow idea save it');
  await sleep(1900);
  /* The user gets on with something else while he works. */
  const at = await b.q(`(() => { const r = $('.history-panel').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 30 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
  await heard(b, 'here is a slow idea save it');
  await sleep(600);
  s = await screen(b);
  check('when the user has touched the page meanwhile, the screen stays put and he is offered it', s.open.join() === 'history' && s.offer !== null && /Wants to show you Corvo's ideas\./.test(s.offer) && /Show/.test(s.offer), `${s.open.join()} offer ${s.offer}`);
  await b.shot(`offer-${name}`);
  await b.press('.toast.offer .toast-actions button', 'Show');
  await sleep(1000);
  s = await screen(b);
  check('Show takes him there, with the idea lit', s.open.join() === 'ideas' && s.spot.length === 1 && /slow idea/i.test(s.spot[0].text) && s.offer === null, `${s.open.join()} ${JSON.stringify(s.spot)}`);
  await voice(b, 'close that');

  /* A card glanced at closes again; one asked for stays. */
  await voice(b, 'please add a task and show it to me');
  await sleep(900);
  s = await screen(b);
  check('a task he added and was asked to show: the cards are up and it is lit', s.board && s.spot.length === 1 && /Restring the guitar/.test(s.spot[0].text), `board ${s.board} ${JSON.stringify(s.spot)}`);
  await sleep(5500);
  check('and the cards stay up, though a glance at a change would have closed them', (await screen(b)).board);
  await voice(b, 'close that');
  await door('/telegram?text=' + encodeURIComponent('open jobs'));
  await sleep(600);
  s = await screen(b);
  check('asked from Telegram, the screen does not move', s.open.length === 0);
  const telegram = (await (await fetch('http://localhost:5199/api/history')).json());
  const last = JSON.stringify(telegram).match(/The user is not at the screen[^"]*/)?.[0] ?? '';
  check('and he is told why', /this message came from Telegram/.test(last), last.slice(0, 120));

  console.log(b.errors.length ? 'page messages:\n' + b.errors.join('\n') : 'no page errors');
  failed += b.errors.length;
  await b.close();
}

if (!only || only === 'sound') {
  console.log('## voice, listening and the wake word');
  restart();
  const b = await browser({ port: 9653, mic: `${V}/silence.wav` });
  await b.open({ 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1800, interrupt: false, delay: 0, wake: true }) });
  for (let i = 0; i < 40 && (await b.q(`$('.composer .mic').dataset.wake`)) !== 'true'; i++) await sleep(150);
  if (!HEARS) console.log('note  no wake word model here (.wake/), so whether it is listening is not checked');
  if (HEARS) check('the wake word is on to begin with', (await b.q(`$('.composer .mic').dataset.wake`)) === 'true');
  const muted = () => b.q(`localStorage.getItem('companion.voice')`);
  const played = async () => (await b.t('__t.sources')).filter((x) => !x.loop && x.start !== null).length;

  let before = await played();
  let said = await tell(b, 'go quiet please');
  check('"go quiet" mutes him', (await muted()) === 'off' && /^Unmute/.test(await b.q(`$('.composer button[aria-label*="voice"]').getAttribute('aria-label')`)), await b.q(`$('.composer button[aria-label*="voice"]').getAttribute('aria-label')`));
  check('the reply to it is shown', /You are muted: this reply and those after it are shown as text/.test(said.said ?? ''), said.said);
  before = await played();
  await tell(b, 'hello there');
  check('and the next reply is not spoken', (await played()) === before, `${(await played()) - before} clips`);
  said = await tell(b, 'speak again');
  check('"speak again" gives him his voice back', (await muted()) === 'on' && /Your voice is on/.test(said.said ?? ''), said.said);
  before = await played();
  await tell(b, 'hello again');
  check('and the next reply is spoken', (await played()) > before, `${(await played()) - before} clips`);

  /* A spoken conversation, ended by voice. */
  await b.press('.composer .mic');
  await sleep(500);
  check('listening, hands free', (await b.view()).live);
  await voice(b, 'what day is it');
  for (let i = 0; i < 40 && !(await b.view()).live; i++) await sleep(150);
  check('after a reply he listens again, as before', (await b.view()).live);
  /* A long reply, spoken at reading pace. */
  await speak(b, 'stop listening');
  said = await heard(b, 'stop listening', 320);
  await sleep(1500);
  check('"stop listening" is answered, and then he no longer listens', !(await b.view()).live && !(await b.view()).armed && (await b.t('__t.sr.live === null')), JSON.stringify({ live: (await b.view()).live, sr: await b.t('__t.sr.live === null') }));
  check('he is told the ways back, the wake word among them because the page said it is on', /To talk to you again they press the microphone button, or say "Hey Jarvis"; typing still reaches you\./.test(said.said ?? ''), said.said);
  if (HEARS) check('the wake word is still listening', (await b.q(`$('.composer .mic').dataset.wake`)) === 'true');

  said = await tell(b, 'start listening');
  for (let i = 0; i < 40 && !(await b.view()).live; i++) await sleep(150);
  check('typed "start listening": he listens once the reply has been spoken', (await b.view()).live && (await b.view()).said === 'I am listening.', JSON.stringify(await b.view()).slice(0, 200));
  said = await voice(b, 'stop listening completely');
  await sleep(1500);
  check('"stop listening completely" also switches the wake word off', !(await b.view()).live && (await b.q(`JSON.parse(localStorage.getItem('companion.voiceSettings')).wake`)) === false && (await b.q(`$('.composer .mic').dataset.wake`)) === 'false', said.said);
  check('and the microphone is let go of', (await b.t(`__t.tracks.filter((t) => t.readyState === 'live').length`)) === 0, `${await b.t(`__t.tracks.filter((t) => t.readyState === 'live').length`)} live of ${await b.t('__t.tracks.length')}`);
  check('he is not told of a wake word that is off', !/or say "Hey Jarvis"/.test(said.said ?? '') && /The wake word is off\./.test(said.said ?? ''), said.said);
  said = await tell(b, 'wake word on');
  for (let i = 0; i < 40 && (await b.q(`$('.composer .mic').dataset.wake`)) !== 'true'; i++) await sleep(150);
  check('"wake word on" switches it back on', (!HEARS || (await b.q(`$('.composer .mic').dataset.wake`)) === 'true') && /saying "Hey Jarvis" starts a conversation/.test(said.said ?? ''), said.said);
  console.log(b.errors.length ? 'page messages:\n' + b.errors.join('\n') : 'no page errors');
  failed += b.errors.filter((error) => HEARS || !/\[wake\] could not start/.test(error)).length;
  await b.close();

  /* A phone: the wake word is an experiment there. */
  const p = await browser({ port: 9654, width: 390, height: 844 });
  await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await p.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  await p.open({ 'companion.voice': 'off' });
  said = await tell(p, 'wake word on');
  check('on a phone the wake word can be switched on by asking, and he is told it is an experiment there', /The wake word is on: .+ On a phone this is an experiment: it works only while the page is open and in front/.test(said.said ?? '') && (await p.q(`JSON.parse(localStorage.getItem('companion.voiceSettings') ?? '{}').wake ?? false`)) === true, said.said);
  await p.close();
}

if (!only || only === 'memory') {
  console.log('## how long a memory may be');
  restart();
  const b = await browser({ port: 9655 });
  await b.open({ 'companion.voice': 'off' });
  const ideas = async () => (await (await fetch('http://localhost:5199/api/memories')).json()).filter((m) => m.kind === 'feature');
  let said = await tell(b, 'long fact 601');
  check('a fact of 601 characters is refused, with the numbers, instead of being cut', /That is 601 characters and a memory can hold 600\. Nothing was saved\./.test(said.said ?? ''), said.said);
  said = await tell(b, 'long fact 600');
  check('one of 600 is kept', /Remembered, with id/.test(said.said ?? ''), said.said);
  said = await tell(b, 'long idea 1400');
  const kept = (await ideas()).find((m) => m.text.length === 1400);
  check('an idea of 1,400 characters is kept whole', /Remembered, with id/.test(said.said ?? '') && !!kept, said.said);
  said = await tell(b, 'long idea 1501');
  check('one of 1,501 is refused', /That is 1501 characters and an idea can hold 1500/.test(said.said ?? '') && (await ideas()).length === 1, said.said);
  said = await tell(b, `lengthen ${kept.id} to 1450`);
  check('rewriting an idea, without saying its kind again, keeps the idea\'s allowance', /Updated memory/.test(said.said ?? '') && (await ideas())[0].text.length === 1450, said.said);
  await b.close();
}
stopServer();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(0);
