/* The recycle bin: whatever is removed lies there for 7 days and can be put back, then is cleared for good. No model and nothing outside the machine. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Readable } from 'node:stream';
const APP = process.env.APP;

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 700)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const FILE = `${APP}/data/activity.jsonl`;
const onFile = () => readFileSync(FILE, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

/* What was already in the log when the app starts: removals from before, of different ages, among a great many other entries. */
const item = (id, text, kind = 'task') => ({ id, kind, text, createdAt: ago(20) });
const before = [
  { id: 'old0000003', at: ago(6.9), by: 'telegram', area: 'item', text: 'Removed the reminder "Nearly a week gone"', undo: { how: 'item-removed', item: item('near0001', 'Nearly a week gone', 'reminder') } },
  ...Array.from({ length: 3600 }, (_, i) => ({ id: `fill${String(i).padStart(6, '0')}`, at: ago(6.8 - i / 4000), by: 'screen', area: 'setting', text: `Filler ${i}` })),
  { id: 'old0000001', at: ago(8), by: 'screen', area: 'item', text: 'Removed the task "Eight days gone"', undo: { how: 'item-removed', item: item('gone0001', 'Eight days gone') } },
  { id: 'old0000002', at: ago(8), by: 'screen', area: 'item', text: 'Added the task "Added long ago"', undo: { how: 'item-added', id: 'never001' } },
  { id: 'old0000004', at: ago(3), by: 'assistant', area: 'item', text: 'Removed the task "Put back already"', undo: { how: 'item-removed', item: item('back0001', 'Put back already') }, undoneAt: ago(2.9) },
  { id: 'old0000005', at: ago(0.5), by: 'screen', area: 'item', text: 'Removed the medication "Half a day gone"', undo: { how: 'item-removed', item: item('half0001', 'Half a day gone', 'medication') } },
];
mkdirSync(`${APP}/data`, { recursive: true });
writeFileSync(FILE, before.map((entry) => `${JSON.stringify(entry)}\n`).join(''));

const { store } = await import(`${APP}/server/store.ts`);
const { thoughts } = await import(`${APP}/server/thoughts.ts`);
const { memory } = await import(`${APP}/server/memory.ts`);
const { topics } = await import(`${APP}/server/topics.ts`);
const { documents } = await import(`${APP}/server/documents.ts`);
const { habits } = await import(`${APP}/server/habits.ts`);
const { health } = await import(`${APP}/server/health.ts`);
const { guitar } = await import(`${APP}/server/guitar.ts`);
const { activity } = await import(`${APP}/server/activity.ts`);
const { runTool, TOOLS } = await import(`${APP}/server/tools.ts`);
const { handleApi } = await import(`${APP}/server/api.ts`);
const { BIN_DAYS, SCREENS, dayKey } = await import(`${APP}/src/core/items.ts`);
const SYSTEM_PROMPT = (await import(`${APP}/server/persona.ts`)).instructions();
await Promise.all([store.ready, thoughts.ready, memory.ready, topics.ready, documents.ready, habits.ready, health.ready]);
/* As in a reply: what a tool changes is the assistant's doing. */
const run = (name, input) => activity.during('assistant', () => runTool(name, input, { origin: 'assistant', heard: '', pages: [] }));
const ask = async (method, path, body) => {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: path, headers: { 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' } });
  const res = { status: 0, chunks: [] };
  const finished = new Promise((resolve) => (res.done = resolve));
  res.writeHead = (status) => { res.status = status; return res; };
  res.setHeader = () => {};
  res.write = (chunk) => { res.chunks.push(Buffer.from(chunk)); return true; };
  res.end = (chunk) => { if (chunk !== undefined) res.chunks.push(Buffer.from(chunk)); res.done(); return res; };
  handleApi(req, res);
  await finished;
  return { status: res.status, json: (() => { try { return JSON.parse(Buffer.concat(res.chunks).toString('utf8')); } catch { return null; } })() };
};
const inBin = (text) => activity.bin().find((entry) => entry.text === text);
const onBoard = (id) => store.list().find((entry) => entry.id === id);

section('what the log held when the app started');
check('seven days is how long the bin keeps a thing', BIN_DAYS === 7);
check('a long log is cut down to its newest entries, and the removal the bin still holds, older than those, is kept', onFile().length === 3001 && onFile()[0].id === 'old0000003' && !onFile().some((entry) => entry.id === 'fill000000') && onFile().some((entry) => entry.id === 'old0000001'), [onFile().length, onFile()[0].id]);

section('a week and no longer');
const listed = activity.bin();
check('the bin lists what was removed inside the week, newest first', listed.map((entry) => entry.id).join() === 'old0000005,old0000003', listed.map((entry) => entry.id).join());
check('each says what it is, who removed it, when, and when it is cleared', listed[0].kind === 'medication' && listed[0].text === 'Half a day gone' && listed[0].by === 'screen' && listed[1].kind === 'reminder' && listed[1].by === 'telegram' && Date.parse(listed[1].until) - Date.parse(listed[1].at) === 7 * DAY, listed[1]);
check('one already put back is not in it', !listed.some((entry) => entry.id === 'old0000004'));

section('removing puts a thing in the bin, whatever it is');
const task = store.add({ kind: 'task', text: 'Call the bank' }, 'screen');
const reminder = store.add({ kind: 'reminder', text: 'Dentist', date: '2031-05-06', time: '09:30' }, 'assistant');
const medication = store.add({ kind: 'medication', text: 'Iron', time: '08:00' }, 'screen');
store.remove(task.id, 'screen');
store.remove(reminder.id, 'assistant');
store.remove(medication.id, 'telegram');
check('a task removed on the screen', inBin('Call the bank')?.kind === 'task' && inBin('Call the bank').by === 'screen' && !onBoard(task.id), inBin('Call the bank'));
check('a reminder removed by the assistant', inBin('Dentist')?.kind === 'reminder' && inBin('Dentist').by === 'assistant');
check('a medication removed from Telegram', inBin('Iron')?.kind === 'medication' && inBin('Iron').by === 'telegram');
const fact = memory.add('about', 'Has a cat called Biscuit.');
const own = memory.add('feature', 'A sleep tracker');
memory.remove(fact.id);
memory.remove(own.id);
check('a memory, and an idea for an ability', inBin('Has a cat called Biscuit.')?.kind === 'memory' && inBin('A sleep tracker')?.kind === 'idea for an ability', [inBin('Has a cat called Biscuit.'), inBin('A sleep tracker')]);
const topic = topics.add({ title: 'Heat pumps', note: 'For the flat', results: [{ title: 'A page', url: 'https://example.com/a', snippet: 'About heat pumps.' }] });
topics.remove(topic.id);
check('a saved topic, which could not be brought back before', inBin('Heat pumps')?.kind === 'saved topic' && !topics.list().some((entry) => entry.id === topic.id), inBin('Heat pumps'));
const paper = documents.write('A plan for the week', 'Monday: rest.');
documents.remove(paper.id);
check('a document', inBin('A plan for the week')?.kind === 'document');
const habit = habits.add({ name: 'Read', icon: 'book', target: 5 });
habits.mark(habit.id, { done: true }, 'screen');
habits.remove(habit.id);
check('a habit', inBin('Read')?.kind === 'habit', activity.bin().slice(0, 2));
const weighed = health.log({ kind: 'weight', kg: 70 });
health.remove(weighed.id);
check('a health entry', activity.bin()[0].kind === 'health entry' && /70/.test(activity.bin()[0].text), activity.bin()[0]);
const played = guitar.add({ kind: 'changes', seconds: 60, chords: ['C', 'G'], changes: 14 });
guitar.remove(played.id);
check('a guitar session', activity.bin()[0].kind === 'guitar session', activity.bin()[0]);
const idea = thoughts.add({ title: 'A balcony garden' });
thoughts.remove(idea.id);
check('an idea of theirs', inBin('A balcony garden')?.kind === 'idea');
check('the newest removal is first', activity.bin()[0].text === 'A balcony garden' && activity.bin().length === 13, activity.bin().length);

section('putting back');
const put = async (text) => activity.undo([inBin(text).id]);
check('the task goes back as it was', (await put('Call the bank')).undone.length === 1 && onBoard(task.id)?.text === 'Call the bank' && !inBin('Call the bank'));
check('the reminder keeps its day and time', (await put('Dentist')).undone.length === 1 && onBoard(reminder.id)?.date === '2031-05-06' && onBoard(reminder.id)?.time === '09:30', onBoard(reminder.id));
check('the medication', (await put('Iron')).undone.length === 1 && onBoard(medication.id)?.time === '08:00');
check('the memory', (await put('Has a cat called Biscuit.')).undone.length === 1 && memory.list().some((entry) => entry.id === fact.id));
check('the saved topic, with what was found for it', (await put('Heat pumps')).undone.length === 1 && topics.list().find((entry) => entry.id === topic.id)?.results.length === 1 && topics.list().find((entry) => entry.id === topic.id).note === 'For the flat');
check('the document, with its text', (await put('A plan for the week')).undone.length === 1 && documents.get(paper.id)?.text === 'Monday: rest.');
check('the habit, with the days it was done', (await put('Read')).undone.length === 1 && habits.get().habits.some((entry) => entry.id === habit.id) && (habits.get().done[habit.id] ?? []).includes(dayKey()), habits.get().done);
check('the idea', (await put('A balcony garden')).undone.length === 1 && thoughts.get(idea.id)?.title === 'A balcony garden');
check('what was put back has left the bin, and the rest is still there', activity.bin().length === 5 && Boolean(inBin('A sleep tracker')), activity.bin().map((entry) => entry.text));
check('the log says each was undone', onFile().filter((entry) => /^Undid: /.test(entry.text)).length === 8, onFile().filter((entry) => /^Undid/.test(entry.text)).length);
check('one from before the app started goes back too', (await activity.undo(['old0000003'])).undone.length === 1 && onBoard('near0001')?.kind === 'reminder');
const twice = await activity.undo(['old0000003']);
check('nothing is put back twice', twice.undone.length === 0 && /already undone/.test(twice.failed[0].why), twice);

section('after seven days it is gone for good');
const late = await activity.undo(['old0000001']);
check('a removal older than a week is refused, with why', late.undone.length === 0 && /removed more than 7 days ago and is gone for good/.test(late.failed[0]?.why ?? '') && !onBoard('gone0001'), late);
check('it is not in the bin', !activity.bin().some((entry) => entry.id === 'old0000001'));
check('the Activity screen no longer offers to undo it', activity.list(undefined, 5000).find((entry) => entry.id === 'old0000001')?.undoable !== true && activity.list(undefined, 5000).find((entry) => entry.id === 'old0000005')?.undoable === true);
const cleared = onFile().find((entry) => entry.id === 'old0000001');
check('the copy kept for putting it back is cleared from the file, and the line saying it was removed stays', cleared && cleared.undo === undefined && cleared.cleared === true && /Eight days gone/.test(cleared.text) && !/gone0001/.test(JSON.stringify(cleared)), cleared);
check('asked for again once cleared, the answer is the same', /gone for good/.test((await activity.undo(['old0000001'])).failed[0]?.why ?? '') && activity.list(undefined, 5000).find((entry) => entry.id === 'old0000001').cleared === undefined);
check('an old change that is not a removal can still be undone as before', onFile().find((entry) => entry.id === 'old0000002')?.undo?.how === 'item-added' && activity.list(undefined, 5000).find((entry) => entry.id === 'old0000002')?.undoable === true);
check('and one inside the week keeps its copy', onFile().find((entry) => entry.id === 'old0000005')?.undo?.item?.text === 'Half a day gone');

section('a step of a plan goes back into the plan');
const project = thoughts.add({ title: 'A short video account' });
const made = thoughts.plan(project.id, [{ text: 'Pick a name', phase: 'Setup' }, { text: 'Film the first three', phase: 'Setup' }, { text: 'Post daily for a week', phase: 'Launch' }], 'screen');
const [name, film, post] = made.added;
const steps = () => thoughts.get(project.id).tasks.map((step) => `${step.text}${step.phase ? ` (${step.phase})` : ''}`).join(', ');
store.remove(film.id, 'screen');
check('removed on the Tasks card, it leaves the plan', steps() === 'Pick a name (Setup), Post daily for a week (Launch)' && inBin('Film the first three')?.kind === 'task', steps());
await put('Film the first three');
check('put back, it is on the board and in the plan where it stood, in its phase', onBoard(film.id)?.text === 'Film the first three' && steps() === 'Pick a name (Setup), Film the first three (Setup), Post daily for a week (Launch)', steps());
thoughts.unplan(project.id, name.id, 'assistant');
check('taken out of the plan on the board of ideas, it is in the bin', steps() === 'Film the first three (Setup), Post daily for a week (Launch)' && !onBoard(name.id) && inBin('Pick a name')?.by === 'assistant', steps());
await put('Pick a name');
check('and goes back first in the plan', steps() === 'Pick a name (Setup), Film the first three (Setup), Post daily for a week (Launch)' && Boolean(onBoard(name.id)), steps());
store.remove(post.id, 'screen');
thoughts.pause(project.id, 'Exams first', 'screen');
await put('Post daily for a week');
check('put back while the idea is paused, it is kept with the idea, off the board like its other tasks', steps().endsWith('Post daily for a week (Launch)') && !onBoard(post.id) && thoughts.get(project.id).paused.held.some((entry) => entry.id === post.id), [steps(), thoughts.get(project.id).paused]);
thoughts.resume(project.id, 'screen');
check('and comes to the board when the idea is picked up again', Boolean(onBoard(post.id)) && Boolean(onBoard(name.id)) && Boolean(onBoard(film.id)));
store.remove(film.id, 'screen');
const quick = await ask('POST', '/api/items/restore', onFile().at(-1).undo.item);
check('the Undo a card offers just after a removal puts a step back in its plan as well', quick.status === 200 && Boolean(onBoard(film.id)) && steps() === 'Pick a name (Setup), Film the first three (Setup), Post daily for a week (Launch)', [quick.status, steps()]);
check('and what came back that way is out of the bin, its removal marked as undone', !inBin('Film the first three') && Boolean(onFile().findLast((entry) => /^Removed the task "Film the first three"/.test(entry.text)).undoneAt), activity.bin().map((entry) => entry.text));
const loose = store.add({ kind: 'task', text: 'Not part of any plan' }, 'screen');
store.remove(loose.id, 'screen');
check('a task of no plan carries nothing extra', onFile().at(-1).undo.kept === undefined && onFile().at(-1).undo.item.id === loose.id);
store.remove(film.id, 'screen');
thoughts.remove(project.id);
await put('Film the first three');
check('a step whose idea has gone since still goes back as a plain task', Boolean(onBoard(film.id)) && thoughts.get(project.id) === null);

section('the assistant');
const names = TOOLS.map((tool) => tool.name);
check('it has a tool to look in the bin and one to put things back', names.includes('get_bin') && names.includes('restore_removed'));
check('it is told that nothing removed is gone at once', /lies in the recycle bin for 7 days/.test(SYSTEM_PROMPT) && /get_bin lists it and restore_removed puts things back/.test(SYSTEM_PROMPT));
check('the bin is a screen it can open', SCREENS.includes('bin') && /bin \(the recycle bin/.test(JSON.stringify(TOOLS.find((tool) => tool.name === 'show_screen'))));
const seen = await run('get_bin', {});
check('it reads the bin as lines with ids, what each is, who removed it and when it is cleared', !seen.is_error && /In the recycle bin, newest first:/.test(seen.content) && new RegExp(`- ${inBin('Not part of any plan').id}: task "Not part of any plan", removed \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC by the user on the screen, cleared for good \\d{4}`).test(seen.content) && /idea for an ability "A sleep tracker"/.test(seen.content) && /by the user from Telegram|by you|by the user on the screen/.test(seen.content), seen.content);
const removed = await run('remove_item', { id: task.id });
check('removing tells it where the thing went', /Removed "Call the bank"\. It is in the recycle bin for 7 days/.test(removed.content), removed.content);
const backAgain = await run('restore_removed', { ids: [inBin('Call the bank').id, inBin('Not part of any plan').id] });
check('it puts several back at once', !backAgain.is_error && /Put back the task "Call the bank", the task "Not part of any plan"\.|Put back the task "Not part of any plan", the task "Call the bank"\./.test(backAgain.content) && Boolean(onBoard(task.id)) && Boolean(onBoard(loose.id)), backAgain.content);
check('the putting back is logged as its own doing', onFile().at(-1).by === 'assistant' && /^Undid 2 changes/.test(onFile().at(-1).text), onFile().at(-1));
const wrong = await run('restore_removed', { ids: ['nope'] });
check('a wrong id changes nothing and shows it what is there', wrong.is_error && /Nothing in the recycle bin has the id "nope"\. Nothing was put back\. In the recycle bin, newest first:/.test(wrong.content), wrong.content);
const mixed = await run('restore_removed', { ids: ['nope', inBin('A sleep tracker').id] });
check('a right one among wrong ones is put back, and the wrong ones are named', !mixed.is_error && /Put back the idea for an ability "A sleep tracker"\. Nothing in the recycle bin has the id "nope"\./.test(mixed.content) && memory.list().some((entry) => entry.id === own.id), mixed.content);
const gone = await run('restore_removed', { ids: ['old0000001'] });
check('what is older than a week is not there to put back', gone.is_error && /Nothing in the recycle bin has the id "old0000001"/.test(gone.content), gone.content);
for (const entry of activity.bin()) await activity.undo([entry.id]);
const empty = await run('get_bin', {});
check('an empty bin is said to be empty', /The recycle bin is empty/.test(empty.content) && activity.bin().length === 0, empty.content);

section('the page');
store.remove(loose.id, 'screen');
const fetched = await ask('GET', '/api/bin');
check('it asks the server for the bin', fetched.status === 200 && fetched.json.length === 1 && fetched.json[0].text === 'Not part of any plan' && fetched.json[0].kind === 'task' && typeof fetched.json[0].until === 'string' && fetched.json[0].item === undefined && fetched.json[0].undo === undefined, fetched.json);
const restored = await ask('POST', '/api/activity/undo', { ids: [fetched.json[0].id] });
check('and puts a thing back by the id it was given', restored.status === 200 && restored.json.undone.length === 1 && Boolean(onBoard(loose.id)) && (await ask('GET', '/api/bin')).json.length === 0, restored.json);

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
