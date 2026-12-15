import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Which model answers. There are two: the main one, which does everything
 * unless told otherwise, and a cheaper one for when the credit is running
 * low. Both names can be changed in .env without touching the code. Which
 * of the two is in use is chosen on the Usage screen and kept in
 * data/model.json, so it outlasts a restart. One model does all the work at
 * a time: conversation, discussion mode, writing applications, the nightly
 * review and the job search.
 */

const FILE = fileURLToPath(new URL('../data/model.json', import.meta.url));

export type ModelChoice = 'main' | 'cheaper';

/** The one used unless the cheaper one is picked. */
export const mainModel = () => process.env.MODEL_MAIN?.trim() || 'claude-opus-5-5';

/** The one to switch to when cost matters more than depth. */
export const cheaperModel = () => process.env.MODEL_CHEAPER?.trim() || 'claude-haiku-5-5';

let choice: ModelChoice | undefined;

/** Which of the two is in use. The main one until someone picks the other. */
export function modelChoice(): ModelChoice {
  if (choice) return choice;
  try {
    choice = (JSON.parse(readFileSync(FILE, 'utf8')) as { use?: unknown }).use === 'cheaper' ? 'cheaper' : 'main';
  } catch {
    choice = 'main';
  }
  return choice;
}

/** Pick one. It holds from the next request on; a conversation under way starts afresh (see `think` in mind.ts). */
export function chooseModel(next: ModelChoice) {
  choice = next;
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, `${JSON.stringify({ use: next })}\n`);
  } catch (error) {
    console.error('[model]', error);
  }
}

/** The model every request is made on. */
export const currentModel = () => (modelChoice() === 'cheaper' ? cheaperModel() : mainModel());

/**
 * If a safety classifier declines a request, let the API retry it on
 * another model. The Haiku models have no such retry and are not to be sent
 * the setting, so for them this adds nothing to the request.
 */
export const fallback = (model: string): { betas?: ['server-side-fallback-2026-07-01']; fallbacks?: 'default' } =>
  model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
