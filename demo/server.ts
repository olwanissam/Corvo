/*
 * The demo: a public page that shows what the assistant does, on a day that
 * is made up, for people who might want one of their own. It is a small
 * server apart from the private app and from the visitors' door, and shares
 * no memory with either. It reads nothing of the owner's: the day it shows
 * and answers about is one of the invented ones in worlds/.
 *
 * It does three things: serves the page, answers a few questions a visitor
 * types about the invented day (on the cheaper model, under a daily cap),
 * and takes an email address for the waiting list, which it writes into its
 * inbox folder for the private app to collect.
 *
 * Settings, all optional: DEMO_PORT (5182), DEMO_DATA (data/demo/),
 * DEMO_ANTHROPIC_API_KEY (a key of its own; without one, the door's
 * HELLO_ANTHROPIC_API_KEY, then ANTHROPIC_API_KEY), DEMO_MODEL (the cheaper
 * model), DEMO_DAILY_DOLLARS (1; 0 switches the live questions off).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { LIMITS, counters } from './limits.ts';
import { Unavailable, mind } from './mind.ts';
import type { Visit, World } from './mind.ts';
import { readdirSync } from 'node:fs';

const PORT = Number(process.env.DEMO_PORT ?? 5182);
const DATA = process.env.DEMO_DATA?.replace(/\/?$/, '/') || fileURLToPath(new URL('../data/demo/', import.meta.url));
const PAGE = fileURLToPath(new URL('./page/', import.meta.url));
/* The pages of the door and of the demo are drawn with the same colours, type and spacing, kept once. */
const TOKENS = fileURLToPath(new URL('../hello/page/tokens.css', import.meta.url));
const WORLDS_AT = fileURLToPath(new URL('./worlds/', import.meta.url));
const MODEL = process.env.DEMO_MODEL?.trim() || process.env.MODEL_CHEAPER?.trim() || 'claude-haiku-5-5';
const asked = Number(process.env.DEMO_DAILY_DOLLARS ?? 1);
const DAILY = Math.min(Math.max(Number.isFinite(asked) ? asked : 1, 0), 20);
const KEY = process.env.DEMO_ANTHROPIC_API_KEY?.trim() || process.env.HELLO_ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_API_KEY?.trim() || undefined;
/* This process is started with the app's settings file. It needs one key from it; the rest are put out of its reach. */
for (const name of Object.keys(process.env)) if (/KEY|TOKEN|SECRET|PASSWORD|SUPABASE|GOOGLE|TELEGRAM|DATABASE|CLIENT_ID/i.test(name)) delete process.env[name];

/*
 * The made-up days, one file each. A visitor is shown one of them, another
 * one each time, so that the page is not the same on every visit.
 */
const WORLDS = new Map<string, World>(
  readdirSync(WORLDS_AT)
    .filter((name) => /^[a-z]+\.json$/.test(name))
    .sort()
    .map((name) => {
      const world = JSON.parse(readFileSync(`${WORLDS_AT}${name}`, 'utf8')) as World;
      return [world.id, world] as const;
    }),
);
if (WORLDS.size === 0) throw new Error('demo/worlds/ holds no day to show');
const FIRST = [...WORLDS.keys()][0];
/** The day asked for by name; without one, any day but the one the visitor saw last. */
function pick(who: unknown, last: unknown): World {
  if (typeof who === 'string' && WORLDS.has(who)) return WORLDS.get(who)!;
  const others = [...WORLDS.values()].filter((world) => world.id !== last);
  const from = others.length > 0 ? others : [...WORLDS.values()];
  return from[Math.floor(Math.random() * from.length)];
}
const counts = counters(DATA, DAILY);
const assistant = mind({ key: KEY, model: MODEL, counts, worlds: WORLDS });
const INBOX = `${DATA}inbox/`;

/* The small sum a browser works out before it may ask or join, which costs a person nothing and a flood something. */
const SECRET = randomBytes(32);
const BITS = Number(process.env.DEMO_PROOF_BITS ?? 14);
const PROOF_MS = 30 * 60_000;
const used = new Map<string, number>();
function challenge(): string {
  const body = `${Date.now() + PROOF_MS}.${randomBytes(9).toString('hex')}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('hex').slice(0, 32)}`;
}
function proven(given: unknown, nonce: unknown): boolean {
  if (typeof given !== 'string' || typeof nonce !== 'string' || nonce.length > 24 || given.length > 120) return false;
  const [until, salt, sign] = given.split('.');
  const body = `${until}.${salt}`;
  const right = createHmac('sha256', SECRET).update(body).digest('hex').slice(0, 32);
  if (!sign || sign.length !== right.length || !timingSafeEqual(Buffer.from(sign), Buffer.from(right))) return false;
  if (!(Number(until) > Date.now()) || used.has(given)) return false;
  const digest = createHash('sha256').update(`${given}.${nonce}`).digest();
  for (let bit = 0; bit < BITS; bit++) if (digest[bit >> 3] & (0x80 >> (bit & 7))) return false;
  used.set(given, Number(until));
  return true;
}

const visits = new Map<string, Visit>();
const MOST_VISITS = 400;
/* How often one address may call at all, whatever it asks: this many times in five minutes. */
const calls = new Map<string, { since: number; count: number }>();
const MOST_CALLS = 120;
const sweep = setInterval(() => {
  const now = Date.now();
  for (const [id, visit] of visits) if (now - visit.lastAt > LIMITS.idleMinutes * 60_000) visits.delete(id);
  for (const [key, until] of used) if (until < now) used.delete(key);
  for (const [address, entry] of calls) if (now - entry.since > 300_000) calls.delete(address);
}, 60_000);
sweep.unref();

const PRIVATE = /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|^::1$/;
/** Who is calling: the address the proxy in front reports, when the call comes through one. */
function addressOf(req: IncomingMessage): string {
  const from = req.socket.remoteAddress ?? '';
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((part) => part.trim()).filter(Boolean).at(-1);
  return (PRIVATE.test(from) && forwarded ? forwarded : from).slice(0, 64);
}

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store',
};
function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
  res.writeHead(status, { ...HEADERS, 'X-Robots-Tag': 'noindex', 'Content-Type': 'application/json', ...extra });
  res.end(JSON.stringify(body));
}

async function read(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return null;
  /* A page on another site may not speak for the visitor. */
  const origin = req.headers.origin;
  if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 8000) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const visitOf = (req: IncomingMessage): Visit | undefined => {
  const [, id] = /(?:^|;\s*)demo=([0-9a-f]{32})(?:;|$)/.exec(String(req.headers.cookie ?? '')) ?? [];
  const visit = id ? visits.get(id) : undefined;
  if (visit && Date.now() - visit.lastAt > LIMITS.idleMinutes * 60_000) return void visits.delete(visit.id);
  return visit;
};

/** Whether a question can be answered now; otherwise the page says the live part is resting and keeps its scenes. */
const answering = () => assistant.ready() && counts.affordable();

/** One line of a stranger's text: no control characters, no runs of space, cut to length. */
const tidy = (words: unknown, most: number) => (typeof words === 'string' ? words.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');
const EMAIL = /^[^\s@<>"',;:\\]{1,64}@[^\s@<>"',;:\\]{1,190}\.[^\s@<>"',;:\\.]{2,24}$/;

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const address = addressOf(req);
  const entry = calls.get(address) ?? { since: Date.now(), count: 0 };
  entry.count += 1;
  calls.set(address, entry);
  if (entry.count > MOST_CALLS) return send(res, 429, { error: 'slow' }, { 'Retry-After': '300' });
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  const body = await read(req);
  if (!body) return send(res, 400, { error: 'request' });

  /* What the page needs before it asks or joins: a sum to work out, and whether a question would be answered now. */
  if (path === '/api/open') {
    const visit = visitOf(req);
    return send(res, 200, { challenge: challenge(), bits: BITS, live: answering(), left: LIMITS.questionsPerVisit - (visit?.asked ?? 0), most: LIMITS.questionLength });
  }

  if (path === '/api/ask') {
    const words = tidy(body.text, LIMITS.questionLength + 1);
    if (!words || words.length > LIMITS.questionLength) return send(res, 400, { error: 'text' });
    let visit = visitOf(req);
    let cookie: Record<string, string> = {};
    /* The day the visitor has in front of them, when the page names one of them. */
    const about = typeof body.world === 'string' && WORLDS.has(body.world) ? body.world : null;
    if (!visit) {
      /* The first question of a visit carries the sum; the ones after it ride on the cookie it earns. */
      if (!proven(body.challenge, body.nonce)) return send(res, 400, { error: 'proof' });
      if (visits.size >= MOST_VISITS) return send(res, 200, { resting: true });
      visit = { id: randomBytes(16).toString('hex'), address, world: about ?? FIRST, messages: [], asked: 0, lastAt: Date.now() };
      visits.set(visit.id, visit);
      cookie = { 'Set-Cookie': `demo=${visit.id}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${LIMITS.idleMinutes * 60}` };
    }
    /* Another day picked on the page: what was said about the last one is nothing to this one. The questions already asked still count. */
    if (about && visit.world !== about) {
      visit.world = about;
      visit.messages = [];
    }
    if (visit.asked >= LIMITS.questionsPerVisit) return send(res, 200, { over: true, left: 0 }, cookie);
    const wait = Math.ceil((visit.lastAt + LIMITS.cooldownSeconds * 1000 - Date.now()) / 1000);
    if (visit.asked > 0 && wait > 0) return send(res, 429, { error: 'wait', wait }, { ...cookie, 'Retry-After': String(wait) });
    if (!counts.allows(address, 'questions')) return send(res, 200, { over: true, left: 0 }, cookie);
    if (!answering()) return send(res, 200, { resting: true }, cookie);
    visit.lastAt = Date.now();
    try {
      const reply = await assistant.answer(visit, words);
      visit.asked += 1;
      visit.lastAt = Date.now();
      counts.count(address, 'questions');
      return send(res, 200, { reply, left: LIMITS.questionsPerVisit - visit.asked }, cookie);
    } catch (error) {
      if (error instanceof Unavailable) return send(res, 200, { resting: true }, cookie);
      throw error;
    }
  }

  /*
   * The waiting list. The address is written to the inbox for the private
   * app to collect, and nothing here ever reads it back, so the answer is
   * the same whether or not that address was already on the list.
   */
  if (path === '/api/join') {
    /* A field no person sees or fills in. What fills it in is thanked and forgotten. */
    if (typeof body.website === 'string' && body.website !== '') return send(res, 200, { ok: true });
    const email = tidy(body.email, LIMITS.emailLength + 1).toLowerCase();
    if (!email || email.length > LIMITS.emailLength || !EMAIL.test(email)) return send(res, 400, { error: 'email' });
    if (typeof body.note === 'string' && body.note.length > LIMITS.noteLength * 2) return send(res, 400, { error: 'note' });
    if (!proven(body.challenge, body.nonce)) return send(res, 400, { error: 'proof' });
    if (!counts.allows(address, 'joins')) return send(res, 429, { error: 'full' });
    const id = randomBytes(6).toString('hex');
    const note = tidy(body.note, LIMITS.noteLength);
    try {
      mkdirSync(INBOX, { recursive: true });
      writeFileSync(`${INBOX}${id}.tmp`, JSON.stringify({ id, at: new Date().toISOString(), email, ...(note && { note }) }));
      renameSync(`${INBOX}${id}.tmp`, `${INBOX}${id}.json`);
    } catch (error) {
      console.error('[demo] an address could not be written:', error instanceof Error ? error.message : error);
      return send(res, 500, { error: 'fault' });
    }
    counts.count(address, 'joins');
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'unknown' });
}

const FILES: Record<string, [string, string]> = {
  '/': [`${PAGE}index.html`, 'text/html; charset=utf-8'],
  '/privacy': [`${PAGE}privacy.html`, 'text/html; charset=utf-8'],
  '/tokens.css': [TOKENS, 'text/css; charset=utf-8'],
  '/demo.css': [`${PAGE}demo.css`, 'text/css; charset=utf-8'],
  '/demo.js': [`${PAGE}demo.js`, 'text/javascript; charset=utf-8'],
  '/corvo.svg': [`${PAGE}corvo.svg`, 'image/svg+xml'],
  '/favicon.svg': [`${PAGE}favicon.svg`, 'image/svg+xml'],
  '/og.png': [`${PAGE}og.png`, 'image/png'],
  /* The same in plain words for a language model that reads the site. */
  '/llms.txt': [`${PAGE}llms.txt`, 'text/plain; charset=utf-8'],
};
/* The whole of this site is meant to be found and read. */
const PAGES = ['/', '/privacy'];
const READABLE = { 'X-Robots-Tag': 'all', 'Cache-Control': 'public, max-age=600' };

/** The address this site was asked for by, for the pages to name themselves with. It is not written into the code. */
function originOf(req: IncomingMessage): string {
  const host = String(req.headers.host ?? '');
  if (!/^[\w.-]+(:\d+)?$/.test(host)) return '';
  return `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${host}`;
}

createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname === '/healthz') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
  const origin = originOf(req);
  if (pathname === '/robots.txt') {
    return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end(`User-agent: *\nAllow: /\nDisallow: /api/\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`);
  }
  if (pathname === '/sitemap.xml' && origin) {
    const listed = PAGES.map((path) => `  <url><loc>${origin}${path}</loc></url>\n`).join('');
    return void res.writeHead(200, { ...HEADERS, ...READABLE, 'Content-Type': 'application/xml; charset=utf-8' }).end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed}</urlset>\n`);
  }
  if (pathname.startsWith('/api/')) {
    return void api(req, res, pathname).catch((error) => {
      console.error('[demo]', error);
      if (!res.headersSent) send(res, 500, { error: 'fault' });
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, HEADERS).end();
  /* One of the made-up days: the one named by ?who=, else any but the one named by ?not=. Never kept by a browser, so that the next visit gets another. */
  if (pathname === '/world.json') {
    const asked = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const body = JSON.stringify({ ...pick(asked.get('who'), asked.get('not')), count: WORLDS.size });
    return void res.writeHead(200, { ...HEADERS, 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' }).end(req.method === 'HEAD' ? undefined : body);
  }
  const found = FILES[pathname];
  if (!found) return void res.writeHead(404, { ...HEADERS, 'X-Robots-Tag': 'noindex', 'Content-Type': 'text/plain' }).end('Not found');
  const [file, type] = found;
  /* Text goes out compressed to a browser that takes it: a third of the size on a phone's connection. */
  const packs = !type.startsWith('image/png') && /(^|,)\s*gzip\s*(,|;|$)/i.test(String(req.headers['accept-encoding'] ?? ''));
  readFile(file).then(
    (bytes) => {
      /* A page of text names its own address where it says {{origin}}. */
      const body = type.startsWith('text/') ? Buffer.from(bytes.toString('utf8').replaceAll('{{origin}}', origin)) : bytes;
      res.writeHead(200, { ...HEADERS, ...READABLE, 'Content-Type': type, Vary: 'Accept-Encoding', ...(packs && { 'Content-Encoding': 'gzip' }) }).end(req.method === 'HEAD' ? undefined : packs ? gzipSync(body) : body);
    },
    () => res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain' }).end('Not found'),
  );
}).listen(PORT, () => {
  console.log(`The demo is on http://localhost:${PORT} (${assistant.ready() ? (DAILY > 0 ? `live questions on ${MODEL}, up to $${DAILY} a day` : 'live questions switched off') : 'no key, so the scenes only'})`);
});
