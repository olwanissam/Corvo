import { randomUUID } from 'node:crypto';

/**
 * The assistant's hand on a control, as seen from the server. Pressing a
 * button on the user's screen cannot be done from here: the request goes to
 * the page with the reply, the page does it and says what happened, and that
 * answer is what the tool reports. So the model is never told that something
 * was pressed when it was not.
 *
 * Requests are carried out one at a time, in the order they were made:
 * choosing a chord and then starting the drill on it only works that way round.
 *
 * A request is given up the moment the reply it belongs to is cut off, or the
 * page stops listening to that reply: nobody is left to answer it, and the
 * requests of the next reply must not queue behind it.
 */

export interface HandAnswer {
  ok: boolean;
  text: string;
}

/** How long the page has to answer. It may have a screen to open first. */
const ANSWER_MS = 9000;

const waiting = new Map<string, (answer: HandAnswer) => void>();
let line: Promise<unknown> = Promise.resolve();

export const hands = {
  /**
   * Have the page do something and wait for what it says. `send` is given the
   * token the answer must come back under. `cut` ends the wait: the reply was
   * stopped, or the page is no longer reading it.
   */
  ask(send: (token: string) => void, ms = ANSWER_MS, cut?: AbortSignal): Promise<HandAnswer> {
    const mine = line.then(
      () =>
        new Promise<HandAnswer>((resolve) => {
          if (cut?.aborted) return resolve({ ok: false, text: 'The reply was cut off before the page was asked, so this was not done.' });
          const token = randomUUID().slice(0, 8);
          const settle = (answer: HandAnswer) => {
            clearTimeout(timer);
            cut?.removeEventListener('abort', stopped);
            waiting.delete(token);
            resolve(answer);
          };
          const stopped = () => settle({ ok: false, text: 'The reply was cut off before the page answered, so take it that this was not done.' });
          const timer = setTimeout(() => settle({ ok: false, text: 'The page did not answer, so it is not known whether that was done. It may be closed or in the background.' }), ms);
          waiting.set(token, settle);
          cut?.addEventListener('abort', stopped, { once: true });
          send(token);
        }),
    );
    line = mine;
    return mine;
  },

  /** The page's answer has come. False when nobody is waiting for it any more. */
  answer(token: unknown, raw: Record<string, unknown>): boolean {
    const resolve = typeof token === 'string' ? waiting.get(token) : undefined;
    if (!resolve) return false;
    resolve({ ok: raw.ok === true, text: typeof raw.text === 'string' && raw.text.trim() ? raw.text.trim().slice(0, 6000) : raw.ok === true ? 'Done.' : 'It could not be done.' });
    return true;
  },
};
