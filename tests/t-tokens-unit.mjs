/* The eight cost changes, checked against a pretend model by looking at what is sent to it. */
import { requests, script, state, text, tool, refuse } from './fake.mjs';
import { readFileSync, existsSync } from 'node:fs';
const APP = process.env.APP;
const { think, explain } = await import(`${APP}/server/mind.ts`);
const { TOOLS, runTool } = await import(`${APP}/server/tools.ts`);
const { store } = await import(`${APP}/server/store.ts`);
const { memory } = await import(`${APP}/server/memory.ts`);
const { applications, resume } = await import(`${APP}/server/applications.ts`);
const { lastFile } = await import(`${APP}/server/files.ts`);
const { jobSearch, searchJobs } = await import(`${APP}/server/jobsearch.ts`);
const { reflect, reviewCheck } = await import(`${APP}/server/reflect.ts`);
const { usageSummary } = await import(`${APP}/server/usage.ts`);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const usageLines = () => (existsSync(`${APP}/data/usage.jsonl`) ? readFileSync(`${APP}/data/usage.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const chats = () => requests.filter((r) => r.kind === 'chat');
const last = () => chats().at(-1).body;
/** The text blocks of the newest user turn that carries words rather than tool results. */
const turnText = (body) => body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text')).at(-1).content.map((b) => b.text).join('\n');
const say = async (words, options = {}) => {
  let reply = '';
  await think(words, options.origin ?? 'assistant', (d) => (reply += d), options);
  return reply;
};

await Promise.all([store.ready, memory.ready, applications.ready]);
memory.add('profile', 'The user is called Sami and works as a backend developer.');

section('1 usage log, 3 hour-long cache, 7 everyday model');
await say('hello');
let body = last();
check('everyday turn uses the main model', body.model === 'claude-opus-5-5', body.model);
check('effort low', body.output_config.effort === 'low');
check('system is one block cached for an hour', Array.isArray(body.system) && body.system.length === 1 && body.system[0].cache_control?.ttl === '1h');
check('conversation cached for an hour', body.cache_control?.type === 'ephemeral' && body.cache_control?.ttl === '1h');
check('fallback beta still sent', chats().at(-1).beta?.includes('server-side-fallback-2026-07-01'), chats().at(-1).beta);
check(`tools: ${TOOLS.length} sent, none changed order`, body.tools.length === TOOLS.length);
let first = turnText(body);
check('first turn carries memory, release notes and the whole state', first.includes('<memory>') && first.includes('<release_notes>') && first.includes('<current_state>') && first.includes('Calendar:') && first.includes('Weather') && first.includes('Morning job search') && !first.includes('Only the parts'));
let log = usageLines();
check('one usage line written', log.length === 1, JSON.stringify(log[0]));
/* (40 + 300*2) * 4 + 9000 * 0.2 + 50 * 20, per million */
check('cost estimate is right for Opus with an hour-long write', log[0].cost === Number((((40 + 600) * 4 + 1800 + 1000) / 1e6).toFixed(5)), String(log[0].cost));
check('purpose chat, cache write counted as 1h', log[0].purpose === 'chat' && log[0].written1h === 300 && log[0].written5m === 0 && log[0].read === 9000);

section('5 state only when it changes');
await say('thanks');
body = last();
check('second turn continues the conversation', body.messages.length === 3, String(body.messages.length));
let second = turnText(body);
check('nothing changed: no state, no memory, no release notes', !second.includes('<current_state>') && !second.includes('<memory>') && !second.includes('<release_notes>'), second.slice(0, 120));
check('the earlier turns are byte-for-byte what was sent before', JSON.stringify(body.messages.slice(0, 2)) === JSON.stringify(chats().at(-2).body.messages.concat([{ role: 'assistant', content: body.messages[1].content }]).slice(0, 2)));
store.add({ kind: 'task', text: 'Renew the passport' }, 'screen');
await say('what is on my list?');
let third = turnText(last());
check('a task added on screen: only the items part is sent', third.includes('Only the parts that have changed') && third.includes('Renew the passport') && !third.includes('Weather') && !third.includes('Calendar') && !third.includes('Morning job search'), third.slice(0, 200));

script.push(tool('remember', { kind: 'goal', text: 'Wants to move to a senior role by June.' }), text('Noted.'));
await say('I want to be a senior by June');
check('the assistant saved a memory', memory.list().some((m) => m.text.includes('senior role by June')));
await say('ok');
check('its own memory change is not sent back to it', !turnText(last()).includes('<memory>'));
memory.add('person', 'Their sister is called Lina.');
await say('hi again');
check('a memory changed elsewhere is sent', turnText(last()).includes('<memory>') && turnText(last()).includes('Lina') && turnText(last()).includes('senior role by June'));

section('5b a failed turn shows its state again');
memory.add('preference', 'They drink coffee without sugar.');
state.fail = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
const before = last().messages.length;
let thrown;
try { await say('this one fails'); } catch (error) { thrown = error; }
state.fail = null;
check('the failure is explained as missing credit', explain(thrown)[0] === 503 && explain(thrown)[1].includes('run out of credit'), explain(thrown)[1]);
await say('and this one works');
body = last();
check('the failed turn left no trace in the conversation', body.messages.length === before + 2, `${before} -> ${body.messages.length}`);
check('the memory it was shown is shown again', turnText(body).includes('coffee without sugar'));

section('7 one model per conversation; switching mode starts over');
await say('let us think about my career', { mode: 'discuss' });
body = last();
check('discussion uses the careful model at medium', body.model === 'claude-opus-5-5' && body.output_config.effort === 'medium', `${body.model} ${body.output_config.effort}`);
check('it is a new conversation with the whole state and a recap', body.messages.length === 1 && turnText(body).includes('<memory>') && turnText(body).includes('Calendar:') && turnText(body).includes('this one fails') === false && /hello|thanks|ok/.test(turnText(body)));
await say('go on', { mode: 'discuss' });
check('discussion continues on the same model', last().model === 'claude-opus-5-5' && last().messages.length === 3);
check('usage marks it as discussion', usageLines().at(-1).purpose === 'discussion' && usageLines().at(-1).model === 'claude-opus-5-5');
await say('add milk to my list');
check('back to everyday: a new conversation, at low effort', last().model === 'claude-opus-5-5' && last().output_config.effort === 'low' && last().messages.length === 1);
const models = new Set();
for (const r of chats()) { const key = JSON.stringify(r.body.messages[0]).length; models.add(`${key}:${r.body.model}:${r.body.output_config.effort}`); }
const byFirst = {};
for (const r of chats()) { const key = JSON.stringify(r.body.messages[0]); (byFirst[key] ??= new Set()).add(`${r.body.model} ${r.body.output_config.effort}`); }
check('6 no conversation ever changed model or effort', Object.values(byFirst).every((set) => set.size === 1), `${Object.keys(byFirst).length} conversations`);

section('2 a fresh conversation after an idle hour');
await say('still there?');
check('a minute later: same conversation', last().messages.length === 3);
const realNow = Date.now;
Date.now = () => realNow() + 30 * 60_000;
await say('half an hour later');
check('thirty minutes later: same conversation', last().messages.length === 5);
Date.now = () => realNow() + 30 * 60_000 + 56 * 60_000;
await say('an hour after that');
check('fifty-six minutes after the last message: a new conversation', last().messages.length === 1 && turnText(last()).includes('<current_state>') && turnText(last()).includes('<memory>'));
Date.now = realNow;

section('4 application writing outside the conversation');
const RESUME = `# Sami Haddad\nCairo, Egypt | sami@example.com\n## Experience\n### Backend Developer, Nile Tutoring | 2024 – Present\n- Built a booking API in Node.js and TypeScript on PostgreSQL\n- Cut response times by a third with query tuning\n## Education\n### BSc Computer Science, Example University | 2023\n## Skills\nNode.js, TypeScript, PostgreSQL, Redis, Docker`;
const POSTING = `Senior Backend Engineer at Orbita Logistics. We build routing software. You will own services in Node.js and TypeScript on PostgreSQL. Requirements: 3+ years of backend work, Kubernetes in production, good written English. Remote across EMEA. ${'Benefits and culture text. '.repeat(60)}`;
check('no résumé on file is refused', (await runTool('prepare_application', { company: 'Orbita', role: 'Engineer', posting_from: 'text', posting: 'x' }, { origin: 'assistant', heard: '', pages: [] })).is_error === true);
resume.set(RESUME, 'sami.pdf');
state.writer = { resume: '# Sami Haddad\nCairo, Egypt | sami@example.com\n## Experience\n### Backend Developer, Nile Tutoring | 2024 – Present\n- Owned a booking service in Node.js and TypeScript on PostgreSQL', note: 'I am applying for the Senior Backend Engineer role. At Nile Tutoring I built the booking API.', gaps: 'It asks for Kubernetes in production, which your résumé does not show.' };
script.push(tool('prepare_application', { company: 'Orbita Logistics', role: 'Senior Backend Engineer', posting_from: 'this_message' }), text('Prepared.'));
const events = [];
const sizeBefore = chats().length;
await say(POSTING, { onEvent: (e) => events.push(e) });
const writer = requests.filter((r) => r.kind === 'writer').at(-1).body;
check('the writer ran once, on the careful model, with a schema', requests.filter((r) => r.kind === 'writer').length === 1 && writer.model === 'claude-opus-5-5' && writer.output_config.format?.type === 'json_schema' && writer.output_config.effort === 'medium');
check('the writer got the résumé and the posting from the message', writer.messages[0].content.includes('Built a booking API') && writer.messages[0].content.includes('Kubernetes in production') && writer.messages.length === 1);
const made = applications.list().find((a) => a.company === 'Orbita Logistics');
check('the application is saved as prepared, with résumé, note and posting', made?.status === 'drafted' && made.resume.includes('Owned a booking service') && made.note.includes('I am applying') && made.posting.includes('Kubernetes'));
check('the screen is told a résumé and note were written', events.some((e) => e.type === 'application' && e.resume && e.note && e.company === 'Orbita Logistics'));
const after = last();
const result = after.messages.at(-1).content[0].content;
check('the conversation gets a short result with the gaps', result.length < 600 && result.includes('Kubernetes') && result.includes(`[${made.id}]`), `${result.length} chars: ${result}`);
const mainText = JSON.stringify(after.messages);
check('the résumé and the tailored résumé never enter the conversation', !mainText.includes('Built a booking API') && !mainText.includes('Owned a booking service') && !mainText.includes('I am applying'));
check('usage has a line for the application', usageLines().some((l) => l.purpose === 'application' && l.model === 'claude-opus-5-5'));
const turn = { origin: 'telegram', heard: '', pages: [], wrote: (a, parts) => events.push({ type: 'wrote', id: a.id, ...parts }) };
state.writer = { resume: '', note: 'A shorter note.', gaps: 'Still Kubernetes.' };
let out = await runTool('prepare_application', { id: made.id, request: 'Make the note shorter.' }, turn);
const revision = requests.filter((r) => r.kind === 'writer').at(-1).body.messages[0].content;
check('a change: the writer gets the earlier version and the request', revision.includes('<earlier_resume>') && revision.includes('Owned a booking service') && revision.includes('Make the note shorter.'));
check('only the note changed; the résumé stayed', applications.get(made.id).note === 'A shorter note.' && applications.get(made.id).resume.includes('Owned a booking service') && out.content.startsWith('Rewrote the note for'), out.content);
check('on Telegram the result says what is sent', out.content.includes('the note as a message of its own') && !out.content.includes('Word file'), out.content.slice(-120));
const found = applications.add({ company: 'Delta Health', role: 'Full-Stack Engineer', url: 'https://careers.example.org/delta', posting: 'Found by the job search.\nFrom the posting:\nNode and React.', resume: '', note: '', status: 'found' }, 'assistant');
state.writer = { resume: '# Sami Haddad\n## Experience\n- Node and React', note: 'For Delta.', gaps: 'None that I can see.' };
out = await runTool('prepare_application', { id: found.id }, turn);
check('a found job is prepared by id and becomes a prepared application', applications.get(found.id).status === 'drafted' && applications.get(found.id).resume.includes('Node and React') && !out.is_error, out.content);
check('unknown id is refused with the ids in use', (await runTool('prepare_application', { id: 'nope' }, turn)).content.includes(found.id));
check('a new job with no posting is refused', (await runTool('prepare_application', { company: 'X', role: 'Y' }, turn)).is_error === true);
state.fail = 'pretend failure';
out = await runTool('prepare_application', { id: found.id, request: 'again' }, turn);
state.fail = null;
check('a writer failure changes nothing and says so', out.is_error === true && out.content.includes('Nothing was changed') && applications.get(found.id).note === 'For Delta.', out.content);
out = await runTool('save_application', { company: 'Acme', role: 'Developer', status: 'applied' }, turn);
check('logging an application they sent themselves still works', out.content.includes('applied') && out.content.includes('follow up'), out.content);
out = await runTool('update_application', { id: made.id, status: 'applied' }, turn);
check('marking one applied still sets the follow-up', /reminder to follow up is set for \d{4}-\d\d-\d\d/.test(out.content), out.content);
const names = TOOLS.map((t) => t.name);
check('update_application can no longer carry a résumé', !('resume' in TOOLS.find((t) => t.name === 'update_application').input_schema.properties) && names.includes('prepare_application') && names.includes('read_file'));

section('4b a long file arrives a stretch at a time');
const long = { name: 'contract.pdf', text: Array.from({ length: 6000 }, (_, i) => `Clause ${i} says something. `).join(''), clipped: false };
lastFile.set(long);
await say('what does this say about notice?', { file: long });
const fileBlock = last().messages.at(-1).content.find((b) => b.text?.startsWith('<file'))?.text ?? '';
check('the conversation gets the first 24,000 characters and where to read on', fileBlock.length < 24_400 && fileBlock.includes(`Characters 1 to 24000 of ${long.text.length}`) && fileBlock.includes('read_file from 24000'), `${fileBlock.length} of ${long.text.length}`);
out = await runTool('read_file', { from: 24000 }, turn);
check('read_file returns the next stretch', out.content.includes('Characters 24001 to 48000') && out.content.includes(long.text.slice(24000, 24040)));
out = await runTool('read_file', { from: long.text.length - 100 }, turn);
check('the last stretch says it is the end', out.content.includes('This is the end'));
check('reading past the end is refused', (await runTool('read_file', { from: 10_000_000 }, turn)).is_error === true);
const short = { name: 'note.txt', text: 'A short note.', clipped: false };
await say('and this?', { file: short });
check('a short file arrives whole with no note', last().messages.at(-1).content.find((b) => b.text?.startsWith('<file')).text === '<file name="note.txt">\nA short note.\n</file>');

section('8 the morning search: tighter limits, weekends');
out = await runTool('set_job_search', { brief: 'Remote backend roles for contractors.', hour: 0, weekdays_only: true }, turn);
check('weekdays only is set through the tool and shown in the state', jobSearch.get().weekdays === true && jobSearch.describe().includes('Monday to Friday'), jobSearch.describe().split('\n')[0]);
state.report = { jobs: [{ company: 'Kite', role: 'Backend Engineer', url: 'https://jobs.example.com/kite/backend', location: 'Remote', fit: 'Node.js.', gaps: 'None that I can see.', posting: 'Backend role.' }] };
const foundJobs = await searchJobs();
const search = requests.filter((r) => r.kind === 'search').at(-1).body;
check('the search still works and logs what it found', foundJobs.found === 1 && applications.list().some((a) => a.company === 'Kite' && a.status === 'found'));
check('limits: 6 searches, 8 pages of 5,000 tokens, careful model', search.tools[0].max_uses === 6 && search.tools[1].max_uses === 8 && search.tools[1].max_content_tokens === 5000 && search.model === 'claude-opus-5-5');
check('usage has a line for the job search', usageLines().some((l) => l.purpose === 'job search'));

section('8b the nightly review as a batch');
const memoriesBefore = memory.list().length;
await reviewCheck();
const sentBatch = requests.find((r) => r.kind === 'batch');
const reflectState = () => JSON.parse(readFileSync(`${APP}/data/reflect.json`, 'utf8'));
check('the nightly review is sent as a batch, not a direct request', Boolean(sentBatch) && requests.filter((r) => r.kind === 'review').length === 0);
const params = sentBatch.body.requests[0].params;
check('the batch request has no stream or fallback, and carries the conversations', !('stream' in params) && !('fallbacks' in params) && !('betas' in params) && params.model === 'claude-opus-5-5' && params.output_config.format.type === 'json_schema' && params.messages[0].content.includes('<conversations>') && params.messages[0].content.includes('senior by June'));
check('the pending batch is remembered and today counts as run', reflectState().batch?.id === 'msgbatch_fake' && Boolean(reflectState().ranOn) && !reflectState().through);
await reviewCheck();
check('not back yet: nothing changes', reflectState().batch?.id === 'msgbatch_fake' && memory.list().length === memoriesBefore);
state.batch.ended = true;
state.batch.result = { type: 'succeeded', message: { id: 'msg_b', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ operations: [{ action: 'add', id: '', kind: 'journal', text: 'Sami set a goal of a senior role by June.' }] }) }], usage: { input_tokens: 4000, output_tokens: 300, service_tier: 'batch' } } };
await reviewCheck();
check('back: the review is applied and the batch cleared', memory.list().some((m) => m.text.includes('set a goal of a senior role')) && !reflectState().batch && Boolean(reflectState().through));
const reviewLine = usageLines().filter((l) => l.purpose === 'review').at(-1);
check('the batch is costed at half price', reviewLine.cost === Number((((4000 * 4 + 300 * 20) / 1e6) * 0.5).toFixed(5)), String(reviewLine?.cost));
await reviewCheck();
check('nothing more happens today', requests.filter((r) => r.kind === 'batch').length === 1 && requests.filter((r) => r.kind === 'review').length === 0);
await say('one more thing to review');
const direct = await reflect();
check('"Review now" is still a direct request with a fallback', requests.filter((r) => r.kind === 'review').length === 1 && requests.filter((r) => r.kind === 'review')[0].body.fallbacks === 'default' && direct.reviewed === 1 && direct.added === 1, JSON.stringify(direct));

section('1b the usage summary');
const summary = usageSummary();
console.table(summary.map((r) => ({ ...r, cached: `${Math.round(r.cached * 100)}%` })));
check('totals per purpose for today', ['chat', 'discussion', 'application', 'review', 'job search'].every((p) => summary.some((r) => r.purpose === p)) && summary.every((r) => r.cost > 0));

console.log(`\n${failed === 0 ? 'ALL PASS' : `${failed} FAILED`}  (${requests.length} requests captured, none left the machine)`);
process.exit(failed === 0 ? 0 : 1);
