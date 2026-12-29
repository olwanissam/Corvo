/* The personality: which there are, where the choice is kept, and what it adds to what the model is sent, in a conversation and when he speaks first. With the pretend model, by looking at what was asked of it. */
import { requests, script, state, text } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
const { think } = await import(APP + '/server/mind.ts');
const { settings, changeSettings } = await import(APP + '/server/settings.ts');
const { PERSONALITIES, isPersonality } = await import(APP + '/src/core/settings.ts');
const { instructions, manner } = await import(APP + '/server/persona.ts');
const SYSTEM_PROMPT = instructions();
const { opener } = await import(APP + '/server/opener.ts');
const { record } = await import(APP + '/server/transcript.ts');
const { runTool } = await import(APP + '/server/tools.ts');
const { store } = await import(APP + '/server/store.ts');
const { memory } = await import(APP + '/server/memory.ts');
await Promise.all([store.ready, memory.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const FILE = APP + '/data/settings.json';
const chats = () => requests.filter((r) => r.kind === 'chat');
const say = async (words) => {
  let reply = '';
  script.push(text('Noted.'));
  await think(words, 'assistant', (d) => (reply += d), {});
  return chats().at(-1).body;
};
const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, page: { voice: true, hears: true, wake: 'off' } };

console.log('== which there are');
check('three: Classic first, then Gen Z and Millennial, each with a line about it and a line said in it', PERSONALITIES.map((p) => p.id).join() === 'classic,genz,millennial' && PERSONALITIES.every((p) => p.name && p.hint.length > 20 && p.sample.length > 40), PERSONALITIES.map((p) => p.name));
check('nothing else is one', isPersonality('genz') && !isPersonality('boomer') && !isPersonality(undefined) && !isPersonality(1));
check('Classic adds nothing to his instructions; the other two each add their own', manner('classic') === '' && /Gen Z/.test(manner('genz')) && /Millennial/.test(manner('millennial')) && manner('genz') !== manner('millennial'));
for (const id of ['genz', 'millennial']) {
  const words = manner(id);
  check(`${id}: lightly, still no emoji, plain in what is written down, put aside for serious matters, and in the user's language`, /one or two in a reply at most/.test(words) && /still no emoji/.test(words) && /Whatever you write down stays in plain words/.test(words) && /whenever the matter is serious/.test(words) && /In a language other than English/.test(words), words.slice(0, 200));
  check(`${id}: it takes nothing from what is true or done, and says where it is changed`, /What you say stays as true, as short and as useful as before/.test(words) && /Settings screen/.test(words));
}
check('none of it is written into the main instructions, which stay the same whichever is picked', !/Gen Z|Millennial/.test(SYSTEM_PROMPT));

console.log('== where it is kept');
check('before anything is picked it is Classic', settings().personality === 'classic' && !existsSync(FILE));
let out = changeSettings({ personality: 'genz' });
check('one can be picked, and is kept in data/settings.json', out.ok && settings().personality === 'genz' && JSON.parse(readFileSync(FILE, 'utf8')).personality === 'genz', out);
out = changeSettings({ personality: 'boomer' });
check('one there is none of is refused, in words that name the three, and nothing changes', !out.ok && /classic, genz, millennial/.test(out.problem) && settings().personality === 'genz', out);
out = changeSettings({ personality: 'millennial', theme: 'sepia' });
check('picked together with something wrong, neither is changed', !out.ok && settings().personality === 'genz' && settings().theme === 'night');
check('the theme and the personality are two settings: one changes without the other', changeSettings({ theme: 'genz' }).ok && settings().personality === 'genz' && changeSettings({ personality: 'classic' }).ok && settings().theme === 'genz');
changeSettings({ theme: 'night' });

console.log('== speaking first');
const clock = (hour, minute) => { const d = new Date(); d.setHours(hour, minute, 0, 0); return d; };
record({ at: clock(6, 0).toISOString(), channel: 'chat', heard: 'I will do my legs session today', said: 'Good. It is on your list.', did: [] });
state.opener = 'How did the legs session go?';
const openers = () => requests.filter((r) => r.kind === 'opener');
changeSettings({ personality: 'millennial' });
const line = await opener(clock(13, 0));
check('he speaks first in the manner picked', line === 'How did the legs session go?' && openers().length === 1 && openers()[0].body.system.endsWith(manner('millennial')) && openers()[0].body.system.includes('you may speak first'), String(openers()[0]?.body.system).slice(-120));
changeSettings({ personality: 'classic' });
check('and with Classic picked, by his instructions as they always were', (await opener(clock(19, 0))) !== undefined && openers().at(-1).body.system.includes('you may speak first') && !/Millennial|Gen Z/.test(openers().at(-1).body.system));

console.log('== what the model is sent');
let body = await say('hello there');
check('Classic: the instructions are the one piece they always were', body.system.length === 1 && body.system[0].text === SYSTEM_PROMPT && !!body.system[0].cache_control, body.system.length);
const first = body.messages.length;
body = await say('and what is on today');
check('the conversation carries on while nothing is changed', body.messages.length > first, body.messages.length);
const long = body.messages.length;
changeSettings({ personality: 'genz' });
body = await say('what is on today');
check('Gen Z: the manner follows the main piece, which is byte for byte the same and still the one marked for the cache', body.system.length === 2 && body.system[0].text === SYSTEM_PROMPT && !!body.system[0].cache_control && body.system[1].text === manner('genz') && !body.system[1].cache_control, body.system.map((b) => b.text.length));
check('and picking it started a new conversation, so that none is held half in one manner and half in another', body.messages.length < long, [long, body.messages.length]);
const short = body.messages.length;
body = await say('thanks');
check('which then carries on in it', body.system.length === 2 && body.system[1].text === manner('genz') && body.messages.length > short);
changeSettings({ personality: 'millennial' });
body = await say('what is on today');
check('Millennial: its own manner, in a conversation of its own', body.system.length === 2 && body.system[1].text === manner('millennial') && body.messages.length <= short, body.messages.length);
check('the tools he is given are the same in each', JSON.stringify(chats().at(-1).body.tools) === JSON.stringify(chats()[0].body.tools));

console.log('== what he is told of it');
out = await runTool('show_screen', { screen: 'settings', tour: 'all', asked: true }, turn);
check('taken through Settings, he is told which is picked, which there are, and that it is the user who changes it', /Personality: how you talk\. Millennial is picked now/.test(out.content) && /Classic \(/.test(out.content) && /Gen Z \(/.test(out.content) && /the user changes it here; you cannot/.test(out.content), out.content.slice(0, 600));
let controls = [];
out = await runTool('show_screen', { screen: 'settings', id: 'settings-personality', asked: true }, { ...turn, control: (change) => controls.push(change) });
check('and he can open Settings at it', controls[0]?.open === 'settings' && controls[0]?.id === 'settings-personality', out.content);

console.log('== a file spoiled in that place');
const { writeFileSync } = await import('node:fs');
writeFileSync(FILE, '{"theme":"genz","personality":"pirate"}\n');
const again = await import(APP + '/server/settings.ts?again');
check('is read as Classic there, and the rest is kept', again.settings().personality === 'classic' && again.settings().theme === 'genz');

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
