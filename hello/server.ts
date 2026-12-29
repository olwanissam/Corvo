/*
 * The public door: a small server of its own for visitors who have one of
 * the owner's links. It shares no code and no memory with the private app.
 * What passes between the two is a folder: this side writes requests into
 * its inbox, and reads from state.json what the private app allows (which
 * links are good, who may not ask again, whether the door is closed, and
 * the few lines visitors may be told about the owner).
 *
 * Settings, all optional: HELLO_PORT (5181), HELLO_DATA (data/hello/),
 * HELLO_ANTHROPIC_API_KEY (a key of its own; without one, ANTHROPIC_API_KEY),
 * HELLO_MODEL (the cheaper model), HELLO_DAILY_DOLLARS (3).
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { LIMITS, counters } from './limits.ts';
import { Unavailable, mind } from './mind.ts';
import type { Brief, Visit } from './mind.ts';
import { RequestError, door, isZone } from './requests.ts';
import type { DoorState } from './requests.ts';
import { isManner, strengthOf } from './manner.ts';

const PORT = Number(process.env.HELLO_PORT ?? 5181);
const DATA = process.env.HELLO_DATA?.replace(/\/?$/, '/') || fileURLToPath(new URL('../data/hello/', import.meta.url));
const PAGE = fileURLToPath(new URL('./page/', import.meta.url));
const MODEL = process.env.HELLO_MODEL?.trim() || process.env.MODEL_CHEAPER?.trim() || 'claude-haiku-5-5';
const DAILY = Math.min(Math.max(Number(process.env.HELLO_DAILY_DOLLARS ?? 3) || 3, 0), 50);
const KEY = process.env.HELLO_ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_API_KEY?.trim() || undefined;
/* This process is started with the app's settings file. It needs one key from it; the rest are put out of its reach. */
for (const name of Object.keys(process.env)) if (/KEY|TOKEN|SECRET|PASSWORD|SUPABASE|GOOGLE|TELEGRAM|DATABASE|CLIENT_ID/i.test(name)) delete process.env[name];

/** What the private app says of the door, read again when the file changes. */
interface State extends DoorState {
  owner?: string;
  brief?: string;
  /** How the assistant talks to visitors, and how much of it shows: picked on the Visitors screen. */
  manner?: unknown;
  strength?: unknown;
  /** A line of the owner's own for the front page, which anyone can read. */
  front?: string;
  /** The links that open the door: the hash of each one's secret part, and a short id for it. */
  links?: { id: string; hash: string }[];
}
let state: State = {};
let stateAt = -1;
function current(): State {
  try {
    const at = statSync(`${DATA}state.json`).mtimeMs;
    if (at !== stateAt) {
      state = JSON.parse(readFileSync(`${DATA}state.json`, 'utf8')) as State;
      stateAt = at;
    }
  } catch {
    state = {};
    stateAt = -1;
  }
  return state;
}
const brief = (): Brief => {
  const now = current();
  return { owner: (now.owner ?? '').trim().slice(0, 60) || 'the owner', brief: (now.brief ?? '').trim().slice(0, 600), manner: isManner(now.manner) ? now.manner : 'classic', strength: strengthOf(now.strength) };
};
/** The owner's line for the front page, if they have written one. It is theirs, and still a stranger's text to a browser. */
const frontLine = () => (current().front ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
const escaped = (words: string) => words.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** An open page of text names its own address where it says {{origin}}, and carries the owner's line where it says {{front}}. */
function filled(page: string, file: string, origin: string): string {
  const line = frontLine();
  const front = !line ? '' : file.endsWith('.html') ? `<p class="front">${escaped(line)}</p>` : `From its owner: "${line}"`;
  return page.replaceAll('{{origin}}', origin).replace(/^[ \t]*\{\{front\}\}\n?/m, front ? (file.endsWith('.html') ? `      ${front}\n` : `${front}\n`) : '');
}
/** Whether visitors can be told whose door this is. Until the owner has written a name, it stays shut. */
const named = () => (current().owner ?? '').trim() !== '';
/** The id of the link a secret opens, if it is one of the owner's and still good. */
function linkOf(secret: unknown): string | null {
  if (typeof secret !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(secret)) return null;
  const hash = createHash('sha256').update(secret).digest('hex');
  return (current().links ?? []).find((link) => link.hash === hash)?.id ?? null;
}

const counts = counters(DATA, DAILY);
const requests = door(DATA);
const assistant = mind({ key: KEY, model: MODEL, door: requests, counts, brief });

/* The small sum a browser works out before a conversation starts, which costs a person nothing and a flood something. */
const SECRET = randomBytes(32);
const BITS = Number(process.env.HELLO_PROOF_BITS ?? 14);
const PROOF_MS = 10 * 60_000;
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
const MOST_CALLS = 150;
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
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store',
};
function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json', ...extra });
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
    if (size > 16_000) return null;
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
  const [, id] = /(?:^|;\s*)visit=([0-9a-f]{32})(?:;|$)/.exec(String(req.headers.cookie ?? '')) ?? [];
  const visit = id ? visits.get(id) : undefined;
  if (visit && Date.now() - visit.lastAt > LIMITS.idleMinutes * 60_000) return void visits.delete(visit.id);
  /* A link taken back closes the conversations that came by it. */
  if (visit && !(current().links ?? []).some((link) => link.id === visit.link)) return void visits.delete(visit.id);
  return visit;
};

/** Whether the assistant can be asked now; otherwise the page shows its plain form. */
const answering = () => assistant.ready() && counts.affordable();

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const address = addressOf(req);
  const entry = calls.get(address) ?? { since: Date.now(), count: 0 };
  entry.count += 1;
  calls.set(address, entry);
  if (entry.count > MOST_CALLS) return send(res, 429, { error: 'slow' }, { 'Retry-After': '300' });
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  const body = await read(req);
  if (!body) return send(res, 400, { error: 'request' });
  if (requests.paused()) return send(res, 200, { closed: true });

  if (path === '/api/open') {
    if (!linkOf(body.link)) return send(res, 200, { unknown: true });
    if (!named()) return send(res, 200, { closed: true });
    return send(res, 200, { challenge: challenge(), bits: BITS, owner: brief().owner, assistant: answering(), most: LIMITS.messageLength });
  }

  if (path === '/api/start') {
    const link = linkOf(body.link);
    if (!link) return send(res, 200, { unknown: true });
    if (!named()) return send(res, 200, { closed: true });
    if (!proven(body.challenge, body.nonce)) return send(res, 400, { error: 'proof' });
    if (!counts.allows(address, 'visits') || visits.size >= MOST_VISITS) return send(res, 429, { error: 'full' });
    counts.count(address, 'visits', link);
    const visit: Visit = { id: randomBytes(16).toString('hex'), link, address, language: body.language === 'ar' ? 'ar' : 'en', ...(isZone(body.zone) && { zone: body.zone }), messages: [], sent: 0, requests: 0, lastAt: Date.now() };
    visits.set(visit.id, visit);
    return send(res, 200, { ok: true, assistant: answering(), left: LIMITS.messagesPerVisit }, { 'Set-Cookie': `visit=${visit.id}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${LIMITS.idleMinutes * 60}` });
  }

  const visit = visitOf(req);
  if (!visit) return send(res, 401, { error: 'visit' });

  if (path === '/api/say') {
    const words = typeof body.text === 'string' ? body.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ').trim() : '';
    if (!words || words.length > LIMITS.messageLength) return send(res, 400, { error: 'length' });
    const wait = Math.ceil((visit.lastAt + LIMITS.cooldownSeconds * 1000 - Date.now()) / 1000);
    if (visit.sent > 0 && wait > 0) return send(res, 429, { error: 'wait', wait }, { 'Retry-After': String(wait) });
    if (visit.sent >= LIMITS.messagesPerVisit || !counts.allows(address, 'messages')) return send(res, 200, { over: true, form: visit.requests < LIMITS.requestsPerVisit });
    if (!answering()) return send(res, 200, { fallback: true });
    if (body.language === 'ar' || body.language === 'en') visit.language = body.language;
    visit.sent += 1;
    visit.lastAt = Date.now();
    counts.count(address, 'messages');
    try {
      const answer = await assistant.answer(visit, words);
      visit.lastAt = Date.now();
      return send(res, 200, { reply: answer.reply, left: LIMITS.messagesPerVisit - visit.sent, ...(answer.passed && { passed: answer.passed }) });
    } catch (error) {
      if (!(error instanceof Unavailable)) console.error('[hello]', error);
      return send(res, 200, { fallback: true });
    }
  }

  if (path === '/api/form') {
    if (visit.requests >= LIMITS.requestsPerVisit || !counts.allows(address, 'requests')) return send(res, 429, { error: 'full' });
    try {
      requests.message({ name: body.name, contact: body.contact, words: body.words, language: visit.language }, visit.link, true);
    } catch (error) {
      if (error instanceof RequestError) return send(res, 400, { error: 'form', field: /name/i.test(error.message) ? 'name' : /contact|address|number/i.test(error.message) ? 'contact' : 'words' });
      console.error('[hello] a request could not be written:', error instanceof Error ? error.message : error);
      return send(res, 500, { error: 'fault' });
    }
    visit.requests += 1;
    visit.did = 'form';
    visit.lastAt = Date.now();
    counts.count(address, 'requests', visit.link);
    return send(res, 200, { ok: true });
  }

  /*
   * A word about the page itself, with no name on it: one note from a
   * conversation. The rating comes first, at a press; what they write, if
   * they write anything, follows once and is added to the same note.
   */
  if (path === '/api/feedback') {
    const words = typeof body.words === 'string' ? body.words.trim() : '';
    if (visit.noted ? visit.noted.worded || !words : !counts.feedbackAllowed()) return send(res, 429, { error: 'full' });
    try {
      const note = requests.feedback({ rating: body.rating, words, language: visit.language, after: visit.did }, visit.link, visit.noted?.id);
      if (!visit.noted) counts.countFeedback();
      visit.noted = { id: note.id, worded: words !== '' };
    } catch (error) {
      if (error instanceof RequestError) return send(res, 400, { error: 'feedback' });
      console.error('[hello] a note of feedback could not be written:', error instanceof Error ? error.message : error);
      return send(res, 500, { error: 'fault' });
    }
    visit.lastAt = Date.now();
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'unknown' });
}

const FILES: Record<string, [string, string]> = {
  /* The bare address says what this is, for anyone who arrives without a link, Google's reviewers among them. */
  '/': ['home.html', 'text/html; charset=utf-8'],
  /* What every page here is drawn with: colour, type and spacing, in one place. */
  '/tokens.css': ['tokens.css', 'text/css; charset=utf-8'],
  '/hello.css': ['hello.css', 'text/css; charset=utf-8'],
  '/hello.js': ['hello.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  /* Two pages of plain text anyone may read without a link: Google asks an app that connects to it for both. */
  '/privacy': ['privacy.html', 'text/html; charset=utf-8'],
  '/terms': ['terms.html', 'text/html; charset=utf-8'],
  '/legal.css': ['legal.css', 'text/css; charset=utf-8'],
  /* The same in plain words for a language model that reads the site, and the picture shown when the front page is shared. */
  '/llms.txt': ['llms.txt', 'text/plain; charset=utf-8'],
  '/og.png': ['og.png', 'image/png'],
};

/*
 * What a search engine may read: the front page, the two legal pages and
 * what they are drawn with. Everything else on this site, a visitor's link
 * above all, stays out of every index.
 */
const PAGES = ['/', '/privacy', '/terms'];
const OPEN = new Set([...PAGES, '/llms.txt', '/og.png', '/favicon.svg', '/legal.css', '/tokens.css']);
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
    const allowed = [...OPEN].map((path) => `Allow: ${path === '/' ? '/$' : path}\n`).join('');
    return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end(`User-agent: *\n${allowed}Disallow: /\n${origin ? `\nSitemap: ${origin}/sitemap.xml\n` : ''}`);
  }
  if (pathname === '/sitemap.xml' && origin) {
    const listed = PAGES.map((path) => `  <url><loc>${origin}${path}</loc></url>\n`).join('');
    return void res.writeHead(200, { ...HEADERS, ...READABLE, 'Content-Type': 'application/xml; charset=utf-8' }).end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed}</urlset>\n`);
  }
  if (pathname.startsWith('/api/')) {
    return void api(req, res, pathname).catch((error) => {
      console.error('[hello]', error);
      if (!res.headersSent) send(res, 500, { error: 'fault' });
    });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, HEADERS).end();
  /* Every other address is the one page; it reads the link from its own address. */
  const [file, type] = FILES[pathname] ?? ['index.html', 'text/html; charset=utf-8'];
  /* Text goes out compressed to a browser that takes it: a third of the size on a phone's connection. */
  const packs = !type.startsWith('image/') && /(^|,)\s*gzip\s*(,|;|$)/i.test(String(req.headers['accept-encoding'] ?? ''));
  const open = OPEN.has(pathname);
  readFile(PAGE + file).then(
    (read) => {
      const body = open && type.startsWith('text/') ? Buffer.from(filled(read.toString('utf8'), file, origin)) : read;
      res.writeHead(200, { ...HEADERS, ...(open && READABLE), 'Content-Type': type, Vary: 'Accept-Encoding', ...(packs && { 'Content-Encoding': 'gzip' }) }).end(packs ? gzipSync(body) : body);
    },
    () => res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain' }).end('Not found'),
  );
}).listen(PORT, () => {
  console.log(`The public door is on http://localhost:${PORT} (${assistant.ready() ? `answering on ${MODEL}, up to $${DAILY} a day` : 'no key, so the plain form only'})`);
});
