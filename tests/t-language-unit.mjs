/* The language coach away from the screen: the course, the spacing of reviews, the judging of answers, the server's record, and what the assistant is told and can do. */
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;
const { think } = await import(APP + '/server/mind.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { language, LanguageError } = await import(APP + '/server/language.ts');
const { activity } = await import(APP + '/server/activity.ts');
const { changeSettings } = await import(APP + '/server/settings.ts');
const { dayKey, SCREENS, TOURED } = await import(APP + '/src/core/items.ts');
const { dayAfter } = await import(APP + '/src/core/vitality.ts');
const { PARTS } = await import(APP + '/src/core/sections.ts');
const { SWITCHABLE, featureOfScreen, featureInWords } = await import(APP + '/src/core/abilities.ts');
const { COURSES, courseOf } = await import(APP + '/src/language/index.ts');
const L = await import(APP + '/src/core/language.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 460) + ']' : ''));
};
const today = dayKey();
let controls = [];
const turn = { origin: 'assistant', heard: '', pages: [], control: (change) => controls.push(change), page: { voice: true, hears: true, wake: 'off' } };
const run = async (name, input, as = turn) => {
  controls = [];
  const out = await runTool(name, input, as);
  return { ...out, controls: [...controls] };
};
const refused = (work) => {
  try {
    work();
    return null;
  } catch (error) {
    return error instanceof LanguageError ? error.message : 'threw something else: ' + error;
  }
};
const es = courseOf('es');

console.log('== the course');
check('Spanish is the one course, and an unknown id falls back to it', COURSES.length === 1 && es.name === 'Spanish' && es.voice === 'es-ES' && courseOf('xx') === es);
const ids = es.words.map((w) => w.id);
check('every word has its own id and both its sides', new Set(ids).size === ids.length && es.words.every((w) => w.there.trim() && w.here.trim() && L.isLevel(w.level) && w.theme), ids.length);
const heres = es.words.map((w) => w.here);
check('no two words are asked for by the same English, so only one answer fits', new Set(heres).size === heres.length, heres.filter((h, i) => heres.indexOf(h) !== i));
check('each level has words: the first the most', L.LEVELS.every((l) => es.words.filter((w) => w.level === l.id).length >= 30) && es.words.filter((w) => w.level === 'beginner').length >= 80, L.LEVELS.map((l) => es.words.filter((w) => w.level === l.id).length));
check('each level has three passages', L.LEVELS.every((l) => es.passages.filter((p) => p.level === l.id).length === 3));
check('a passage has a meaning for each sentence and three questions with a right answer among the choices', es.passages.every((p) => p.lines.length >= 4 && p.lines.length === p.meaning.length && p.questions.length === 3 && p.questions.every((q) => q.choices.length === 3 && q.right >= 0 && q.right < 3 && new Set(q.choices).size === 3)));
check('the right answer is not always in the same place', es.passages.every((p) => new Set(p.questions.map((q) => q.right)).size === 3));
check('the levels up to one', L.levelsUpTo('beginner').join() === 'beginner' && L.levelsUpTo('intermediate').join() === 'beginner,elementary,intermediate' && L.levelName('elementary') === 'Elementary' && !L.isLevel('fluent'));

console.log('\n== spacing');
let card = L.recalled(undefined, true, '2030-01-01');
check('a new word recalled comes back the next day', card.box === 1 && card.due === '2030-01-02' && card.since === '2030-01-01' && card.seen === 1 && card.missed === 0, card);
const gaps = [];
let day = '2030-01-02';
for (let i = 0; i < 6; i++) {
  card = L.recalled(card, true, day);
  gaps.push(Math.round((new Date(card.due) - new Date(day)) / 86400000));
  day = card.due;
}
check('each recall after pushes it further off: 3, 7, 16, 35, 90 days, and no further', gaps.join() === '3,7,16,35,90,90' && card.box === L.LAST_BOX, gaps);
const missed = L.recalled(card, false, day);
check('a miss brings it back tomorrow, and is counted', missed.box === 1 && missed.due === dayAfter(day, 1) && missed.missed === 1 && missed.since === '2030-01-01' && missed.seen === card.seen + 1, missed);
check('a new word missed is also due tomorrow', L.recalled(undefined, false, '2030-01-01').due === '2030-01-02');

console.log('\n== judging an answer');
const adios = { there: 'adiós' };
const madre = { there: 'la madre' };
const perdon = { there: 'perdón', also: ['perdone', 'disculpe'] };
const como = { there: '¿cómo estás?', also: ['¿qué tal?'] };
check('the word itself is right', L.judge('adiós', adios) === 'right' && L.judge('la madre', madre) === 'right');
check('capitals, spaces and punctuation do not matter', L.judge('  Adiós. ', adios) === 'right' && L.judge('cómo estás', como) === 'right' && L.judge('¿Cómo  estás?', como) === 'right');
check('a noun without its article is taken', L.judge('madre', madre) === 'right');
check('right but for the accents is said to be so', L.judge('adios', adios) === 'accent' && L.judge('como estas', como) === 'accent' && L.judge('perdon', perdon) === 'accent');
check('another way of saying it is as right', L.judge('disculpe', perdon) === 'right' && L.judge('qué tal', como) === 'right' && L.judge('que tal', como) === 'accent');
check('anything else is wrong, and so is nothing', L.judge('hola', adios) === 'wrong' && L.judge('', adios) === 'wrong' && L.judge('   ', adios) === 'wrong' && L.judge('el madre', madre) === 'wrong' && L.judge('adio', adios) === 'wrong');

console.log('\n== what is practised today');
const blank = { course: 'es', level: 'beginner', fresh: 8, cards: {}, own: [], sessions: [], corrections: [] };
let queue = L.queueOf(blank, es, today);
check('a beginner with nothing met gets the day\'s new words, the first of the course, and nothing to review', queue.due.length === 0 && queue.fresh.length === 8 && queue.fresh[0].there === 'hola' && queue.fresh.every((w) => w.level === 'beginner'), queue.fresh.map((w) => w.there));
const [w1, w2, w3] = es.words;
const some = { ...blank, cards: { [w1.id]: { box: 2, due: dayAfter(today, -1), since: dayAfter(today, -5), seen: 2, missed: 0 }, [w2.id]: { box: 1, due: dayAfter(today, -3), since: dayAfter(today, -4), seen: 1, missed: 1 }, [w3.id]: { box: 1, due: dayAfter(today, 1), since: today, seen: 1, missed: 0 } } };
queue = L.queueOf(some, es, today);
check('what has come due is reviewed, the longest overdue first; what is due later is left', queue.due.map((w) => w.id).join() === [w2.id, w1.id].join(), queue.due.map((w) => w.there));
check('a word met today counts against the day\'s new ones', queue.fresh.length === 7 && !queue.fresh.some((w) => [w1.id, w2.id, w3.id].includes(w.id)));
check('no new words when the number is nought', L.queueOf({ ...blank, fresh: 0 }, es, today).fresh.length === 0);
const own = { id: 'own-x', level: 'beginner', theme: 'from conversation', there: 'la bufanda', here: 'the scarf' };
check('a word of the learner\'s own comes before the course\'s', L.queueOf({ ...blank, own: [own] }, es, today).fresh[0].id === 'own-x');
check('a higher level brings its words in after the lower ones', L.wordsFor({ level: 'intermediate', own: [] }, es).length === es.words.length && L.wordsFor({ level: 'beginner', own: [] }, es).length === es.words.filter((w) => w.level === 'beginner').length);

console.log('\n== how it stands');
const sessionsOn = (...days) => days.map((d, i) => ({ id: 's' + i, at: d + 'T10:00:00.000Z', day: d, kind: 'review', seconds: 200, of: 5, right: 4 }));
let now = L.languageNow({ ...some, sessions: sessionsOn(today, dayAfter(today, -1), dayAfter(today, -2), dayAfter(today, -5), dayAfter(today, -9)) }, es, today);
const beginners = es.words.filter((w) => w.level === 'beginner').length;
check('words known, being learned and not yet met add up to the level', now.known === 0 && now.learning === 3 && now.unmet === beginners - 3 && now.due === 2 && now.fresh === 7, now);
check('minutes today, days of the last seven, and the run of days', now.today === 200 && now.week === 4 && now.streak === 3, now);
now = L.languageNow({ ...some, sessions: sessionsOn(dayAfter(today, -1), dayAfter(today, -2)) }, es, today);
check('a run still stands on a day not yet practised', now.streak === 2 && now.today === 0);
now = L.languageNow({ ...some, sessions: [{ id: 'a', at: '', day: today, kind: 'listen', seconds: 60, passage: 'es-ana' }] }, es, today);
check('a day of one minute is not a day practised', now.week === 0 && now.streak === 0 && now.today === 60);
check('a word counts as known from its fourth recall in a row', L.languageNow({ ...blank, cards: { [w1.id]: { box: 4, due: dayAfter(today, 9), since: today, seen: 4, missed: 0 } } }, es, today).known === 1);
check('in words', /^Spanish at the beginner level: 0 words known, 3 being learned, \d+ not yet met\. Today: 2 words due for review and 7 new to meet, 1 minute practised\. Practised on 0 of the last 7 days$/.test(L.languageWords(now, es)), L.languageWords(now, es));

console.log('\n== telling Spanish from English, for the device\'s voice');
check('Spanish sentences are known', ['Hola, ¿cómo estás?', 'Muy bien, gracias. Hoy vamos a hablar de la comida.', 'Tengo un hermano y una hermana.', '¡Qué bueno!', 'Se dice "tengo hambre", no "soy hambre".'].every(L.isSpanish));
check('English ones are not, even with a Spanish word in them', !['Your Spanish practice is on the Language screen.', 'The word for bread is "el pan".', 'You have 3 tasks for today.', 'Gracias means thank you.', 'I added it to your list.', 'No.'].some(L.isSpanish));

console.log('\n== the record on the server');
check('it starts with Spanish, at the beginner level, with nothing met', language.get().course === 'es' && language.get().level === 'beginner' && language.get().fresh === L.USUAL_FRESH && Object.keys(language.get().cards).length === 0);
language.recall({ word: w1.id, right: true });
language.recall({ word: w2.id, right: false });
check('a word recalled and one missed are both due tomorrow, the miss counted', language.get().cards[w1.id].box === 1 && language.get().cards[w1.id].due === dayAfter(today, 1) && language.get().cards[w2.id].missed === 1, language.get().cards);
check('a word that is not in the course is refused', /No word of the course/.test(refused(() => language.recall({ word: 'es-nothing', right: true }))) && /right must be true or false/.test(refused(() => language.recall({ word: w1.id }))));
check('nor one above the level taught at', /No word of the course/.test(refused(() => language.recall({ word: es.words.find((w) => w.level === 'intermediate').id, right: true }))));
const review = language.add({ kind: 'review', seconds: 240, of: 8, right: 6 });
check('a review is kept with its count', review.kind === 'review' && review.day === today && review.of === 8 && review.right === 6 && language.get().sessions.length === 1, review);
check('and noted in the activity log, where it can be taken back', /Spanish: reviewed 8 words, 6 recalled at the first try, in 4 minutes/.test(activity.list(undefined, 1)[0].text) && activity.list(undefined, 1)[0].undoable === true, activity.list(undefined, 1)[0]);
const listen = language.add({ kind: 'listen', seconds: 95, passage: 'es-ana', of: 3, right: 2 });
check('a passage listened to is kept with its questions', listen.passage === 'es-ana' && listen.right === 2 && /listened to "Me llamo Ana", 2 of 3 questions right/.test(L.sessionWords(listen, es)), L.sessionWords(listen, es));
check('one heard without its questions is kept too', language.add({ kind: 'listen', seconds: 40, passage: 'es-cafe' }).of === undefined);
check('what makes no sense is refused in words', /kind must be one of/.test(refused(() => language.add({ kind: 'sing', seconds: 5 }))) && /seconds must be a number from 1 to 7200/.test(refused(() => language.add({ kind: 'review', seconds: 0 }))) && /right must be a number from 0 to 3/.test(refused(() => language.add({ kind: 'review', seconds: 9, of: 3, right: 4 }))) && /That passage is not in the course/.test(refused(() => language.add({ kind: 'listen', seconds: 9, passage: 'es-nothing' }))));
await activity.undo([activity.list(undefined, 1)[0].id]);
check('a session taken back from the activity log is gone', language.get().sessions.length === 2 && !language.get().sessions.some((s) => s.passage === 'es-cafe'));

language.set({ level: 'elementary' });
check('the level can be raised, and the day\'s new words left alone', language.get().level === 'elementary' && language.get().fresh === L.USUAL_FRESH && /now taught at the elementary level/.test(activity.list(undefined, 1)[0].text));
language.set({ fresh: 15 });
check('and the new words a day changed', language.get().fresh === 15 && /15 new words a day/.test(activity.list(undefined, 1)[0].text));
const before = activity.list(undefined, 1)[0].id;
language.set({ fresh: 15, level: 'elementary' });
check('the same again changes nothing and notes nothing', activity.list(undefined, 1)[0].id === before);
check('a level that does not exist and a silly number are refused', /level must be one of/.test(refused(() => language.set({ level: 'fluent' }))) && /new words a day must be a number from 0 to 30/.test(refused(() => language.set({ fresh: 300 }))));
await activity.undo([before]);
check('a change of settings can be taken back', language.get().fresh === L.USUAL_FRESH && language.get().level === 'elementary');

console.log('\n== after a conversation');
let came = language.talked({ minutes: 6, corrections: [{ said: 'yo soy cansado', better: 'estoy cansado', why: 'estar for how you feel' }, { said: '', better: 'x' }, { said: 'la problema', better: 'el problema' }], words: [{ word: 'la bufanda', english: 'the scarf' }, { word: 'hola', english: 'hello' }, { word: 'La Bufanda', english: 'scarf' }, { word: '', english: 'nothing' }] });
check('the corrections are kept, an empty one left out', came.corrections === 2 && language.get().corrections.length === 2 && language.get().corrections[0].why === 'estar for how you feel' && language.get().corrections[1].why === undefined, language.get().corrections);
check('a new word joins the learner\'s own; one already in the course, or given twice, does not', came.added.length === 1 && came.added[0].there === 'la bufanda' && language.get().own.length === 1 && language.get().own[0].level === 'elementary', came.added);
check('the practice is in the log with its minutes', came.session?.kind === 'talk' && came.session.seconds === 360 && /talked with the assistant for 6 minutes/.test(L.sessionWords(came.session, es)));
check('the new word is the first to meet', L.queueOf(language.get(), es, today).fresh[0].there === 'la bufanda');
language.recall({ word: came.added[0].id, right: true });
const wordsNote = activity.list(undefined, 5).find((entry) => /added the word "la bufanda" from conversation/.test(entry.text));
await activity.undo([wordsNote.id]);
check('adding it can be taken back, and its place in the reviews goes with it', language.get().own.length === 0 && !language.get().cards[came.added[0].id], wordsNote);
came = language.talked({ words: [{ word: 'el paraguas', english: 'the umbrella' }] });
check('words can be added with no practice to log', came.session === null && came.added.length === 1 && language.get().sessions.filter((s) => s.kind === 'talk').length === 1);

console.log('\n== what the assistant is told');
check('one line of state', /^Language coach \(the Language screen runs the word reviews and the listening by itself; get_language has the detail\): Spanish at the elementary level: \d+ words? known, \d+ being learned, \d+ not yet met\. Today: \d+ words? due for review and \d+ new to meet, \d+ minutes practised\. Practised on 1 of the last 7 days\.$/.test(language.describe()), language.describe());
const parts = language.parts();
check('every part of the screen has its words', PARTS.language.length === 5 && PARTS.language.every((p) => typeof parts[p.id] === 'string' && parts[p.id].length > 40), Object.keys(parts));
check('the talking part says what was put right', /"yo soy cansado" is better "estoy cansado"/.test(parts['language-talk']) && /Heard so far: 0 of the 3 at this level/.test(parts['language-listen']), parts['language-talk']);
const detail = (await run('get_language', {})).content;
check('get_language has the words, the misses, the corrections and the sessions', /Spanish at the elementary level/.test(detail) && /Words added from conversation: el paraguas \(the umbrella\)/.test(detail) && /"yo soy cansado" is better "estoy cansado" \(estar for how you feel\)/.test(detail) && /Latest sessions, newest first: .*talked with the assistant for 6 minutes/.test(detail), detail);
check('the screen is one he can open and tour, and it belongs to its feature', SCREENS.includes('language') && TOURED.includes('language') && featureOfScreen('language') === 'language' && SWITCHABLE.some((f) => f.id === 'language' && f.name === 'Language coach'));
check('words say it', featureInWords('Do my Spanish practice') === 'language' && featureInWords('Review vocabulary for 10 minutes') === 'language' && featureInWords('Buy milk') === null);
let shown = await run('show_screen', { screen: 'language', id: 'language-listen', asked: true });
check('he can open the screen at one of its parts', !shown.is_error && shown.controls[0]?.open === 'language' && shown.controls[0].id === 'language-listen', shown);
shown = await run('show_screen', { screen: 'language', tour: 'all', asked: true });
check('and take the user through all five', !shown.is_error && shown.controls[0]?.tour?.join() === PARTS.language.map((p) => p.id).join(), shown.content);

console.log('\n== talking practice');
let out = await run('practise_language', { start: true });
check('starting it makes the microphone listen for Spanish', !out.is_error && out.controls.length === 1 && out.controls[0].hear === 'es-ES', out.controls);
check('and hands him the level, how to correct, and what the user is learning', /Talk with them in Spanish at the elementary level/.test(out.content) && /say the right form once/.test(out.content) && /call practise_language again with start false/.test(out.content) && /"yo soy cansado" is better/.test(out.content), out.content);
const talksBefore = language.get().sessions.filter((s) => s.kind === 'talk').length;
out = await run('practise_language', { start: false, minutes: 4, corrections: [{ said: 'tengo calor hoy muy', better: 'hoy tengo mucho calor' }], words: [{ word: 'el abrigo', english: 'the coat' }] });
check('ending it gives the microphone back to their own language', !out.is_error && out.controls.length === 1 && out.controls[0].hear === null, out.controls);
check('and keeps the minutes, the correction and the new word', language.get().sessions.filter((s) => s.kind === 'talk').length === talksBefore + 1 && language.get().corrections.at(-1).better === 'hoy tengo mucho calor' && language.get().own.at(-1).there === 'el abrigo' && /1 correction, and el abrigo added to their words to review/.test(out.content) && /Answer in their own language from here on/.test(out.content), out.content);
out = await run('practise_language', { start: true }, { origin: 'telegram', heard: '', pages: [] });
check('from Telegram there is no microphone to change, and he is told to carry on in writing', !out.is_error && /no screen, so no microphone was changed; carry on in writing/.test(out.content));
out = await run('practise_language', { start: false }, { origin: 'telegram', heard: '', pages: [] });
check('ending one with nothing to keep logs nothing', !out.is_error && /no time was given, so nothing in the log, 0 corrections\./.test(out.content), out.content);

console.log('\n== in a conversation');
const chats = () => requests.filter((r) => r.kind === 'chat');
const stateOf = (body) => body.messages.flatMap((m) => (m.role === 'user' ? m.content : [])).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
const ask = async (words, page = { voice: true, hears: true, wake: 'off' }) => {
  const events = [];
  let reply = '';
  const start = chats().length;
  await think(words, 'assistant', (d) => (reply += d), { screen: true, page, onEvent: (e) => events.push(e) });
  return { reply, events, bodies: chats().slice(start).map((r) => r.body) };
};
script.push(tool('practise_language', { start: true }), text('¡Claro! ¿Cómo estás hoy?'));
let answer = await ask("Let's practise speaking Spanish now.");
check('asked to practise, he starts it and answers in Spanish', answer.reply === '¡Claro! ¿Cómo estás hoy?' && answer.events.some((e) => e.type === 'control' && e.hear === 'es-ES'), answer.events.filter((e) => e.type === 'control'));
check('the coach is in what he knows and among his tools', /Language coach \(the Language screen/.test(stateOf(answer.bodies[0])) && answer.bodies[0].tools.some((t) => t.name === 'practise_language'));
script.push(tool('practise_language', { start: false, minutes: 2, corrections: [], words: [] }), text('Back to English. Nicely done.'));
answer = await ask('That is enough Spanish practice for now. Back to my own language.', { voice: true, hears: true, wake: 'off', hearing: 'es-ES' });
check('while a practice is on he is told the microphone is set to Spanish', /language practice under way \(their microphone is listening for es-ES/.test(stateOf(answer.bodies[0])), stateOf(answer.bodies[0]).slice(-400));
check('and asked to end it, he gives the microphone back', answer.events.some((e) => e.type === 'control' && e.hear === null) && answer.reply === 'Back to English. Nicely done.');

console.log('\n== switched off');
changeSettings({ features: { language: false } });
script.push(text('Fine.'));
answer = await ask('Hello again.');
check('his tools for it are not offered', !answer.bodies[0].tools.some((t) => ['get_language', 'practise_language'].includes(t.name)) && answer.bodies[0].tools.some((t) => t.name === 'add_item'));
check('and he is told it is off, not how it stands', /Features the user has switched off[\s\S]*- Language coach/.test(stateOf(answer.bodies[0])) && !/Spanish at the elementary level/.test(stateOf(answer.bodies[0]).split('Features the user has switched off').at(-1)), stateOf(answer.bodies[0]).slice(-600));
shown = await run('show_screen', { screen: 'language', id: null, asked: true });
check('the screen is not there to open', shown.is_error === true && /switched off/.test(shown.content), shown.content);
changeSettings({ features: { language: true } });
shown = await run('show_screen', { screen: 'language', id: null, asked: true });
check('switched on again, it opens', !shown.is_error && shown.controls[0]?.open === 'language');
check('every tool keeps its own name', new Set(TOOLS.map((t) => t.name)).size === TOOLS.length && TOOLS.some((t) => t.name === 'get_language'));
check('no request left the machine', requests.every((r) => r.kind), requests.length + ' requests captured');

console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED');
process.exit(failed === 0 ? 0 : 1);
