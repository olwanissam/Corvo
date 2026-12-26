/* In the browser: what the character does on standby, and the sounds he makes while an answer is on its way. PART=acts or PART=sounds. A pretend model and a pretend voice. */
import { execSync } from 'node:child_process';
import { browser, checker, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART;
const check = checker();
execSync('bash ' + V + '/start-discuss.sh ' + COPY);
await sleep(2500);
const settings = (more = {}, voice = 'off') => ({ 'companion.voice': voice, 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: false, delay: 0, wake: false, first: false, ...more }) });

let b;
try {
  if (PART === 'acts') {
    b = await browser({ port: 9762, motion: true, width: 1100, height: 800 });
    const act = () => b.q("$('.character').dataset.act ?? null");
    const part = (name) => b.q(`(() => { const g = $('.character [data-prop="${name}"]'); return g ? { display: g.getAttribute('display'), transform: g.getAttribute('transform'), opacity: g.getAttribute('opacity') } : null; })()`);
    const showing = (selector) => b.q(`$$(${JSON.stringify('.character ' + selector)}).filter((e) => Number(e.getAttribute('opacity')) > 0.05).length`);
    const until = async (test, ms) => { for (let waited = 0; waited < ms; waited += 200) { if (await test()) return true; await sleep(200); } return false; };
    const openVoice = async () => { await b.press('.more > button'); await sleep(400); await b.press('.menu button', 'Settings'); await sleep(900); };
    const play = async (id) => { await openVoice(); await b.evaluate(`document.querySelector('[data-control="standby-${id}"]').scrollIntoView({ block: 'center' })`); await sleep(200); await b.press(`[data-control="standby-${id}"]`); };

    console.log('== by himself');
    await b.open(settings());
    const started = Date.now();
    const began = await until(async () => (await act()) !== null, 24000);
    const first = await act();
    check('left alone, within twenty seconds or so he starts doing something', began && first !== null, first + ' after ' + Math.round((Date.now() - started) / 1000) + ' s');
    check('nothing had started in the first eight seconds', Date.now() - started > 6000, Date.now() - started);
    await sleep(1200);
    await b.type('hello');
    const away = await until(async () => (await act()) === null, 1500);
    check('writing to him puts it away at once', away);
    await sleep(700);
    check('and the hand is out of the picture', (await part('cigarette'))?.display === 'none' && (await part('mug'))?.display === 'none', JSON.stringify([await part('cigarette'), await part('mug')]));
    check('he answers as usual', await until(async () => ((await b.view()).said ?? '').includes('Mm.'), 5000), JSON.stringify(await b.view()));

    console.log('\n== asked for by name');
    await openVoice();
    const row = await b.q("(() => { const l = $$('.history:not([data-leaving]) label').find((x) => /Pass the time/.test(x.textContent)); return l ? { checked: l.querySelector('input').checked, buttons: $$('.history:not([data-leaving]) .acts button').map((x) => x.textContent) } : null; })()");
    check('the Voice settings have the switch, on, and a button for each act', row?.checked === true && row.buttons.length === 7 && row.buttons[0] === 'A cigarette', JSON.stringify(row));
    await b.evaluate(`document.querySelector('[data-control="standby-smoke"]').scrollIntoView({ block: 'center' })`);
    await sleep(200);
    await b.press('[data-control="standby-smoke"]');
    check('pressing one closes the settings and starts it', (await until(async () => (await act()) === 'smoke', 1500)) && (await b.q("$$('.history:not([data-leaving])').length")) === 0);
    await sleep(2300);
    const hand = await part('cigarette');
    const [x, y] = (/translate\(([-\d.]+) ([-\d.]+)\)/.exec(hand?.transform ?? '') ?? []).slice(1).map(Number);
    check('the cigarette is at his lips', hand?.display === 'inline' && Math.abs(x - 532) < 40 && Math.abs(y - 656) < 40, hand?.transform);
    const glow = await b.q("Number($$('.character circle').find((c) => c.getAttribute('fill') === 'url(#glow)').getAttribute('opacity'))");
    check('and its tip glows as he draws on it', glow > 0.8, glow);
    await b.shot('standby-1-drag');
    await sleep(3200);
    const smoke = await showing('circle[fill="url(#puff)"]');
    check('then he breathes the smoke out', smoke >= 6, smoke);
    await b.shot('standby-2-smoke');
    await b.press('.character .head');
    check('a poke makes him put it away', await until(async () => (await act()) === null, 1500));
    await sleep(600);
    check('with nothing left in his hand', (await part('cigarette'))?.display === 'none');

    console.log('\n== each of the others');
    await play('coffee');
    await sleep(2600);
    check('coffee: a mug in his hand, steaming', (await act()) === 'coffee' && (await part('mug'))?.display === 'inline' && (await showing('circle[fill="url(#puff)"]')) >= 2, JSON.stringify(await part('mug')));
    await b.shot('standby-3-coffee');
    await play('music');
    await sleep(2800);
    const phones = Number((await part('headphones'))?.opacity);
    check('headphones: they are on his head, and the mug is gone', (await act()) === 'music' && phones > 0.95 && (await part('mug'))?.display === 'none', phones);
    check('headphones: notes drift off', await until(async () => (await showing('g[fill="#9fe8f5"]')) >= 1, 3000));
    await b.shot('standby-4-music');
    await play('fly');
    await sleep(3000);
    const flyAt = await part('fly');
    check('fly: it is in the picture, near his head', (await act()) === 'fly' && flyAt?.display === 'inline', JSON.stringify(flyAt));
    for (const id of ['yawn', 'whistle', 'stretch']) {
      await play(id);
      await sleep(1200);
      check(id + ': it plays', (await act()) === id);
    }
    const ended = await until(async () => (await act()) === null, 12000);
    check('an act left alone ends by itself', ended);

    console.log('\n== switched off');
    await b.open(settings({ standby: false }));
    await sleep(21000);
    check('with the switch off he does nothing by himself', (await act()) === null);
    await play('yawn');
    check('though one asked for by name still plays', await until(async () => (await act()) === 'yawn', 1500));

    console.log('\n== reduced motion');
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await b.open(settings());
    await sleep(21000);
    check('with the system set to reduce motion he stays still', (await act()) === null);
  }

  if (PART === 'sounds') {
    b = await browser({ port: 9763 });
    /* Every sound of his voice that was played: when it began, how long it is, whether it was cut. */
    const sounds = () => b.t('__t.sources.filter((s) => !s.loop && s.start !== null).map((s) => ({ start: s.start, seconds: s.seconds, stopped: s.stopped }))');
    const asked = () => b.t('__t.speak.map((s) => s.text)');
    /* Chance is taken out: the first sound comes 1.18 seconds in, and always comes. */
    const steady = () => b.evaluate('Math.random = () => 0.1');
    const ask = async (words) => { const before = (await sounds()).length; const at = await b.now(); await b.type(words); return { at, before }; };
    const answer = async () => { const v = await b.view(); return (v.caption ?? '') + ' ' + (v.said ?? ''); };
    const since = async ({ at, before }) => (await sounds()).slice(before).map((s) => ({ ...s, start: s.start - at }));

    console.log('== a wait of four seconds');
    await b.open(settings({}, 'on'));
    await steady();
    let q = await ask('take 4 seconds');
    await sleep(2600);
    let heard = await since(q);
    check('a second or so in, he makes a sound', heard.length === 1 && heard[0].start > 1000 && heard[0].start < 2300, JSON.stringify(heard));
    check('it is a "hmm", in his own voice from the server', (await asked()).includes('Hmm.'), JSON.stringify(await asked()));
    check('no subtitle goes with it', !(await b.t('__t.captions')).some(([, text]) => /Hmm/.test(text)), JSON.stringify(await b.t('__t.captions')));
    await sleep(4200);
    heard = await since(q);
    check('then the answer is spoken, and nothing else in between', heard.length === 2 && heard[1].start > 4000 && (await answer()).includes('Here it is'), JSON.stringify(heard));

    console.log('\n== a quick answer');
    q = await ask('hello');
    await sleep(3500);
    heard = await since(q);
    check('an answer that comes at once gets no sound before it', heard.length === 1 && heard[0].start < 1200, JSON.stringify(heard));

    console.log('\n== the answer arrives while he is making the sound');
    q = await ask('take 1.5 seconds');
    await sleep(5000);
    heard = await since(q);
    check('the sound is let finish, and the answer follows it after a breath', heard.length === 2 && heard[0].stopped === null && heard[1].start >= heard[0].start + heard[0].seconds * 1000 + 100 && heard[1].start < heard[0].start + heard[0].seconds * 1000 + 900, JSON.stringify(heard));

    console.log('\n== a long wait');
    q = await ask('take 11 seconds');
    await sleep(10500);
    heard = await since(q);
    const texts = await asked();
    check('when it goes on, he says he is still at it', heard.length === 2 && heard[1].start > 8000 && heard[1].start < 10400 && texts.some((text) => /Still on it|Bear with me|One more moment|little longer|Hang on/.test(text)), JSON.stringify(heard) + ' ' + JSON.stringify(texts));
    await sleep(3500);
    heard = await since(q);
    check('and then answers', heard.length === 3 && (await answer()).includes('Here it is'), JSON.stringify(heard));
    const fetched = await asked();
    check('each sound was fetched from the voice once, however often it was made', new Set(fetched.filter((text) => text.length < 22 && !/Here|Mm\./.test(text))).size === fetched.filter((text) => text.length < 22 && !/Here|Mm\./.test(text)).length, JSON.stringify(fetched));

    console.log('\n== cut off');
    q = await ask('take 6 seconds');
    for (let i = 0; i < 40 && (await since(q)).length === 0; i++) await sleep(100);
    await sleep(250);
    await b.type('hello');
    await sleep(600);
    heard = await since(q);
    check('writing again while he hums cuts the hum', heard.length >= 1 && heard[0].stopped !== null, JSON.stringify(heard));
    await sleep(3500);
    q = await ask('take 3 seconds');
    await sleep(5200);
    heard = await since(q);
    check('having been cut off, he does not hum through the next wait', heard.length === 1 && heard[0].start > 3000, JSON.stringify(heard));

    console.log('\n== switched off, and muted');
    await b.press('.more > button');
    await sleep(400);
    await b.press('.menu button', 'Settings');
    await sleep(900);
    const toggle = await b.q("(() => { const l = $$('.history:not([data-leaving]) label').find((x) => /Fill the wait with a sound/.test(x.textContent)); return l ? { checked: l.querySelector('input').checked } : null; })()");
    check('the Voice settings have a switch for it, on by default', toggle?.checked === true, JSON.stringify(toggle));
    await b.evaluate("(() => { const l = [...document.querySelectorAll('.history:not([data-leaving]) label')].find((x) => /Fill the wait with a sound/.test(x.textContent)); l.querySelector('input').click(); })()");
    await sleep(300);
    check('switching it off is kept in this browser', JSON.parse(await b.evaluate("localStorage.getItem('companion.voiceSettings')")).fill === false);
    await b.key('Escape');
    await sleep(700);
    q = await ask('take 4 seconds');
    await sleep(6500);
    heard = await since(q);
    check('switched off, a wait is silent until the answer', heard.length === 1 && heard[0].start > 4000, JSON.stringify(heard));

    await b.open(settings({}, 'off'));
    await steady();
    const fetchedBefore = (await asked()).length;
    q = await ask('take 4 seconds');
    await sleep(6500);
    check('with his voice muted nothing is fetched or played for the wait', (await since(q)).length === 0 && (await asked()).length - fetchedBefore <= 1, JSON.stringify(await asked()));
  }
} catch (error) {
  check('the checks ran to the end', false, error.stack);
} finally {
  check.done(b?.errors ?? []);
  await b?.close();
  execSync('kill $(cat ' + V + '/server-' + COPY + '.pid)');
}
