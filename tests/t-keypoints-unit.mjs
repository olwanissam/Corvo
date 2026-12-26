/* The key points of finished conversations, with the pretend model: which conversations are read, what is kept of the answer, and what it costs to leave them be. */
import { requests, state } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
const NOW = Date.now();
const at = (minutesAgo) => new Date(NOW - minutesAgo * 60_000).toISOString();
const said = (minutesAgo, heard, answer, channel = 'chat') => ({ at: at(minutesAgo), channel, heard, said: answer, did: [] });
const LONG = ' It went on for a while about the details, the forms that are needed, who to write to and what to bring along on the day itself, and then once more through the order in which to do it all.';
/* Six conversations, oldest first in the file: four finished and worth reading, one of small talk, one still going. */
const TALKS = {
  f: [said(540, 'what do I need for the residence card', 'A passport copy and two photos.' + LONG)],
  e: [said(420, 'find me the admissions contact', 'It is the admissions office, admissions@example.edu.' + LONG)],
  d: [said(300, 'when does the course start', 'On 14 February 2027.' + LONG), said(298, 'and the fee', 'It is 300 euros, due on arrival.' + LONG)],
  b: [said(180, 'hi', 'Hello.')],
  a: [said(125, 'when is the scholarship deadline', 'It closes on 30 September 2027.' + LONG), said(123, 'who do I send it to', 'To Dana Example at the office.' + LONG), said(120, 'ok I will apply this week', 'Good. I have noted it.' + LONG)],
  c: [said(6, 'tell me about tomorrow', 'You have two things on.' + LONG), said(4, 'and the day after', 'Nothing yet.' + LONG)],
};
writeFileSync(APP + '/data/transcript.jsonl', Object.values(TALKS).flat().map((e) => JSON.stringify(e)).join('\n') + '\n');

const { pickKeyPoints, keyPoints, keyPointsOf, pointsFrom, shownTalk, unread, keyPointsOn } = await import(APP + '/server/keypoints.ts');
const { intoTalks } = await import(APP + '/src/core/sections.ts');
const { POINT_KINDS, POINT_LABELS } = await import(APP + '/src/core/keypoints.ts');
const { history } = await import(APP + '/server/transcript.ts');
const { usageSummary } = await import(APP + '/server/usage.ts');
const { runTool } = await import(APP + '/server/tools.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const asked = () => requests.filter((r) => r.kind === 'points');
const shownTo = (r) => r.body.messages[0].content;

console.log('== what the model is shown, and what is kept of its answer');
const talkA = intoTalks(await history()).find((t) => t.exchanges[0].heard.startsWith('when is the scholarship'));
const shown = shownTalk(talkA);
check('the exchanges are numbered, oldest first, each with both sides', /^Exchange 1 \[/.test(shown) && shown.includes('Exchange 3 [') && !shown.includes('Exchange 4') && shown.indexOf('User: when is the scholarship deadline') < shown.indexOf('Assistant: It closes on 30 September 2027') && shown.indexOf('Exchange 2') < shown.indexOf('who do I send it to'), shown.slice(0, 120));
check('each carries its day and time, so that "this week" can be worked out', /Exchange 1 \[\w+day,? \d{1,2} \w+ \d{4},? (at )?\d\d:\d\d\]/.test(shown), shown.slice(0, 60));
const kept = pointsFrom(JSON.stringify({ points: [
  { kind: 'deadline', text: '  Scholarship closes   30 September 2027 ', exchange: 1 },
  { kind: 'contact', text: 'Dana Example, at the office', exchange: 2 },
  { kind: 'rumour', text: 'Not a kind there is', exchange: 1 },
  { kind: 'finding', text: 'From an exchange that is not there', exchange: 9 },
  { kind: 'finding', text: '', exchange: 1 },
  { kind: 'contact', text: 'Dana Example, at the office', exchange: 3 },
  { kind: 'decision', text: 'Apply this week', exchange: 3 },
] }), talkA);
check('a point keeps its kind, its words tidied, and the time of the exchange it comes from', kept[0].kind === 'deadline' && kept[0].text === 'Scholarship closes 30 September 2027' && kept[0].at === talkA.exchanges[0].at && kept[1].at === talkA.exchanges[1].at, kept[0]);
check('an unknown kind, an exchange that is not there, empty words and a repeat are dropped', kept.length === 3 && kept.map((p) => p.kind).join() === 'deadline,contact,decision', kept.map((p) => p.kind + ':' + p.text));
check('no more than six are kept', pointsFrom(JSON.stringify({ points: Array.from({ length: 9 }, (_, i) => ({ kind: 'finding', text: 'Finding ' + i, exchange: 1 })) }), talkA).length === 6);
check('an answer that is not what was asked for pins nothing', pointsFrom('not json', talkA).length === 0 && pointsFrom('{"operations":[]}', talkA).length === 0 && pointsFrom('{"points":"none"}', talkA).length === 0);
check('every kind has a word to show before it', POINT_KINDS.every((kind) => POINT_LABELS[kind]?.length > 3), POINT_LABELS);

console.log('== which conversations are read');
const all = await history();
const waiting = unread(all, { talks: {} }, NOW);
check('a conversation still going is not among those to read', waiting.length === 5 && !waiting.some((t) => t.exchanges[0].heard.startsWith('tell me about tomorrow')), waiting.map((t) => t.exchanges[0].heard));
check('when there may be more of the oldest one than was fetched, it waits until it is whole', unread(all, { talks: {} }, NOW, false).length === 4 && !unread(all, { talks: {} }, NOW, false).some((t) => t.exchanges[0].heard.startsWith('what do I need')));

state.points = (body) => {
  const shownNow = body.messages[0].content;
  if (shownNow.includes('scholarship deadline')) return { points: [{ kind: 'deadline', text: 'Scholarship closes 30 September 2027', exchange: 1 }, { kind: 'contact', text: 'Dana Example, at the office', exchange: 2 }, { kind: 'decision', text: 'Apply this week', exchange: 3 }] };
  if (shownNow.includes('course start')) return { points: [{ kind: 'date', text: 'Course starts 14 February 2027', exchange: 1 }, { kind: 'finding', text: 'Fee is 300 euros, due on arrival', exchange: 2 }] };
  return { points: [] };
};
check('it is on unless turned off', keyPointsOn() === true);
let read = await pickKeyPoints(NOW);
check('one check reads three conversations, the newest finished ones', read === 3 && asked().length === 3 && shownTo(asked()[0]).includes('scholarship deadline') && shownTo(asked()[1]).includes('course start') && shownTo(asked()[2]).includes('admissions contact'), asked().map((r) => shownTo(r).slice(40, 90)));
check('each is sent by itself, to the cheaper model, with the answer asked for as a list', asked().every((r) => r.body.model === 'claude-haiku-5-5' && r.body.output_config?.format?.type === 'json_schema' && r.body.output_config.effort === 'low' && r.body.messages.length === 1 && !r.body.tools), asked()[0].body.model);
check('the model is told to add nothing of its own and that most conversations have nothing to pin', /Never add, guess or complete/.test(asked()[0].body.system) && /empty list/.test(asked()[0].body.system));
check('small talk is never sent, and is not looked at again', !requests.some((r) => r.kind === 'points' && /User: hi\n/.test(shownTo(r))) && unread(all, JSON.parse(readFileSync(APP + '/data/keypoints.json', 'utf8')), NOW).length === 1);
const pinned = keyPoints();
check('the points are kept, each with the time of its exchange', pinned.length === 5 && pinned.find((p) => p.kind === 'contact').at === TALKS.a[1].at && pinned.find((p) => p.text.startsWith('Fee')).at === TALKS.d[1].at, pinned.map((p) => p.kind));
check('they can be asked for by conversation', keyPointsOf(TALKS.a[0].at).length === 3 && keyPointsOf(TALKS.d[0].at).length === 2 && keyPointsOf(TALKS.e[0].at).length === 0 && keyPointsOf(TALKS.c[0].at).length === 0);
read = await pickKeyPoints(NOW);
check('the next check reads the one that was left, and no other again', read === 1 && asked().length === 4 && shownTo(asked()[3]).includes('residence card'), asked().length);
read = await pickKeyPoints(NOW);
check('after that there is nothing to read, and nothing is asked', read === 0 && asked().length === 4);
const cost = usageSummary(1).filter((row) => row.purpose === 'key points');
check('what it cost is counted under a heading of its own', cost.length === 1 && cost[0].requests === 4, cost);

console.log('== when the conversation that was going has ended');
const LATER = NOW + 60 * 60_000;
state.fail = 'credit balance is too low';
read = await pickKeyPoints(LATER);
check('a request that fails pins nothing and leaves the conversation unread', read === 0 && asked().length === 5 && keyPointsOf(TALKS.c[0].at).length === 0 && !JSON.parse(readFileSync(APP + '/data/keypoints.json', 'utf8')).talks[TALKS.c[0].at]);
await pickKeyPoints(LATER);
await pickKeyPoints(LATER);
check('it is tried once more and then left until the server starts again', asked().length === 6, asked().length);
state.fail = null;

console.log('== turned off');
process.env.KEY_POINTS = 'off';
const before = asked().length;
check('with KEY_POINTS=off nothing is read', keyPointsOn() === false && (await pickKeyPoints(LATER)) === 0 && asked().length === before);
check('what was pinned before stays', keyPoints().length === 5);
delete process.env.KEY_POINTS;

console.log('== what the assistant knows of them');
let controls = [];
const turn = { origin: 'assistant', heard: '', pages: [], control: (change) => controls.push(change), page: { voice: true, hears: true, wake: 'off' } };
const out = await runTool('show_screen', { screen: 'history', tour: 'all', asked: true }, turn);
check('taking the user through History, he is told what is pinned above a conversation', /Pinned above it as key points: deadline: Scholarship closes 30 September 2027; contact: Dana Example/.test(out.content), out.content.slice(0, 300));
check('and nothing of the kind for one with none', !/residence card[^\n]*Pinned above/.test(out.content));
check('the file is in the data folder, where the rest of what is remembered lives', existsSync(APP + '/data/keypoints.json'));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(failed ? 1 : 0);
