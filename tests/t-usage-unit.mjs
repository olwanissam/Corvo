/* The usage figures put into words for the assistant, and the tool that hands them over. A pretend model; nothing leaves the machine. */
import { requests, script, text, tool } from './fake.mjs';
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
const APP = process.env.APP;
const { think } = await import(`${APP}/server/mind.ts`);
const models = await import(`${APP}/server/models.ts`);
const { usageReport, usageSummary } = await import(`${APP}/server/usage.ts`);
const { runTool, TOOLS } = await import(`${APP}/server/tools.ts`);
const SYSTEM_PROMPT = (await import(`${APP}/server/persona.ts`)).instructions();
const { dayKey } = await import(`${APP}/src/core/items.ts`);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const FILE = `${APP}/data/usage.jsonl`;
const OPUS = 'claude-opus-5-5';
const HAIKU = 'claude-haiku-5-5';
const now = new Date();
const at = (daysAgo) => {
  const day = new Date(now);
  day.setDate(day.getDate() - daysAgo);
  day.setHours(12, 0, 0, 0);
  return day;
};
const entry = (daysAgo, purpose, model, tokens, cost) => ({ at: at(daysAgo).toISOString(), purpose, model, fresh: 0, written5m: 0, written1h: 0, read: 0, output: 0, searches: 0, fetches: 0, ...tokens, cost });
const write = (entries) => {
  mkdirSync(`${APP}/data`, { recursive: true });
  writeFileSync(FILE, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''));
};
const has = (words, piece) => words.includes(piece);
const lineWith = (words, piece) => words.split('\n').find((l) => l.includes(piece)) ?? '';

section('nothing on record');
check('no log yet is said plainly', !existsSync(FILE) && has(usageReport(), 'Nothing is on record yet'));

section('a log with a bit of everything');
const LOG = [
  entry(100, 'chat', OPUS, { fresh: 100000, output: 30000 }, 1.0),
  entry(40, 'application', OPUS, { fresh: 10000, output: 5000 }, 0.14),
  entry(10, 'job search', OPUS, { fresh: 20000, output: 2000, searches: 5 }, 0.17),
  entry(3, 'review', OPUS, { fresh: 10000, output: 1000 }, 0.03), // a batch: half price
  entry(2, 'chat', 'claude-test-9', { fresh: 4000, output: 100 }, null),
  entry(1, 'chat', HAIKU, { fresh: 100, written1h: 30000, output: 500 }, 0.00626),
  entry(0, 'discussion', OPUS, { fresh: 1000, written1h: 30000, read: 200000, output: 2000, searches: 1 }, 0.334),
  entry(0, 'chat', OPUS, { fresh: 500, read: 30000, output: 300 }, 0.014),
];
write(LOG);
const report = usageReport(30, now);
console.log(report.split('\n').map((l) => `    | ${l}`).join('\n'));
const today = dayKey(now);
check('today', has(report, `Today, ${today}: $0.35 in 2 requests.`), lineWith(report, 'Today'));
check('yesterday', has(report, 'Yesterday: $0.01 in 1 request.'), lineWith(report, 'Yesterday'));
check('the last 7 days', has(report, 'The last 7 days: $0.38 in 5 requests.'), lineWith(report, 'last 7'));
const month = today.slice(0, 7);
const inMonth = LOG.filter((e) => dayKey(new Date(e.at)).startsWith(month));
const monthSum = inMonth.reduce((t, e) => t + (e.cost ?? 0), 0);
check('this month so far', has(report, `This month so far (${month}): $${monthSum.toFixed(2)} in ${inMonth.length} ${inMonth.length === 1 ? 'request' : 'requests'}.`), lineWith(report, 'This month'));
check('the last 30 days, and on how many of them', has(report, 'The last 30 days: $0.55 in 6 requests, on 5 of those days.'), lineWith(report, 'last 30'));
check('where the log begins', has(report, `The log begins on ${dayKey(at(100))}.`));
check('says these are estimates, and that the balance cannot be seen', has(report, 'Estimates from list prices') && has(report, 'credit left on the account') && has(report, 'cannot be seen from here'));

const purposes = report.split('\n').filter((l) => l.startsWith('- ') && !/^- \d{4}-/.test(l));
check('one line per purpose, the dearest first', purposes.length === 4 && purposes[0].startsWith('- discussion mode') && purposes[1].startsWith('- the morning job search') && purposes[2].startsWith('- the nightly review') && purposes[3].startsWith('- everyday conversation'), purposes.map((l) => l.slice(0, 30)).join(' | '));
check('discussion: cost, share, requests, tokens, cache share, search', purposes[0] === '- discussion mode: $0.33, 60% of the total, 1 request, 231,000 tokens sent (87% of them read from the cache) and 2,000 tokens of reply, 1 web search.', purposes[0]);
check('the job search counts its searches', has(purposes[1], '$0.17, 31% of the total, 1 request, 20,000 tokens sent (0% of them read from the cache) and 2,000 tokens of reply, 5 web searches.'), purposes[1]);
check('everyday conversation adds up across models, the unpriced one counted as a request', has(purposes[3], '$0.02, 4% of the total, 3 requests'), purposes[3]);
check('the old application is outside thirty days', !has(report, 'writing job applications'));

const split = lineWith(report, 'How that splits');
check('the split: writing to the cache', has(split, '$0.25 on writing a conversation to the cache'), split);
check('the split: reading, other input, replies, searches', has(split, '$0.05 on reading it back') && has(split, '$0.11 on input that was not cached') && has(split, '$0.10 on the replies') && has(split, '$0.06 on web searches'), split);
check('by model', has(report, `By model, over the last 30 days: ${OPUS} $0.55 in 4 requests; ${HAIKU} $0.01 in 1 request; claude-test-9 $0.00 in 1 request.`), lineWith(report, 'By model'));
check('an unpriced model is owned up to', has(report, 'whose prices are not listed'));
const days = report.split('\n').filter((l) => /^- \d{4}-/.test(l));
check('day by day, newest first', days.length === 5 && days[0].startsWith(`- ${today}: $0.35. discussion mode $0.33 in 1 request; everyday conversation $0.01 in 1 request.`) && days[4].startsWith(`- ${dayKey(at(10))}: $0.17.`), days.join(' | '));
check('the screen and the words agree on the total', Math.abs(usageSummary(30).reduce((t, r) => t + r.cost, 0) - 0.55426) < 1e-4);

section('other spans');
const ninety = usageReport(90, now);
check('ninety days reaches the application', has(ninety, 'The last 90 days: $0.69 in 7 requests, on 6 of those days.') && has(ninety, '- writing job applications: $0.14'), lineWith(ninety, 'last 90'));
check('and no further, however much is asked for', usageReport(500, now) === ninety && !has(ninety, '$1.69'));
check('nothing sensible asked for means thirty', usageReport(0, now) === report && usageReport(Number.NaN, now) === report);
const one = usageReport(1, now);
check('one day is today only, in plain words', !has(one, 'The last 1 days') && has(one, 'What it went on, today:') && one.split('\n').filter((l) => /^- \d{4}-/.test(l)).length === 1 && !has(one, 'By model'), one.split('\n').slice(2, 9).join(' | '));
write(LOG.filter((e) => new Date(e.at) < at(5)));
const quiet = usageReport(3, now);
check('a span with nothing in it stops at the totals', has(quiet, 'The last 3 days: nothing.') && has(quiet, 'Today, ') && has(quiet, ': nothing.') && !has(quiet, 'What it went on') && !has(quiet, 'Day by day'), quiet.split('\n').slice(2).join(' | '));
write(Array.from({ length: 20 }, (_, i) => entry(i, 'chat', OPUS, { fresh: 1000, output: 100 }, 0.006)));
const long = usageReport(30, now);
check('at most fourteen days are listed one by one', has(long, 'Day by day, the latest 14 with any use:') && long.split('\n').filter((l) => /^- \d{4}-/.test(l)).length === 14 && has(long, 'on 20 of those days'));
check('a single model is not broken out', !has(long, 'By model'));

section('the tool');
write(LOG);
const turn = { origin: 'assistant', pages: [] };
const spec = TOOLS.find((t) => t.name === 'get_usage');
check('get_usage is among the tools, with days optional', !!spec && spec.input_schema.properties.days.type === 'integer' && !spec.input_schema.required?.length);
check('no tool lost its place: every name is still there once', new Set(TOOLS.map((t) => t.name)).size === TOOLS.length && TOOLS.some((t) => t.name === 'get_guitar') && TOOLS.some((t) => t.name === 'set_idea'));
let got = await runTool('get_usage', {}, turn);
check('it answers with the model in use first', !got.is_error && got.content.startsWith(`You are thinking with ${OPUS} ($4 in and $20 out per million tokens), the main one of the two models. The other, the cheaper one, is ${HAIKU} ($0.10 in and $0.50 out per million tokens).`), got.content.slice(0, 220));
check('then the figures', has(got.content, 'The last 30 days: $0.55 in 6 requests') && has(got.content, 'How that splits'));
got = await runTool('get_usage', { days: 7 }, turn);
/* The breakdown alone: the line about the models before it names every kind of work. */
check('days narrows the breakdown', has(got.content, 'What it went on, over the last 7 days:') && !has(got.content.split('What it went on')[1], 'the morning job search'));
got = await runTool('get_usage', { days: 'lots' }, turn);
check('a muddled days falls back to thirty', !got.is_error && has(got.content, 'The last 30 days'));
models.chooseModel('cheaper');
got = await runTool('get_usage', {}, turn);
check('after the switch it names the cheaper one as in use', got.content.startsWith(`You are thinking with ${HAIKU} ($0.10 in and $0.50 out per million tokens), the cheaper one of the two models. The other, the main one, is ${OPUS} ($4 in and $20 out`), got.content.slice(0, 200));
process.env.MODEL_CHEAPER = 'claude-test-9';
got = await runTool('get_usage', {}, turn);
check('a model with no listed price says so', has(got.content, 'claude-test-9 (at a price that is not listed here)'), got.content.slice(0, 120));
delete process.env.MODEL_CHEAPER;
models.chooseModel('main');
got = await runTool('get_usage', {}, { origin: 'telegram', pages: [] });
check('it works from Telegram, where there is no screen', !got.is_error && has(got.content, 'Today, '));

section('in a conversation');
const chats = () => requests.filter((r) => r.kind === 'chat');
script.push(tool('get_usage', {}), text('About thirty five cents today, nearly all of it discussion mode.'));
let reply = '';
await think('how much have you cost me today?', 'assistant', (d) => (reply += d), {});
const sent = chats().at(-1).body;
const result = sent.messages.at(-1).content.find((b) => b.type === 'tool_result');
const resultText = typeof result?.content === 'string' ? result.content : (result?.content ?? []).map((b) => b.text ?? '').join('');
check('the model is offered the tool', chats()[0].body.tools.some((t) => t.name === 'get_usage'));
check('its call comes back with the figures', has(resultText, 'You are thinking with') && has(resultText, `Today, ${today}:`), resultText.slice(0, 120));
check('and the reply reaches the user', has(reply, 'thirty five cents'), reply);
const logged = readFileSync(FILE, 'utf8').split('\n').filter(Boolean).length;
check('those two requests were logged like any other', logged === LOG.length + 2, String(logged));
check('reading the figures changed nothing else in the log', has(usageReport(30, new Date()), 'everyday conversation'));

section('what he is told about himself');
check('the instructions no longer deny the training log', !has(SYSTEM_PROMPT, 'diet or fitness data') && has(SYSTEM_PROMPT, 'their training, cardio and weight you do have'));

console.log(`\n${failed === 0 ? 'ALL PASS' : `${failed} FAILED`}  (${requests.length} requests captured, none left the machine)`);
process.exit(failed === 0 ? 0 : 1);
