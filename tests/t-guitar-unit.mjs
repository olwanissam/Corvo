/* The server's part of the guitar coach, with the pretend model: the practice log, the habit that counts it, and what the assistant is told. */
import { existsSync, readFileSync } from 'node:fs';
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;
const { think } = await import(APP + '/server/mind.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { habits } = await import(APP + '/server/habits.ts');
const { guitar, GuitarError } = await import(APP + '/server/guitar.ts');
const { activity } = await import(APP + '/server/activity.ts');
const { dayKey, SCREENS, TOURED } = await import(APP + '/src/core/items.ts');
const { PARTS } = await import(APP + '/src/core/sections.ts');
const { guitarNow, guitarWords, pairOf, leanOf, practiceDays, CHORDS, notesOf, chordOf } = await import(APP + '/src/core/guitar.ts');
await guitar.ready;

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
  return { ...out, control: controls[0] };
};
const refused = (raw) => {
  try {
    guitar.add(raw);
    return null;
  } catch (error) {
    return error instanceof GuitarError ? error.message : 'threw something else: ' + error;
  }
};

console.log('== the chords');
check('eight open chords, each with a fret and a finger for all six strings', CHORDS.length === 8 && CHORDS.every((c) => c.frets.length === 6 && c.fingers.length === 6 && c.frets.every((f, i) => (f > 0) === (c.fingers[i] > 0))));
const names = (id) => notesOf(chordOf(id)).map((n) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]).join(' ');
check('their shapes sound the right notes', names('Em') === 'E B E G B E' && names('C') === 'C E G C E' && names('G') === 'G B D G B G' && names('D') === 'D A D F#' && names('Am') === 'A E A C E' && names('A') === 'A E A C# E' && names('E') === 'E B E G# B E' && names('Dm') === 'D A D F', CHORDS.map((c) => c.id + ': ' + names(c.id)).join(' | '));
check('a pair of chords is one pair whichever is named first', pairOf(['G', 'C']) === pairOf(['C', 'G']) && pairOf(['G', 'C']) === 'C ↔ G');
check('rushing, dragging and steady', leanOf(-40) === 'rushing' && leanOf(40) === 'dragging' && leanOf(10) === 'steady' && leanOf(-24) === 'steady');

console.log('\n== the log');
check('it starts empty, aimed at fifteen minutes a day', guitar.get().sessions.length === 0 && guitar.get().aim === 15 && /nothing practised/.test(guitar.describe()));
/* The user has a habit that wears the guitar, as on the real board, and one that does not. */
const habit = habits.add({ name: 'Guitar', icon: 'guitar', target: 7 });
const other = habits.add({ name: 'Reading', icon: 'book', target: 3 });
const first = guitar.add({ kind: 'changes', seconds: 60, chords: ['G', 'C'], changes: 11, junk: 'ignored' });
check('a minute of changes is kept with its count and the day', first.kind === 'changes' && first.changes === 11 && first.day === today && first.seconds === 60 && first.id.length === 8 && !('junk' in first), first);
check('and is in the activity log, in words', /Guitar: One-minute changes, G and C: 11/.test(activity.list(undefined, 1)[0].text) && activity.list(undefined, 1)[0].area === 'guitar', activity.list(undefined, 1)[0].text);
check('one minute is not yet a day of practice, so the habit is not marked', !habits.now(habit.id).doneToday && practiceDays(guitar.get()).length === 0);
guitar.add({ kind: 'check', seconds: 40, chords: ['C'], strings: { ring: 4, of: 5 } });
guitar.add({ kind: 'play', seconds: 200, chords: ['Em', 'Am', 'C'], bpm: 60, bars: { clean: 11, of: 12 }, timing: { mean: 38.4, spread: 52, on: 30, of: 44, measured: true } });
check('five minutes in the day make it one', practiceDays(guitar.get()).join() === today && guitarNow(guitar.get()).today === 300);
check('and the habit that wears the guitar is marked, and from now on counts practice', habits.now(habit.id).doneToday && habits.get().habits.find((h) => h.id === habit.id).practice === 'guitar' && !habits.now(other.id).doneToday);
const tied = activity.list(undefined, 5).find((e) => e.area === 'habit');
check('which is said once in the activity log', /Guitar now counts practice on the Guitar screen/.test(tied?.text ?? '') && activity.list(undefined, 20).filter((e) => /now counts practice/.test(e.text)).length === 1, tied?.text);
await activity.undo([tied.id]);
check('and can be taken back from there', habits.get().habits.find((h) => h.id === habit.id).practice === undefined);
habits.change(habit.id, { practice: true });
guitar.add({ kind: 'freestyle', seconds: 95, chords: ['G', 'D'] });
guitar.add({ kind: 'changes', seconds: 60, chords: ['C', 'G'], changes: 14 });
guitar.add({ kind: 'changes', seconds: 60, chords: ['Em', 'Am'], changes: 20 });
const now = guitarNow(guitar.get());
check('progress: minutes today, the best and latest of each pair, the last time with the click', now.today === 515 && now.week === 1 && now.pairs.length === 2 && JSON.stringify(now.pairs[0]) === '{"pair":"C ↔ G","best":14,"latest":14,"first":11,"tries":2}' && now.played.bpm === 60 && now.checks[0].ring === 4, now);
check('in a line', guitarWords(now) === '8 of 15 minutes today; 1 of the last 7 days practised; best chord changes Em ↔ Am: 20 a minute; last time with the click (60 bpm): 30 of 44 strums on the beat, dragging by 38 ms on average', guitarWords(now));

console.log('\n== what is refused');
check('an unknown kind', /kind must be one of/.test(refused({ kind: 'solo', seconds: 60, chords: [] }) ?? ''));
check('a chord it does not know', /known chords/.test(refused({ kind: 'changes', seconds: 60, chords: ['G', 'F#m'], changes: 3 }) ?? ''));
check('changes between one chord and itself', /about 2 of the known chords/.test(refused({ kind: 'changes', seconds: 60, chords: ['G', 'G'], changes: 3 }) ?? ''));
check('a count that is not a number, or absurd', /changes must be a number/.test(refused({ kind: 'changes', seconds: 60, chords: ['G', 'C'], changes: 'lots' }) ?? '') && /changes must be/.test(refused({ kind: 'changes', seconds: 60, chords: ['G', 'C'], changes: 5000 }) ?? ''));
check('more strings ringing than were played', /No more strings can ring/.test(refused({ kind: 'check', seconds: 30, chords: ['D'], strings: { ring: 5, of: 4 } }) ?? ''));
check('more chords right than were called', /No more chords can be right/.test(refused({ kind: 'play', seconds: 30, chords: ['D', 'A'], bpm: 60, bars: { clean: 5, of: 4 } }) ?? ''));
check('a session of no length, or of hours', /seconds must be/.test(refused({ kind: 'freestyle', seconds: 0, chords: [] }) ?? '') && /seconds must be/.test(refused({ kind: 'freestyle', seconds: 99999, chords: [] }) ?? ''));
check('and none of them was kept', guitar.get().sessions.length === 6);

console.log('\n== taking back, and the aim');
const last = guitar.get().sessions.at(-1);
check('a session can be removed', guitar.remove(last.id) && guitar.get().sessions.length === 5 && !guitar.remove('nope'));
await activity.undo([activity.list(undefined, 1)[0].id]);
check('and the removal undone, back in its place', guitar.get().sessions.length === 6 && guitar.get().sessions.at(-1).id === last.id);
const added = guitar.add({ kind: 'freestyle', seconds: 31, chords: [] });
await activity.undo([activity.list(undefined, 1)[0].id]);
check('adding one can be undone from the activity log', !guitar.get().sessions.some((s) => s.id === added.id));
guitar.setAim(20);
check('the aim can be changed, within reason', guitar.get().aim === 20 && /20 minutes a day/.test(activity.list(undefined, 1)[0].text) && (() => { try { guitar.setAim(2); return false; } catch (e) { return e instanceof GuitarError; } })());
await activity.undo([activity.list(undefined, 1)[0].id]);
check('and put back', guitar.get().aim === 15);
const file = JSON.parse(readFileSync(APP + '/data/guitar.json', 'utf8'));
check('it is all in one file in data/, and holds numbers only', existsSync(APP + '/data/guitar.json') && file.sessions.length === 6 && file.aim === 15 && JSON.stringify(file).length < 2500);

console.log('\n== the habit that counts it');
habits.change(habit.id, { practice: false });
check('a habit can be told to stop counting practice', habits.get().habits.find((h) => h.id === habit.id).practice === undefined && /no longer counts practice on the Guitar screen/.test(activity.list(undefined, 1)[0].text));
let out = await run('set_habit', { id: other.id, guitar_practice: true });
check('and the assistant can tell another to count it', !out.is_error && habits.get().habits.find((h) => h.id === other.id).practice === 'guitar', out.content);
out = await run('set_habit', { id: 'gym', guitar_practice: true });
check('but not one that is read from the health log', out.is_error && /Only a habit with days of its own/.test(out.content), out.content);
check('the Habits screen says so of that habit', habits.rows().find((r) => r.id === 'habit-' + other.id).about.includes('practice on the Guitar screen counts'));
habits.practised('2020-01-01', false);
check('a later day of practice marks only the habits that count it', habits.get().done[other.id]?.includes('2020-01-01') && !(habits.get().done[habit.id] ?? []).includes('2020-01-01'));
habits.change(other.id, { practice: false });
habits.practised('2020-01-02', false);
check('and when none does, nothing is marked and none is picked again', !habits.get().habits.some((h) => h.practice) && !(habits.get().done[habit.id] ?? []).includes('2020-01-02'));

console.log('\n== what the assistant can do with it');
check('there is a Guitar screen, and it can be toured', SCREENS.includes('guitar') && TOURED.includes('guitar') && PARTS.guitar.length === 7);
out = await run('get_guitar', {});
check('get_guitar tells the whole log', !out.is_error && /C ↔ G: first 11, best 14, latest 14, over 2 tries/.test(out.content) && /at 60 bpm, E minor, A minor, C: 11 of 12 chords right; 30 of 44 strums on the beat, dragging by 38 ms on average, 52 ms from the click on average/.test(out.content) && /C 4 of 5 ringing/.test(out.content), out.content);
out = await run('show_screen', { screen: 'guitar', asked: true });
check('show_screen opens the Guitar screen', !out.is_error && out.control?.open === 'guitar' && /The Guitar screen is open/.test(out.content), out.content);
out = await run('show_screen', { screen: 'guitar', id: 'guitar-tuner', asked: true });
check('and can point at the tuner', !out.is_error && out.control?.id === 'guitar-tuner' && /the part called Tuner highlighted/.test(out.content), out.content);
out = await run('show_screen', { screen: 'guitar', id: 'guitar-solo', asked: true });
check('a part that is not there is refused with the parts that are', out.is_error && PARTS.guitar.every((p) => out.content.includes(p.id)), out.content);
out = await run('show_screen', { screen: 'guitar', tour: 'all', asked: true });
check('a tour takes in all seven parts, each with what it shows', !out.is_error && out.control?.tour?.length === 7 && /Best|best 14/.test(out.content) && /5 of the 15 minutes|8 of the 15 minutes/.test(out.content), out.content.slice(0, 700));
const phone = { origin: 'telegram', heard: '', pages: [] };
check('on Telegram the log can be read, though there is no screen to open', !(await run('get_guitar', {}, phone)).is_error && (await run('show_screen', { screen: 'guitar', asked: true }, phone)).is_error);
const sent = TOOLS.find((t) => t.name === 'show_screen');
check('the model is told of the screen and its parts in the tool itself', sent.input_schema.properties.screen.enum.includes('guitar') && PARTS.guitar.every((p) => sent.input_schema.properties.id.description.includes(p.id)) && TOOLS.some((t) => t.name === 'get_guitar') && 'guitar_practice' in TOOLS.find((t) => t.name === 'set_habit').input_schema.properties);

console.log('\n== in a conversation');
const chats = () => requests.filter((r) => r.kind === 'chat');
const stateOf = (body) => body.messages.flatMap((m) => (m.role === 'user' ? m.content : [])).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
const ask = async (words) => {
  const events = [];
  let reply = '';
  const start = chats().length;
  await think(words, 'assistant', (d) => (reply += d), { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => events.push(e) });
  return { reply, events, requests: chats().length - start };
};
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const both = (words, ...calls) => (body) => sse([
  { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
  ...(words ? [{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } }, { type: 'content_block_stop', index: 0 }] : []),
  ...calls.flatMap(([name, input], i) => [
    { type: 'content_block_start', index: i + 1, content_block: { type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name, input: {} } },
    { type: 'content_block_delta', index: i + 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: i + 1 },
  ]),
  { type: 'message_delta', delta: { stop_reason: calls.length ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } },
  { type: 'message_stop' },
]);
script.length = 0;
script.push(text('Your changes are coming along.'));
let answer = await ask('how is my guitar going');
const shown = stateOf(chats().at(-1).body);
check('he is told how the practice stands with the rest of the day', /Guitar practice \(measured on the Guitar screen[\s\S]*best chord changes Em ↔ Am: 20 a minute/.test(shown), shown.slice(shown.indexOf('Guitar practice'), shown.indexOf('Guitar practice') + 300));
script.push(text('Sure.'));
answer = await ask('ok');
const again = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
check('and not again while nothing has changed', !/Guitar practice \(measured/.test(again), again.slice(0, 200));
guitar.add({ kind: 'changes', seconds: 60, chords: ['Em', 'Am'], changes: 23 });
script.push(text('Twenty-three, a new best.'));
answer = await ask('and now?');
const after = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
check('after a drill he is told the new figures, and only what changed', /Only the parts that have changed/.test(after) && /Em ↔ Am: 23 a minute/.test(after) && !/Daily medications/.test(after), after.slice(0, 400));
script.push(both('Here is the tuner.', ['show_screen', { screen: 'guitar', id: 'guitar-tuner', asked: true }]));
answer = await ask('open the tuner');
const opened = answer.events.find((e) => e.type === 'control');
check('"open the tuner" is one request and opens the screen there', answer.requests === 1 && opened?.open === 'guitar' && opened.id === 'guitar-tuner', JSON.stringify({ requests: answer.requests, opened }));
const noted = guitar.add({ kind: 'check', seconds: 20, chords: ['C'], strings: { ring: 4, of: 5 }, notes: ['4 of 5 ring. The B string is muffled, 3 times running.', '', 7, '  That is your 15 minutes for today. ', 'x'.repeat(400), 'a', 'b', 'c', 'd'] });
check('what the coach said is kept with the session: words only, trimmed, the last six, none longer than a remark', noted.notes.length === 6 && noted.notes[0] === 'That is your 15 minutes for today.' && noted.notes[1].length === 200 && noted.notes.at(-1) === 'd', noted.notes.map((n) => n.slice(0, 40)));
check('a session with nothing said has no notes', guitar.add({ kind: 'freestyle', seconds: 40, chords: [], notes: [] }).notes === undefined && guitar.add({ kind: 'freestyle', seconds: 40, chords: [], notes: 'loud' }).notes === undefined);
guitar.add({ kind: 'play', seconds: 96, chords: ['Em', 'G'], bpm: 60, bars: { clean: 5, of: 6 }, timing: { mean: -62, spread: 64, on: 9, of: 24, measured: true }, notes: ['You are rushing: about 60 milliseconds ahead of the click.', '5 of 6 chords right, rushing by about 60 milliseconds.'] });
const detail = (await runTool('get_guitar', {}, { origin: 'assistant', heard: '', pages: [] })).content;
check('get_guitar hands the remarks over for the summing up', /What the coach said aloud during the latest drills/.test(detail) && /Played along at 60 bpm[^\n]*: You are rushing: about 60 milliseconds ahead of the click\. 5 of 6 chords right/.test(detail) && /String check of C: 4 of 5 strings ring: That is your 15 minutes/.test(detail), detail.split('\n').filter((l) => /coach|rushing|15 minutes/.test(l)).join(' / ').slice(0, 420));
check('no request left the machine', requests.every((r) => r.kind), requests.length + ' requests captured');

console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED');
process.exit(failed === 0 ? 0 : 1);
