import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEMES, isTheme, type LookSettings } from '../src/core/look.ts';

/**
 * The settings that are the user's to pick on the Settings screen and that
 * are not about the models (those are in models.ts). Kept in
 * data/settings.json, so that they outlast a restart and every device sees
 * the same ones.
 */

const FILE = fileURLToPath(new URL('../data/settings.json', import.meta.url));

export type Settings = LookSettings;

const DEFAULTS: Settings = { theme: 'night' };

let kept: Settings | undefined;

function load(): Settings {
  if (kept) return kept;
  kept = { ...DEFAULTS };
  try {
    const file = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, unknown>;
    if (isTheme(file.theme)) kept.theme = file.theme;
  } catch {
    /* Nothing picked yet. */
  }
  return kept;
}

export const settings = (): Settings => ({ ...load() });

/**
 * Change some of them. Every field given is checked first, and nothing is
 * changed unless all of them are right; the answer is then what is wrong,
 * in words for whoever asked.
 */
export function changeSettings(change: unknown): { ok: true; settings: Settings } | { ok: false; problem: string } {
  if (!change || typeof change !== 'object' || Array.isArray(change)) return { ok: false, problem: 'Say which setting to change.' };
  const asked = change as Record<string, unknown>;
  const next: Partial<Settings> = {};
  if ('theme' in asked) {
    if (!isTheme(asked.theme)) return { ok: false, problem: `The theme must be one of: ${THEMES.map((theme) => theme.id).join(', ')}.` };
    next.theme = asked.theme;
  }
  if (Object.keys(next).length === 0) return { ok: false, problem: 'Say which setting to change.' };
  Object.assign(load(), next);
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, `${JSON.stringify(load())}\n`);
  } catch (error) {
    console.error('[settings]', error);
  }
  return { ok: true, settings: settings() };
}
