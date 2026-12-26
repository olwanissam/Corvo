import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey } from '../src/core/items.ts';
import { settings } from './settings.ts';
import { onSpend, spentToday } from './usage.ts';

/**
 * The daily spending limit. The user sets an amount on the Settings screen;
 * once the day's requests to the model have cost that much he is told on
 * Telegram, once, and if he chose so everything runs on the cheaper model
 * until the day is over (see modelFor in models.ts). The figures are the
 * app's own estimate, the same ones the Usage screen shows.
 */

const FILE = fileURLToPath(new URL('../data/limit.json', import.meta.url));

/** Whether today's spending has reached the limit. False when there is none. */
export function overLimit(now = new Date()): boolean {
  const limit = settings().spendLimit;
  return limit !== null && spentToday(now) >= limit;
}

/** Whether everything is to run on the cheaper model for the rest of the day. */
export const cheaperForNow = (now = new Date()) => settings().overLimit === 'cheaper' && overLimit(now);

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

/** What is sent when the limit is passed. */
export function limitText(spent: number, limit: number, cheaper: boolean) {
  return `Today's spending on the model has passed the limit you set: ${dollars(spent)} so far, against ${dollars(limit)}. ${cheaper ? 'Everything runs on the cheaper model until tomorrow.' : 'Nothing has been changed; you can pick the cheaper model on the Usage screen.'}`;
}

function toldOn(): string {
  try {
    return (JSON.parse(readFileSync(FILE, 'utf8')) as { toldOn?: string }).toldOn ?? '';
  } catch {
    return '';
  }
}

/** How the user is told: Telegram's sender, handed in by whoever starts the watch, so that this file stays clear of everything a conversation needs. */
type Tell = (text: string) => Promise<boolean>;

let telling = false;

/** Say so on Telegram the first time the limit is passed in a day. Resolves true when it was said. */
export async function limitCheck(tell: Tell, now = new Date()): Promise<boolean> {
  const { spendLimit, overLimit: then } = settings();
  const today = dayKey(now);
  if (spendLimit === null || telling || !overLimit(now) || toldOn() === today) return false;
  telling = true;
  try {
    /* Marked only once it has gone, so that a day with no chat to send to is tried again at the next request. */
    if (!(await tell(limitText(spentToday(now), spendLimit, then === 'cheaper')))) return false;
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, `${JSON.stringify({ toldOn: today })}\n`);
    return true;
  } catch (error) {
    console.error('[limit]', error instanceof Error ? error.message : error);
    return false;
  } finally {
    telling = false;
  }
}

/** Watch every request that is paid for. */
export function startLimit(tell: Tell) {
  const shared = globalThis as { companionLimit?: () => void };
  shared.companionLimit?.();
  shared.companionLimit = onSpend(() => void limitCheck(tell));
}
