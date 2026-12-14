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
  /** Have the page do something and wait for what it says. `send` is given the token the answer must come back under. */
  ask(send: (token: string) => void, ms = ANSWER_MS): Promise<HandAnswer> {
    const mine = line.then(
      () =>
        new Promise<HandAnswer>((resolve) => {
          const token = randomUUID().slice(0, 8);
          const timer = setTimeout(() => {
            waiting.delete(token);
            resolve({ ok: false, text: 'The page did not answer, so it is not known whether that was done. It may be closed or in the background.' });
          }, ms);
          waiting.set(token, (answer) => {
            clearTimeout(timer);
            waiting.delete(token);
            resolve(answer);
          });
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
