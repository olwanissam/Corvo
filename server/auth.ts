import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_NAME } from '../src/config.ts';
import { allowedEmails, googleClient, googleOn, whoSigned } from './google.ts';
import { readJson } from './http.ts';

/**
 * Who may use the app. Every page and every API call needs a signed-in
 * browser, and a cookie keeps a browser signed in for 30 days.
 *
 * With GOOGLE_CLIENT_ID and GOOGLE_ALLOWED_EMAIL set, signing in is done
 * with Google and only the allowed account gets in; a password, if one is
 * also set, opens nothing. With only ACCESS_PASSWORD set, the password is
 * asked. With neither, only a browser on this same machine gets in, so the
 * app is never open to a network by accident.
 */

const COOKIE = 'corvo_session';
const SESSION_DAYS = 30;
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60_000;

const password = () => process.env.ACCESS_PASSWORD ?? '';

const KEY_FILE = fileURLToPath(new URL('../data/session.key', import.meta.url));
let ownKey: string | undefined;
/**
 * A secret of this installation's own, made the first time it is needed and
 * kept beside the rest of its data. Signing in with Google leaves no
 * password to sign the cookie with, and nothing Google gives us is secret.
 */
function ownSecret(): string {
  if (ownKey) return ownKey;
  try {
    const saved = readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/.test(saved)) return (ownKey = saved);
  } catch {
    /* Not made yet. */
  }
  ownKey = randomBytes(32).toString('hex');
  try {
    mkdirSync(dirname(KEY_FILE), { recursive: true });
    writeFileSync(KEY_FILE, `${ownKey}\n`, { mode: 0o600 });
  } catch (error) {
    console.error(`[auth] the session key could not be saved, so a restart will sign every browser out: ${error instanceof Error ? error.message : error}`);
  }
  return ownKey;
}

/*
 * Signing with a key made from the password means changing the password signs every browser out.
 * With Google it is made from who is allowed in, so changing that does the same.
 */
const secret = () => (googleOn() ? `corvo-session:google:${googleClient()}:${allowedEmails().join(',')}:${ownSecret()}` : `corvo-session:${password()}`);
const sign = (expires: string) => createHmac('sha256', createHash('sha256').update(secret()).digest()).update(expires).digest('hex');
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

const page = (body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><title>${ASSISTANT_NAME}</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0b1626;color:#f1f6fb;font:16px system-ui,sans-serif}
form,main,p{width:min(20rem,calc(100vw - 3rem));display:grid;gap:.7rem;line-height:1.5}h1{margin:0;font-size:1.3rem}#google{min-height:44px;color-scheme:light}
input,button{padding:.7rem .9rem;border-radius:.7rem;border:1px solid #ffffff33;background:#ffffff12;color:inherit;font:inherit}
button{background:#74ecff;color:#06202a;font-weight:700;border:0;cursor:pointer}small{color:#ffb4a8;min-height:1.2em}</style>${body}</html>`;

const LOGIN = page(`<form><h1>${ASSISTANT_NAME}</h1><input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required><button>Sign in</button><small></small></form>
<script>document.querySelector('form').onsubmit = async (event) => { event.preventDefault();
const answer = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: event.target.password.value }) });
if (answer.ok) location.reload(); else document.querySelector('small').textContent = (await answer.json()).error; };</script>`);

/**
 * The page with Google's own button on it. Google's script draws the button and, once an account is picked,
 * hands this page the signed note that /api/login/google then checks.
 */
const googleLoginPage = () =>
  page(`<main><h1>${ASSISTANT_NAME}</h1><div id="google"></div><small></small></main>
<script>const say = (text) => { document.querySelector('small').textContent = text; };
async function picked(answer) { say('');
try { const sent = await fetch('/api/login/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: answer.credential }) });
if (sent.ok) location.reload(); else say((await sent.json()).error); } catch { say('The sign-in could not be sent. Check the connection and try again.'); } }
function start() { google.accounts.id.initialize({ client_id: ${JSON.stringify(googleClient()).replace(/</g, '\\u003c')}, callback: picked, ux_mode: 'popup' });
google.accounts.id.renderButton(document.getElementById('google'), { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', width: 280 }); }</script>
<script src="https://accounts.google.com/gsi/client" async onload="start()" onerror="say('Google could not be reached to sign in. Check the connection and reload.')"></script>`);

const CLOSED = page(`<p><strong>${ASSISTANT_NAME} is locked.</strong> No sign-in has been set up, so only a browser on the machine running it can open it. To sign in from elsewhere, set GOOGLE_CLIENT_ID and GOOGLE_ALLOWED_EMAIL (or ACCESS_PASSWORD) in its .env file and restart.</p>`);

if ((googleClient() !== '') !== (allowedEmails().length > 0)) {
  console.warn('[auth] Google sign-in needs both GOOGLE_CLIENT_ID and GOOGLE_ALLOWED_EMAIL. Only one is set, so it is off.');
}

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

const lockedOut = (who: string) => {
  const record = tries.get(who);
  return Boolean(record && record.count >= MAX_TRIES && record.until > Date.now());
};

/** Count a wrong try against the caller, and make them wait a little for the answer. */
async function refuse(res: ServerResponse, who: string, status: number, error: string) {
  const record = tries.get(who);
  tries.set(who, { count: (record && record.until > Date.now() ? record.count : 0) + 1, until: Date.now() + LOCK_MS });
  await new Promise((resolve) => setTimeout(resolve, 600));
  json(res, status, { error });
}

/** Let the caller's browser in: the cookie that keeps it signed in. */
function admit(req: IncomingMessage, res: ServerResponse, who: string) {
  tries.delete(who);
  const expires = String(Date.now() + SESSION_DAYS * 86_400_000);
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  json(res, 200, {}, { 'Set-Cookie': `${COOKIE}=${expires}.${sign(expires)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure}` });
}

async function login(req: IncomingMessage, res: ServerResponse) {
  const who = caller(req);
  if (lockedOut(who)) return json(res, 429, { error: 'Too many wrong tries. Wait fifteen minutes.' });
  const given = ((await readJson(req).catch(() => ({}))) as { password?: unknown }).password;
  if (typeof given !== 'string' || !same(given, password())) return refuse(res, who, 401, 'That is not the password.');
  admit(req, res, who);
}

async function googleLogin(req: IncomingMessage, res: ServerResponse) {
  const who = caller(req);
  if (lockedOut(who)) return json(res, 429, { error: 'Too many wrong tries. Wait fifteen minutes.' });
  const given = ((await readJson(req).catch(() => ({}))) as { credential?: unknown }).credential;
  let signed: Awaited<ReturnType<typeof whoSigned>>;
  try {
    signed = await whoSigned(given);
  } catch (error) {
    console.error(`[auth] ${error instanceof Error ? error.message : error}`);
    return json(res, 503, { error: 'Google could not be reached to check the sign-in. Try again in a moment.' });
  }
  if ('problem' in signed) {
    console.warn(`[auth] a Google sign-in was refused: ${signed.problem}`);
    return refuse(res, who, 401, 'Google did not confirm who you are. Try again.');
  }
  if (!allowedEmails().includes(signed.email)) {
    console.warn(`[auth] a Google sign-in was refused: ${signed.email} is not the account allowed in`);
    return refuse(res, who, 403, `That Google account may not open ${ASSISTANT_NAME}. Sign in with the one it was set up for.`);
  }
  admit(req, res, who);
}

/**
 * Call first for every request. Returns true when it has answered the
 * request itself (a refusal, the sign-in page, or signing in), false when
 * the request may go ahead.
 */
/** The page's icon, which the sign-in page shows too, so it is given to anyone. */
const ICONS = ['/favicon.svg', '/favicon-32.png', '/apple-touch-icon.png'];

export function guard(req: IncomingMessage, res: ServerResponse): boolean {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'GET' && ICONS.includes(pathname)) return false;
  const html = (status: number, body: string) => res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
  const wantsPage = req.method === 'GET' && !pathname.startsWith('/api/') && (req.headers.accept ?? '').includes('text/html');

  const google = googleOn();
  if (!google && !password()) {
    if (local(req)) return false;
    if (wantsPage) html(403, CLOSED);
    else json(res, 403, { error: 'Locked: no sign-in has been set up.' });
    return true;
  }
  /* One way in at a time: with Google set up, the password opens nothing. */
  if (google && pathname === '/api/login/google' && req.method === 'POST') {
    void googleLogin(req, res);
    return true;
  }
  if (!google && pathname === '/api/login' && req.method === 'POST') {
    void login(req, res);
    return true;
  }
  if (pathname === '/api/logout') {
    json(res, 200, {}, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; Max-Age=0` });
    return true;
  }
  if (signedIn(req)) return false;
  if (wantsPage) html(401, google ? googleLoginPage() : LOGIN);
  else json(res, 401, { error: 'Sign in first.' });
  return true;
}
