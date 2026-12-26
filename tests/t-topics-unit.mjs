/* Saved topics that were read clear themselves after a week, into the recycle bin. No model and nothing outside the machine. APP names the copy of the app. */
import { mkdirSync, writeFileSync } from 'node:fs';
const APP = process.env.APP;

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 600)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const DAY = 86_400_000;
const { READ_TOPIC_DAYS, dayKey } = await import(`${APP}/src/core/items.ts`);
const day = (ago) => dayKey(new Date(Date.now() - ago * DAY));
const topic = (id, title, savedAgo, readAgo) => ({ id, title, note: 'A note on ' + title + '.', results: [{ title: 'A page', url: 'https://example.org/' + id }], savedAt: new Date(Date.now() - savedAgo * DAY).toISOString(), ...(readAgo !== undefined && { doneOn: day(readAgo) }) });

/* What is on file when the app starts. */
mkdirSync(`${APP}/data`, { recursive: true });
writeFileSync(`${APP}/data/topics.json`, JSON.stringify([
  topic('wait0001', 'Waiting a month', 30),
  topic('read0000', 'Read today', 10, 0),
  topic('read0006', 'Read six days ago', 10, 6),
  topic('read0007', 'Read a week ago', 10, 7),
  topic('read0030', 'Read a month ago', 40, 30),
]));

const { topics } = await import(`${APP}/server/topics.ts`);
const { activity } = await import(`${APP}/server/activity.ts`);
await topics.ready;
await new Promise((resolve) => setTimeout(resolve, 50));
const ids = () => topics.list().map((entry) => entry.id).sort().join();
const inBin = (text) => activity.bin().find((entry) => entry.text === text);

section('when the app starts');
check('the rule is a week', READ_TOPIC_DAYS === 7);
check('topics read a week ago or more are off the list', ids() === 'read0000,read0006,wait0001', ids());
check('one still waiting stays however old it is', topics.list().some((entry) => entry.id === 'wait0001'));
check('each cleared one is in the recycle bin, as a saved topic', inBin('Read a week ago')?.kind === 'saved topic' && inBin('Read a month ago')?.kind === 'saved topic', activity.bin());
const notes = activity.list().filter((entry) => /^Cleared the saved topic/.test(entry.text));
check('and in the Activity, as done in the background, not by the user', notes.length === 2 && notes.every((entry) => entry.by === 'review' && entry.area === 'topic' && entry.undoable), notes);
check('the note says why', notes.some((entry) => entry.text === 'Cleared the saved topic "Read a week ago", read 7 days ago or more'), notes.map((entry) => entry.text));

section('later');
check('with nothing old enough, nothing is cleared and nothing noted', topics.clearRead() === 0 && activity.list().filter((entry) => /^Cleared/.test(entry.text)).length === 2);
check('a day on, the one read six days ago goes', topics.clearRead(new Date(Date.now() + DAY)) === 1 && ids() === 'read0000,wait0001', ids());
topics.setDone('wait0001', true);
check('one marked as read now stays', topics.clearRead() === 0 && ids() === 'read0000,wait0001', ids());
check('until a week has gone by', topics.clearRead(new Date(Date.now() + 6 * DAY)) === 0 && topics.clearRead(new Date(Date.now() + 7 * DAY)) === 2 && ids() === '', ids());

section('putting one back');
const cleared = activity.list().find((entry) => entry.text.startsWith('Cleared the saved topic "Read a month ago"'));
const back = await activity.undo([cleared.id]);
const again = topics.list().find((entry) => entry.id === 'read0030');
check('a cleared topic is put back from the bin with its note and its pages', back.undone.length === 1 && again?.note === 'A note on Read a month ago.' && again.results.length === 1, back);
check('counted as read today, so that it is not cleared again at once', again?.doneOn === day(0) && topics.clearRead() === 0 && ids() === 'read0030', again?.doneOn);
check('and it is out of the bin', !inBin('Read a month ago'));
const kept = topics.add({ title: 'Removed by hand', note: 'n', results: [] });
topics.setDone(kept.id, true);
topics.remove(kept.id);
const removal = activity.list().find((entry) => entry.text === 'Removed the saved topic "Removed by hand"');
await activity.undo([removal.id]);
check('one removed by hand and put back keeps the day it was read', topics.list().find((entry) => entry.id === kept.id)?.doneOn === day(0));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
