import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES, isFeature, modelName, type Feature, type ModelSettings, type PickableModel } from '../src/core/models.ts';
import { cheaperForNow } from './limit.ts';
import { priceOf } from './usage.ts';

/**
 * Which model answers. There are two the app is set up with: the main one,
 * and a cheaper one for when the credit is running low. Both names can be
 * changed in .env without touching the code, and which of the two is in use
 * is chosen on the Usage screen.
 *
 * On top of that switch, each kind of work (see FEATURES) can be given a
 * model of its own on the Settings screen, any model the account can use.
 * One left alone follows its rule: most follow the switch, speaking first
 * and the key points use the cheaper model, and a web search is made by the
 * model of the conversation it happens in. All of it is kept in
 * data/model.json, so it outlasts a restart.
 */

const FILE = fileURLToPath(new URL('../data/model.json', import.meta.url));

export type ModelChoice = 'main' | 'cheaper';

/** The one used unless the cheaper one is picked. */
export const mainModel = () => process.env.MODEL_MAIN?.trim() || 'claude-opus-5-5';

/** The one to switch to when cost matters more than depth. */
export const cheaperModel = () => process.env.MODEL_CHEAPER?.trim() || 'claude-haiku-5-5';

interface Kept {
  use: ModelChoice;
  /** The model picked for a kind of work. One not named here follows its rule. */
  by: Partial<Record<Feature, string>>;
}

let kept: Kept | undefined;

function load(): Kept {
  if (kept) return kept;
  kept = { use: 'main', by: {} };
  try {
    const file = JSON.parse(readFileSync(FILE, 'utf8')) as { use?: unknown; by?: unknown };
    if (file.use === 'cheaper') kept.use = 'cheaper';
    if (file.by && typeof file.by === 'object') {
      for (const [feature, model] of Object.entries(file.by)) if (isFeature(feature) && typeof model === 'string' && MODEL_ID.test(model)) kept.by[feature] = model;
    }
  } catch {
    /* Nothing chosen yet. */
  }
  return kept;
}

function save() {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, `${JSON.stringify(load())}\n`);
  } catch (error) {
    console.error('[model]', error);
  }
}

/** What a model's name looks like, which is all that can be checked of one when the list is out of reach. */
const MODEL_ID = /^claude-[a-z0-9-]{3,60}$/;

/** Which of the two is in use. The main one until someone picks the other. */
export const modelChoice = (): ModelChoice => load().use;

/** Pick one. It holds from the next request on; a conversation under way starts afresh (see `think` in mind.ts). */
export function chooseModel(next: ModelChoice) {
  load().use = next;
  save();
}

/** The model the switch is on: what a kind of work uses when it has no model of its own. */
export const currentModel = () => (modelChoice() === 'cheaper' ? cheaperModel() : mainModel());

/** What a kind of work uses when it is left alone. A web search then has no model of its own: the conversation's makes it. */
const otherwise = (feature: Feature) => (FEATURES.find((entry) => entry.id === feature)!.follows === 'cheaper' ? cheaperModel() : currentModel());

/** The model a kind of work is done with. Past the day's spending limit, when the user chose so, that is the cheaper one for everything. */
export const modelFor = (feature: Feature): string => (cheaperForNow() ? cheaperModel() : (load().by[feature] ?? otherwise(feature)));

/** The model a web search is handed to, when it is another than the one holding the conversation. Null when the conversation searches for itself. */
export function searchModel(conversation: string): string | null {
  const own = load().by.search;
  return own && own !== conversation && !cheaperForNow() ? own : null;
}

/** The kinds of work that have a model of their own, and which. */
export const chosenModels = (): Partial<Record<Feature, string>> => ({ ...load().by });

/** Give a kind of work a model of its own, or with null have it follow its rule again. */
export function chooseFor(feature: Feature, model: string | null) {
  if (model) load().by[feature] = model;
  else delete load().by[feature];
  save();
}

/** The models named in the app itself: the two it is set up with, and the ones it has prices for. Used when the list cannot be fetched. */
const KNOWN = ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5', 'claude-sonnet-5', 'claude-opus-4-8'];

const pickable = (id: string, name?: string): PickableModel => ({ id, name: name || modelName(id), ...(priceOf(id) ?? { input: null, output: null }) });

type Listed = Anthropic.Models.ModelInfo;

/**
 * Whether a model can take every request the app makes: they all set an
 * effort (low or medium), some ask for the answer in a set shape, and the
 * conversation, the job search and a handed-over search use the web search
 * tool in the version that filters its own results, which needs a model
 * whose code can call the request's tools.
 */
export function fits(info: Pick<Listed, 'capabilities'> & { lifecycle?: string }): boolean {
  const can = info.capabilities;
  if (!can || (info.lifecycle && info.lifecycle !== 'active')) return false;
  return Boolean(can.effort?.supported && can.effort.low?.supported && can.effort.medium?.supported && can.structured_outputs?.supported && can.server_tools?.web_search?.supported && can.code_execution?.supported);
}

let client: Anthropic | undefined;
let listed: { at: number; models: PickableModel[] } | undefined;
const LIST_FOR_MS = 60 * 60_000;

/** Every model the account can use that fits, newest first. Asked for at most once an hour; it costs nothing. */
export async function availableModels(): Promise<{ models: PickableModel[]; live: boolean }> {
  /* Whatever is in use is always on the list, so that it can be shown as picked. */
  const withOwn = (models: PickableModel[]) => {
    const inUse = [mainModel(), cheaperModel(), ...Object.values(load().by)].filter((id) => !models.some((model) => model.id === id));
    return [...models, ...[...new Set(inUse)].map((id) => pickable(id))];
  };
  if (listed && Date.now() - listed.at < LIST_FOR_MS) return { models: withOwn(listed.models), live: true };
  try {
    client ??= new Anthropic();
    const models: PickableModel[] = [];
    for await (const info of client.models.list({ limit: 100 })) if (fits(info)) models.push(pickable(info.id, info.display_name));
    if (models.length === 0) throw new Error('the list came back empty');
    listed = { at: Date.now(), models };
    return { models: withOwn(models), live: true };
  } catch (error) {
    console.error('[model] the list of models could not be fetched:', error instanceof Error ? error.message : error);
    return { models: withOwn(KNOWN.map((id) => pickable(id))), live: false };
  }
}

/** Everything the Settings screen shows about the models. */
export async function modelSettings(): Promise<ModelSettings> {
  const { models, live } = await availableModels();
  return {
    use: modelChoice(),
    main: mainModel(),
    cheaper: cheaperModel(),
    models,
    live,
    features: FEATURES.map((feature) => ({ id: feature.id, chosen: load().by[feature.id] ?? null, otherwise: otherwise(feature.id) })),
  };
}

/** Whether a model may be picked: on the list when there is one, and at least shaped like a model's name. */
export async function canPick(model: string): Promise<boolean> {
  if (!MODEL_ID.test(model)) return false;
  const { models, live } = await availableModels();
  return !live || models.some((entry) => entry.id === model);
}

/** The models whose declined requests the API can retry on another model by itself. */
const RETRIES = /^claude-(fable|mythos)-5-[12]$|^claude-opus-5(-5)?$|^claude-sonnet-5-5$/;

/**
 * If a safety classifier declines a request, let the API retry it on
 * another model. Only some models have such a retry; the rest are not to be
 * sent the setting, so for them this adds nothing to the request.
 */
export const fallback = (model: string): { betas?: ['server-side-fallback-2026-07-01']; fallbacks?: 'default' } =>
  RETRIES.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
