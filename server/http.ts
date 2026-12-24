import type { IncomingMessage, ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';

const MAX_BODY_BYTES = 256_000;

/** Answers shorter than this fit in one packet as they are, so compressing them gains nothing. */
const WORTH_COMPRESSING = 1024;

export function send(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  /* Lists of items, the history and the like shrink to a fraction, and it takes a millisecond or two. */
  const accepted = String((res.req as IncomingMessage | undefined)?.headers?.['accept-encoding'] ?? '');
  if (text !== undefined && text.length >= WORTH_COMPRESSING && /(^|,)\s*gzip\s*(,|;|$)/i.test(accepted)) {
    const packed = gzipSync(text);
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': packed.length, Vary: 'Accept-Encoding' });
    return void res.end(packed);
  }
  res.writeHead(status, headers);
  res.end(text);
}

export const fail = (res: ServerResponse, status: number, error: string) => send(res, status, { error });

/** A request body larger than the caller allows. */
export class BodyTooLarge extends Error {}

/** The whole body as bytes, up to `most` of them. */
export async function readBytes(req: IncomingMessage, most: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > most) throw new BodyTooLarge();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export async function readJson(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY_BYTES) throw new Error('Body too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
