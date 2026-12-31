import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SWITCHABLE, allOn, isSwitchable } from '../src/core/abilities.ts';
import { HOURS, inHours, isHours, timeOf, type Hours } from '../src/core/hours.ts';
import { THEMES, isTheme } from '../src/core/look.ts';
import { BACKGROUND, LIMIT_LEAST, LIMIT_MOST, OVER_LIMIT, PERSONALITIES, isPersonality, isQuiet, isTime, type Background, type Settings } from '../src/core/settings.ts';

/**
 * The settings that are the user's to pick on the Settings screen and that
 * are not about the models (those are in models.ts). Kept in
 * data/settings.json, so that they outlast a restart and every device sees
 * the same ones.
 */

const FILE = fileURLToPath(new URL('../data/settings.json', import.meta.url));

export type { Settings };

const defaults = (): Settings => ({
  theme: 'night',
  personality: 'classic',
  hours: '24',
  spendLimit: null,
  overLimit: 'warn',
  quiet: null,
  dayAt: '09:00',
  background: { opener: true, keyPoints: true, jobSearch: true, review: true },
  features: allOn(),
});

const isOverLimit = (value: unknown): value is Settings['overLimit'] => OVER_LIMIT.some((entry) => entry.id === value);
const isLimit = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= LIMIT_LEAST && value <= LIMIT_MOST;
const isQuietHours = (value: unknown): value is NonNullable<Settings['quiet']> => {
  const quiet = value as { from?: unknown; to?: unknown } | null;
  return Boolean(quiet) && typeof quiet === 'object' && isTime(quiet!.from) && isTime(quiet!.to) && quiet!.from !== quiet!.to;
};
const cents = (amount: number) => Math.round(amount * 100) / 100;

let kept: Settings | undefined;

function load(): Settings {
  if (kept) return kept;
  kept = defaults();
  try {
    /* Each field is taken only when it is right, so a file that was spoiled in one place loses that one setting and no other. */
    const file = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, unknown>;
    if (isTheme(file.theme)) kept.theme = file.theme;
    if (isPersonality(file.personality)) kept.personality = file.personality;
    if (isHours(file.hours)) kept.hours = file.hours;
    if (isLimit(file.spendLimit)) kept.spendLimit = cents(file.spendLimit);
    if (isOverLimit(file.overLimit)) kept.overLimit = file.overLimit;
    if (isQuietHours(file.quiet)) kept.quiet = { from: file.quiet.from, to: file.quiet.to };
    if (isTime(file.dayAt)) kept.dayAt = file.dayAt;
    const background = (file.background ?? {}) as Record<string, unknown>;
    for (const { id } of BACKGROUND) if (typeof background[id] === 'boolean') kept.background[id] = background[id];
    const features = (file.features ?? {}) as Record<string, unknown>;
    for (const { id } of SWITCHABLE) if (typeof features[id] === 'boolean') kept.features[id] = features[id];
  } catch {
    /* Nothing picked yet. */
  }
  return kept;
}

export const settings = (): Settings => {
  const now = load();
  return { ...now, quiet: now.quiet && { ...now.quiet }, background: { ...now.background }, features: { ...now.features } };
};

/**
 * Whether an ability is joined just now. One that has no switch always is;
 * one that has is unless the user switched it off on the Settings screen.
 */
export const switchedOn = (id: string) => !isSwitchable(id) || load().features[id];

const listeners = new Set<() => void>();
/** Told when a feature is switched, so that what is shown and sent follows at once. */
export function onFeaturesChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const clockListeners = new Set<() => void>();
/** Told when the clock times are shown on is changed, so that open pages follow at once. */
export function onHoursChange(listener: () => void) {
  clockListeners.add(listener);
  return () => {
    clockListeners.delete(listener);
  };
}

/** The clock picked for showing times: 24-hour or 12-hour. */
export const hoursNow = (): Hours => load().hours;
/** A stored time, "16:30", as the user is to read it in a message. */
export const shownTime = (time: string) => inHours(time, load().hours);
/** The time of day of a moment, on this machine's clock, as the user is to read it in a message. */
export const shownAt = (moment: Date | string) => timeOf(typeof moment === 'string' ? new Date(moment) : moment, load().hours);

/** Whether a piece of background work is switched on. */
export const doing = (work: Background) => load().background[work];

/** Whether it is quiet hours on the user's clock. */
export const quietNow = (now = new Date()) => isQuiet(load().quiet, now.getHours() * 60 + now.getMinutes());

/**
 * Change some of them. Every field given is checked first, and nothing is
 * changed unless all of them are right; the answer is then what is wrong,
 * in words for whoever asked.
 */
export function changeSettings(change: unknown): { ok: true; settings: Settings } | { ok: false; problem: string } {
  const NOTHING = 'Say which setting to change.';
  if (!change || typeof change !== 'object' || Array.isArray(change)) return { ok: false, problem: NOTHING };
  const asked = change as Record<string, unknown>;
  const next: Partial<Settings> = {};
  if ('theme' in asked) {
    if (!isTheme(asked.theme)) return { ok: false, problem: `The theme must be one of: ${THEMES.map((theme) => theme.id).join(', ')}.` };
    next.theme = asked.theme;
  }
  if ('personality' in asked) {
    if (!isPersonality(asked.personality)) return { ok: false, problem: `The personality must be one of: ${PERSONALITIES.map((entry) => entry.id).join(', ')}.` };
    next.personality = asked.personality;
  }
  if ('hours' in asked) {
    if (!isHours(asked.hours)) return { ok: false, problem: `The clock must be one of: ${HOURS.map((entry) => entry.id).join(', ')}.` };
    next.hours = asked.hours;
  }
  if ('spendLimit' in asked) {
    if (asked.spendLimit !== null && !isLimit(asked.spendLimit)) return { ok: false, problem: `The daily limit must be an amount between $${LIMIT_LEAST} and $${LIMIT_MOST}, or nothing for no limit.` };
    next.spendLimit = asked.spendLimit === null ? null : cents(asked.spendLimit);
  }
  if ('overLimit' in asked) {
    if (!isOverLimit(asked.overLimit)) return { ok: false, problem: `What happens past the limit must be one of: ${OVER_LIMIT.map((entry) => entry.id).join(', ')}.` };
    next.overLimit = asked.overLimit;
  }
  if ('quiet' in asked) {
    if (asked.quiet !== null && !isQuietHours(asked.quiet)) return { ok: false, problem: 'Quiet hours need two different times, from and to, written like 23:00, or nothing for none.' };
    next.quiet = asked.quiet === null ? null : { from: asked.quiet.from, to: asked.quiet.to };
  }
  if ('dayAt' in asked) {
    if (!isTime(asked.dayAt)) return { ok: false, problem: 'The time for things set for a day is written like 09:00.' };
    next.dayAt = asked.dayAt;
  }
  let background: Settings['background'] | undefined;
  if ('background' in asked) {
    const switches = asked.background as Record<string, unknown> | null;
    const names = BACKGROUND.map((entry) => entry.id) as string[];
    if (!switches || typeof switches !== 'object' || Array.isArray(switches) || Object.keys(switches).length === 0 || !Object.entries(switches).every(([name, on]) => names.includes(name) && typeof on === 'boolean'))
      return { ok: false, problem: `Background work is switched by name, on or off: ${names.join(', ')}.` };
    background = { ...load().background, ...(switches as Partial<Settings['background']>) };
  }
  let features: Settings['features'] | undefined;
  if ('features' in asked) {
    const switches = asked.features as Record<string, unknown> | null;
    if (!switches || typeof switches !== 'object' || Array.isArray(switches) || Object.keys(switches).length === 0 || !Object.entries(switches).every(([name, on]) => isSwitchable(name) && typeof on === 'boolean'))
      return { ok: false, problem: `A feature is switched by name, on or off: ${SWITCHABLE.map((entry) => entry.id).join(', ')}.` };
    features = { ...load().features, ...(switches as Partial<Settings['features']>) };
  }
  if (Object.keys(next).length === 0 && !background && !features) return { ok: false, problem: NOTHING };
  const clockChanged = next.hours !== undefined && next.hours !== load().hours;
  Object.assign(load(), next, background && { background }, features && { features });
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, `${JSON.stringify(load())}\n`);
  } catch (error) {
    console.error('[settings]', error);
  }
  if (features) listeners.forEach((listener) => listener());
  if (clockChanged) clockListeners.forEach((listener) => listener());
  return { ok: true, settings: settings() };
}
