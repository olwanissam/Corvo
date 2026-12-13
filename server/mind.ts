import Anthropic from '@anthropic-ai/sdk';
import { describeItems, describeTopics, type Finding, type Mode, type Origin, type ReplyEvent } from '../src/core/items.ts';
import { describeReleases } from '../src/core/releases.ts';
import { applications } from './applications.ts';
import { jobSearch } from './jobsearch.ts';
import { describeCalendar } from './calendar.ts';
import type { ReadFile } from './files.ts';
import { describeWeather } from './weather.ts';
import { memory } from './memory.ts';
import { history } from './transcript.ts';
import { SYSTEM_PROMPT } from './persona.ts';
import { store } from './store.ts';
import { TOOLS, runTool } from './tools.ts';
import { topics } from './topics.ts';
import { record, type Exchange } from './transcript.ts';

/**
 * The assistant's thinking: one running conversation with the model, which
 * can read and change the tracked items through tools. Every channel that
 * talks to the assistant goes through `think`.
 */

const MODEL = 'claude-opus-5-5';
const MAX_STEPS = 8;
/** Past this many messages the conversation starts over; what matters lives in the store. */
const MAX_MESSAGES = 120;

type Message = Anthropic.Beta.Messages.BetaMessageParam;

let client: Anthropic | undefined;
/** Kept whole, thinking and tool blocks included, because the model expects its own turns back unedited. */
const conversation: Message[] = [];
/**
 * The copy of the long-term memory this conversation last saw. The memory
 * travels in the user's turns, and only when it has changed: the system
 * prompt has to stay the same for the whole conversation, because the
 * model's own thinking blocks are only valid under the prompt they were
 * written with.
 */
let memoryShown: string | null = null;
let running: { abort: AbortController; checkpoint: number; finished: Promise<void> } | null = null;

/** A message longer than this was pasted, not typed. */
const LONG_INPUT = 1500;

/** How much of the last conversation a fresh one is shown. */
const RECAP_EXCHANGES = 8;

/** The last few things said, for a conversation that starts with nothing: after a restart, or when the old one grew too long. */
async function recap(): Promise<string> {
  try {
    const recent = (await history(undefined, RECAP_EXCHANGES)).reverse().filter((exchange) => exchange.said);
    if (recent.length === 0) return '';
    const clip = (words: string) => (words.length > 500 ? `${words.slice(0, 500)}…` : words);
    const lines = recent.map((exchange) => `[${exchange.at.slice(0, 16).replace('T', ' ')} UTC] User: ${clip(exchange.heard)}\nYou: ${clip(exchange.said)}`);
    return `<earlier_conversation>\nThe last things you and the user said to each other, before this conversation started:\n\n${lines.join('\n\n')}\n</earlier_conversation>`;
  } catch {
    return '';
  }
}

export interface ThinkOptions {
  /** The words came from a recording that was transcribed, so they may be misheard. */
  voice?: boolean;
  /** Wait for a turn in progress to finish instead of cancelling it. */
  wait?: boolean;
  /** Defaults to 'assist'. */
  mode?: Mode;
  /** A file that came with the message, already turned into words. */
  file?: ReadFile;
  /** Told about web searches as they start and as their results come back, and about anything written for a job application. */
  onEvent?: (event: Exclude<ReplyEvent, { type: 'text' }>) => void;
}

const stamp = () =>
  new Date().toLocaleString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Answer one thing the user said. `onText` receives the reply as it is
 * written. A newer call cancels one still in progress, unless it asks to
 * wait. Throws on failure, leaving the conversation as it was before the call.
 */
export async function think(
  input: string,
  origin: Origin,
  onText: (delta: string) => void,
  options: ThinkOptions = {},
) {
  await Promise.all([store.ready, topics.ready, memory.ready, applications.ready]);
  while (options.wait && running) await running.finished;
  if (running) {
    running.abort.abort();
    conversation.length = running.checkpoint;
    memoryShown = null;
  }
  if (conversation.length > MAX_MESSAGES) conversation.length = 0;
  if (conversation.length === 0) memoryShown = null;
  const remembered = memory.describe();
  const showMemory = remembered !== memoryShown;
  memoryShown = remembered;
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const turn = (running = { abort: new AbortController(), checkpoint: conversation.length, finished });
  const { signal } = turn.abort;

  const exchange: Exchange = {
    at: new Date().toISOString(),
    channel: origin === 'telegram' ? 'telegram' : 'chat',
    heard: input,
    ...(options.voice && { voice: true }),
    said: '',
    did: [],
  };
  /* Every page found during this turn, for a topic saved from it. */
  const pages: Finding[] = [];
  const say = (delta: string) => {
    exchange.said += delta;
    onText(delta);
  };

  const starting = conversation.length === 0;
  const [calendarNow, weatherNow, earlier] = await Promise.all([describeCalendar(), describeWeather(), starting ? recap() : '']);
  const discussing = options.mode === 'discuss';
  /* A file or a long text, such as a job posting, is something to work on rather than a quick request. */
  let careful = discussing || options.file !== undefined || input.length > LONG_INPUT;
  const source =
    (origin !== 'telegram' ? '' : options.voice ? ', Telegram voice note' : ', Telegram message') +
    (discussing ? ', discussion mode' : '');
  conversation.push({
    role: 'user',
    content: [
      ...(earlier ? [{ type: 'text' as const, text: earlier }] : []),
      ...(showMemory ? [{ type: 'text' as const, text: `<memory>\n${remembered}\n</memory>` }] : []),
      /* They only change when the server is restarted with new code, so once per conversation is enough. */
      ...(starting ? [{ type: 'text' as const, text: `<release_notes>\n${describeReleases()}\n</release_notes>` }] : []),
      {
        type: 'text',
        text: `<current_state>\n${describeItems(store.list())}\n\n${calendarNow}\n\n${weatherNow}\n\n${describeTopics(topics.list())}\n\n${applications.describe()}\n\n${jobSearch.describe()}\n</current_state>`,
      },
      ...(options.file
        ? [
            {
              type: 'text' as const,
              text: `<file name=${JSON.stringify(options.file.name)}>\n${options.file.text}\n</file>${options.file.clipped ? '\nThe file was longer than this; only its beginning is shown.' : ''}`,
            },
          ]
        : []),
      { type: 'text', text: `[${stamp()}${source}] ${input}` },
    ],
  });

  try {
    client ??= new Anthropic();
    let wrote = false;

    for (let step = 0; step < MAX_STEPS; step++) {
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 16000,
          /* Everyday replies are short and spoken, so favour a quick answer; a discussion, a file or a long pasted text earns more thought. */
          output_config: { effort: careful ? 'medium' : 'low' },
          /* If a safety classifier declines a request, let the API retry it on another model. */
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          cache_control: { type: 'ephemeral' },
          system: SYSTEM_PROMPT,
          tools: TOOLS,
          messages: conversation,
        },
        { signal },
      );
      let first = true;
      stream.on('text', (delta) => {
        /* Text written after a tool call continues the same spoken reply. */
        if (first && wrote) say(' ');
        first = false;
        wrote = true;
        say(delta);
      });

      /* Web searches happen inside the request; report each one as it starts and as it returns. */
      const queries = new Map<string, string>();
      stream.on('streamEvent', (event, snapshot) => {
        if (event.type !== 'content_block_start') return;
        const block = event.content_block;
        if (block.type === 'server_tool_use' && block.name === 'web_search') options.onEvent?.({ type: 'searching' });
        if (block.type !== 'web_search_tool_result') return;
        for (const earlier of snapshot.content) {
          if (earlier.type === 'server_tool_use') queries.set(earlier.id, String((earlier.input as { query?: unknown }).query ?? ''));
        }
        const results: Finding[] = Array.isArray(block.content)
          ? block.content.map((result) => ({ title: result.title, url: result.url }))
          : [];
        const query = queries.get(block.tool_use_id) ?? '';
        exchange.did.push({ tool: 'web_search', input: { query }, result: results.map((result) => result.url).join('\n') || 'no results' });
        for (const result of results) if (!pages.some((page) => page.url === result.url)) pages.push(result);
        options.onEvent?.({ type: 'found', query, results });
      });

      const message = await stream.finalMessage();
      conversation.push({ role: 'assistant', content: message.content });
      /* A long search can pause the turn; asking again with the same conversation resumes it. */
      if (message.stop_reason === 'pause_turn') continue;

      if (message.stop_reason === 'refusal') {
        if (!wrote) say("That's not something I can help with.");
        break;
      }
      const calls = message.content.filter((block) => block.type === 'tool_use');
      /* Reading the résumé means one is about to be written, which is worth more thought than a quick reply. */
      if (calls.some((call) => call.name === 'get_resume')) careful = true;
      if (message.stop_reason !== 'tool_use' || calls.length === 0) {
        if (!wrote) say("I don't have anything to say to that.");
        break;
      }

      conversation.push({
        role: 'user',
        content: await Promise.all(
          calls.map(async (call) => {
            const outcome = await runTool(call.name, call.input, {
              origin,
              heard: input,
              pages,
              wrote: ({ id, company, role }, parts) => options.onEvent?.({ type: 'application', id, company, role, ...parts }),
            });
            exchange.did.push({ tool: call.name, input: call.input, result: outcome.content, ...(outcome.is_error && { failed: true }) });
            return { type: 'tool_result' as const, tool_use_id: call.id, ...outcome };
          }),
        ),
      });
    }
  } catch (error) {
    /* Forget the failed turn so the next one starts from a consistent conversation. */
    if (running === turn) conversation.length = turn.checkpoint;
    exchange.problem = signal.aborted ? 'interrupted' : error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    if (running === turn) running = null;
    finish();
    record(exchange);
  }
}

/** Turn any failure into a status code and a sentence the character can say out loud. */
export function explain(error: unknown): [number, string] {
  if (error instanceof Anthropic.AuthenticationError) {
    return [503, "My brain's API key was rejected. Check the key and restart me."];
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return [503, "My API key isn't allowed to use the model I think with."];
  }
  if (error instanceof Anthropic.RateLimitError) {
    return [429, "I'm being rate limited. Give me a moment and try again."];
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return [502, "I can't reach my brain right now. Check the internet connection."];
  }
  if (error instanceof Anthropic.APIError) {
    return [502, 'My brain returned an error. Try again in a moment.'];
  }
  /* The SDK throws a plain error when it finds no credentials at all. */
  return [503, "My brain isn't connected yet. I need an Anthropic API key before I can think."];
}
