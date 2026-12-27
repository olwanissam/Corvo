import Anthropic from '@anthropic-ai/sdk';
import { describeItems, describeTopics, type Finding, type Mode, type Origin, type PageState, type ReplyEvent } from '../src/core/items.ts';
import { describeReleases } from '../src/core/releases.ts';
import { applications } from './applications.ts';
import { documents } from './documents.ts';
import { jobSearch } from './jobsearch.ts';
import { agenda } from './agenda.ts';
import { briefing } from './briefing.ts';
import { ideasCompared, ideasToCompare } from './built.ts';
import { describeCalendar } from './calendar.ts';
import { stretch, type ReadFile, type Seen } from './files.ts';
import { photos } from './photos.ts';
import { fallback, modelFor, searchModel } from './models.ts';
import { spent } from './usage.ts';
import { describeWeather } from './weather.ts';
import { memory } from './memory.ts';
import { history } from './transcript.ts';
import { SYSTEM_PROMPT, manner } from './persona.ts';
import { settings } from './settings.ts';
import { store } from './store.ts';
import { HANDED_TOOLS, TOOLS, runTool, workingOn } from './tools.ts';
import { activity } from './activity.ts';
import { topics } from './topics.ts';
import { guitar } from './guitar.ts';
import { hands } from './hands.ts';
import { habits } from './habits.ts';
import { health } from './health.ts';
import { thoughts } from './thoughts.ts';
import { record, type Exchange } from './transcript.ts';

/**
 * The assistant's thinking: one running conversation with the model, which
 * can read and change the tracked items through tools. Every channel that
 * talks to the assistant goes through `think`.
 */

const MAX_STEPS = 8;
/** Past this many messages the conversation starts over; what matters lives in the store. */
const MAX_MESSAGES = 120;
/**
 * A conversation left alone this long starts over too. The model's cache
 * of it lasts an hour, so after that every earlier message would be paid
 * for again at full price; the recap, the memory and the state carry what
 * matters into the new one.
 */
const IDLE_MS = 55 * 60_000;
/** The conversation and the instructions are kept in the model's cache for an hour, so a reply after a pause still finds them. */
const CACHED = { type: 'ephemeral', ttl: '1h' } as const;

type Message = Anthropic.Beta.Messages.BetaMessageParam;

let client: Anthropic | undefined;
/** Kept whole, thinking and tool blocks included, because the model expects its own turns back unedited. */
const conversation: Message[] = [];
/**
 * Which mode the conversation is in. Everyday talk and discussion use a
 * different level of thought, and that may not change inside a conversation
 * without the whole of it being paid for again, so switching mode starts a
 * new one.
 */
let conversationMode: Mode = 'assist';
/** The model this conversation runs on. Picking the other one on the Usage screen starts a new conversation for the same reason. */
let conversationModel = '';
/** The model its web searches are handed to, or null when it searches for itself. The tools differ between the two, so a change starts afresh. */
let conversationSearcher: string | null = null;
/** The personality the conversation is held in. Another one starts a new conversation, as another model does. */
let conversationManner: string | null = null;
/** The idea from the To consider board that this conversation is about, if it is about one: loaded by the user, or taken up as the talk turned to it. */
let conversationAbout: string | null = null;
/** When this conversation last sent the model a request. */
let lastRequestAt = 0;
/**
 * What this conversation has been shown of each part of the state and of
 * the long-term memory. They travel in the user's turns, because the system
 * prompt has to stay the same for the whole conversation (the model's own
 * thinking blocks are only valid under the prompt they were written with),
 * and a part is sent again only when it has changed.
 */
let shown: Record<string, string> = {};
interface Running {
  abort: AbortController;
  /** How long the conversation was before this turn. */
  checkpoint: number;
  /** When this turn's message was added to a user turn already waiting there: how many blocks that turn held before. */
  joined: number | null;
  finished: Promise<void>;
  shown: Record<string, string>;
  exchange: Exchange;
}
let running: Running | null = null;

/** Whether a message is being answered right now. */
export const thinking = () => running !== null;

/** Take a turn back out of the conversation, leaving it as it was before the turn began. */
function takeBack(turn: Running) {
  conversation.length = turn.checkpoint;
  const waiting = conversation.at(-1);
  if (turn.joined !== null && waiting && Array.isArray(waiting.content)) waiting.content.length = turn.joined;
}

/**
 * Tools whose call can be the end of a reply. The model is told to say its
 * words first and call these in the same turn, so that it is heard as the
 * screen changes. When they succeed there is nothing left to say, and the
 * second request, which is where a reply after a tool call normally gets
 * written and what the user used to sit waiting for, is not made at all.
 */
const SPOKEN_WITH = new Set(['show_screen', 'scroll_screen', 'press_control']);
/** A marker the model writes in front of what it says about one item of a tour: for the page, and never part of what was said. */
const MARK = /\[\[[\w-]+\]\]\s*/g;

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
  /** A picture that came with the message, or a scan with no words in it, to be looked at as it is. */
  picture?: Seen;
  /** The user cut the last spoken reply short by speaking over it; this is the last of it they heard, or empty when they heard none. */
  spokenOver?: string;
  /** The same message once more: its reply was cut off, unheard, by a sound that turned out to be nothing. */
  again?: boolean;
  /** Told about web searches as they start and as their results come back, about anything written for a job application, and about changes to make on the screen. */
  onEvent?: (event: Exclude<ReplyEvent, { type: 'text' }>) => void;
  /** The message came from the page, which can be told to change what it shows. */
  screen?: boolean;
  /** What that page said about itself. */
  page?: PageState;
  /** Fires when the page stops reading this reply, so nothing more can be asked of it. */
  gone?: AbortSignal;
}

/** How the page answers a press that it will only make once the reply has been spoken to the end. A reply that is cut off never gets there. */
const WAITS = /will start listening the moment you stop speaking/;
/** What the last finished reply left for the page to press once it had been spoken, if anything. */
let toStart: string | null = null;
const unstarted = (what: string) => ` What was to start once you had stopped speaking (${what}) was not started, because the reply was cut off before its end: press it again if it is still wanted.`;

/** Tools that only look something up. Cut off, they have changed nothing, and may simply be called again. */
const READS = new Set(['get_bin', 'web_search', 'search_web', 'search_past_conversations', 'get_weather', 'get_calendar', 'get_finances', 'find_transactions', 'get_resume', 'read_file', 'get_applications', 'get_idea', 'get_document', 'find_photos']);

const short = (value: unknown, most: number) => {
  const words = (typeof value === 'string' ? value : JSON.stringify(value ?? '')).replace(/\s+/g, ' ').trim();
  return words.length > most ? `${words.slice(0, most - 1)}…` : words;
};

/**
 * What to tell the model when its last reply did not reach the user whole.
 *
 * `cut` is a turn that was still being written when this message arrived:
 * it was stopped and taken back out of the conversation, so the model has
 * no memory of the message it answered, nor of anything it had already
 * done for it. Both are said here, in this message, so that the page never
 * has to send the user's earlier words a second time: sent again they were
 * answered again, and what had been done for them was done twice.
 */
function interruption(cut: Exchange | null, options: ThinkOptions): string | null {
  const heardNone = options.spokenOver === '';
  if (!cut) {
    if (options.spokenOver === undefined) return null;
    /* The reply was whole on this side, but the page stopped speaking it, and with that dropped what was to follow it. */
    const dropped = toStart ? unstarted(toStart) : '';
    if (options.again) return `[A sound on the user's side cut your last reply off before they heard any of it. This is their message again: give them the answer, without doing again anything you already did for it.${dropped}]`;
    return heardNone
      ? `[The user spoke again before hearing any of your last reply. Take this message together with it.${dropped}]`
      : `[The user spoke over your last reply and stopped it. The last of it they heard was: ${JSON.stringify(options.spokenOver)}${dropped && `.${dropped}`}]`;
  }
  const waited = cut.did.filter((step) => !step.failed && WAITS.test(step.result));
  const done = cut.did.filter((step) => !step.failed && !READS.has(step.tool) && !WAITS.test(step.result)).slice(0, 6).map((step) => `${step.tool} ${short(step.input, 120)}, which returned ${JSON.stringify(short(step.result, 140))}`);
  return (
    '[' +
    (options.again ? 'This is the same message again.' : `Just before this the user said: ${JSON.stringify(short(cut.heard, 500))}.`) +
    ` Your reply to ${options.again ? 'it' : 'that'} was cut off ${options.spokenOver ? `after they had heard ${JSON.stringify(options.spokenOver)}` : 'before they heard any of it'}, and it is not in this conversation.` +
    (done.length > 0 ? ` For it you had already done the following, which stands: ${done.join('; ')}. Do not do any of that again.` : '') +
    (waited.length > 0 ? unstarted(waited.map((step) => short(step.input, 80)).join('; ')) : '') +
    (options.again ? ' Give them the answer.' : ' Answer whatever of it is still open together with this message.') +
    ']'
  );
}

/** A picture or a scan as the model is given it. */
function seen(picture: Seen): Anthropic.Beta.BetaContentBlockParam {
  const data = Buffer.from(picture.bytes).toString('base64');
  return picture.type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: picture.type, data } };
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
  await Promise.all([store.ready, topics.ready, memory.ready, applications.ready, documents.ready, health.ready, habits.ready, thoughts.ready, photos.ready]);
  while (options.wait && running) await running.finished;
  /* A turn still being written is stopped and taken back out; this message is told what it was. */
  let cut: Exchange | null = null;
  if (running) {
    running.abort.abort();
    takeBack(running);
    shown = running.shown;
    cut = running.exchange;
  }
  const mode: Mode = options.mode === 'discuss' ? 'discuss' : 'assist';
  const discussing = mode === 'discuss';
  const idle = lastRequestAt > 0 && Date.now() - lastRequestAt > IDLE_MS;
  /*
   * The idea beside the character, in either mode. One the user loads from the
   * board begins the talk about it afresh, with its page in front of the model;
   * one the talk turned to (see `discussion` below) is this conversation's already.
   */
  const about = thoughts.get(options.page?.about);
  /* One model and one level of thought for the life of the conversation. */
  const model = modelFor(options.mode === 'discuss' ? 'discussion' : 'chat');
  const searcher = searchModel(model);
  const personality = settings().personality;
  if (conversation.length > MAX_MESSAGES || idle || mode !== conversationMode || model !== conversationModel || searcher !== conversationSearcher || personality !== conversationManner || (about && about.id !== conversationAbout)) conversation.length = 0;
  if (conversation.length === 0) {
    shown = {};
    conversationMode = mode;
    conversationModel = model;
    conversationSearcher = searcher;
    conversationManner = personality;
    conversationAbout = about?.id ?? null;
  }
  /* Talked about today, so not left alone. */
  if (about) thoughts.touch(about.id);
  /*
   * The idea this talk is about, in discussion mode or out of it. One loaded
   * from the board is there from the start. Otherwise the talk can turn out to
   * be about one, when the model notes it or reads it, and it can move from
   * one idea to another when the model works on a different one (see
   * `nowDiscussing` in tools.ts): the conversation then carries on as it is,
   * the page is told to put that idea beside the character, and its next
   * message names it as loaded.
   */
  const discussion: { about: string | null; mode: boolean; adopt?: (id: string) => void } = { about: about?.id ?? null, mode: discussing };
  if (options.screen && options.onEvent) {
    discussion.adopt = (id) => {
      conversationAbout = id;
      thoughts.touch(id);
      options.onEvent?.({ type: 'control', discussing: id });
    };
  }
  const effort = discussing ? 'medium' : 'low';
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  const exchange: Exchange = {
    at: new Date().toISOString(),
    channel: origin === 'telegram' ? 'telegram' : 'chat',
    heard: input,
    ...(options.voice && { voice: true }),
    said: '',
    did: [],
  };
  const turn: Running = (running = { abort: new AbortController(), checkpoint: conversation.length, joined: null, finished, shown: { ...shown }, exchange });
  const { signal } = turn.abort;
  /* Only the turn that is running may add to the conversation: one that a newer message has cut is over, whatever it was still waiting for. */
  const stillMine = () => {
    if (running !== turn || signal.aborted) throw new Anthropic.APIUserAbortError();
  };
  /* The page can be asked to press something for as long as this turn stands and the page is reading its reply. */
  const heard = options.gone ? AbortSignal.any([signal, options.gone]) : signal;

  /* Every page found during this turn, for a topic saved from it. */
  const pages: Finding[] = [];
  /* Whatever this reply changes goes into the activity log as one batch, under the channel it came through. */
  const changes = activity.work(origin === 'telegram' ? 'telegram' : 'assistant');
  const say = (delta: string) => {
    exchange.said += delta;
    onText(delta);
  };

  const starting = conversation.length === 0;
  const interrupted = interruption(cut, options);
  toStart = null;
  const [calendarNow, weatherNow, earlier] = await Promise.all([describeCalendar(), describeWeather(), starting ? recap() : '']);
  /* An idea left alone for weeks is named once, and not while something else is being thought through. */
  const busy = discussing || Boolean(about);
  const raise = busy ? null : thoughts.due();
  /* The board of the user's own ideas, and the whole page of the one loaded for discussion while it is still there. */
  const considering = (naming = raise): Record<string, string> => ({
    consider: thoughts.describe(naming),
    ...(about && thoughts.get(about.id) && { discussing: `In discussion, loaded from the To consider board. This is its whole page as it stands; keep it as you talk.\n${thoughts.page(about.id)}` }),
  });
  /* Each part of the state, and which of them this conversation has not seen as they are now. */
  const parts: Record<string, string> = {
    items: describeItems(store.list()),
    calendar: `${calendarNow}\n${agenda.ready() ? 'Google Calendar is connected for writing: you can add, change and remove events.' : 'Google Calendar is not connected for writing, so events cannot be added or changed until the user connects it on the Visitors screen.'}`,
    weather: weatherNow,
    topics: describeTopics(topics.list()),
    applications: applications.describe(),
    documents: documents.describe(),
    jobSearch: jobSearch.describe(),
    briefing: briefing.describe(),
    health: health.describe(),
    habits: habits.describe(),
    guitar: guitar.describe(),
    gallery: photos.describe(),
    ...considering(),
  };
  if (raise) thoughts.raised(raise.id);
  const changed = Object.entries(parts).filter(([name, text]) => shown[name] !== text);
  const whole = changed.length === Object.keys(parts).length;
  const remembered = memory.describe();
  const showMemory = shown.memory !== remembered;
  shown = { ...shown, ...parts, memory: remembered };
  const source =
    (origin !== 'telegram' ? '' : options.voice ? ', Telegram voice note' : ', Telegram message') +
    (origin !== 'telegram' && options.page?.chat ? ', text chat' : '') +
    (discussing ? ', discussion mode' : '') +
    (about ? `, about the idea ${JSON.stringify(about.title.length > 60 ? `${about.title.slice(0, 59)}…` : about.title)}` : '');
  /* Once for each release: his own Ideas board is to be compared with what has now been built (built.ts). */
  const compare = starting ? ideasToCompare() : null;
  if (compare) ideasCompared();
  const opening: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(earlier ? [{ type: 'text' as const, text: earlier }] : []),
    ...(showMemory ? [{ type: 'text' as const, text: `<memory>\n${remembered}\n</memory>` }] : []),
    /* They only change when the server is restarted with new code, so once per conversation is enough. */
    ...(starting ? [{ type: 'text' as const, text: `<release_notes>\n${describeReleases(compare?.count)}${compare ? `\n\n${compare.words}` : ''}\n</release_notes>` }] : []),
    ...(changed.length > 0
      ? [
          {
            type: 'text' as const,
            text: `<current_state>\n${whole ? '' : 'Only the parts that have changed since you were last shown them. Everything else stands as it was.\n\n'}${changed.map(([, text]) => text).join('\n\n')}\n</current_state>`,
          },
        ]
      : []),
    /* A long file is shown a stretch at a time, so that what stays in the conversation stays small. */
    ...(options.file ? [{ type: 'text' as const, text: `<file name=${JSON.stringify(options.file.name)}>\n${stretch(options.file)}\n</file>` }] : []),
    /* Looked at as it is. It stays in the conversation, so that a question about it a message later can still be answered. */
    ...(options.picture ? [seen(options.picture), { type: 'text' as const, text: `[The ${options.picture.type === 'application/pdf' ? 'scanned file' : 'picture'} ${JSON.stringify(options.picture.name)} came with this message, and is what you were just shown.]` }] : []),
    /* Said with the message, not by changing the reply already in the conversation, which stays as it was written. */
    ...(interrupted ? [{ type: 'text' as const, text: interrupted }] : []),
    { type: 'text', text: `[${stamp()}${source}] ${input}` },
  ];
  /*
   * A reply that ended on its tool calls (see SPOKEN_WITH) left their results
   * as the last thing in the conversation, in a user turn that has not been
   * sent yet. This message joins that turn, results first, as the model
   * expects to be given them.
   */
  const waiting = conversation.at(-1);
  if (waiting?.role === 'user' && Array.isArray(waiting.content)) {
    turn.joined = waiting.content.length;
    waiting.content.push(...opening);
  } else {
    conversation.push({ role: 'user', content: opening });
  }

  try {
    client ??= new Anthropic();
    let wrote = false;
    /* Whether any of it was words, and not just space. */
    let worded = false;
    /* Whether the assistant changed its own memory during this turn. */
    let ownMemory = false;
    /* Or the user's ideas. */
    let ownIdeas = false;
    let ownDocuments = false;

    for (let step = 0; step < MAX_STEPS; step++) {
      lastRequestAt = Date.now();
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 16000,
          /* Everyday replies are short and spoken, so favour a quick answer; a discussion earns more thought. */
          output_config: { effort },
          /* If a safety classifier declines a request, let the API retry it on another model, where the model has that. */
          ...fallback(model),
          /* Two places to read the cache from: the end of the conversation so far, and the end of the instructions, which every new conversation shares. */
          cache_control: CACHED,
          /* The manner the user picked follows the main piece, which is the same bytes for each of them and so still read from the cache. */
          system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: CACHED }, ...(manner(personality) ? [{ type: 'text' as const, text: manner(personality) }] : [])],
          tools: searcher ? HANDED_TOOLS : TOOLS,
          messages: conversation,
        },
        { signal },
      );
      let first = true;
      /* Whether this request has put words in the reply, as opposed to an earlier one. */
      let spoke = false;
      stream.on('text', (delta) => {
        if (delta.trim()) spoke = worded = true;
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
      spent(discussing ? 'discussion' : 'chat', message);
      stillMine();
      conversation.push({ role: 'assistant', content: message.content });
      /* A long search can pause the turn; asking again with the same conversation resumes it. */
      if (message.stop_reason === 'pause_turn') continue;

      if (message.stop_reason === 'refusal') {
        if (!wrote) say("That's not something I can help with.");
        break;
      }
      const calls = message.content.filter((block) => block.type === 'tool_use');
      if (message.stop_reason !== 'tool_use' || calls.length === 0) {
        /* Having done what was asked and found no words for it, it says so plainly; only with nothing done is there nothing to say. */
        if (!worded) say(exchange.did.some((deed) => !deed.failed) ? 'Done.' : "I don't have anything to say to that.");
        break;
      }

      if (calls.some((call) => ['remember', 'update_memory', 'forget'].includes(call.name))) ownMemory = true;
      if (calls.some((call) => call.name === 'set_idea')) ownIdeas = true;
      if (calls.some((call) => call.name === 'write_document' || call.name === 'remove_document')) ownDocuments = true;
      /* Tell the screen what is taking the time, when something will. */
      const slow = calls.map((call) => workingOn(call.name, call.input)).find(Boolean);
      if (slow) options.onEvent?.({ type: 'working', what: slow });
      const results = await Promise.all(
        calls.map(async (call) => {
          const outcome = await changes(() =>
            runTool(call.name, call.input, {
              origin,
              heard: input,
              pages,
              ...(searcher && {
                searcher,
                searching: () => options.onEvent?.({ type: 'searching' }),
                found: (query: string, results: Finding[]) => options.onEvent?.({ type: 'found', query, results }),
                signal,
              }),
              wrote: ({ id, company, role }, parts) => options.onEvent?.({ type: 'application', id, company, role, ...parts }),
              handed: ({ id }) => options.onEvent?.({ type: 'document', id }),
              /* Only a channel that hands things over itself is told; the page opens its own Gallery. */
              ...(!options.screen && options.onEvent && { sent: (ids: string[]) => options.onEvent?.({ type: 'photos', ids }) }),
              discussion,
              ...(options.screen &&
                options.onEvent && {
                  control: (change) => options.onEvent?.({ type: 'control', ...change }),
                  ask: (change) => hands.ask((token) => options.onEvent?.({ type: 'control', ...change, token }), undefined, heard),
                  page: options.page,
                }),
            }),
          );
          exchange.did.push({ tool: call.name, input: call.input, result: outcome.content, ...(outcome.is_error && { failed: true }) });
          const { pictures, ...told } = outcome;
          if (!pictures?.length) return { type: 'tool_result' as const, tool_use_id: call.id, ...told };
          /* Pictures the tool found come after its words, in the order the words name them. */
          return {
            type: 'tool_result' as const,
            tool_use_id: call.id,
            ...told,
            content: [{ type: 'text' as const, text: told.content }, ...pictures.map((picture) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: picture.type as 'image/jpeg' | 'image/webp', data: picture.data } }))],
          };
        }),
      );
      /*
       * A newer message took this turn out of the conversation while its
       * tools were still at work. What they return belongs to nothing there
       * any more: put in, it is a result without its call, and the model
       * refuses every message from then on.
       */
      stillMine();
      conversation.push({ role: 'user', content: results });
      /*
       * Said and done in one request: the words came with the call and the
       * call worked, so the reply is complete. The results stay as the last
       * thing in the conversation and the user's next message joins them.
       */
      /* A tour is the exception among them: its call is followed by the telling. */
      const settled = (call: (typeof calls)[number]) => SPOKEN_WITH.has(call.name) && (call.input as { tour?: unknown }).tour == null;
      if (spoke && calls.every(settled) && results.every((result) => !result.is_error)) break;
    }
    /* What it changed in its own memory it already knows from doing it, so that needs no second telling. */
    if (running === turn && ownMemory) shown.memory = memory.describe();
    /* Nor does what it wrote to the board or to the page of the idea in discussion. */
    /* Nor the line for a document it has just written. */
    if (running === turn && ownDocuments) shown.documents = documents.describe();
    if (running === turn && ownIdeas) shown = { ...shown, ...considering(busy ? null : thoughts.due()) };
    if (running === turn) toStart = exchange.did.filter((step) => !step.failed && WAITS.test(step.result)).map((step) => short(step.input, 80)).join('; ') || null;
  } catch (error) {
    /* Forget the failed turn so the next one starts from a consistent conversation, and shows again what this one was shown. */
    if (running === turn) {
      takeBack(turn);
      shown = turn.shown;
      /*
       * Refused for what the conversation itself holds: asking again with the
       * same conversation would be refused again, for ever. It is let go, and
       * the next message starts a new one from the record of what was said.
       */
      if (error instanceof Anthropic.BadRequestError && /\bmessages\.\d+/.test(error.message)) {
        console.error('[mind] the conversation was refused and is started afresh:', error.message);
        conversation.length = 0;
        shown = {};
      }
    }
    exchange.problem = signal.aborted ? 'interrupted' : error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    if (running === turn) running = null;
    finish();
    exchange.said = exchange.said.replace(MARK, '');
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
  if (error instanceof Anthropic.APIError && /credit balance/i.test(error.message)) {
    return [503, 'My Anthropic account has run out of credit, so I can\'t think until it is topped up.'];
  }
  if (error instanceof Anthropic.APIError) {
    return [502, 'My brain returned an error. Try again in a moment.'];
  }
  /* The SDK throws a plain error when it finds no credentials at all. */
  return [503, "My brain isn't connected yet. I need an Anthropic API key before I can think."];
}
