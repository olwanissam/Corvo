import { dayKey } from '../src/core/items.ts';
import type { RateRow } from './tracker.ts';

/**
 * Live exchange rates, so that an amount in pounds is converted at
 * something near the day's rate.
 *
 * The expense tracker keeps its rates in one table and ranks them: one the
 * user typed in, then one fetched from a rate service, then one worked out
 * from a bank statement row that was charged in pounds. Until this was
 * written nothing fetched a rate unless the user pressed that app's "Fetch
 * latest" button, so the worked-out rate was the one in use, and a single
 * odd statement row could put it far off.
 *
 * This asks the same free service that button asks, and stores the answer
 * the way the button does, so both apps convert with the same figure. The
 * service publishes once a day, so it is asked once a day: the first time
 * the finances are read after its next table is out. A rate the user typed
 * in still comes first, by the tracker's own ranking.
 *
 * Rates by Exchange Rate API, https://www.exchangerate-api.com. No key is
 * needed, and nothing about the user is sent.
 */
export const RATES_URL = 'https://open.er-api.com/v6/latest/USD';

/** The currencies always kept, as in the expense tracker. Those of the user's accounts, and any asked for, are added. */
const ALWAYS = ['EGP', 'ILS'];
/** After a fetch that failed, how long before the next one. */
const RETRY_MS = 60 * 60_000;
/** An answer about money is not held up for longer than this by a slow rate service. */
const TIMEOUT_MS = 6000;

export interface NewRate {
  date: string;
  base: 'USD';
  quote: string;
  rate: number;
  source: 'api';
}

/** What this needs of the database. */
export interface RateStore {
  /** The currencies of the user's accounts. */
  currencies(): Promise<string[]>;
  save(rows: NewRate[]): Promise<void>;
}

/** The service's latest table: the day it is for, units of each currency per dollar, and when the next one is due. */
let latest: { date: string; rates: Record<string, number>; nextAt: number } | undefined;
let retryAt = 0;
let busy: Promise<void> | undefined;

/** Forget what was fetched, as after a restart. For the checks. */
export function forgetRates() {
  latest = undefined;
  retryAt = 0;
  busy = undefined;
}

async function fetchTable(now: number, get: typeof fetch) {
  const response = await get(RATES_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`the rate service answered ${response.status}`);
  const body = (await response.json()) as { result?: string; rates?: Record<string, unknown>; time_last_update_unix?: number; time_next_update_unix?: number; 'error-type'?: string };
  if (body.result !== 'success' || !body.rates) throw new Error(`the rate service said ${body['error-type'] ?? 'something other than success'}`);
  const rates: Record<string, number> = {};
  for (const [quote, rate] of Object.entries(body.rates)) if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) rates[quote] = rate;
  const due = typeof body.time_next_update_unix === 'number' ? body.time_next_update_unix * 1000 + 2 * 60_000 : now + 24 * 60 * 60_000;
  latest = {
    date: dayKey(typeof body.time_last_update_unix === 'number' ? new Date(body.time_last_update_unix * 1000) : new Date(now)),
    rates,
    /* Never sooner than the wait after a failure, whatever the service says, so a table that is overdue is not asked for again and again. */
    nextAt: Math.max(due, now + RETRY_MS),
  };
}

/**
 * The stored rates, with today's fetched ones added when they were missing.
 * Never throws and never asks the service more than it has to: with the
 * service or the network down, the rows come back as they were.
 */
export async function freshRates(rows: RateRow[], store: RateStore, wanted: string[] = [], now = Date.now(), get: typeof fetch = fetch): Promise<RateRow[]> {
  const today = dayKey(new Date(now));
  /* A fetched rate is current when it is for today, or for the day of the newest table the service has. */
  const current = (quote: string) => rows.some((row) => row.base === 'USD' && row.quote === quote && row.source === 'api' && (row.date >= today || (latest !== undefined && now < latest.nextAt && row.date >= latest.date)));
  const isCode = (quote: string) => /^[A-Z]{3}$/.test(quote) && quote !== 'USD';
  if ([...ALWAYS, ...wanted].filter(isCode).every(current)) return rows;

  try {
    if ((!latest || now >= latest.nextAt) && now >= retryAt) {
      /* Two answers being put together at once share one request. */
      busy ??= fetchTable(now, get).finally(() => (busy = undefined));
      try {
        await busy;
      } catch (error) {
        retryAt = now + RETRY_MS;
        throw error;
      }
    }
    if (!latest) return rows;
    const table = latest;
    const quotes = [...new Set([...ALWAYS, ...wanted, ...(await store.currencies())])].filter(isCode);
    const added: NewRate[] = quotes
      .filter((quote) => table.rates[quote] !== undefined && !rows.some((row) => row.base === 'USD' && row.quote === quote && row.source === 'api' && row.date >= table.date))
      .map((quote) => ({ date: table.date, base: 'USD', quote, rate: Math.round(table.rates[quote] * 1e6) / 1e6, source: 'api' }));
    if (added.length === 0) return rows;
    /* Used for this answer even if they cannot be stored; the next one tries again. */
    await store.save(added).catch((error) => console.error(`[rates] could not store the day's rates: ${error instanceof Error ? error.message : error}`));
    console.log(`[rates] ${added.map((row) => `${row.rate} ${row.quote}`).join(', ')} to the dollar, for ${table.date}`);
    return [...added.map((row) => ({ ...row, created_at: new Date(now).toISOString() })), ...rows];
  } catch (error) {
    console.error(`[rates] no live rate: ${error instanceof Error ? error.message : error}`);
    return rows;
  }
}
