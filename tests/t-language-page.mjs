/* The Language screen: reviewing words by typing them, listening to a passage, talking practice with the assistant, and progress. PART=desk or PART=phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};
const two = (n) => String(n).padStart(2, '0');
const dayOf = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); };
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());

/* Two words due, three new ones a day, and one day practised before. */
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/language.json',
  JSON.stringify({
    course: 'es',
    level: 'beginner',
    fresh: 3,
    cards: { 'es-hola': { box: 2, due: dayOf(-1), since: dayOf(-5), seen: 2, missed: 0 }, 'es-gracias': { box: 1, due: dayOf(-1), since: dayOf(-3), seen: 1, missed: 0 } },
    own: [],
    sessions: [{ id: 'old00001', at: new Date(Date.now() - 2 * 86_400_000).toISOString(), day: dayOf(-2), kind: 'review', seconds: 300, of: 6, right: 5 }],
    corrections: [],
  }),
);
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };

let b;
try {
  /* The wide run opens the microphone, so it is given a pretend one that hears silence. */
  b = PART === 'desk' ? await browser({ port: 9817, mic: true }) : await browser({ port: 9818, width: 500, height: 800 });
  /* The device's voice: a Spanish one that says at once that it has finished, or none at all. */
  const voices = (spanish) =>
    b.evaluate(`(() => {
      window.__said = [];
      speechSynthesis.getVoices = () => (${spanish} ? [{ lang: 'es-ES', name: 'Prueba' }] : []);
      speechSynthesis.cancel = () => {};
      speechSynthesis.speak = (u) => { window.__said.push({ text: u.text, lang: u.lang, rate: u.rate }); setTimeout(() => u.onend && u.onend(new Event('end')), 60); };
      speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    })()`);
  const openMenuAt = async (name) => {
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.evaluate(`[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(name)})).scrollIntoView({ block: 'center' })`);
    await sleep(300);
  };
  const openLanguage = async () => {
    await openMenuAt('Language');
    await b.press('.menu button', 'Language');
    await until(() => b.q("Boolean($('.language:not([data-leaving]) .words'))"), Boolean);
    await sleep(400);
  };
  const press = async (selector, text) => {
    await b.evaluate(`(() => { const all = [...document.querySelectorAll(${JSON.stringify(selector)})]; const one = ${text ? `all.find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))` : 'all[0]'}; one?.scrollIntoView({ block: 'center' }); })()`);
    await sleep(150);
    await b.press(selector, text);
  };
  const fill = (value) =>
    b.evaluate(`(() => { const i = document.querySelector('.language .card input[type=text]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const pick = (control, value) =>
    b.evaluate(`(() => { const s = document.querySelector('.language [data-control=${control}]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const card = () =>
    b.q(`(() => { const c = $('.language .card'); if (!c) return null; const v = c.querySelector('.verdict'); return { kind: c.dataset.kind, word: c.dataset.word, count: c.querySelector('.count').textContent, label: c.querySelector('.label')?.textContent ?? '', there: c.querySelector('.there')?.textContent ?? null, here: c.querySelector('.here')?.textContent ?? null, field: Boolean(c.querySelector('input[type=text]')), how: v?.dataset.how ?? null, verdict: v?.textContent ?? null }; })()`);
  const onCard = (word, kind) => until(card, (c) => c?.word === word && c.kind === kind && c.how === null);
  /** Type an answer to the word in hand and press Check; then Next. */
  const answer = async (typed) => {
    await fill(typed);
    await sleep(120);
    await press('.language [data-control=language-check]');
    return until(card, (c) => c?.how !== null && c?.how !== undefined);
  };
  const next = () => press('.language [data-control=language-next]');
  const today = () => b.q("$('.language .today strong').textContent");

  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
  await sleep(900);
  await voices(true);
  await openMenuAt('Language');
  const entry = await b.q("(() => { const e = $$('.menu button').find((x) => x.textContent.trim().startsWith('Language')); return e ? { text: e.textContent, title: e.title, group: e.closest('[role=group], section, div')?.textContent.slice(0, 60) ?? '' } : null; })()");
  check('the Menu has Language, saying what it is', entry?.text === 'Language' && /Spanish: words to review, passages to listen to and talking practice/.test(entry.title), entry);
  await b.press('.menu button', 'Language');
  await until(() => b.q("Boolean($('.language:not([data-leaving]) .words'))"), Boolean);
  await sleep(400);

  let v = await b.q("({ title: $('.language header h2').textContent, course: $('.language header .course').textContent, today: $('.language .today strong').textContent, sub: $('.language .today .sub').textContent, level: $('.language [data-control=language-level]').value, fresh: $('.language [data-control=language-fresh]').value, parts: $$('.language section[data-id]').map((s) => s.dataset.id), go: $('.language [data-control=language-review-go]').textContent })");
  check('the screen opens on Spanish, with its five parts', v.title === 'Language' && v.course === 'Spanish' && v.parts.join() === 'language-today,language-words,language-listen,language-talk,language-progress', v);
  check('today: two words to review and three new, at the level and number kept', v.today === '2 words to review, 3 new' && v.level === 'beginner' && v.fresh === '3' && /^0 minutes today · 1 of the last 7 days$/.test(v.sub) && v.go === 'Review 5', v);

  console.log('\n== reviewing words');
  await press('.language [data-control=language-review-go]');
  let c = await onCard('es-hola', 'ask');
  check('the first word due is asked for by its English, with a field to type in', c?.here === 'hello' && c.field && c.there === null && /^1 of 5 · greetings$/.test(c.count) && c.label === 'The Spanish for', c);
  check('the field is the one being typed in', await b.q("document.activeElement === $('.language .card input[type=text]')"));
  c = await answer('Hola');
  check('typed right, capitals aside: it says so and shows the word', c.how === 'right' && /^Right\. hola$/.test(c.verdict) && !c.field, c);
  let kept = await until(() => api('/api/language'), (s) => s.cards['es-hola'].box === 3);
  check('and it is kept at once: the word comes back in a week', kept.cards['es-hola'].box === 3 && kept.cards['es-hola'].due === dayOf(7), kept.cards['es-hola']);
  check('the word was said aloud in Spanish', (await b.q('window.__said')).some((s) => s.text === 'hola' && s.lang === 'es-ES'), await b.q('window.__said'));
  await next();
  c = await onCard('es-gracias', 'ask');
  c = await answer('grasias');
  check('typed wrong: the right word is shown, with what was typed', c.how === 'wrong' && /Not quite\. It is: gracias/.test(c.verdict) && /You typed grasias\. It comes up once more before the end\./.test(c.verdict) && /^2 of 6/.test(c.count), c);
  await next();
  c = await onCard('es-buenos-dias', 'meet');
  check('then a new word is shown with its meaning, and said', c.there === 'buenos días' && c.here === 'good morning' && c.label === 'A new word' && !c.field && (await b.q('window.__said')).at(-1).text === 'buenos días', c);
  await next();
  await onCard('es-buenas-tardes', 'meet');
  await next();
  await onCard('es-buenas-noches', 'meet');
  await next();
  c = await onCard('es-gracias', 'ask');
  check('the word that was missed comes up once more', c?.label === 'Once more: the Spanish for' && c.here === 'thank you', c);
  c = await answer('gracias');
  check('and is right this time', c.how === 'right');
  await next();
  c = await onCard('es-buenos-dias', 'ask');
  check('the new words are then asked for from memory', c?.here === 'good morning' && c.field, c);
  /* The letters a keyboard lacks are a press away. */
  await fill('buenos d');
  await sleep(100);
  await b.evaluate("(() => { const i = document.querySelector('.language .card input[type=text]'); i.focus(); i.setSelectionRange(8, 8); })()");
  await press('.language .marks button', 'í');
  await sleep(200);
  check('a letter with an accent can be pressed in', (await b.q("$('.language .card input[type=text]').value")) === 'buenos dí', await b.q("$('.language .card input[type=text]').value"));
  c = await answer('buenos dias');
  check('right but for its accent: taken, and the accent pointed out', c.how === 'accent' && /Right, but mind the accents: buenos días/.test(c.verdict), c);
  await next();
  await onCard('es-buenas-tardes', 'ask');
  await fill('buenas tardes');
  await sleep(120);
  await b.key('Enter');
  c = await until(card, (x) => x?.how !== null && x?.how !== undefined);
  check('Enter checks the answer', c?.how === 'right', c);
  await b.key('Enter');
  c = await onCard('es-buenas-noches', 'ask');
  check('and Enter again goes on to the next word', c?.word === 'es-buenas-noches', c);
  await press('.language [data-control=language-show]');
  c = await until(card, (x) => x?.how !== null && x?.how !== undefined);
  check('"Show me" gives the word, as one not known', c.how === 'wrong' && /^It is: buenas noches$/.test(c.verdict), c);
  await next();
  await onCard('es-buenas-noches', 'ask');
  c = await answer('buenas noches');
  check('the last step says Finish', (await b.q("$('.language [data-control=language-next]').textContent")) === 'Finish');
  await next();
  v = await until(() => b.q("({ card: Boolean($('.language .card')), kept: $('.language .words .kept')?.textContent ?? null, go: $('.language [data-control=language-review-go]').textContent, off: $('.language [data-control=language-review-go]').disabled, today: $('.language .today strong').textContent, more: $('.language [data-control=language-review-more]').textContent })"), (x) => !x.card && x.kept);
  check('at the end it sums up, and nothing is left for today', v.kept === '5 words reviewed, 3 recalled at the first try. Kept in your progress.' && v.go === 'Nothing due' && v.off && v.today === 'Nothing due today' && v.more === 'Practise 10 more new words', v);
  kept = await until(() => api('/api/language'), (s) => s.sessions.length === 2);
  const review = kept.sessions.at(-1);
  check('the review is in the record: five words, three at the first try', review.kind === 'review' && review.of === 5 && review.right === 3 && review.day === dayOf(0) && review.seconds >= 1, review);
  check('each word stands as it was answered', kept.cards['es-gracias'].box === 1 && kept.cards['es-gracias'].missed === 1 && kept.cards['es-gracias'].due === dayOf(1) && kept.cards['es-buenos-dias'].box === 1 && kept.cards['es-buenas-noches'].missed === 1 && kept.cards['es-buenas-tardes'].since === dayOf(0) && Object.keys(kept.cards).length === 5, kept.cards);
  await b.shot('language-' + PART + '-reviewed');

  console.log('\n== listening');
  v = await b.q("({ passage: $('.language [data-control=language-passage]').value, options: $$('.language [data-control=language-passage] option').map((o) => o.textContent), lines: $$('.language .lines li').length, questions: $$('.language .questions fieldset').length, go: $('.language [data-control=language-listen-go]').textContent, note: $('.language .listen p.quiet').textContent })");
  check('the first passage of the level is ready, its text and questions out of sight', v.passage === 'es-ana' && v.options.length === 3 && v.options[0] === 'Me llamo Ana · Beginner' && v.lines === 0 && v.questions === 0 && v.go === 'Play' && /Listen first with the text hidden/.test(v.note), v);
  await b.evaluate('window.__said = []');
  await press('.language [data-control=language-listen-go]');
  v = await until(() => b.q("({ go: $('.language [data-control=language-listen-go]').textContent, on: $('.language [data-control=language-listen-go]').getAttribute('aria-pressed'), note: $('.language .listen p.quiet').textContent })"), (x) => x.on === 'true');
  check('playing: the button stops it and the sentence is counted', v.go === 'Stop' && /^Sentence \d of 5$/.test(v.note), v);
  v = await until(() => b.q("({ go: $('.language [data-control=language-listen-go]').textContent, questions: $$('.language .questions fieldset').length, said: window.__said })"), (x) => x.go === 'Play again', 80);
  check('all five sentences were read in Spanish, in order', v.said.length === 5 && v.said[0].text === 'Hola. Me llamo Ana.' && v.said[4].text === 'Me gusta el café por la mañana.' && v.said.every((s) => s.lang === 'es-ES' && s.rate > 0.9), v.said);
  check('heard through, the questions appear, and the text stays hidden', v.questions === 3 && (await b.q("$$('.language .lines li').length")) === 0, v);
  await press('.language [data-control=language-text]');
  await sleep(250);
  v = await b.q("({ lines: $$('.language .lines li').map((l) => l.textContent), english: Boolean($('.language [data-control=language-meaning]')) })");
  check('the text can be shown: five sentences in Spanish', v.lines.length === 5 && /Vivo en Madrid con mi familia\./.test(v.lines[1]) && !/I live in Madrid/.test(v.lines[1]) && v.english, v);
  await press('.language [data-control=language-meaning]');
  await sleep(250);
  check('and their English under them', /I live in Madrid with my family\./.test(await b.q("$$('.language .lines li')[1].textContent")));
  await press('.language [data-control=language-slow]');
  await sleep(200);
  await b.evaluate('window.__said = []');
  await press('.language .lines li:nth-child(2) button');
  v = await until(() => b.q('window.__said'), (s) => s.length === 1);
  await sleep(400);
  check('one sentence can be heard again by itself, slower when asked', v.length === 1 && v[0].text === 'Vivo en Madrid con mi familia.' && v[0].rate < 0.8 && (await b.q('window.__said.length')) === 1, v);
  await press('.language .questions fieldset:nth-of-type(1) button', 'In Madrid');
  await press('.language .questions fieldset:nth-of-type(2) button', 'A brother and a sister');
  await press('.language .questions fieldset:nth-of-type(3) button', 'In a café');
  v = await until(() => b.q("({ kept: $('.language .listen .kept')?.textContent ?? null, right: $$('.language .questions button[data-right]').map((x) => x.textContent), wrong: $$('.language .questions button[data-wrong]').map((x) => x.textContent), locked: $$('.language .questions button').every((x) => x.disabled) })"), (x) => x.kept);
  check('the answers are marked: two right, one wrong with the right one shown', v.kept === '2 of 3 right on "Me llamo Ana". Kept in your progress.' && v.right.length === 3 && v.wrong.join() === 'In a café ✗' && v.right.includes('In a small shop ✓') && v.locked, v);
  kept = await until(() => api('/api/language'), (s) => s.sessions.length === 3);
  check('the passage is in the record with its questions', kept.sessions.at(-1).kind === 'listen' && kept.sessions.at(-1).passage === 'es-ana' && kept.sessions.at(-1).of === 3 && kept.sessions.at(-1).right === 2, kept.sessions.at(-1));
  v = await until(() => b.q("$$('.language [data-control=language-passage] option').map((o) => o.textContent)"), (o) => /heard/.test(o[0]));
  check('and is marked as heard in the list', v[0] === 'Me llamo Ana · Beginner · heard' && !/heard/.test(v[1]), v);
  await sleep(500);
  v = await b.q("({ passage: $('.language [data-control=language-passage]').value, marked: $$('.language .questions button[data-right]').length, kept: $('.language .listen .kept')?.textContent ?? null })");
  check('it stays in hand with its answers: the next passage is his to choose', v.passage === 'es-ana' && v.marked === 3 && /Me llamo Ana/.test(v.kept ?? ''), v);
  await pick('language-passage', 'es-cafe');
  v = await until(() => b.q("({ passage: $('.language [data-control=language-passage]').value, questions: $$('.language .questions fieldset').length, lines: $$('.language .lines li').length, kept: $('.language .listen .kept')?.textContent ?? null, go: $('.language [data-control=language-listen-go]').textContent })"), (x) => x.passage === 'es-cafe' && x.go === 'Play');
  check('another passage starts afresh: text and questions out of sight again', v.questions === 0 && v.lines === 0 && v.kept === null, v);
  await pick('language-passage', 'es-ana');
  await sleep(300);

  console.log('\n== progress');
  v = await b.q("({ label: $('.language .progress .label').textContent, stages: $('.language .progress .stages').getAttribute('aria-label'), legend: $$('.language .progress .legend li').map((l) => l.textContent.trim()), days: $('.language .progress .days')?.getAttribute('aria-label') ?? null, bars: $$('.language .progress .days .day').length, sessions: $$('.language .progress .sessions li').map((l) => l.textContent), sub: $('.language .today .sub').textContent })");
  check('how the words stand, in a bar and in figures', v.label === '85 words at the beginner level' && v.stages === 'Known: 0, Being learned: 5, Not yet met: 80' && v.legend.join('|') === '0 known|5 being learned|80 not yet met', v);
  check('the days practised, as bars: a day of a few seconds shows none', v.bars === 1 && /Minutes practised on each of the last 14 days/.test(v.days), v);
  check('and the latest sessions, newest first', v.sessions.length === 3 && /^TodayListened to "Me llamo Ana", 2 of 3 questions right$/.test(v.sessions[0]) && /^TodayReviewed 5 words, 3 recalled at the first try/.test(v.sessions[1]) && /Reviewed 6 words, 5 recalled at the first try, in 5 minutes$/.test(v.sessions[2]), v.sessions);
  await b.evaluate("document.querySelector('.language .progress').scrollIntoView({ block: 'center' })");
  await sleep(300);
  await b.shot('language-' + PART + '-progress');
  v = await b.q("(() => { const body = $('.language .history-body'); return { wide: body.scrollWidth, room: body.clientWidth, over: $$('.language section').filter((s) => s.getBoundingClientRect().right > innerWidth + 1).length, pair: $$('.language .pair > section').map((s) => Math.round(s.getBoundingClientRect().left)), field: null }; })()");
  check('nothing runs off the side of the screen', v.wide <= v.room + 1 && v.over === 0, v);
  check(PART === 'phone' ? 'on a phone the words and the listening are one above the other' : 'on a wide screen the words and the listening are side by side', PART === 'phone' ? v.pair[0] === v.pair[1] : v.pair[0] < v.pair[1], v.pair);

  if (PART === 'desk') {
    console.log('\n== talking with the assistant');
    await press('.language [data-control=language-talk-go]');
    v = await until(() => b.q("({ open: Boolean($('.language:not([data-leaving])')), said: $('.bubble')?.textContent ?? '' })"), (x) => !x.open && /Cómo estás hoy/.test(x.said), 80);
    check('"Talk with him" closes the screen and he answers in Spanish', !v.open && /¿Cómo estás hoy\?/.test(v.said), v);
    const seen = JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
    check('having been told how to hold the practice', /The microphone on their screen now listens for Spanish\./.test(seen.given), seen);
    await sleep(1500);
    await b.press('.composer button.mic');
    v = await until(() => b.q("window.__t.sr.live ? { lang: window.__t.sr.live.lang } : null"), Boolean, 40);
    check('the microphone now listens for Spanish', v?.lang === 'es-ES', v);
    await b.press('.composer button.mic');
    await until(() => b.q('window.__t.sr.live === null'), Boolean, 40);
    await openLanguage();
    v = await b.q("({ go: $('.language [data-control=language-talk-go]').textContent, on: $('.language [data-control=language-talk-go]').getAttribute('aria-pressed'), note: $('.language .talk p.quiet').textContent })");
    check('the screen says a practice is under way and offers to end it', v.go === 'End the practice' && v.on === 'true' && /the microphone is listening for Spanish/.test(v.note), v);
    await press('.language [data-control=language-talk-go]');
    v = await until(() => b.q("({ open: Boolean($('.language:not([data-leaving])')), said: $('.bubble')?.textContent ?? '' })"), (x) => !x.open && /Back to English/.test(x.said), 80);
    check('ending it closes the screen and he answers in English', !v.open && /Back to English\./.test(v.said), v);
    kept = await until(() => api('/api/language'), (s) => s.sessions.some((x) => x.kind === 'talk'));
    check('the practice, the correction and the new word are kept', kept.sessions.at(-1).kind === 'talk' && kept.sessions.at(-1).seconds === 180 && kept.corrections.length === 1 && kept.own.length === 1 && kept.own[0].there === 'la bufanda', { sessions: kept.sessions.at(-1), own: kept.own });
    await sleep(1500);
    await b.press('.composer button.mic');
    v = await until(() => b.q("window.__t.sr.live ? { lang: window.__t.sr.live.lang } : null"), Boolean, 40);
    check('and the microphone is back on his own language', v && v.lang !== 'es-ES' && /^en/.test(v.lang), v);
    await b.press('.composer button.mic');
    await until(() => b.q('window.__t.sr.live === null'), Boolean, 40);
    await openLanguage();
    v = await b.q("({ go: $('.language [data-control=language-talk-go]').textContent, corrections: $$('.language .corrections li').map((l) => ({ said: l.querySelector('.said').textContent, better: l.querySelector('.better').textContent, why: l.querySelector('small')?.textContent ?? null })), sessions: $$('.language .progress .sessions li').map((l) => l.textContent), unmet: $$('.language .progress .legend li').at(-1).textContent.trim() })");
    check('what was put right is listed, and the talk is among the latest sessions', v.go.startsWith('Talk with') && v.corrections.length === 1 && v.corrections[0].said === 'yo soy cansado' && v.corrections[0].better === 'estoy cansado' && v.corrections[0].why === 'estar for how you feel' && /^TodayTalked with the assistant for 3 minutes$/.test(v.sessions[0]) && v.unmet === '81 not yet met', v);

    console.log('\n== the level, the new words a day, and leaving half way');
    await pick('language-level', 'elementary');
    kept = await until(() => api('/api/language'), (s) => s.level === 'elementary');
    v = await until(() => b.q("({ label: $('.language .progress .label').textContent, passage: $('.language [data-control=language-passage]').value, options: $$('.language [data-control=language-passage] option').length, hint: $$('.language .today .sub').at(-1).textContent })"), (x) => /elementary/.test(x.label));
    check('the level can be raised: more words, and its passages first', kept.level === 'elementary' && v.label === '138 words at the elementary level' && v.passage === 'es-fin-de-semana' && v.options === 6 && /^A2/.test(v.hint), v);
    await pick('language-fresh', '5');
    kept = await until(() => api('/api/language'), (s) => s.fresh === 5);
    v = await until(today, (t) => /2 new/.test(t));
    check('more new words a day brings two more today, the word from the conversation first', kept.fresh === 5 && v === '0 words to review, 2 new', v);
    await press('.language [data-control=language-review-go]');
    c = await onCard(kept.own[0].id, 'meet');
    check('his own word is met first', c?.there === 'la bufanda' && c.here === 'the scarf' && /from conversation/.test(c.count), c);
    await next();
    await onCard('es-adios', 'meet');
    await next();
    await onCard(kept.own[0].id, 'ask');
    c = await answer('bufanda');
    check('a noun is taken without its article', c.how === 'right', c);
    const before = (await api('/api/language')).sessions.length;
    await b.shot('language-desk-closing');
    /* What he changed is in a toast over the corner of the screen just now, so the screen is closed from the keyboard. */
    await b.key('Escape');
    kept = await until(() => api('/api/language'), (s) => s.sessions.length === before + 1);
    check('closing the screen half way keeps what was done', kept.sessions.length === before + 1 && kept.sessions.at(-1).kind === 'review' && kept.sessions.at(-1).of === 1 && kept.sessions.at(-1).right === 1 && kept.cards[kept.own[0].id].box === 1, kept.sessions.at(-1));

    console.log('\n== a device with no Spanish voice');
    await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
    await sleep(900);
    await voices(false);
    await openLanguage();
    v = await until(() => b.q("$('.language .listen p.quiet').textContent"), (t) => /own voice/.test(t));
    check('it says his own voice will read instead', /This device has no Spanish voice, so .+'s own voice reads the passage\./.test(v), v);
    const spokenBefore = await b.q('window.__t.speak.length');
    await press('.language [data-control=language-text]');
    await sleep(250);
    await press('.language .lines li:nth-child(1) button');
    v = await until(() => b.q('window.__t.speak.slice(' + spokenBefore + ').map((s) => s.text)'), (s) => s.length > 0, 40);
    check('and the sentence is read by the hosted voice, not the device', v.length === 1 && v[0] === 'El sábado fui al mercado con mi hermana.' && (await b.q('window.__said.length')) === 0, v);
    await until(() => b.q("$('.language .listen p.quiet').dataset.line === undefined"), Boolean, 60);
  } else {
    console.log('\n== on a phone');
    v = await b.q("({ size: parseFloat(getComputedStyle(document.documentElement).fontSize) })");
    await press('.language [data-control=language-review-more]');
    c = await until(card, (x) => x?.kind === 'meet');
    check('"Practise 10 more" brings new words past the day\'s number', c?.word === 'es-adios' && /^1 of 10/.test(c.count), c);
    await next();
    for (let i = 0; i < 9; i++) {
      await until(card, (x) => x?.kind === 'meet' && new RegExp('^' + (i + 2) + ' of').test(x.count));
      await next();
    }
    c = await onCard('es-adios', 'ask');
    v = await b.q("(() => { const i = $('.language .card input[type=text]'); const r = i.getBoundingClientRect(); return { size: parseFloat(getComputedStyle(i).fontSize), left: r.left, right: r.right, wide: innerWidth, marks: $$('.language .marks button').length }; })()");
    check('the field is large enough that a phone does not zoom in on it, and fits the screen', v.size >= 16 && v.left >= 0 && v.right <= v.wide && v.marks === 9, v);
    await b.shot('language-phone-asking');
    c = await answer('adiós');
    check('and an answer is checked there as on a wide screen', c.how === 'right', c);
    await press('.language [data-control=language-review-go]');
    kept = await until(() => api('/api/language'), (s) => s.sessions.length === 4);
    check('stopping half way keeps what was done', kept.sessions.at(-1).kind === 'review' && kept.sessions.at(-1).of === 1 && kept.sessions.at(-1).right === 1, kept.sessions.at(-1));
  }

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
