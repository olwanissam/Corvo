import type Anthropic from '@anthropic-ai/sdk';
import { TOURED, type Application, type Finding, type Origin, type PageState, type Paper, type ScreenControl } from '../../src/core/items.ts';
import type { HandAnswer } from '../hands.ts';
import { store } from '../store.ts';
import type { thoughts } from '../thoughts.ts';

/**
 * What every ability is built from. An ability is one thing the assistant
 * can do (the calendar, the finances, the guitar coach), kept in a file of
 * its own beside this one: its tools, what runs them, its part of the
 * instructions, its part of the current state and what it has on the
 * screens. index.ts joins them; an ability left out of the list there, or
 * switched off in Settings, is simply not part of the assistant.
 */

export type Tool = Anthropic.Beta.Messages.BetaToolUnion;

/** What the state is being described for: the idea the talk is about, and the one to bring up, if any. */
export interface Talk {
  about: { id: string } | null;
  raise: ReturnType<typeof thoughts.due>;
}

export interface Ability {
  id: string;
  /** What the model is offered. */
  tools: Tool[];
  /** Runs one of those tools. Undefined when the name is not one of its own. */
  run?: (name: string, args: Record<string, unknown>, turn: Turn) => Promise<Outcome | undefined>;
  /** Its tools that only look something up: cut off, they have changed nothing. */
  reads?: string[];
  /** A line for the screen while one of its slower tools runs. */
  working?: (name: string, args: Record<string, unknown>) => string | null;
  /** Its paragraphs of the instructions. Where they stand among the rest is for persona.ts. */
  instructions?: string[];
  /** Its parts of the current state, by name. */
  state?: (talk: Talk) => Record<string, string> | Promise<Record<string, string>>;
  /** What can be toured or pointed at on its screens, in the order each screen lists it. */
  rows?: Partial<Record<Toured, () => Promise<Row[]>>>;
}

/** The abilities that are joined, in order. index.ts fills it; kept here so that one ability can ask about the others without importing them. */
export const joined: Ability[] = [];

/** What a tool may need to know about the message being answered. */
export interface Turn {
  origin: Origin;
  /** What the user said in this message, as they wrote it. */
  heard: string;
  /** Every page found on the web so far in this turn. */
  pages: Finding[];
  /** The model a web search is handed to in this conversation, when searches have one of their own. */
  searcher?: string;
  /** Called as a handed-over search starts and as it comes back, so the page can show it as it does any search. */
  searching?: () => void;
  found?: (query: string, results: Finding[]) => void;
  /** Ends what the turn is waiting for when the user cuts in. */
  signal?: AbortSignal;
  /** Called when a résumé or note was written for an application, so the channel can hand it over. */
  wrote?: (application: Application, parts: { resume: boolean; note: boolean }) => void;
  /** Called when a document was written or rewritten, so a channel with no screen can hand it over. */
  handed?: (paper: Paper) => void;
  /** Called with the gallery photos to send, by a channel with no screen to open them on. */
  sent?: (ids: string[]) => void;
  /** Changes what is on the page the message came from, or its sound. Absent when it came from somewhere with no page. */
  control?: (change: ScreenControl) => void;
  /** Has that page do something and waits for it to say what happened. */
  ask?: (change: ScreenControl) => Promise<HandAnswer>;
  /** What that page said about itself, when it did. */
  page?: PageState;
  /**
   * The idea the talk is about, if it is about one, and whether the
   * conversation is in discussion mode. `adopt` makes an idea that one, on
   * the page as well; it is absent when there is no page to show it on.
   */
  discussion?: { about: string | null; mode?: boolean; adopt?: (id: string) => void };
}


/** `pictures` are shown to the model with the words: small pictures from the gallery, for it to tell apart by eye. */
export type Outcome = { content: string; is_error?: boolean; pictures?: { type: string; data: string }[] };

export const problem = (content: string): Outcome => ({ content, is_error: true });
export const unknownId = (id: unknown) =>
  problem(`No item has the id ${JSON.stringify(id)}. The ids in use are: ${store.list().map((item) => item.id).join(', ') || 'none'}.`);

export const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** The most text kept for one posting, résumé or note. */
export const MAX_TEXT = 40_000;

export const NO_SCREEN = 'The user is not at the screen: this message came from Telegram, which has no screen to change. Nothing was done.';

export type Toured = (typeof TOURED)[number];

export interface Row {
  id: string;
  /** What it is called when the model is told it was highlighted, or offered it as something to point at. */
  name: string;
  /** A few words for the model to speak from. */
  about: string;
  /** On the screen and able to be pointed at, but not part of a tour of everything. */
  aside?: true;
}

export const money = (cost: number) => (cost > 0 && cost < 0.005 ? 'under $0.01' : `$${cost.toFixed(2)}`);
export const minute = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
