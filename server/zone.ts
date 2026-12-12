import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The user's time zone. This server may run on a machine set to another
 * zone (a server on UTC, say), and "today", "3 pm" and the time stamped on
 * each message must all mean the user's own clock. The zone comes from the
 * TIMEZONE setting if there is one, otherwise from the user's browser, which
 * reports it when the page opens; it is remembered for Telegram's sake.
 */

const FILE = fileURLToPath(new URL('../data/zone.txt', import.meta.url));

const valid = (zone: unknown): zone is string => {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

function apply(zone: string) {
  if (process.env.TZ === zone) return;
  /* Node re-reads TZ whenever it is assigned, so dates switch over at once. */
  process.env.TZ = zone;
  console.log(`[zone] using ${zone}`);
}

/** Called when the browser says which zone the user is in. A TIMEZONE setting wins over it. */
export function adoptZone(zone: unknown) {
  if (!valid(zone) || valid(process.env.TIMEZONE)) return;
  apply(zone);
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, zone);
  } catch (error) {
    console.error('[zone]', error);
  }
}

/** Set the zone at startup from the setting or from what was remembered. */
export function restoreZone() {
  if (valid(process.env.TIMEZONE)) return apply(process.env.TIMEZONE);
  try {
    const remembered = readFileSync(FILE, 'utf8').trim();
    if (valid(remembered)) apply(remembered);
  } catch {
    /* Nothing remembered yet: the machine's own zone stands until a browser reports one. */
  }
}
