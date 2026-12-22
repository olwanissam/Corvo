import { createPublicKey, verify, type KeyObject } from 'node:crypto';

/**
 * Signing in with Google. The sign-in page shows Google's own button; when
 * the user has picked an account, Google hands the page a signed note saying
 * who they are (an ID token) and the page passes it on to us. Nothing here
 * trusts the page: the note is checked against Google's published keys, has
 * to be made out to this app and still be in date, and has to name an email
 * address that Google has verified. Whether that address may come in is
 * decided by the caller.
 *
 * No password or secret of Google's is kept: GOOGLE_CLIENT_ID is a public
 * name for this app, and GOOGLE_ALLOWED_EMAIL says who may sign in.
 */

const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
/** How far our clock and Google's may disagree. */
const SKEW_MS = 60_000;
/** Google's keys change every few days; an unknown key is looked up afresh, but not more often than this. */
const REFETCH_MS = 60_000;
const TIMEOUT_MS = 8000;

export const googleClient = () => (process.env.GOOGLE_CLIENT_ID ?? '').trim();
/** The addresses that may sign in, in lower case. */
export const allowedEmails = () =>
  (process.env.GOOGLE_ALLOWED_EMAIL ?? '')
    .split(/[\s,]+/)
    .map((email) => email.toLowerCase())
    .filter(Boolean);
/** Google sign-in is in use once it is known both which app this is and who may come in. */
export const googleOn = () => googleClient() !== '' && allowedEmails().length > 0;

let keys: { byId: Map<string, KeyObject>; until: number; fetchedAt: number } | undefined;

/** Forget Google's keys, as after a restart. For the checks. */
export function forgetGoogleKeys() {
  keys = undefined;
}

async function keyFor(id: string, now: number, get: typeof fetch): Promise<KeyObject | undefined> {
  const stale = !keys || now >= keys.until || (!keys.byId.has(id) && now - keys.fetchedAt >= REFETCH_MS);
  if (stale) {
    const response = await get(KEYS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Google's keys could not be fetched (${response.status})`);
    const body = (await response.json()) as { keys?: { kid?: string; kty?: string }[] };
    const byId = new Map<string, KeyObject>();
    for (const jwk of body.keys ?? []) {
      if (typeof jwk.kid !== 'string' || jwk.kty !== 'RSA') continue;
      try {
        byId.set(jwk.kid, createPublicKey({ key: jwk as never, format: 'jwk' }));
      } catch {
        /* One key we cannot read does not spoil the rest. */
      }
    }
    if (byId.size === 0) throw new Error("Google's key list was empty");
    const age = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1];
    keys = { byId, until: now + Math.min(Math.max(Number(age ?? 3600), 300), 86_400) * 1000, fetchedAt: now };
  }
  return keys?.byId.get(id);
}

const part = (text: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * The verified email address an ID token is for, in lower case, or what is
 * wrong with the token. Throws only when Google's keys cannot be fetched.
 */
export async function whoSigned(token: unknown, now = Date.now(), get: typeof fetch = fetch): Promise<{ email: string } | { problem: string }> {
  const pieces = typeof token === 'string' ? token.split('.') : [];
  if (pieces.length !== 3 || pieces.some((piece) => piece === '')) return { problem: 'not a token' };
  const [head, body, signature] = pieces;
  const header = part(head);
  const claims = part(body);
  if (!header || !claims) return { problem: 'unreadable' };
  /* Only the signature Google uses: a token saying "none", or naming a scheme of its own, is not looked at further. */
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return { problem: 'not signed the way Google signs' };
  const key = await keyFor(header.kid, now, get);
  if (!key) return { problem: 'signed with a key Google does not list' };
  if (!verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) return { problem: 'the signature does not match' };

  if (!ISSUERS.includes(String(claims.iss))) return { problem: 'not issued by Google' };
  if (claims.aud !== googleClient()) return { problem: 'made out to another app' };
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now - SKEW_MS) return { problem: 'out of date' };
  if (typeof claims.iat === 'number' && claims.iat * 1000 > now + SKEW_MS) return { problem: 'dated in the future' };
  if (typeof claims.email !== 'string' || claims.email === '' || claims.email_verified !== true) return { problem: 'no verified email address' };
  return { email: claims.email.toLowerCase() };
}
