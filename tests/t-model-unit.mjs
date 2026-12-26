/* The two models and the switch between them, checked against a pretend model by looking at what is sent to it. */
import { requests, script, state, text, tool } from './fake.mjs';
import { readFileSync, existsSync } from 'node:fs';
const APP = process.env.APP;
const { think } = await import(`${APP}/server/mind.ts`);
const models = await import(`${APP}/server/models.ts`);
const { spent, priceOf } = await import(`${APP}/server/usage.ts`);
const { writeApplication } = await import(`${APP}/server/writer.ts`);
const { runTool } = await import(`${APP}/server/tools.ts`);
const { searchJobs } = await import(`${APP}/server/jobsearch.ts`);
const { reviewCheck } = await import(`${APP}/server/reflect.ts`);
const { store } = await import(`${APP}/server/store.ts`);
const { memory } = await import(`${APP}/server/memory.ts`);
const { applications } = await import(`${APP}/server/applications.ts`);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const usageLines = () => (existsSync(`${APP}/data/usage.jsonl`) ? readFileSync(`${APP}/data/usage.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const chats = () => requests.filter((r) => r.kind === 'chat');
const last = () => chats().at(-1);
const say = async (words, options = {}) => {
  let reply = '';
  await think(words, 'assistant', (d) => (reply += d), options);
  return reply;
};
const near = (a, b) => Math.abs(a - b) < 1e-6;
const OPUS = 'claude-opus-5-5';
const HAIKU = 'claude-haiku-5-5';
const FALLBACK = 'server-side-fallback-2026-07-01';
const chosen = () => JSON.parse(readFileSync(`${APP}/data/model.json`, 'utf8'));

await Promise.all([store.ready, memory.ready, applications.ready]);

section('the default: the main model for everything');
check('nothing is chosen yet, so the main model', models.modelChoice() === 'main' && !existsSync(`${APP}/data/model.json`));
check('the main model is Opus 5.5 and the cheaper one Haiku 5.5', models.mainModel() === OPUS && models.cheaperModel() === HAIKU && models.currentModel() === OPUS);
await say('hello');
check('an everyday message goes to Opus 5.5 at low effort', last().body.model === OPUS && last().body.output_config.effort === 'low', last().body.model);
check('with the retry on another model', last().body.fallbacks === 'default' && (last().beta ?? '').includes(FALLBACK), `${last().body.fallbacks} ${last().beta}`);
await say('and again');
check('the conversation carries on', last().body.messages.length === 3 && last().body.model === OPUS);
await say('let us think', { mode: 'discuss' });
check('discussion mode goes to Opus 5.5 at medium effort', last().body.model === OPUS && last().body.output_config.effort === 'medium' && last().body.messages.length === 1);
await say('back to plain talk');
check('an everyday line is logged as chat on Opus, with a cost', usageLines().at(-1).purpose === 'chat' && usageLines().at(-1).model === OPUS && usageLines().at(-1).cost > 0);
const opusCost = usageLines().at(-1).cost;

section('picking the cheaper model');
await say('one more on the main model');
const before = last().body.messages.length;
models.chooseModel('cheaper');
check('the choice is kept in data/model.json', chosen().use === 'cheaper' && models.modelChoice() === 'cheaper' && models.currentModel() === HAIKU);
await say('hello again');
check('the next message goes to Haiku 5.5', last().body.model === HAIKU, last().body.model);
check('in a new conversation, with the state and a recap', before > 1 && last().body.messages.length === 1 && JSON.stringify(last().body.messages[0]).includes('<current_state>') && JSON.stringify(last().body.messages[0]).includes('one more on the main model'));
check('without the retry setting, which Haiku does not have', !('fallbacks' in last().body) && !('betas' in last().body) && !(last().beta ?? '').includes(FALLBACK), String(last().beta));
check('the instructions and the tools are the same as before', JSON.stringify(last().body.system) === JSON.stringify(chats()[0].body.system) && JSON.stringify(last().body.tools) === JSON.stringify(chats()[0].body.tools));
await say('and on');
check('that conversation carries on, on Haiku', last().body.messages.length === 3 && last().body.model === HAIKU);
const line = usageLines().at(-1);
const expected = ((line.fresh + line.written1h * 2 + line.written5m * 1.25) * 0.1 + line.read * 0.01 + line.output * 0.5) / 1_000_000;
check('logged at Haiku prices', line.model === HAIKU && near(line.cost, Number(expected.toFixed(5))), `${line.cost} vs ${expected}`);
check('which is far less than the same line on Opus', line.cost > 0 && opusCost / line.cost > 15, `${opusCost} / ${line.cost}`);
await say('think it through', { mode: 'discuss' });
check('discussion mode goes to Haiku too, at medium effort', last().body.model === HAIKU && last().body.output_config.effort === 'medium');
script.push(tool('add_item', { kind: 'task', text: 'Buy flour' }), text('Added.'));
await say('add a task to buy flour', { mode: 'discuss' });
check('a tool call and its follow-up stay on Haiku', chats().slice(-2).every((r) => r.body.model === HAIKU) && store.list().some((item) => item.text === 'Buy flour'));

section('the work outside the conversation follows the choice');
state.writer = { resume: '# Sami Haddad\n## Experience\n- Built a booking API', note: 'I am applying.', gaps: [] };
let wrote = null;
try {
  wrote = await writeApplication({ resume: '# Sami Haddad\n## Experience\n- Built a booking API in Node.js', company: 'Orbita', role: 'Engineer', posting: 'Backend engineer wanted.' });
} catch (error) {
  wrote = error;
}
const writer = requests.filter((r) => r.kind === 'writer').at(-1);
check('an application is written on Haiku, without the retry setting', writer?.body.model === HAIKU && !('fallbacks' in writer.body) && writer.body.output_config.format?.type === 'json_schema', wrote instanceof Error ? wrote.message : '');
check('and logged as such', usageLines().some((l) => l.purpose === 'application' && l.model === HAIKU && l.cost > 0));
const turn = { origin: 'assistant', heard: '', pages: [] };
await runTool('set_job_search', { brief: 'Remote backend roles.', hour: 0 }, turn);
state.report = { jobs: [{ company: 'Kite', role: 'Backend Engineer', url: 'https://jobs.example.com/kite/backend', location: 'Remote', fit: 'Node.js.', gaps: 'None.', posting: 'Backend role.' }] };
await searchJobs();
const search = requests.filter((r) => r.kind === 'search').at(-1);
check('the job search runs on Haiku, without the retry setting, with its web tools', search?.body.model === HAIKU && !('fallbacks' in search.body) && search.body.tools[0].name === 'web_search');
await reviewCheck();
const batch = requests.find((r) => r.kind === 'batch');
check('the nightly review is sent on Haiku', batch?.body.requests[0].params.model === HAIKU, batch?.body.requests[0].params.model);

section('back to the main model');
await say('still on the cheaper one');
models.chooseModel('main');
check('the choice is kept', chosen().use === 'main' && models.currentModel() === OPUS);
await say('hello once more');
check('a new conversation on Opus 5.5, with the retry setting again', last().body.model === OPUS && last().body.messages.length === 1 && last().body.fallbacks === 'default');
models.chooseModel('main');
await say('and again');
check('picking the one already in use changes nothing', last().body.messages.length === 3 && last().body.model === OPUS);
const byFirst = {};
for (const r of chats()) (byFirst[JSON.stringify(r.body.messages[0])] ??= new Set()).add(`${r.body.model} ${r.body.output_config.effort}`);
check('no conversation ever changed model or effort', Object.values(byFirst).every((set) => set.size === 1), `${Object.keys(byFirst).length} conversations`);

section('prices');
check('list prices for the screen', priceOf(OPUS).input === 4 && priceOf(OPUS).output === 20 && priceOf(HAIKU).input === 0.1 && priceOf(HAIKU).output === 0.5 && priceOf('claude-something-else') === null);
const cost = (usage) => spent('chat', { model: HAIKU, usage }).cost;
check('Haiku, a request of ordinary length', near(cost({ input_tokens: 100_000, output_tokens: 1000 }), 0.0105), String(cost({ input_tokens: 100_000, output_tokens: 1000 })));
check('Haiku, a request past 100,000 tokens is billed at the higher prices', near(cost({ input_tokens: 120_000, output_tokens: 1000 }), 0.0625));
check('what was read from the cache counts toward that length', near(cost({ input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 100_000 }), (1000 * 0.5 + 100_000 * 0.05) / 1e6));
check('a model not listed is logged without a cost', spent('chat', { model: 'claude-something-else', usage: { input_tokens: 10, output_tokens: 10 } }).cost === null);

section('other models, named in .env');
process.env.MODEL_CHEAPER = 'claude-sonnet-5-5';
process.env.MODEL_MAIN = ' claude-fable-5-2 ';
check('MODEL_MAIN and MODEL_CHEAPER are read', models.mainModel() === 'claude-fable-5-2' && models.cheaperModel() === 'claude-sonnet-5-5' && models.currentModel() === 'claude-fable-5-2');
models.chooseModel('cheaper');
await say('on another cheaper model');
check('a cheaper model that is not a Haiku keeps the retry setting', last().body.model === 'claude-sonnet-5-5' && last().body.fallbacks === 'default' && last().body.messages.length === 1);
delete process.env.MODEL_CHEAPER;
delete process.env.MODEL_MAIN;
check('the old settings do nothing', (process.env.MODEL_EVERYDAY = 'claude-sonnet-5') && (process.env.MODEL_CAREFUL = 'claude-sonnet-5') && models.mainModel() === OPUS && models.cheaperModel() === HAIKU);

console.log(`\n${failed === 0 ? 'ALL PASS' : `${failed} FAILED`}  (${requests.length} requests captured, none left the machine)`);
process.exit(failed === 0 ? 0 : 1);
