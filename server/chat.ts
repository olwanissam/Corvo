import Anthropic from '@anthropic-ai/sdk';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ReplyEvent } from '../src/core/items.ts';
import { explain, think } from './mind.ts';
import { fail, readJson } from './http.ts';

/**
 * POST /api/chat  { text, mode? }  ->  the reply as a stream of ReplyEvent
 * objects, one JSON object per line. Failures before the first byte come
 * back as a JSON `{ error }` with an error status, where the error is a
 * sentence the character can say out loud.
 */
export async function handleChat(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return fail(res, 405, 'That is not how to talk to me.');

  let text: string;
  let discuss = false;
  try {
    const body = (await readJson(req)) as { text?: unknown; mode?: unknown };
    if (typeof body.text !== 'string' || !body.text.trim()) throw new Error('No text');
    text = body.text.trim();
    discuss = body.mode === 'discuss';
  } catch {
    return fail(res, 400, "I couldn't read that message.");
  }

  try {
    const write = (event: ReplyEvent) => {
      if (res.destroyed) return;
      if (!res.headersSent) {
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
        });
      }
      res.write(`${JSON.stringify(event)}\n`);
    };
    await think(text, 'assistant', (delta) => write({ type: 'text', delta }), {
      mode: discuss ? 'discuss' : 'assist',
      onEvent: write,
    });
    res.end();
  } catch (error) {
    /* A newer message, or the user leaving, cancelled this one. */
    if (error instanceof Anthropic.APIUserAbortError || res.destroyed) return void res.end();
    if (res.headersSent) return void res.end();
    const [status, sentence] = explain(error);
    if (status >= 500) console.error('[chat]', error);
    fail(res, status, sentence);
  }
}
