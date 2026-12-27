import { assistant } from './assistant';
import { board } from './board';
import { controls } from './control';
import type { ReplyEvent } from './items';
import { session } from './session';

/**
 * The seam where intelligence plugs in. A brain turns what the user said
 * into a stream of text. The default one talks to this app's own server,
 * which holds the API key and calls the language model.
 */
export interface Brain {
  /**
   * `spokenOver`: the user spoke over the last reply, and this is the last of it they heard; empty when they heard none.
   * `again`: the same message once more, its reply having been cut off unheard.
   */
  respond(input: string, file?: File, spokenOver?: string, again?: boolean): AsyncIterable<string>;
  /** Give up on the reply being written, if there is one. */
  cancel?(): void;
}

/** An error whose message is a sentence the character can say out loud. */
export class BrainError extends Error {}

let inflight: AbortController | null = null;

/** Talks to this app's server, which holds the conversation and the API key. */
const serverBrain: Brain = {
  async *respond(input, file, spokenOver, again) {
    inflight?.abort();
    const controller = (inflight = new AbortController());

    try {
      const { mode } = session.getState();
      /* What the page can do and how it is set, for the tools that change it. */
      const page = controls.page();
      controls.sent();
      let response: Response;
      if (file) {
        const form = new FormData();
        form.set('file', file);
        form.set('text', input);
        form.set('mode', mode);
        if (page) form.set('page', JSON.stringify(page));
        response = await fetch('/api/file', { method: 'POST', body: form, signal: controller.signal });
      } else {
        response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: input, mode, ...(spokenOver !== undefined && { spokenOver }), ...(again && { again }), ...(page && { page }) }),
          signal: controller.signal,
        });
      }
      if (!response.ok || !response.body) {
        const problem = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new BrainError(problem?.error ?? "I can't reach my brain right now.");
      }

      /* One JSON event per line: words to speak, news of web searches, and changes to make on the page. */
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      let searched = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (pending + value).split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line) as ReplyEvent;
          if (event.type === 'text') yield event.delta;
          else if (event.type === 'application') session.wrote(event.id);
          else if (event.type === 'working') assistant.work(event.what);
          else if (event.type === 'control') controls.apply(event);
          else if (event.type === 'document' || event.type === 'photos') continue;
          else {
            /* The results panel takes the place of the day's cards. */
            board.close();
            if (event.type === 'searching') session.searching();
            else session.found(event.query, event.results, !searched);
            searched = true;
          }
        }
      }
    } catch (error) {
      /* Cancelled on purpose, by a newer message or by the user speaking: the reply just ends here. */
      if (controller.signal.aborted) return;
      throw error;
    } finally {
      session.settle();
      /* Also runs when the reply is interrupted, which tells the server to stop writing it. */
      controller.abort();
      if (inflight === controller) inflight = null;
    }
  },

  cancel() {
    inflight?.abort();
  },
};

let brain: Brain = serverBrain;

export function setBrain(next: Brain) {
  brain = next;
}

/**
 * Hand the user's words, and a file if they attached one, to the brain and
 * speak the answer. Resolves true when the answer was spoken to the end.
 * `spokenOver` is passed when the user cut the last reply short by speaking:
 * the last of it they heard (empty when none), so the model does not assume
 * they heard it all. `again` marks a message sent a second time because its
 * reply was cut off by a noise.
 */
export async function ask(input: string, file?: File, spokenOver?: string, again?: boolean) {
  const heard = file ? (input ? `${file.name}: ${input}` : file.name) : input;
  assistant.hush();
  assistant.hear(heard);
  assistant.setMood('thinking');
  if (file) assistant.work(`${file.type.startsWith('image/') ? 'Looking at' : 'Reading'} ${file.name}…`);
  try {
    /* Being hushed cancels the request at once, even before the first word of the reply has arrived. */
    const answered = await assistant.say(brain.respond(input, file, spokenOver, again), () => brain.cancel?.());
    controls.done(answered);
    return answered;
  } catch (error) {
    controls.done(false);
    console.error(error);
    assistant.hear(heard);
    await assistant.say(
      error instanceof BrainError ? error.message : "I can't reach my brain right now.",
    );
    return false;
  }
}
