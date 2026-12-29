/* The settings kept by the server: the theme, the daily spending limit, quiet hours and the switches for background work. What is there before anything is picked, what may be picked, where it is kept, what each one does, and what the assistant is told of it. A pretend model. */
import { requests, state } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
const { settings, changeSettings, doing, quietNow } = await import(APP + '/server/settings.ts');
const { isQuiet, heldUntil, BACKGROUND } = await import(APP + '/src/core/settings.ts');
const limits = await import(APP + '/server/limit.ts');
const models = await import(APP + '/server/models.ts');
const { spent, spentToday } = await import(APP + '/server/usage.ts');
const { remindCheck } = await import(APP + '/server/remind.ts');
const { opener } = await import(APP + '/server/opener.ts');
const { record } = await import(APP + '/server/transcript.ts');
const { reviewCheck } = await import(APP + '/server/reflect.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { THEMES, isTheme } = await import(APP + '/src/core/look.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { PARTS } = await import(APP + '/src/core/sections.ts');
const { store } = await import(APP + '/server/store.ts');
await Promise.all([store.ready, memory.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const FILE = APP + '/data/settings.json';
const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, page: { voice: true, hears: true, wake: 'off' } };

console.log('== the themes');
check('there are three, each with a name and a line about it, and Night comes first', THEMES.map((t) => t.id).join() === 'night,genz,millennial' && THEMES.every((t) => t.name && t.hint.length > 20), THEMES.map((t) => t.name));
check('nothing else is a theme', isTheme('genz') && !isTheme('sepia') && !isTheme(undefined) && !isTheme(3));

console.log('== what the server keeps');
check('before anything is picked it is Night, and no file is written', settings().theme === 'night' && !existsSync(FILE));
let out = changeSettings({ theme: 'millennial' });
check('a theme can be picked', out.ok && out.settings.theme === 'millennial' && settings().theme === 'millennial', out);
check('and is kept in data/settings.json', JSON.parse(readFileSync(FILE, 'utf8')).theme === 'millennial');
out = changeSettings({ theme: 'sepia' });
check('one there is none of is refused, in words that name the three, and nothing changes', !out.ok && /night, genz, millennial/.test(out.problem) && settings().theme === 'millennial', out);
check('so is a change that names no setting, or is not a set of settings at all', !changeSettings({}).ok && !changeSettings({ colour: 'red' }).ok && !changeSettings(null).ok && !changeSettings('genz').ok && !changeSettings(['genz']).ok && settings().theme === 'millennial');
const got = settings();
got.theme = 'genz';
check('what is handed out is a copy: changing it changes nothing kept', settings().theme === 'millennial');

console.log('== what the assistant is told');
check('the Settings screen has nine parts to point at', PARTS.settings.map((p) => p.id).join() === 'settings-look,settings-personality,settings-voice,settings-models,settings-spending,settings-quiet,settings-features,settings-background,settings-data' && JSON.stringify(TOOLS.find((t) => t.name === 'show_screen')).includes('settings-look, settings-personality, settings-voice, settings-models, settings-spending, settings-quiet, settings-features, settings-background, settings-data'));
let controls = [];
out = await runTool('show_screen', { screen: 'settings', id: 'settings-look', asked: true }, { ...turn, control: (change) => controls.push(change) });
check('he can open it at the look', controls[0]?.open === 'settings' && controls[0]?.id === 'settings-look', out.content);
out = await runTool('show_screen', { screen: 'settings', tour: 'all', asked: true }, { ...turn, control: () => {} });
check('and is told which theme is worn and which there are', /Millennial is worn now/.test(out.content) && /Night \(/.test(out.content) && /Gen Z \(/.test(out.content), out.content.slice(0, 500));

console.log('== the other settings, before anything is picked');
let now = settings();
check('no limit, a warning past it, no quiet hours, and all the background work on', now.spendLimit === null && now.overLimit === 'warn' && now.quiet === null && BACKGROUND.length === 4 && BACKGROUND.every((work) => now.background[work.id] === true && doing(work.id)), now);

console.log('== what may be picked');
check('a limit in dollars, kept to the cent', changeSettings({ spendLimit: 2.499 }).settings.spendLimit === 2.5 && changeSettings({ spendLimit: null }).settings.spendLimit === null);
check('not a limit of nothing, a huge one, or one in words', !changeSettings({ spendLimit: 0 }).ok && !changeSettings({ spendLimit: 5000 }).ok && !changeSettings({ spendLimit: '3' }).ok && !changeSettings({ spendLimit: NaN }).ok && settings().spendLimit === null);
check('what happens past it is one of two things', changeSettings({ overLimit: 'cheaper' }).ok && !changeSettings({ overLimit: 'stop' }).ok && settings().overLimit === 'cheaper');
check('quiet hours are two different times of day', changeSettings({ quiet: { from: '23:00', to: '08:00' } }).ok && !changeSettings({ quiet: { from: '23:00', to: '23:00' } }).ok && !changeSettings({ quiet: { from: '25:00', to: '08:00' } }).ok && !changeSettings({ quiet: { from: '9', to: '10' } }).ok && !changeSettings({ quiet: 'night' }).ok && settings().quiet.from === '23:00');
check('and can be taken away again', changeSettings({ quiet: null }).settings.quiet === null);
check('one switch is changed and the others stay', changeSettings({ background: { review: false } }).ok && !doing('review') && doing('opener') && doing('keyPoints') && doing('jobSearch'));
check('a switch there is none of, or one that is not on or off, is refused', !changeSettings({ background: { dreams: false } }).ok && !changeSettings({ background: { review: 'no' } }).ok && !changeSettings({ background: {} }).ok && !changeSettings({ background: null }).ok && !doing('review'));
check('several at once, all or nothing: one wrong field and none is changed', !changeSettings({ theme: 'genz', spendLimit: -1 }).ok && settings().theme === 'millennial' && changeSettings({ theme: 'genz', background: { review: true } }).settings.theme === 'genz' && doing('review'));
const file = JSON.parse(readFileSync(FILE, 'utf8'));
check('all of it is in the one file', file.theme === 'genz' && file.overLimit === 'cheaper' && file.quiet === null && file.background.review === true && file.spendLimit === null, file);

console.log('== quiet hours on the clock');
const night = { from: '23:00', to: '08:00' };
const nap = { from: '13:00', to: '15:00' };
const m = (h, min = 0) => h * 60 + min;
check('through the night: quiet late and early, not in the day, and the end itself is outside', isQuiet(night, m(23)) && isQuiet(night, m(2, 30)) && isQuiet(night, m(7, 59)) && !isQuiet(night, m(8)) && !isQuiet(night, m(14)) && !isQuiet(night, m(22, 59)));
check('within a day: quiet between the two only', isQuiet(nap, m(13)) && isQuiet(nap, m(14, 59)) && !isQuiet(nap, m(15)) && !isQuiet(nap, m(12, 59)) && !isQuiet(null, m(3)));
check('what came due early in the morning is held until they end; what came due before midnight is not held over', heldUntil(night, '07:30') === m(8) && heldUntil(night, '23:30') === null && heldUntil(night, '09:00') === null && heldUntil(nap, '13:10') === m(15) && heldUntil(null, '07:30') === null);

console.log('== reminders on Telegram in quiet hours');
const told = [];
const tell = async (text) => (told.push(text), true);
const day = new Date();
const clock = (h, min) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, min, 10);
store.add({ kind: 'medication', text: 'Vitamin D', time: '07:30' }, 'screen');
store.add({ kind: 'reminder', text: 'Call the bank', time: '09:15' }, 'screen');
changeSettings({ quiet: night });
check('it is quiet at half past seven and not at nine', quietNow(clock(7, 30)) && !quietNow(clock(9, 0)));
check('at its time, in quiet hours, nothing is sent', (await remindCheck(tell, clock(7, 31))).length === 0 && told.length === 0);
let went = await remindCheck(tell, clock(8, 0));
check('when they end it is sent, said as late', went.length === 1 && told.length === 1 && /This was due at 07:30: take your Vitamin D/.test(told[0]), told);
check('once', (await remindCheck(tell, clock(8, 1))).length === 0 && told.length === 1);
went = await remindCheck(tell, clock(9, 15));
check('one that is due outside them goes at its time, as ever', went.length === 1 && /It's 09:15\. Reminder: Call the bank/.test(told[1]), told);
store.add({ kind: 'reminder', text: 'Stretch', time: '03:00' }, 'screen');
check('one from deep in the night still goes when they end, though hours late', (await remindCheck(tell, clock(8, 20))).length === 1 && /This was due at 03:00: Stretch/.test(told[2]), told);
store.add({ kind: 'reminder', text: 'Too old', time: '04:00' }, 'screen');
check('but not if the server only looks more than an hour after they ended', (await remindCheck(tell, clock(9, 30))).length === 0 && told.length === 3);
changeSettings({ quiet: null });

console.log('== speaking first');
const asked = () => requests.filter((r) => r.kind === 'opener');
record({ at: clock(6, 0).toISOString(), channel: 'chat', heard: 'I will do my legs session today', said: 'Good. It is on your list.', did: [] });
state.opener = 'How did the legs session go?';
changeSettings({ background: { opener: false } });
check('switched off, he says nothing and asks nothing', (await opener(clock(13, 0))) === null && asked().length === 0);
changeSettings({ background: { opener: true }, quiet: nap });
check('in quiet hours neither', (await opener(clock(13, 30))) === null && asked().length === 0);
check('after them he may speak', (await opener(clock(15, 30))) === 'How did the legs session go?' && asked().length === 1);
changeSettings({ quiet: null });

console.log('== the nightly review');
changeSettings({ background: { review: false } });
const reviews = () => requests.filter((r) => r.kind === 'review' || r.kind === 'batch').length;
const before = reviews();
await reviewCheck();
check('switched off, no review is started, whatever the hour', reviews() === before);
changeSettings({ background: { review: true } });

console.log('== the daily spending limit');
const HAIKU = models.cheaperModel();
const OPUS = models.mainModel();
const pay = (input) => spent('chat', { model: OPUS, usage: { input_tokens: input, output_tokens: 0 } });
const already = spentToday();
changeSettings({ spendLimit: Number((already + 1).toFixed(2)), overLimit: 'warn' });
const limit = settings().spendLimit;
check('today starts from what the log holds', already > 0 && !limits.overLimit(), already);
pay(100_000);
check('each request is added as it is paid for', Math.abs(spentToday() - already - 0.4) < 1e-6 && !limits.overLimit(), spentToday());
const heard = [];
const say = async (text) => (heard.push(text), true);
check('under the limit nobody is told', (await limits.limitCheck(say)) === false && heard.length === 0);
pay(200_000);
check('past it, the day is over the limit', limits.overLimit() && spentToday() >= limit, [spentToday(), limit]);
check('set to warn, the models stay as they were', !limits.cheaperForNow() && models.modelFor('chat') === OPUS);
check('and the user is told once, with both amounts', (await limits.limitCheck(say)) === true && heard.length === 1 && heard[0].includes(`$${spentToday().toFixed(2)}`) && heard[0].includes(`$${limit.toFixed(2)}`) && /Nothing has been changed/.test(heard[0]), heard);
check('not again the same day', (await limits.limitCheck(say)) === false && heard.length === 1 && JSON.parse(readFileSync(APP + '/data/limit.json', 'utf8')).toldOn.length === 10);
models.chooseFor('review', 'claude-sonnet-5-5');
models.chooseFor('search', OPUS);
changeSettings({ overLimit: 'cheaper' });
check('set to the cheaper model, everything runs on it, whatever was picked for it', limits.cheaperForNow() && ['chat', 'discussion', 'review', 'application', 'job search', 'opener', 'key points'].every((work) => models.modelFor(work) === HAIKU) && models.searchModel(HAIKU) === null);
out = await runTool('get_usage', {}, turn);
check('and he can say why he is on it', new RegExp(`You are thinking with ${HAIKU} .*because today's spending .* has passed the daily limit of \\$${limit.toFixed(2)}`).test(out.content), out.content.slice(0, 300));
check('the message for it says so too', /Everything runs on the cheaper model until tomorrow/.test(limits.limitText(3, 2, true)));
const tomorrow = new Date(Date.now() + 86_400_000);
check('tomorrow starts from nothing', spentToday(tomorrow) === 0 && !limits.overLimit(tomorrow) && !limits.cheaperForNow(tomorrow));
spentToday();
changeSettings({ spendLimit: null });
check('with the limit taken away, what was picked holds again', !limits.overLimit() && models.modelFor('review') === 'claude-sonnet-5-5' && models.modelFor('chat') === OPUS && models.searchModel(HAIKU) === OPUS);
out = await runTool('show_screen', { screen: 'settings', tour: 'all', asked: true }, { ...turn, control: () => {} });
check('taken through the screen, he is told of the limit, the quiet hours, the switches, the voice settings and the export', /Voice: how the user talks to you/.test(out.content) && /Your data: a button that downloads everything/.test(out.content) && /Spending: no daily limit is set/.test(out.content) && /Quiet hours: none are set/.test(out.content) && /Speaking first: on\. Key points in History: on\. Morning job search: on\. Nightly review: on/.test(out.content), out.content.slice(-700));

console.log('== a file that was spoiled');
writeFileSync(FILE, '{"theme":"sepia","spendLimit":"lots","quiet":{"from":"22:00","to":"06:30"},"background":{"review":false,"opener":"yes"}}\n');
const again = await import(APP + '/server/settings.ts?again');
const read = again.settings();
check('what is wrong in it is read as it was before anything was picked, and what is right is kept', read.theme === 'night' && read.spendLimit === null && read.quiet.from === '22:00' && read.background.review === false && read.background.opener === true, read);

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(failed ? 1 : 0);
