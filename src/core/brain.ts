import { assistant } from './assistant';
import { board } from './board';
import type { ReplyEvent } from './items';
import { session } from './session';

/**
 * The seam where intelligence plugs in. A brain turns what the user said
 * into a stream of text. The default one talks to this app's own server,
 * which holds the API key and calls the language model.
 */
export interface Brain {
  respond(input: string, file?: File): AsyncIterable<string>;
}

/** An error whose message is a sentence the character can say out loud. */
export class BrainError extends Error {}

let inflight: AbortController | null = null;

/** Talks to this app's server, which holds the conversation and the API key. */
const serverBrain: Brain = {
  async *respond(input, file) {
    inflight?.abort();
    const controller = (inflight = new AbortController());

    try {
      const { mode } = session.getState();
      let response: Response;
      if (file) {
        const form = new FormData();
        form.set('file', file);
        form.set('text', input);
        form.set('mode', mode);
        response = await fetch('/api/file', { method: 'POST', body: form, signal: controller.signal });
      } else {
        response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: input, mode }),
          signal: controller.signal,
        });
      }
      if (!response.ok || !response.body) {
        const problem = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new BrainError(problem?.error ?? "I can't reach my brain right now.");
      }

      /* One JSON event per line: words to speak, and news of web searches. */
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
          else {
            /* The results panel takes the place of the day's cards. */
            board.close();
            if (event.type === 'searching') session.searching();
            else session.found(event.query, event.results, !searched);
            searched = true;
          }
        }
      }
    } finally {
      session.settle();
      /* Also runs when the reply is interrupted, which tells the server to stop writing it. */
      controller.abort();
      if (inflight === controller) inflight = null;
    }
  },
};

let brain: Brain = serverBrain;

export function setBrain(next: Brain) {
  brain = next;
}

/**
 * Hand the user's words, and a file if they attached one, to the brain and
 * speak the answer. Resolves true when the answer was spoken to the end.
 */
export async function ask(input: string, file?: File) {
  const heard = file ? (input ? `${file.name}: ${input}` : file.name) : input;
  assistant.hush();
  assistant.hear(heard);
  assistant.setMood('thinking');
  if (file) assistant.work(`Reading ${file.name}…`);
  try {
    return await assistant.say(brain.respond(input, file));
  } catch (error) {
    console.error(error);
    assistant.hear(heard);
    await assistant.say(
      error instanceof BrainError ? error.message : "I can't reach my brain right now.",
    );
    return false;
  }
}
