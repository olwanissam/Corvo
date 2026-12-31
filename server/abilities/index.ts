import { SWITCHABLE, featureName, isSwitchable } from '../../src/core/abilities.ts';
import { LedgerError } from '../ledger.ts';
import { switchedOn } from '../settings.ts';
import { ties } from '../ties.ts';
import { binAbility } from './bin.ts';
import { briefingAbility } from './briefing.ts';
import { calendarAbility } from './calendar.ts';
import { considerAbility } from './consider.ts';
import { discussAbility } from './discuss.ts';
import { documentsAbility } from './documents.ts';
import { filesAbility } from './files.ts';
import { financesAbility } from './finances.ts';
import { galleryAbility } from './gallery.ts';
import { guitarAbility } from './guitar.ts';
import { languageAbility } from './language.ts';
import { habitsAbility } from './habits.ts';
import { healthAbility } from './health.ts';
import { itemsAbility } from './items.ts';
import { jobsAbility } from './jobs.ts';
import { joined, problem, type Ability, type Outcome, type Talk, type Tool, type Turn } from './kit.ts';
import { memoryAbility } from './memory.ts';
import { screenAbility } from './screen.ts';
import { searchAbility } from './search.ts';
import { usageAbility } from './usage.ts';
import { weatherAbility } from './weather.ts';

/**
 * The abilities, joined. This list is the whole of what the assistant can
 * do with tools: add a file beside this one and name it here to join an
 * ability, take its line out to disconnect it. The order is the order the
 * model is given their tools and their parts of the state in.
 *
 * Those named in src/core/abilities.ts have a switch on the Settings screen
 * as well. One switched off is left out of everything below until it is
 * switched on again: the model is not offered its tools, is not given its
 * part of the instructions or of the state, and is told so.
 */
export const ABILITIES: Ability[] = [
  searchAbility,
  itemsAbility,
  binAbility,
  memoryAbility,
  weatherAbility,
  calendarAbility,
  discussAbility,
  financesAbility,
  jobsAbility,
  documentsAbility,
  galleryAbility,
  filesAbility,
  healthAbility,
  habitsAbility,
  guitarAbility,
  languageAbility,
  briefingAbility,
  usageAbility,
  considerAbility,
  screenAbility,
];
joined.push(...ABILITIES);

/** The abilities that are joined just now: all of them but those the user has switched off. */
export const live = (): Ability[] => ABILITIES.filter((entry) => switchedOn(entry.id));

/** One of them, when it is joined just now. */
export const ability = (id: string) => live().find((entry) => entry.id === id);

/** What the model can do. */
export const tools = (): Tool[] => live().flatMap((entry) => entry.tools);

/**
 * The tools of a conversation whose web searches are handed to another
 * model: the same, except that the search which runs inside the request is
 * replaced by one that is carried out here (see websearch.ts).
 */
const SEARCH_WEB: Tool = {
  name: 'search_web',
  description:
    'Search the web. The search is carried out by another model, which reads the pages it finds and reports back what they say, naming its sources and listing the pages. Call it whenever you would look something up: news, prices, opening hours, anything that changes over time, or a fact you are not sure of. One call per question; ask for one thing at a time, in the words a person would type into a search engine. Base what you tell the user on the report, and say so if it found nothing.',
  input_schema: {
    type: 'object',
    properties: { query: { type: 'string', description: 'What to search for.' } },
    required: ['query'],
    additionalProperties: false,
  },
};

/** The tools when searches are handed over. */
export const handedTools = (): Tool[] => tools().map((tool) => ('name' in tool && tool.name === 'web_search' ? SEARCH_WEB : tool));

/** Which ability a tool belongs to. */
const owner = (name: string) => ABILITIES.find((entry) => entry.tools.some((tool) => 'name' in tool && tool.name === name) || (name === 'search_web' && entry.id === 'search'));

/** A line for the screen while a tool that takes more than a moment runs; null for the quick ones. */
export function workingOn(name: string, input: unknown): string | null {
  return owner(name)?.working?.(name, (input ?? {}) as Record<string, unknown>) ?? null;
}

/** Tools that only look something up. Cut off, they have changed nothing, and may simply be called again. */
export const reads = () => new Set(ABILITIES.flatMap((entry) => entry.reads ?? []));

/** Each part of the current state, by name. */
export async function state(talk: Talk): Promise<Record<string, string>> {
  const parts = await Promise.all(live().map((entry) => entry.state?.(talk) ?? {}));
  return Object.assign({}, ...parts, { features: featuresInWords() });
}

/** Which features are off, and what was put away with each: the assistant is to know his own settings. */
export function featuresInWords(): string {
  const off = SWITCHABLE.filter((entry) => !switchedOn(entry.id));
  if (off.length === 0) return 'Features: every one is switched on.';
  const line = (entry: (typeof SWITCHABLE)[number]) => {
    const tied = ties.with(entry.id);
    return `- ${entry.name}${tied.length > 0 ? `. Put away with it: ${tied.map((thing) => `the ${thing.kind} ${JSON.stringify(thing.text)} [${thing.id}]`).join(', ')}` : ''}`;
  };
  return `Features the user has switched off on the Settings screen. Each is no part of you for now, and nothing of it is deleted:\n${off.map(line).join('\n')}\nEvery other feature is on.`;
}

/** Run one tool call. The input comes from the model, so every field is checked before use. */
export async function runTool(name: string, input: unknown, turn: Turn): Promise<Outcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  const its = owner(name);
  if (its && isSwitchable(its.id) && !switchedOn(its.id)) {
    return problem(`${name} belongs to ${featureName(its.id)}, which the user has switched off on the Settings screen, so nothing was done. Say that it is switched off, and offer to switch it on again.`);
  }
  try {
    return (await its?.run?.(name, args, turn)) ?? problem(`There is no tool named ${name}.`);
  } catch (error) {
    /* A LedgerError is written for the model to act on; anything else is a fault to report plainly. */
    if (!(error instanceof LedgerError)) console.error(`[tools] ${name}`, error);
    return problem(error instanceof Error ? error.message : String(error));
  }
}
