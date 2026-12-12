import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ASSISTANT_NAME } from '../src/config.ts';
import { readJson } from './http.ts';

/**
 * Who may use the app. With ACCESS_PASSWORD set, every page and every API
 * call needs a signed-in browser: the password is asked once and a cookie
 * keeps that browser signed in for 30 days. Without it, only a browser on
 * this same machine gets in, so the app is never open to a network by
 * accident.
 */

const COOKIE = 'corvo_session';
const SESSION_DAYS = 30;
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60_000;

const password = () => process.env.ACCESS_PASSWORD ?? '';
/* Signing with a key made from the password means changing the password signs every browser out. */
const sign = (expires: string) => createHmac('sha256', createHash('sha256').update(`corvo-session:${password()}`).digest()).update(expires).digest('hex');
const same = (a: string, b: string) => {
  const [x, y] = [createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest()];
  return timingSafeEqual(x, y);
};

function signedIn(req: IncomingMessage) {
  const cookie = (req.headers.cookie ?? '').split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  const [expires, signature] = (cookie?.slice(COOKIE.length + 1) ?? '').split('.');
  return Boolean(expires && signature) && Number(expires) > Date.now() && same(signature, sign(expires));
}

/** A request made on this machine itself, not passed along by a proxy from somewhere else. */
function local(req: IncomingMessage) {
  const from = req.socket.remoteAddress ?? '';
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(from) && !req.headers['x-forwarded-for'];
}

const caller = (req: IncomingMessage) => String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
const tries = new Map<string, { count: number; until: number }>();

const page = (body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${ASSISTANT_NAME}</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0b1626;color:#f1f6fb;font:16px system-ui,sans-serif}
form,p{width:min(20rem,calc(100vw - 3rem));display:grid;gap:.7rem;line-height:1.5}h1{margin:0;font-size:1.3rem}
input,button{padding:.7rem .9rem;border-radius:.7rem;border:1px solid #ffffff33;background:#ffffff12;color:inherit;font:inherit}
button{background:#74ecff;color:#06202a;font-weight:700;border:0;cursor:pointer}small{color:#ffb4a8;min-height:1.2em}</style>${body}</html>`;

const LOGIN = page(`<form><h1>${ASSISTANT_NAME}</h1><input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required><button>Sign in</button><small></small></form>
<script>document.querySelector('form').onsubmit = async (event) => { event.preventDefault();
const answer = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: event.target.password.value }) });
if (answer.ok) location.reload(); else document.querySelector('small').textContent = (await answer.json()).error; };</script>`);

const CLOSED = page(`<p><strong>${ASSISTANT_NAME} is locked.</strong> No password has been set, so only a browser on the machine running it can open it. Set ACCESS_PASSWORD in its .env file and restart to sign in from elsewhere.</p>`);

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function login(req: IncomingMessage, res: ServerResponse) {
  const who = caller(req);
  const record = tries.get(who);
  if (record && record.count >= MAX_TRIES && record.until > Date.now()) return json(res, 429, { error: 'Too many wrong tries. Wait fifteen minutes.' });
  const given = ((await readJson(req).catch(() => ({}))) as { password?: unknown }).password;
  if (typeof given !== 'string' || !same(given, password())) {
    tries.set(who, { count: (record && record.until > Date.now() ? record.count : 0) + 1, until: Date.now() + LOCK_MS });
    await new Promise((resolve) => setTimeout(resolve, 600));
    return json(res, 401, { error: 'That is not the password.' });
  }
  tries.delete(who);
  const expires = String(Date.now() + SESSION_DAYS * 86_400_000);
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  json(res, 200, {}, { 'Set-Cookie': `${COOKIE}=${expires}.${sign(expires)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}` });
}

/**
 * Call first for every request. Returns true when it has answered the
 * request itself (a refusal, the sign-in page, or signing in), false when
 * the request may go ahead.
 */
export function guard(req: IncomingMessage, res: ServerResponse): boolean {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const html = (status: number, body: string) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
  const wantsPage = req.method === 'GET' && !pathname.startsWith('/api/') && (req.headers.accept ?? '').includes('text/html');

  if (!password()) {
    if (local(req)) return false;
    if (wantsPage) html(403, CLOSED);
    else json(res, 403, { error: 'Locked: no ACCESS_PASSWORD is set.' });
    return true;
  }
  if (pathname === '/api/login' && req.method === 'POST') {
    void login(req, res);
    return true;
  }
  if (pathname === '/api/logout') {
    json(res, 200, {}, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; Max-Age=0` });
    return true;
  }
  if (signedIn(req)) return false;
  if (wantsPage) html(401, LOGIN);
  else json(res, 401, { error: 'Sign in first.' });
  return true;
}
