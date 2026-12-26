/* A model for each kind of work: the rules, the choices and where they are kept, the list of models that can be picked, and a web search handed to a model of its own. With the pretend model, by looking at what is sent to it. */
import { requests, script, state, text, tool } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
/* A finished conversation, for the key points to be picked from. */
const LONG = ' It went on for a while about the details, the forms that are needed, who to write to and what to bring along on the day itself, and then once more through all of it.';
writeFileSync(APP + '/data/transcript.jsonl', JSON.stringify({ at: new Date(Date.now() - 3 * 3_600_000).toISOString(), channel: 'chat', heard: 'when does the library card run out', said: 'It runs out on 14 March 2027.' + LONG, did: [] }) + '\n');

const { think } = await import(APP + '/server/mind.ts');
const models = await import(APP + '/server/models.ts');
const { FEATURES } = await import(APP + '/src/core/models.ts');
const { reflect } = await import(APP + '/server/reflect.ts');
const { pickKeyPoints } = await import(APP + '/server/keypoints.ts');
const { runTool, TOOLS, HANDED_TOOLS } = await import(APP + '/server/tools.ts');
const { usageSummary } = await import(APP + '/server/usage.ts');
const { store } = await import(APP + '/server/store.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { SCREENS, TOURED } = await import(APP + '/src/core/items.ts');
await Promise.all([store.ready, memory.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const OPUS = 'claude-opus-5-5';
const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-5';
const FABLE = 'claude-fable-5-2';
const of = (kind) => requests.filter((r) => r.kind === kind);
const kept = () => JSON.parse(readFileSync(APP + '/data/model.json', 'utf8'));
const say = async (words, options = {}) => {
  let reply = '';
  const events = [];
  await think(words, 'assistant', (d) => (reply += d), { ...options, onEvent: (event) => events.push(event) });
  return { reply, events };
};
const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, page: { voice: true, hears: true, wake: 'off' } };

console.log('== the rules, with nothing picked');
check('every kind of work has a name, a line about it and a rule', FEATURES.length === 8 && FEATURES.every((f) => f.name && f.hint.length > 20 && ['switch', 'cheaper', 'conversation'].includes(f.follows)), FEATURES.map((f) => f.id));
check('chat, discussion, the job search, applications and the review follow the switch', ['chat', 'discussion', 'job search', 'application', 'review'].every((f) => models.modelFor(f) === OPUS));
check('speaking first and the key points use the cheaper model', models.modelFor('opener') === HAIKU && models.modelFor('key points') === HAIKU);
check('a web search is made by the conversation itself', models.searchModel(OPUS) === null && models.searchModel(HAIKU) === null);
models.chooseModel('cheaper');
check('with the switch on the cheaper model, the ones that follow it change and nothing else', models.modelFor('chat') === HAIKU && models.modelFor('review') === HAIKU && models.modelFor('opener') === HAIKU);
models.chooseModel('main');

console.log('== picking a model for one kind of work');
models.chooseFor('review', SONNET);
check('it holds for that kind of work alone', models.modelFor('review') === SONNET && models.modelFor('chat') === OPUS && models.modelFor('application') === OPUS);
check('and is kept in data/model.json beside the switch', kept().use === 'main' && kept().by.review === SONNET && Object.keys(kept().by).length === 1, kept());
models.chooseModel('cheaper');
check('the switch no longer moves it', models.modelFor('review') === SONNET && models.modelFor('chat') === HAIKU);
models.chooseModel('main');
await reflect();
check('the review is then sent to that model', of('review').at(-1)?.body.model === SONNET, of('review').at(-1)?.body.model);
models.chooseFor('key points', OPUS);
await pickKeyPoints();
check('so are the key points to theirs', of('points').at(-1)?.body.model === OPUS, of('points').at(-1)?.body.model);
models.chooseFor('key points', null);
check('given back to its rule, it follows it again and is gone from the file', models.modelFor('key points') === HAIKU && !('key points' in kept().by));

console.log('== the conversation');
await say('hello');
check('everyday chat goes to the model of the switch', of('chat').at(-1).body.model === OPUS);
models.chooseFor('chat', HAIKU);
await say('hello again');
check('with a model of its own it goes there, in a new conversation', of('chat').at(-1).body.model === HAIKU && of('chat').at(-1).body.messages.length === 1, of('chat').at(-1).body.messages.length);
await say('let us think', { mode: 'discuss' });
check('discussion mode keeps following the switch', of('chat').at(-1).body.model === OPUS && of('chat').at(-1).body.output_config.effort === 'medium');
models.chooseFor('discussion', FABLE);
await say('think again', { mode: 'discuss' });
check('until it has a model of its own', of('chat').at(-1).body.model === FABLE);
check('a model that has the retry on another model is sent it, one that has none is not', models.fallback(FABLE).fallbacks === 'default' && models.fallback(OPUS).fallbacks === 'default' && models.fallback(SONNET).fallbacks === 'default' && !('fallbacks' in models.fallback(HAIKU)) && !('fallbacks' in models.fallback('claude-opus-4-8')) && !('fallbacks' in models.fallback('claude-sonnet-4-6')));

console.log('== a web search with a model of its own');
await say('plain talk');
check('left alone, the conversation has the search that runs inside its own request', of('chat').at(-1).body.tools[0].type === 'web_search_20260318' && !of('chat').at(-1).body.tools.some((t) => t.name === 'search_web'));
check('the two sets of tools differ in that one tool only', TOOLS.length === HANDED_TOOLS.length && HANDED_TOOLS[0].name === 'search_web' && !HANDED_TOOLS.some((t) => t.type === 'web_search_20260318') && JSON.stringify(TOOLS.slice(1)) === JSON.stringify(HANDED_TOOLS.slice(1)));
models.chooseFor('search', HAIKU);
check('picking the model the conversation already runs on hands nothing over', models.searchModel(HAIKU) === null && models.searchModel(OPUS) === HAIKU);
models.chooseFor('search', OPUS);
state.search = { query: 'night train fare 2027', pages: [{ title: 'Railway fares', url: 'https://rail.example/fares' }, { title: 'A forum thread', url: 'https://forum.example/t/1' }], report: 'The fare is 80 euros as of January 2027, says the railway site. A forum thread says 90, which looks out of date.' };
script.push(tool('search_web', { query: 'night train fare 2027' }), text('It is 80 euros, according to the railway.'));
const before = of('chat').length;
const { reply, events } = await say('how much is the night train now');
const asked = of('chat').slice(before);
check('the conversation is given a plain search tool in place of the built-in one, and starts afresh', asked[0].body.model === HAIKU && asked[0].body.tools[0].name === 'search_web' && !asked[0].body.tools.some((t) => t.type === 'web_search_20260318') && asked[0].body.messages.length === 1, asked[0].body.tools[0].name);
const search = of('websearch').at(-1);
check('its call is carried out by the model picked for searches, with the real search tool', search?.body.model === OPUS && search.body.tools.length === 1 && search.body.tools[0].type === 'web_search_20260318' && search.body.output_config.effort === 'medium', search?.body.model);
check('which is told what to look for and what the user asked', search.body.messages[0].content.includes('Search for: night train fare 2027') && search.body.messages[0].content.includes('how much is the night train now'), search.body.messages[0].content);
const result = JSON.stringify(asked[1].body.messages.at(-1));
check('the report comes back to the conversation with the pages listed', result.includes('The fare is 80 euros') && result.includes('Pages found:') && result.includes('https://rail.example/fares'), result.slice(0, 200));
check('and the answer is given from it', reply.includes('80 euros'), reply);
check('the page is told of the search as it starts and as it comes back, as for any search', events.some((e) => e.type === 'searching') && events.find((e) => e.type === 'found')?.results.length === 2 && events.find((e) => e.type === 'found').query === 'night train fare 2027', events.map((e) => e.type));
const costs = usageSummary(1);
check('its cost is counted by itself, on the model that made it, the search included', costs.some((row) => row.purpose === 'search' && row.requests === 1 && row.searches === 1), costs.filter((row) => row.purpose === 'search'));
let out = await runTool('search_web', { query: 'anything' }, turn);
check('outside such a conversation the plain tool does nothing', out.is_error === true && /not handed over/.test(out.content), out.content);
models.chooseFor('search', null);
await say('and now');
check('given back, the conversation searches for itself again, from a fresh start', of('chat').at(-1).body.tools[0].type === 'web_search_20260318' && of('chat').at(-1).body.messages.length === 1);

console.log('== the models that can be picked');
const cap = (yes, extra = {}) => ({ effort: { supported: yes, low: { supported: yes }, medium: { supported: yes } }, structured_outputs: { supported: true }, server_tools: { supported: true, web_search: { supported: true } }, code_execution: { supported: true }, ...extra });
check('a model fits when it takes an effort, a set shape for answers and the filtering web search', models.fits({ capabilities: cap(true), lifecycle: 'active' }) && !models.fits({ capabilities: cap(false), lifecycle: 'active' }) && !models.fits({ capabilities: cap(true, { code_execution: { supported: false } }) }) && !models.fits({ capabilities: cap(true, { structured_outputs: { supported: false } }) }) && !models.fits({ capabilities: null }));
check('one on its way out does not', !models.fits({ capabilities: cap(true), lifecycle: 'deprecated' }));
let listed = await models.availableModels();
check('when the list cannot be fetched, the ones the app knows are offered, and it says so', listed.live === false && listed.models.some((m) => m.id === OPUS) && listed.models.some((m) => m.id === HAIKU) && listed.models.every((m) => m.name.startsWith('Claude ')), listed.models.map((m) => m.name));
check('then any name shaped like a model can be picked, and nothing else', (await models.canPick('claude-something-9')) && !(await models.canPick('gpt-9')) && !(await models.canPick('claude x; rm')));
state.models = [
  { type: 'model', id: 'claude-new-9-1', display_name: 'Claude New 9.1', lifecycle: 'active', capabilities: cap(true) },
  { type: 'model', id: FABLE, display_name: 'Claude Fable 5.2', lifecycle: 'active', capabilities: cap(true) },
  { type: 'model', id: OPUS, display_name: 'Claude Opus 5.5', lifecycle: 'active', capabilities: cap(true) },
  { type: 'model', id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5', lifecycle: 'active', capabilities: cap(false) },
  { type: 'model', id: 'claude-old-3', display_name: 'Claude Old 3', lifecycle: 'deprecated', capabilities: cap(true) },
];
listed = await models.availableModels();
check('fetched, the list has the models that fit, in the order given, with their names and the prices the app knows', listed.live && listed.models.slice(0, 3).map((m) => m.id).join() === ['claude-new-9-1', FABLE, OPUS].join() && listed.models[0].name === 'Claude New 9.1' && listed.models[0].input === null && listed.models[1].input === 8 && listed.models[1].output === 40, listed.models.map((m) => m.id));
check('the ones that do not fit are left out', !listed.models.some((m) => m.id === 'claude-haiku-4-5' || m.id === 'claude-old-3'));
check('whatever is in use is on it all the same, so that it can be shown as picked', listed.models.some((m) => m.id === HAIKU) && listed.models.some((m) => m.id === SONNET), listed.models.map((m) => m.id));
const lists = of('models').length;
await models.availableModels();
check('the list is asked for once, not every time the screen opens', of('models').length === lists);
check('now only a model on the list can be picked', (await models.canPick('claude-new-9-1')) && (await models.canPick(HAIKU)) && !(await models.canPick('claude-something-9')));
const all = await models.modelSettings();
check('the screen is given every kind of work with what is picked and what it would use otherwise', all.features.length === 8 && all.features.find((f) => f.id === 'review').chosen === SONNET && all.features.find((f) => f.id === 'review').otherwise === OPUS && all.features.find((f) => f.id === 'opener').chosen === null && all.features.find((f) => f.id === 'opener').otherwise === HAIKU && all.use === 'main' && all.main === OPUS && all.cheaper === HAIKU, all.features.map((f) => [f.id, f.chosen]));

console.log('== what the assistant knows of it');
out = await runTool('get_usage', {}, turn);
check('asked what he runs on, he names the model picked for everyday chat and the others that have one', /You are thinking with claude-haiku-5-5 .*the model picked for everyday chat on the Settings screen/.test(out.content) && /Nightly review: claude-sonnet-5-5/.test(out.content) && /Discussion mode: claude-fable-5-2 \(\$8 in and \$40 out/.test(out.content), out.content.slice(0, 420));
check('Settings is a screen he can open and point at', SCREENS.includes('settings') && TOURED.includes('settings'));
let controls = [];
out = await runTool('show_screen', { screen: 'settings', id: 'settings-models', asked: true }, { ...turn, control: (change) => controls.push(change) });
check('and does, at the models', controls[0]?.open === 'settings' && controls[0]?.id === 'settings-models' && /Settings screen is open/.test(out.content), out.content);
out = await runTool('show_screen', { screen: 'settings', tour: 'all', asked: true }, { ...turn, control: () => {} });
check('taking the user through it, he is told which model each kind of work uses', /Everyday chat: claude-haiku-5-5, picked for it/.test(out.content) && /Web searches: made by the model of the conversation/.test(out.content) && /Speaking first: claude-haiku-5-5, by its rule/.test(out.content), out.content.slice(0, 500));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(failed ? 1 : 0);
