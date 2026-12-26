/* Signing in: with Google for one allowed account, with a password, or not at all. Pretend Google keys and tokens made here; nothing leaves the machine. */
import { generateKeyPairSync, createSign } from 'node:crypto';
import { existsSync, readFileSync, statSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import vm from 'node:vm';
const APP = process.env.APP;
for (const name of ['GOOGLE_CLIENT_ID', 'GOOGLE_ALLOWED_EMAIL', 'ACCESS_PASSWORD']) delete process.env[name];
const { whoSigned, forgetGoogleKeys, googleOn, allowedEmails } = await import(`${APP}/server/google.ts`);
const { guard } = await import(`${APP}/server/auth.ts`);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${typeof detail === 'string' ? detail : JSON.stringify(detail)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const quiet = async (work) => { const keep = [console.error, console.warn]; console.error = () => {}; console.warn = () => {}; try { return await work(); } finally { [console.error, console.warn] = keep; } };

const CLIENT = '1234567890-pretend.apps.googleusercontent.com';
const ME = 'owner.example@gmail.com';
const NOW = Date.now();

/* Google's keys, pretended: two that it lists and one that it does not. */
const pair = (kid) => { const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }); return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } }; };
const listed = pair('key-one');
const second = pair('key-two');
const stranger = pair('key-one');
const google = { asked: 0, keys: [listed.jwk], fail: false };
const get = async (url) => { google.asked++; if (google.fail) throw new Error('pretend network down'); return new Response(JSON.stringify({ keys: google.keys }), { headers: { 'cache-control': 'public, max-age=3600' } }); };
const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const token = (claims = {}, { key = listed, header = {} } = {}) => {
  const head = b64({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header });
  const body = b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1000', email: ME, email_verified: true, iat: Math.floor(NOW / 1000) - 5, exp: Math.floor(NOW / 1000) + 3600, ...claims });
  return `${head}.${body}.${createSign('RSA-SHA256').update(`${head}.${body}`).sign(key.privateKey).toString('base64url')}`;
};

section('what Google says about who signed in');
process.env.GOOGLE_CLIENT_ID = CLIENT;
process.env.GOOGLE_ALLOWED_EMAIL = ME;
let out = await whoSigned(token(), NOW, get);
check('a token signed by Google, made out to this app, in date and with a verified address, gives that address', out.email === ME, out);
check('an address is compared in lower case', (await whoSigned(token({ email: 'Owner.Example@GMAIL.com' }), NOW, get)).email === ME);
check('Google\'s keys are fetched once and kept', google.asked === 1, google.asked);
const refused = async (label, made, want) => { const got = await whoSigned(made, NOW, get); check(label, !got.email && want.test(got.problem ?? ''), got); };
await refused('signed with someone else\'s key under the same name: refused', token({}, { key: stranger }), /signature/);
const good = token();
await refused('altered after signing (another address put in): refused', (() => { const [h, , s] = good.split('.'); return `${h}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, email: 'someone@else.com', email_verified: true, exp: Math.floor(NOW / 1000) + 3600 })}.${s}`; })(), /signature/);
await refused('saying it needs no signature: refused', (() => { const [, p] = good.split('.'); return `${b64({ alg: 'none', kid: 'key-one' })}.${p}.x`; })(), /not signed the way Google signs/);
await refused('signed with a shared secret in place of Google\'s key: refused', token({}, { header: { alg: 'HS256' } }), /not signed the way Google signs/);
await refused('made out to another app: refused', token({ aud: 'another-app.apps.googleusercontent.com' }), /another app/);
await refused('issued by someone other than Google: refused', token({ iss: 'https://accounts.example.com' }), /not issued by Google/);
await refused('out of date: refused', token({ exp: Math.floor(NOW / 1000) - 600 }), /out of date/);
await refused('dated in the future: refused', token({ iat: Math.floor(NOW / 1000) + 3600 }), /future/);
await refused('an address Google has not verified: refused', token({ email_verified: false }), /verified/);
await refused('"verified" as a word, not a yes: refused', token({ email_verified: 'true' }), /verified/);
await refused('no address at all: refused', token({ email: undefined }), /verified/);
for (const [label, junk] of [['nothing', undefined], ['a number', 7], ['an empty string', ''], ['two parts', 'a.b'], ['not JSON inside', 'e30.bm90.c2ln'], ['a list inside', `${b64([1])}.${b64([2])}.x`]]) await refused(`${label} for a token: refused`, junk, /not a token|unreadable|not signed/);
const before = google.asked;
await refused('signed with a key Google does not list: refused', token({}, { key: pair('unknown-key') }), /does not list/);
check('and Google is not asked for its keys again within the minute for it', google.asked === before, [before, google.asked]);
google.keys = [listed.jwk, second.jwk];
out = await whoSigned(token({}, { key: second }), NOW + 61_000, get);
check('a key Google has added since is found by asking again', out.email === ME && google.asked === before + 1, [out, google.asked]);
forgetGoogleKeys();
google.fail = true;
let threw = false;
try { await whoSigned(token(), NOW, get); } catch { threw = true; }
google.fail = false;
check('with Google\'s keys out of reach nothing is let through', threw);
forgetGoogleKeys();

section('the settings');
check('several addresses may be allowed, and capitals and spaces do not matter', (process.env.GOOGLE_ALLOWED_EMAIL = ' One@Example.com, two@example.com ') && allowedEmails().join() === 'one@example.com,two@example.com');
process.env.GOOGLE_ALLOWED_EMAIL = '';
check('a client ID with no address allowed leaves Google sign-in off', !googleOn());
process.env.GOOGLE_ALLOWED_EMAIL = ME;
delete process.env.GOOGLE_CLIENT_ID;
check('and so does an address with no client ID', !googleOn());

/* A request and what was answered to it, pretended. */
const ask = async (method, path, { body, cookie, from = '100.64.0.9', accept = 'application/json' } = {}) => {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: path, headers: { accept, ...(cookie && { cookie }), 'x-forwarded-for': from, 'x-forwarded-proto': 'https' }, socket: { remoteAddress: '127.0.0.1' } });
  if (from === 'local') delete req.headers['x-forwarded-for'];
  const res = { status: 0, headers: {}, body: '', done: null };
  const finished = new Promise((resolve) => (res.done = resolve));
  res.writeHead = (status, headers = {}) => { res.status = status; Object.assign(res.headers, headers); return res; };
  res.end = (text = '') => { res.body = String(text); res.done(); return res; };
  const handled = guard(req, res);
  if (handled) await finished;
  return { handled, status: res.status, body: res.body, json: (() => { try { return JSON.parse(res.body); } catch { return null; } })(), cookie: res.headers['Set-Cookie']?.split(';')[0], set: res.headers['Set-Cookie'] ?? '' };
};
const realFetch = globalThis.fetch;
globalThis.fetch = get;
const PAGE = { accept: 'text/html,application/xhtml+xml' };

section('with Google set up');
process.env.GOOGLE_CLIENT_ID = CLIENT;
process.env.GOOGLE_ALLOWED_EMAIL = ME;
process.env.ACCESS_PASSWORD = 'old-password';
rmSync(`${APP}/data/session.key`, { force: true });
let page = await ask('GET', '/', PAGE);
check('a browser not signed in gets the page with Google\'s button, and no password box', page.handled && page.status === 401 && page.body.includes('https://accounts.google.com/gsi/client') && page.body.includes(CLIENT) && !page.body.includes('type="password"'), page.body.slice(0, 200));
check('the allowed address is not on the page', !page.body.includes(ME));
check('even a browser on the same machine has to sign in', (await ask('GET', '/', { ...PAGE, from: 'local' })).status === 401);
check('an API call not signed in is refused', (await ask('GET', '/api/items')).status === 401);

/* The page's own script, run with a pretend browser around it. */
const scripts = [...page.body.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const seen = { init: null, button: null, posts: [], reloaded: 0, said: [] };
const small = { set textContent(text) { seen.said.push(text); } };
const world = vm.createContext({ document: { querySelector: () => small, getElementById: (id) => ({ id }) }, google: { accounts: { id: { initialize: (options) => (seen.init = options), renderButton: (where, options) => (seen.button = [where.id, options]) } } }, location: { reload: () => seen.reloaded++ }, fetch: async (url, init) => { seen.posts.push([url, init.method, JSON.parse(init.body)]); return seen.answer; }, JSON });
vm.runInContext(scripts.join('\n'), world);
vm.runInContext('start()', world);
check('the page starts Google\'s button with this app\'s client ID', seen.init?.client_id === CLIENT && typeof seen.init.callback === 'function' && seen.button?.[0] === 'google', [seen.init?.client_id, seen.button]);
seen.answer = { ok: false, json: async () => ({ error: 'No.' }) };
await seen.init.callback({ credential: 'abc' });
check('what Google hands the page is sent to the server, and a refusal is shown', JSON.stringify(seen.posts) === JSON.stringify([['/api/login/google', 'POST', { credential: 'abc' }]]) && seen.said.at(-1) === 'No.' && seen.reloaded === 0, [seen.posts, seen.said]);
seen.answer = { ok: true, json: async () => ({}) };
await seen.init.callback({ credential: 'abc' });
check('and once let in, the page reloads into the app', seen.reloaded === 1);

let wrong = await quiet(() => ask('POST', '/api/login/google', { body: { credential: token({ email: 'someone@else.com' }) }, from: '100.64.0.1' }));
check('another Google account is turned away, and gets no cookie', wrong.status === 403 && /may not open/.test(wrong.json?.error ?? '') && !wrong.set && !wrong.json.error.includes(ME), wrong);
wrong = await quiet(() => ask('POST', '/api/login/google', { body: { credential: token({}, { key: stranger }) }, from: '100.64.0.2' }));
check('a forged token is turned away', wrong.status === 401 && !wrong.set, wrong);
wrong = await quiet(() => ask('POST', '/api/login/google', { body: {}, from: '100.64.0.2' }));
check('and so is a request with no token', wrong.status === 401 && !wrong.set);
wrong = await ask('POST', '/api/login', { body: { password: 'old-password' }, from: '100.64.0.3' });
check('the password opens nothing any more', wrong.status === 401 && !wrong.set, wrong);
const inn = await ask('POST', '/api/login/google', { body: { credential: token() } });
check('the allowed account is let in, with a cookie for 30 days that scripts cannot read', inn.status === 200 && /^corvo_session=\d+\.[0-9a-f]{64}$/.test(inn.cookie ?? '') && /HttpOnly/.test(inn.set) && /Max-Age=2592000/.test(inn.set) && /Secure/.test(inn.set) && /SameSite=Lax/.test(inn.set), inn.set);
check('with it, pages and API calls go through', !(await ask('GET', '/', { ...PAGE, cookie: inn.cookie })).handled && !(await ask('GET', '/api/items', { cookie: inn.cookie })).handled);
const [expires, signature] = inn.cookie.split('=')[1].split('.');
check('a cookie with its date pushed out is refused', (await ask('GET', '/api/items', { cookie: `corvo_session=${Number(expires) + 86_400_000}.${signature}` })).status === 401);
const keyFile = `${APP}/data/session.key`;
check('the key the cookie is signed with was made for this installation, and only its owner can read the file', existsSync(keyFile) && /^[0-9a-f]{64}\n$/.test(readFileSync(keyFile, 'utf8')) && (statSync(keyFile).mode & 0o077) === 0, existsSync(keyFile) && (statSync(keyFile).mode & 0o777).toString(8));
process.env.GOOGLE_ALLOWED_EMAIL = 'another.owner@example.com';
check('changing who is allowed signs every browser out', (await ask('GET', '/api/items', { cookie: inn.cookie })).status === 401);
process.env.GOOGLE_ALLOWED_EMAIL = ME;
check('and changing it back lets the cookie in again', !(await ask('GET', '/api/items', { cookie: inn.cookie })).handled);
check('signing out clears the cookie', /corvo_session=;.*Max-Age=0/.test((await ask('GET', '/api/logout', { cookie: inn.cookie })).set));
google.fail = true;
forgetGoogleKeys();
const down = await quiet(() => ask('POST', '/api/login/google', { body: { credential: token() }, from: '100.64.0.4' }));
google.fail = false;
check('with Google out of reach, signing in says so and lets nobody in', down.status === 503 && !down.set && /could not be reached/.test(down.json?.error ?? ''), down);
let last;
for (let i = 0; i < 6; i++) last = await quiet(() => ask('POST', '/api/login/google', { body: { credential: token({ email: 'someone@else.com' }) }, from: '100.64.0.5' }));
const locked = await ask('POST', '/api/login/google', { body: { credential: token() }, from: '100.64.0.5' });
check('after five wrong tries from one place, it has to wait, even with the right account', last.status === 429 && locked.status === 429, [last.status, locked.status]);

section('with only a password, as before');
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_ALLOWED_EMAIL;
page = await ask('GET', '/', PAGE);
check('the page asks for the password, with no Google button', page.status === 401 && page.body.includes('type="password"') && !page.body.includes('accounts.google.com'));
check('a cookie from the Google sign-in does not carry over', (await ask('GET', '/api/items', { cookie: inn.cookie })).status === 401);
check('a Google token sent here opens nothing', (await ask('POST', '/api/login/google', { body: { credential: token() }, from: '100.64.0.6' })).status === 401);
const byWord = await ask('POST', '/api/login', { body: { password: 'old-password' }, from: '100.64.0.6' });
check('the password lets a browser in', byWord.status === 200 && !(await ask('GET', '/api/items', { cookie: byWord.cookie })).handled, byWord);
check('a wrong one does not', (await ask('POST', '/api/login', { body: { password: 'nope' }, from: '100.64.0.7' })).status === 401);

section('with nothing set up');
delete process.env.ACCESS_PASSWORD;
check('a browser on the same machine gets straight in', !(await ask('GET', '/', { ...PAGE, from: 'local' })).handled);
page = await ask('GET', '/', PAGE);
check('one from elsewhere is told the app is locked, and how to set up a sign-in', page.status === 403 && /GOOGLE_CLIENT_ID/.test(page.body) && /ACCESS_PASSWORD/.test(page.body));
check('and its API calls are refused', (await ask('GET', '/api/items')).status === 403);

globalThis.fetch = realFetch;
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
