import { handedTools, tools } from './abilities/index.ts';
import type { Tool } from './abilities/kit.ts';

/**
 * What the model can do. Each tool, and what runs it, is in the file of the
 * ability it belongs to (see abilities/); this is where the rest of the
 * tests ask for them as they stand with every ability joined.
 */
export { runTool, workingOn } from './abilities/index.ts';
export type { Outcome, Turn } from './abilities/kit.ts';

export const TOOLS: Tool[] = tools();

export const HANDED_TOOLS: Tool[] = handedTools();
