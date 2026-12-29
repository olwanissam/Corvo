/* Speaking first when the user comes back: when it is asked at all, what it is shown, what is kept of it, and how rarely it happens. A pretend model. */
import { readFileSync } from 'node:fs';
import { requests, script, state, text } from './fake.mjs';

const APP = process.env.APP;
const { opener, SPOKE_FIRST, MOST_A_DAY } = await import(APP + '/server/opener.ts');
const { record, history } = await import(APP + '/server/transcript.ts');
const { think, thinking } = await import(APP + '/server/mind.ts');
const { store } = await import(APP + '/server/store.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { cheaperModel } = await import(APP + '/server/models.ts');
const SYSTEM_PROMPT = (await import(APP + '/server/persona.ts')).instructions();
const { usageReport } = await import(APP + '/server/usage.ts');
await Promise.all([store.ready, memory.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(detail).replace(/\n/g, ' / ').slice(0, 520) + ']' : ''));
};
/* A moment on a made-up day, in the server's own time. */
const at = (day, hour, minute = 0) => new Date(2026, 5, day, hour, minute);
const asked = () => requests.filter((r) => r.kind === 'opener');
const shown = () => asked().at(-1).body.messages[0].content;
const lastSaid = async () => (await history(undefined, 1))[0];

console.log('== when it keeps quiet without asking anything');
check('with nobody it has ever talked to, it says nothing', (await opener(at(10, 10))) === null && asked().length === 0);
record({ at: at(10, 9).toISOString(), channel: 'chat', heard: 'I will do my legs session today', said: 'Good. It is on your list.', did: [] });
store.add({ kind: 'task', text: 'Legs session' }, 'assistant');
memory.add('goal', 'Train four times a week.');
state.opener = 'How did the legs session go?';
check('an hour after the last thing said is too soon', (await opener(at(10, 10))) === null && asked().length === 0);
check('nothing is being answered meanwhile', thinking() === false);

console.log('\n== coming back after hours');
let said = await opener(at(10, 13));
check('it speaks first', said === 'How did the legs session go?' && asked().length === 1, said);
const body = asked()[0].body;
check('in one small request on the cheaper model, with no tools', body.model === cheaperModel() && body.tools === undefined && body.max_tokens === 400 && body.output_config.effort === 'low' && body.messages.length === 1, body.model + ' ' + body.max_tokens);
check('told to say one thing or nothing', /you may speak first/.test(body.system) && /one or two short spoken sentences/.test(body.system) && /reply with the single word NOTHING/.test(body.system) && /Never invent/.test(body.system));
check('shown the time, the memory, the day and the last things said', /13:00\]/.test(shown()) && /Train four times a week/.test(shown()) && /Legs session/.test(shown()) && /I will do my legs session today/.test(shown()), shown().slice(0, 200));
let kept = await lastSaid();
check('what it said is in the record of the conversation, marked as its own opening', kept.heard === SPOKE_FIRST && kept.said === 'How did the legs session go?' && kept.channel === 'chat', JSON.stringify(kept));
const spend = readFileSync(APP + '/data/usage.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line)).at(-1);
check('and its cost is logged under its own name', spend.purpose === 'opener' && spend.model === cheaperModel() && /speaking first when the user comes back/.test(usageReport(30)), JSON.stringify(spend));

console.log('\n== kept rare');
check('an hour later it does not speak again', (await opener(at(10, 14))) === null && asked().length === 1);
state.opener = 'NOTHING';
check('asked again after hours of quiet, it may find nothing worth saying', (await opener(at(10, 16, 30))) === null && asked().length === 2);
check('which leaves no trace in the conversation', (await lastSaid()).said === 'How did the legs session go?');
state.opener = 'Evening. Your creatine is still open.';
check('and it is not asked again straight after', (await opener(at(10, 17))) === null && asked().length === 2);
said = await opener(at(10, 19));
check('later it may speak a second time', said === 'Evening. Your creatine is still open.' && asked().length === 3);
check('shown what it said the last time, so as not to repeat it', /What you said the last times you spoke first:\n- How did the legs session go\?/.test(shown()), shown().slice(-300));
check('twice a day is the most', MOST_A_DAY === 2 && (await opener(at(10, 22, 30))) === null && asked().length === 3);
check('never at night', (await opener(at(11, 2))) === null && (await opener(at(11, 6, 59))) === null && asked().length === 3);
state.opener = 'Good morning. Legs again tomorrow, so today is free.';
said = await opener(at(11, 10));
check('the next day it may again', said === 'Good morning. Legs again tomorrow, so today is free.' && asked().length === 4);
state.opener = 'Afternoon.';
const both = await Promise.all([opener(at(11, 14)), opener(at(11, 14))]);
check('two pages coming back at once are answered by one request', both[0] === 'Afternoon.' && both[1] === 'Afternoon.' && asked().length === 5, JSON.stringify(both));
state.fail = 'the model is down';
check('a failure only means saying nothing', (await opener(at(12, 10))) === null);
state.fail = null;

console.log('\n== the conversation that follows');
script.push(text('Glad to hear it.'));
let reply = '';
await think('it went well, thanks', 'assistant', (d) => (reply += d), { screen: true });
const first = requests.filter((r) => r.kind === 'chat').at(-1).body.messages[0].content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
check('begins knowing what was said first', first.includes(SPOKE_FIRST) && /Afternoon\./.test(first) && /it went well, thanks/.test(first), first.slice(0, 300));
check('and his instructions say what that line in the record is', SYSTEM_PROMPT.includes('you sometimes speak first') && SYSTEM_PROMPT.includes(SPOKE_FIRST) && /their next message may well be the answer/.test(SYSTEM_PROMPT));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS  (' + requests.length + ' requests captured, none left the machine)');
process.exit(0);
