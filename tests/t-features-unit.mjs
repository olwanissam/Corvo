/* The features as pieces: every tool belongs to one ability, a feature switched off on the Settings screen takes its tools, its instructions and its state out of what the model is sent and puts away what belongs to it, and switching it on brings all of it back. With the pretend model, by looking at what was asked of it. */
import { requests, script, text } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
const { think } = await import(APP + '/server/mind.ts');
const { settings, changeSettings, switchedOn } = await import(APP + '/server/settings.ts');
const { ABILITIES, tools, handedTools, state, featuresInWords, runTool, live } = await import(APP + '/server/abilities/index.ts');
const { SWITCHABLE, featureInWords, featureOfScreen } = await import(APP + '/src/core/abilities.ts');
const { instructions } = await import(APP + '/server/persona.ts');
const { TOOLS } = await import(APP + '/server/tools.ts');
const { store } = await import(APP + '/server/store.ts');
const { habits } = await import(APP + '/server/habits.ts');
const { ties } = await import(APP + '/server/ties.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { briefingText } = await import(APP + '/server/briefing.ts');
await Promise.all([store.ready, memory.ready, habits.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const FILE = APP + '/data/settings.json';
const names = (list) => list.map((tool) => tool.name);
const talk = { about: null, raise: null };
const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, ask: async () => ({ ok: true, text: 'done' }), page: { voice: true, hears: true, wake: 'off' } };
const sw = (id, on) => changeSettings({ features: { [id]: on } });

console.log('== the pieces');
const ids = ABILITIES.map((entry) => entry.id);
check('each ability has a name of its own', new Set(ids).size === ids.length, ids);
const every = ABILITIES.flatMap((entry) => names(entry.tools));
check('every tool belongs to exactly one ability', new Set(every).size === every.length && every.length === TOOLS.length, every.length);
check('every feature with a switch is one of them', SWITCHABLE.every((entry) => ids.includes(entry.id)), SWITCHABLE.map((e) => e.id).filter((id) => !ids.includes(id)));
check('and the ones without a switch are the ones nothing works without', ['items', 'bin', 'memory', 'discuss', 'files', 'usage', 'screen'].every((id) => ids.includes(id) && !SWITCHABLE.some((entry) => entry.id === id)));
check('with nothing switched off, all of them are joined', live().length === ABILITIES.length && names(tools()).join() === names(TOOLS).join());
const whole = instructions();
check('and the instructions hold what each of them adds', ABILITIES.every((entry) => (entry.instructions ?? []).every((part) => whole.includes(part))));
check('the instructions say what a feature is, where it is switched, and that nothing switched off is deleted', /switches each of them on or off on the Settings screen, under Features/.test(whole) && /Nothing of it is deleted/.test(whole) && /tie_to_feature/.test(whole) && /Medications are never put away/.test(whole) && /press_control on the settings screen/.test(whole) && SWITCHABLE.every((entry) => whole.includes(`feature-${entry.id}`)));
check('and name every feature with a switch', SWITCHABLE.every((entry) => whole.includes(entry.name)));
check('he is told every one is on', featuresInWords() === 'Features: every one is switched on.' && (await state(talk)).features === featuresInWords());
check('before anything is switched, nothing is kept', !existsSync(FILE) && SWITCHABLE.every((entry) => settings().features[entry.id] === true));

console.log('== one switched off, and on again');
const before = { tools: names(tools()).join(), handed: names(handedTools()).join(), words: whole, parts: Object.keys(await state(talk)).join() };
for (const feature of SWITCHABLE) {
  const its = ABILITIES.find((entry) => entry.id === feature.id);
  const own = names(its.tools);
  const stateOwn = Object.keys((await its.state?.(talk)) ?? {});
  const out = sw(feature.id, false);
  const now = names(tools());
  const words = instructions();
  const parts = await state(talk);
  const refused = await runTool(own[0] === 'web_search' ? 'search_web' : own[0], {}, turn);
  check(
    `${feature.name}: its tools go and no other (${own.length})`,
    out.ok && !switchedOn(feature.id) && own.every((name) => !now.includes(name)) && now.length === TOOLS.length - own.length && !names(handedTools()).some((name) => own.includes(name) || (feature.id === 'search' && name === 'search_web')),
    now.length,
  );
  check(`${feature.name}: so do its paragraphs of the instructions, and the rest stay as they were`, (its.instructions ?? []).every((part) => !words.includes(part)) && words.length === whole.length - (its.instructions ?? []).reduce((sum, part) => sum + part.length + 2, 0));
  check(`${feature.name}: and its part of the state, while he is told it is off`, stateOwn.every((key) => !(key in parts)) && parts.features.includes(`- ${feature.name}`) && /Every other feature is on/.test(parts.features), parts.features);
  check(`${feature.name}: a call to one of its tools is refused in words that say why`, refused.is_error === true && refused.content.includes(feature.name) && /switched off on the Settings screen/.test(refused.content), refused.content);
  check(`${feature.name}: it is kept in data/settings.json`, JSON.parse(readFileSync(FILE, 'utf8')).features[feature.id] === false);
  sw(feature.id, true);
  check(`${feature.name}: switched on, everything is as it was`, names(tools()).join() === before.tools && names(handedTools()).join() === before.handed && instructions() === before.words && Object.keys(await state(talk)).join() === before.parts);
}
let out = changeSettings({ features: { telepathy: false } });
check('a feature there is none of is refused, in words that name them', !out.ok && /calendar, weather, search/.test(out.problem), out);
out = changeSettings({ features: { items: false } });
check('what has no switch cannot be switched off', !out.ok && switchedOn('items') && switchedOn('memory'));
out = changeSettings({ features: { guitar: 'no' } });
check('nor is anything but on or off taken', !out.ok && switchedOn('guitar'));
out = changeSettings({ features: { guitar: false, gallery: false } });
check('several can be switched in one go', out.ok && !switchedOn('guitar') && !switchedOn('gallery') && switchedOn('health'));
changeSettings({ features: { guitar: true, gallery: true } });

console.log('== the screens');
check('each screen with a feature knows it', featureOfScreen('guitar') === 'guitar' && featureOfScreen('balances') === 'finances' && featureOfScreen('today') === null && featureOfScreen('settings') === null);
sw('guitar', false);
let shown = await runTool('show_screen', { screen: 'guitar' }, turn);
check('a screen whose feature is off cannot be opened by him, and he is told why', shown.is_error === true && /Guitar, which the user has switched off/.test(shown.content), shown.content);
shown = await runTool('press_control', { id: 'anything', screen: 'guitar' }, turn);
check('nor worked through its controls', shown.is_error === true && /switched off/.test(shown.content));
shown = await runTool('show_screen', { screen: 'settings', id: 'settings-features' }, turn);
check('the Features part of Settings can be pointed at, where it is switched on again', !shown.is_error && /highlighted/.test(shown.content), shown.content);
sw('guitar', true);
shown = await runTool('show_screen', { screen: 'guitar' }, turn);
check('switched on, the screen opens again', !shown.is_error, shown.content);

console.log('== what belongs to a feature');
check('words say it: the guitar, the gym, a job interview; and most things belong to none', featureInWords('Practise guitar for 20 minutes') === 'guitar' && featureInWords('Run through the F chord') === 'guitar' && featureInWords('Gym at six') === 'health' && featureInWords('Prepare for the interview') === 'jobs' && featureInWords('Call the bank') === null && featureInWords('Buy milk') === null);
const practise = store.add({ kind: 'reminder', text: 'Practise guitar for 20 minutes', time: '18:00' }, 'screen');
const milk = store.add({ kind: 'task', text: 'Buy milk' }, 'screen');
const pill = store.add({ kind: 'medication', text: 'Vitamin for guitar fingers', time: '09:00' }, 'screen');
const strum = habits.add({ name: 'Guitar', icon: 'guitar', target: 3 });
const read = habits.add({ name: 'Read', icon: 'book', target: 5 });
check('a reminder about the guitar belongs to Guitar, and so does a habit of it', ties.of(practise) === 'guitar' && ties.ofHabit(strum) === 'guitar' && ties.of(milk) === null && ties.ofHabit(read) === null);
check('a medication belongs to nothing, whatever it is called', ties.of(pill) === null);
check('while Guitar is on, all of it is in view', store.shown().length === 3 && habits.shown().habits.length === habits.get().habits.length && habits.shown().habits.some((habit) => habit.id === strum.id));
const listed = ties.with('guitar');
check('Settings is given what belongs to it', listed.length === 2 && listed.some((thing) => thing.kind === 'reminder' && thing.text === practise.text) && listed.some((thing) => thing.kind === 'habit' && thing.text === 'Guitar'), listed);
sw('guitar', false);
check('Guitar off: its reminder is put away, the rest stay', !store.shown().some((item) => item.id === practise.id) && store.shown().some((item) => item.id === milk.id) && store.shown().some((item) => item.id === pill.id), store.shown().map((item) => item.text));
check('and its habit with it', !habits.shown().habits.some((habit) => habit.id === strum.id) && habits.shown().habits.some((habit) => habit.id === read.id) && !/Guitar/.test(habits.describe()), habits.describe());
check('nothing is deleted: both are still kept', store.list().some((item) => item.id === practise.id) && habits.get().habits.some((habit) => habit.id === strum.id));
let parts = await state(talk);
check('he is told what was put away with it', parts.features.includes(`- Guitar. Put away with it: the reminder "Practise guitar for 20 minutes" [${practise.id}], the habit "Guitar" [${strum.id}]`), parts.features);
check('and his list of items no longer has it', !parts.items.includes('Practise guitar') && parts.items.includes('Buy milk') && parts.items.includes('Vitamin for guitar fingers'), parts.items);
const morning = await briefingText(new Date(), { weather: async () => { throw new Error('none'); }, events: async () => [] });
check('the morning briefing leaves it out as well', !morning.includes('Practise guitar') && !/Guitar:/.test(morning), morning);
let added = await runTool('add_item', { kind: 'reminder', text: 'Tune the guitar', time: null, date: null, repeat: null, important: null }, turn);
const tune = store.list().find((item) => item.text === 'Tune the guitar');
check('a reminder asked for while its feature is off stays in view, and he is told so', !!tune && store.shown().some((item) => item.id === tune.id) && ties.said(tune.id) === 'none' && /Guitar, which is switched off/.test(added.content) && /stays in view/.test(added.content), added.content);
let tied = await runTool('tie_to_feature', { id: milk.id, feature: 'guitar' }, turn);
check('one can be tied by hand, and is put away at once when its feature is off', !tied.is_error && /put away now/.test(tied.content) && !store.shown().some((item) => item.id === milk.id), tied.content);
tied = await runTool('tie_to_feature', { id: milk.id, feature: 'none' }, turn);
check('and untied, which brings it back into view', !tied.is_error && store.shown().some((item) => item.id === milk.id), tied.content);
tied = await runTool('tie_to_feature', { id: practise.id, feature: 'none' }, turn);
check('one put away by its words is kept in view the same way', !tied.is_error && store.shown().some((item) => item.id === practise.id));
await runTool('tie_to_feature', { id: practise.id, feature: 'guitar' }, turn);
tied = await runTool('tie_to_feature', { id: pill.id, feature: 'guitar' }, turn);
check('a medication is never tied', tied.is_error === true && /never tied/.test(tied.content) && store.shown().some((item) => item.id === pill.id));
tied = await runTool('tie_to_feature', { id: 'nothing', feature: 'guitar' }, turn);
check('nor something that is not there, nor to a feature there is none of', tied.is_error === true && (await runTool('tie_to_feature', { id: milk.id, feature: 'telepathy' }, turn)).is_error === true);
sw('guitar', true);
check('Guitar on again: the reminder and the habit are back as they were', store.shown().some((item) => item.id === practise.id && item.time === '18:00') && habits.shown().habits.some((habit) => habit.id === strum.id) && featuresInWords() === 'Features: every one is switched on.');
sw('health', false);
check('Health off does not put a medication away', store.shown().some((item) => item.id === pill.id));
check('but the habits counted from the health log go with it, and the others stay', !habits.shown().habits.some((habit) => habit.source !== 'own') && habits.shown().habits.some((habit) => habit.id === read.id) && habits.get().habits.some((habit) => habit.source !== 'own'), habits.shown().habits.map((habit) => habit.name));
sw('health', true);

console.log('== what the model is sent');
const chats = () => requests.filter((r) => r.kind === 'chat');
const say = async (words) => {
  script.push(text('Noted.'));
  await think(words, 'assistant', () => {}, {});
  return chats().at(-1).body;
};
const sent = (body) => JSON.stringify(body.messages);
let body = await say('hello there');
check('with everything on: every tool, the whole instructions, and a line that every feature is on', body.tools.length === TOOLS.length && body.system[0].text === whole && sent(body).includes('Features: every one is switched on.'), body.tools.length);
const first = body.messages.length;
body = await say('and what is on today');
check('the conversation carries on while no switch is flipped', body.messages.length > first);
const long = body.messages.length;
sw('finances', false);
sw('guitar', false);
body = await say('what is on today');
check('two switched off: their tools are not offered', !names(body.tools).some((name) => ['get_finances', 'record_money', 'get_guitar'].includes(name)) && names(body.tools).includes('add_item'), body.tools.length);
check('their instructions are not sent', !body.system[0].text.includes('get_finances') && body.system[0].text.length < whole.length);
check('flipping a switch started a new conversation, so that none is held half with a tool and half without', body.messages.length < long, [long, body.messages.length]);
check('and he is told which are off and what was put away', /Features the user has switched off/.test(sent(body)) && /- Finances/.test(sent(body)) && /- Guitar\. Put away with it: the reminder \\"Practise guitar for 20 minutes\\"/.test(sent(body)) && !/Balances|Guitar practice so far/.test(''), sent(body).slice(sent(body).indexOf('Features the user'), sent(body).indexOf('Features the user') + 300));
const short = body.messages.length;
body = await say('thanks');
check('which then carries on', body.messages.length > short && !names(body.tools).includes('get_guitar'));
sw('finances', true);
sw('guitar', true);
body = await say('and now');
check('switched on again, he has all of it back', body.tools.length === TOOLS.length && body.system[0].text === whole && sent(body).includes('Features: every one is switched on.'));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
