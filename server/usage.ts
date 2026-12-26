import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey } from '../src/core/items.ts';

/**
 * What each request to the model cost. One line per request is appended to
 * data/usage.jsonl: how many tokens went in fresh, were written to the
 * cache, were read back from it, and came out, with an estimate in dollars.
 * `npm run usage` prints the last two weeks, the Usage screen shows a month,
 * and the assistant reads the same log as text through its get_usage tool.
 */

const FILE = fileURLToPath(new URL('../data/usage.jsonl', import.meta.url));

/** What the request was for. */
export type Purpose = 'chat' | 'discussion' | 'application' | 'review' | 'job search' | 'opener' | 'key points' | 'search';

/** Dollars per million tokens: fresh input, output, read from the cache. */
const PRICES: Record<string, [number, number, number]> = {
  'claude-fable-5-2': [8, 40, 0.2],
  'claude-fable-5-1': [10, 50, 1],
  'claude-fable-5': [10, 50, 1],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25, 0.5],
  'claude-opus-4-8': [5, 25, 0.5],
  'claude-opus-4-7': [5, 25, 0.5],
  'claude-opus-4-6': [5, 25, 0.5],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
  'claude-sonnet-4-6': [3, 15, 0.3],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};
/** A model that charges more for a long request: past this many tokens sent, the whole request is billed at these prices instead. */
const LONG: Record<string, { over: number; prices: [number, number, number] }> = {
  'claude-haiku-5-5': { over: 100_000, prices: [0.5, 2.5, 0.05] },
};
/** A model's list price per million tokens in and out, for a request of ordinary length. Null when it is not listed here. */
export const priceOf = (model: string) => (PRICES[model] ? { input: PRICES[model][0], output: PRICES[model][1] } : null);
/** Writing to the cache costs more than plain input: by this much for five minutes, and for an hour. */
const WRITE_5M = 1.25;
const WRITE_1H = 2;
const PER_WEB_SEARCH = 0.01;

/** What a request of this length is charged per million tokens on its model; undefined for a model not listed here. */
const pricesFor = (entry: Pick<Spend, 'model' | 'fresh' | 'written5m' | 'written1h' | 'read'>) => {
  const long = LONG[entry.model];
  return long && entry.fresh + entry.written5m + entry.written1h + entry.read > long.over ? long.prices : PRICES[entry.model];
};

export interface Spend {
  at: string;
  purpose: Purpose;
  model: string;
  /** Input tokens that were neither read from the cache nor written to it. */
  fresh: number;
  /** Input tokens written to the cache, to last five minutes and an hour. */
  written5m: number;
  written1h: number;
  /** Input tokens read back from the cache. */
  read: number;
  output: number;
  searches: number;
  fetches: number;
  /** Estimated dollars; null for a model whose prices are not listed here. */
  cost: number | null;
}

/** The part of a response this needs; both the beta and the plain message types fit. */
interface Answer {
  model: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
    cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } | null;
    server_tool_use?: { web_search_requests?: number | null; web_fetch_requests?: number | null } | null;
  };
}

/** Record what one response cost. A batch request is billed at half price. Never throws. */
export function spent(purpose: Purpose, answer: Answer, batch = false): Spend {
  const { usage } = answer;
  const written1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const written5m = usage.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (usage.cache_creation_input_tokens ?? 0) - written1h);
  const entry: Spend = {
    at: new Date().toISOString(),
    purpose,
    model: answer.model,
    fresh: usage.input_tokens,
    written5m,
    written1h,
    read: usage.cache_read_input_tokens ?? 0,
    output: usage.output_tokens,
    searches: usage.server_tool_use?.web_search_requests ?? 0,
    fetches: usage.server_tool_use?.web_fetch_requests ?? 0,
    cost: null,
  };
  const price = pricesFor(entry);
  if (price) {
    const [input, output, read] = price;
    const tokens = (entry.fresh + entry.written5m * WRITE_5M + entry.written1h * WRITE_1H) * input + entry.read * read + entry.output * output;
    entry.cost = Number(((tokens / 1_000_000) * (batch ? 0.5 : 1) + entry.searches * PER_WEB_SEARCH).toFixed(5));
  }
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    appendFileSync(FILE, `${JSON.stringify(entry)}\n`);
  } catch (error) {
    console.error('[usage]', error);
  }
  /* The day's total is kept in step, and whoever watches the spending is told. Neither may spoil the request that was just paid for. */
  try {
    const day = dayKey(new Date(entry.at));
    if (running?.day === day) running.total += entry.cost ?? 0;
    for (const watcher of watchers) watcher(entry);
  } catch (error) {
    console.error('[usage]', error);
  }
  return entry;
}

/** The day's spending so far, added up from the log once and kept in step from then on. */
let running: { day: string; total: number } | undefined;
const watchers = new Set<(entry: Spend) => void>();

/** Be told of every request as it is recorded. */
export function onSpend(watcher: (entry: Spend) => void) {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

/** Dollars spent on the model today, on the user's clock. */
export function spentToday(now = new Date()): number {
  const day = dayKey(now);
  if (running?.day !== day) running = { day, total: readLog().reduce((sum, entry) => (dayKey(new Date(entry.at)) === day ? sum + (entry.cost ?? 0) : sum), 0) };
  return Number(running.total.toFixed(5));
}

export interface UsageRow {
  day: string;
  purpose: Purpose;
  requests: number;
  /** All input tokens, however they were billed. */
  input: number;
  /** The share of the input that was read from the cache, 0 to 1. */
  cached: number;
  output: number;
  searches: number;
  cost: number;
}

/** Every request on record, oldest first. Empty when nothing has been recorded yet. */
function readLog(): Spend[] {
  try {
    return readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Spend);
  } catch {
    return [];
  }
}

/** Totals per day and purpose for the last `days` days, newest day first. */
export function usageSummary(days = 14): UsageRow[] {
  const lines = readLog();
  const since = new Date();
  since.setDate(since.getDate() - days + 1);
  const first = dayKey(since);
  const rows = new Map<string, UsageRow & { read: number }>();
  for (const entry of lines) {
    const day = dayKey(new Date(entry.at));
    if (day < first) continue;
    const key = `${day} ${entry.purpose}`;
    const row = rows.get(key) ?? { day, purpose: entry.purpose, requests: 0, input: 0, cached: 0, output: 0, searches: 0, cost: 0, read: 0 };
    row.requests++;
    row.input += entry.fresh + entry.written5m + entry.written1h + entry.read;
    row.read += entry.read;
    row.output += entry.output;
    row.searches += entry.searches;
    row.cost += entry.cost ?? 0;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map(({ read, ...row }) => ({ ...row, cached: row.input ? read / row.input : 0, cost: Number(row.cost.toFixed(4)) }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.cost - a.cost);
}

/** How each purpose is named when the figures are put into words. */
const PURPOSE_NAMES: Record<Purpose, string> = {
  chat: 'everyday conversation',
  discussion: 'discussion mode',
  application: 'writing job applications',
  review: 'the nightly review of the memory',
  'job search': 'the morning job search',
  opener: 'speaking first when the user comes back',
  'key points': 'picking the key points of finished conversations',
  search: 'web searches handed to a model of their own',
};

const money = (cost: number) => (cost > 0 && cost < 0.005 ? 'under $0.01' : `$${cost.toFixed(2)}`);
const count = (value: number) => Math.round(value).toLocaleString('en-US');
const requestsOf = (many: number) => `${count(many)} ${many === 1 ? 'request' : 'requests'}`;

/** The most days the report looks back over, and the most it lists one by one. */
const REPORT_MOST_DAYS = 90;
const REPORT_DAYS_LISTED = 14;

/**
 * The log put into words for the assistant: what the model cost today,
 * yesterday, this week, this month and over the last `days` days, what that
 * went on, how it splits between the kinds of token, and day by day. Costs are
 * the estimates made when each request was logged.
 */
export function usageReport(days = 30, now = new Date()): string {
  const span = Math.min(REPORT_MOST_DAYS, Math.max(1, Math.round(Number(days)) || 30));
  const log = readLog().map((entry) => ({ ...entry, day: dayKey(new Date(entry.at)) }));
  if (log.length === 0) return 'Nothing is on record yet. Every request to the model is logged from the first one, so there will be figures after the next reply.';

  const today = dayKey(now);
  const back = (by: number) => {
    const day = new Date(now);
    day.setDate(day.getDate() - by);
    return dayKey(day);
  };
  type Logged = (typeof log)[number];
  const sum = (entries: Logged[]) => entries.reduce((total, entry) => total + (entry.cost ?? 0), 0);
  const line = (entries: Logged[]) => (entries.length === 0 ? 'nothing' : `${money(sum(entries))} in ${requestsOf(entries.length)}`);
  const groups = <Key extends string>(entries: Logged[], key: (entry: Logged) => Key) => {
    const found = new Map<Key, Logged[]>();
    for (const entry of entries) found.set(key(entry), [...(found.get(key(entry)) ?? []), entry]);
    return [...found.entries()].sort((a, b) => sum(b[1]) - sum(a[1]));
  };

  const period = log.filter((entry) => entry.day >= back(span - 1) && entry.day <= today);
  const month = today.slice(0, 7);
  const firstDay = log.reduce((first, entry) => (entry.day < first ? entry.day : first), log[0].day);
  const out = [
    'Estimates from list prices, worked out as each request was made. The actual bill and the credit left on the account are in the Anthropic Console and cannot be seen from here. Only requests to the model are counted: a hosted voice, if one is used, is not.',
    '',
    `Today, ${today}: ${line(log.filter((entry) => entry.day === today))}.`,
    `Yesterday: ${line(log.filter((entry) => entry.day === back(1)))}.`,
    `The last 7 days: ${line(log.filter((entry) => entry.day >= back(6) && entry.day <= today))}.`,
    `This month so far (${month}): ${line(log.filter((entry) => entry.day.startsWith(month)))}.`,
    ...(span === 1 ? [] : [`The last ${span} days: ${line(period)}${period.length > 0 ? `, on ${new Set(period.map((entry) => entry.day)).size} of those days` : ''}.`]),
    `The log begins on ${firstDay}.`,
  ];
  const within = span === 1 ? 'today' : `over the last ${span} days`;
  if (period.length === 0) return out.join('\n');

  const total = sum(period);
  const share = (cost: number) => (total > 0 ? `, ${Math.round((cost / total) * 100)}% of the total` : '');
  out.push('', `What it went on, ${within}:`);
  for (const [purpose, entries] of groups(period, (entry) => entry.purpose)) {
    const sent = entries.reduce((tokens, entry) => tokens + entry.fresh + entry.written5m + entry.written1h + entry.read, 0);
    const read = entries.reduce((tokens, entry) => tokens + entry.read, 0);
    const searches = entries.reduce((many, entry) => many + entry.searches, 0);
    out.push(
      `- ${PURPOSE_NAMES[purpose] ?? purpose}: ${money(sum(entries))}${share(sum(entries))}, ${requestsOf(entries.length)}, ${count(sent)} tokens sent (${sent ? Math.round((read / sent) * 100) : 0}% of them read from the cache) and ${count(entries.reduce((tokens, entry) => tokens + entry.output, 0))} tokens of reply${searches > 0 ? `, ${count(searches)} web ${searches === 1 ? 'search' : 'searches'}` : ''}.`,
    );
  }

  /* Where the money goes within a request. Each part is scaled to the cost that was logged, which covers a half-price batch. */
  const parts = { written: 0, read: 0, fresh: 0, output: 0, searches: 0 };
  for (const entry of period) {
    const price = pricesFor(entry);
    if (!price || entry.cost === null) continue;
    const [input, output, read] = price;
    const raw = { written: (entry.written5m * WRITE_5M + entry.written1h * WRITE_1H) * input, read: entry.read * read, fresh: entry.fresh * input, output: entry.output * output };
    const all = raw.written + raw.read + raw.fresh + raw.output;
    const searches = Math.min(entry.cost, entry.searches * PER_WEB_SEARCH);
    const scale = all > 0 ? (entry.cost - searches) / all : 0;
    parts.written += raw.written * scale;
    parts.read += raw.read * scale;
    parts.fresh += raw.fresh * scale;
    parts.output += raw.output * scale;
    parts.searches += searches;
  }
  if (total > 0) {
    out.push(
      '',
      `How that splits: ${money(parts.written)} on writing a conversation to the cache, all of it when one starts or starts over and each new message after that; ${money(parts.read)} on reading it back from the cache with each message; ${money(parts.fresh)} on input that was not cached; ${money(parts.output)} on the replies; ${money(parts.searches)} on web searches.`,
    );
  }

  const models = groups(period, (entry) => entry.model);
  if (models.length > 1) out.push('', `By model, ${within}: ${models.map(([model, entries]) => `${model} ${line(entries)}`).join('; ')}.`);
  if (period.some((entry) => entry.cost === null)) out.push('', 'Some requests went to a model whose prices are not listed, so they are counted as requests and not as cost.');

  const listed = groups(period, (entry) => entry.day).sort((a, b) => b[0].localeCompare(a[0]));
  out.push('', listed.length > REPORT_DAYS_LISTED ? `Day by day, the latest ${REPORT_DAYS_LISTED} with any use:` : 'Day by day:');
  for (const [day, entries] of listed.slice(0, REPORT_DAYS_LISTED)) {
    out.push(`- ${day}: ${money(sum(entries))}. ${groups(entries, (entry) => entry.purpose).map(([purpose, mine]) => `${PURPOSE_NAMES[purpose] ?? purpose} ${line(mine)}`).join('; ')}.`);
  }
  return out.join('\n');
}

/* Run directly (npm run usage): print the summary as a table. */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = usageSummary(Number(process.argv[2]) || 14);
  if (rows.length === 0) console.log('Nothing recorded yet. Usage is logged from the first request after this was added.');
  else {
    const number = (value: number) => value.toLocaleString('en-US');
    console.table(
      rows.map((row) => ({
        day: row.day,
        for: row.purpose,
        requests: row.requests,
        'input tokens': number(row.input),
        'from cache': `${Math.round(row.cached * 100)}%`,
        'output tokens': number(row.output),
        searches: row.searches,
        'est. cost': `$${row.cost.toFixed(3)}`,
      })),
    );
    console.log(`Total: about $${rows.reduce((sum, row) => sum + row.cost, 0).toFixed(2)}. Estimates from list prices; the Anthropic Console has the bill.`);
  }
}
