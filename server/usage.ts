import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey } from '../src/core/items.ts';

/**
 * What each request to the model cost. One line per request is appended to
 * data/usage.jsonl: how many tokens went in fresh, were written to the
 * cache, were read back from it, and came out, with an estimate in dollars.
 * `npm run usage` prints the last two weeks.
 */

const FILE = fileURLToPath(new URL('../data/usage.jsonl', import.meta.url));

/** What the request was for. */
export type Purpose = 'chat' | 'discussion' | 'application' | 'review' | 'job search';

/** Dollars per million tokens: fresh input, output, read from the cache. */
const PRICES: Record<string, [number, number, number]> = {
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-opus-4-8': [5, 25, 0.5],
  'claude-sonnet-5': [2, 10, 0.2],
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
  const long = LONG[answer.model];
  const price = long && entry.fresh + entry.written5m + entry.written1h + entry.read > long.over ? long.prices : PRICES[answer.model];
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
  return entry;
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

/** Totals per day and purpose for the last `days` days, newest day first. */
export function usageSummary(days = 14): UsageRow[] {
  let lines: Spend[] = [];
  try {
    lines = readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Spend);
  } catch {
    /* Nothing recorded yet. */
  }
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
