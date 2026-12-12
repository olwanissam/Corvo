import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PastExchange } from '../src/core/items.ts';
import { check, cloud, cloudConfigured } from './cloud.ts';

/**
 * A permanent record of everything said to the assistant and everything it
 * answered. It is always appended to a local file, one JSON object per line,
 * oldest first, and also stored in the companion_exchanges table when the
 * cloud is configured. The history screen, the recap a fresh conversation
 * starts with, the search over past conversations and the nightly review
 * all read from it.
 */

const TABLE = 'companion_exchanges';

const FILE = fileURLToPath(new URL('../data/transcript.jsonl', import.meta.url));

export interface Exchange {
  /** ISO timestamp of when the user's words arrived. */
  at: string;
  /** Which channel they came through. */
  channel: 'chat' | 'telegram';
  /** What the user said or typed; for speech, the transcription; for a file, a note naming it. */
  heard: string;
  /** Set when `heard` is the transcription of a recording. */
  voice?: boolean;
  /** What the assistant answered. Empty if it failed before answering. */
  said: string;
  /** Tool calls it made while answering, in order. */
  did: { tool: string; input: unknown; result: string; failed?: boolean }[];
  /** Set when the exchange did not finish normally. */
  problem?: string;
}

const toRow = (exchange: Exchange) => ({ ...exchange, voice: exchange.voice ?? false, problem: exchange.problem ?? null });

export function record(exchange: Exchange) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    appendFileSync(FILE, `${JSON.stringify(exchange)}\n`);
  } catch (error) {
    console.error('[transcript]', error);
  }
  void upload([exchange]);
}

async function upload(exchanges: Exchange[]) {
  try {
    const db = await cloud();
    if (db && exchanges.length > 0) check(await db.from(TABLE).insert(exchanges.map(toRow)));
  } catch (error) {
    console.error('[transcript] kept locally only:', error instanceof Error ? error.message : error);
  }
}

const readLocal = (): Exchange[] => {
  try {
    return readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Exchange);
  } catch {
    return [];
  }
};

/**
 * Past exchanges, newest first, from the cloud when it is reachable and the
 * local file otherwise. `before` (an ISO time) pages back through older ones.
 */
export async function history(before?: string, limit = 200): Promise<PastExchange[]> {
  let rows: Exchange[] | undefined;
  try {
    const db = await cloud();
    if (db) {
      let query = db.from(TABLE).select('at, channel, voice, heard, said, did, problem');
      if (before) query = query.lt('at', before);
      rows = check(await query.order('at', { ascending: false }).limit(limit)) as Exchange[];
    }
  } catch (error) {
    console.error('[transcript] reading the local copy:', error instanceof Error ? error.message : error);
  }
  rows ??= readLocal()
    .filter((exchange) => !before || Date.parse(exchange.at) < Date.parse(before))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);

  /* Tool results can be long and are of no use on screen. */
  return rows.map((row) => ({
    at: new Date(row.at).toISOString(),
    channel: row.channel,
    voice: row.voice === true,
    heard: row.heard,
    said: row.said,
    did: (row.did ?? []).map(({ tool, input, failed }) => ({ tool, input, ...(failed && { failed }) })),
    ...(row.problem && { problem: row.problem }),
  }));
}

/** At startup, send up whatever is in the local file but not in the cloud: older history, or uploads that failed. */
async function backfill() {
  if (!cloudConfigured()) return;
  try {
    const local = readLocal();
    if (local.length === 0) return;
    const db = (await cloud())!;
    const stored = new Set<number>();
    for (let from = 0; ; from += 1000) {
      const rows = check(await db.from(TABLE).select('at').order('at').range(from, from + 999)) as { at: string }[];
      for (const row of rows) stored.add(Date.parse(row.at));
      if (rows.length < 1000) break;
    }
    const missing = local.filter((exchange) => !stored.has(Date.parse(exchange.at)));
    if (missing.length > 0) {
      await upload(missing);
      console.log(`[transcript] sent ${missing.length} earlier exchanges to the cloud`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[transcript]', error instanceof Error ? error.message : error);
    }
  }
}

/* The dev server re-runs this file whenever server code changes; one backfill per process is enough, and two at once would upload twice. */
const once = globalThis as { companionBackfilled?: boolean };
if (!once.companionBackfilled) {
  once.companionBackfilled = true;
  void backfill();
}
