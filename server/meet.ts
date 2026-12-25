import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowedEmails, googleClient } from './google.ts';

/**
 * The owner's Google Calendar, for one thing only: putting a meeting that
 * was accepted on it, with a Google Meet link and the visitor invited, so
 * that Google sends them the invitation.
 *
 * The owner connects it once, from the Visitors screen: the browser goes to
 * Google, they agree, and Google sends it back here with a code, which is
 * exchanged for a lasting permission (a refresh token). That is kept in
 * data/google-calendar.json, on this machine only, and can do nothing but
 * manage events. The exchange needs GOOGLE_CLIENT_SECRET beside the
 * GOOGLE_CLIENT_ID that signing in already uses, and the account has to be
 * one of those that may sign in.
 *
 * Nothing here reads the calendar, and nothing of it is shown to the
 * assistant.
 */

const FILE = fileURLToPath(new URL('../data/google-calendar.json', import.meta.url));
const SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const TIMEOUT_MS = 12_000;
/** How long a trip to Google and back may take. */
const TRIP_MS = 10 * 60_000;

interface Kept {
  refresh: string;
  email: string;
  at: string;
  /** Google has stopped honouring it: it has to be connected again. */
  lapsed?: boolean;
}

let kept: Kept | null = null;
try {
  const read = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Kept>;
  if (typeof read.refresh === 'string' && read.refresh) kept = { refresh: read.refresh, email: String(read.email ?? ''), at: String(read.at ?? ''), ...(read.lapsed === true && { lapsed: true }) };
} catch {
  /* Not connected yet. */
}

function save() {
  try {
    if (!kept) return void unlinkSync(FILE);
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(`${FILE}.tmp`, JSON.stringify(kept), { mode: 0o600 });
    renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    if (kept) console.error('[meet] could not keep the connection:', error instanceof Error ? error.message : error);
  }
}

const secret = () => (process.env.GOOGLE_CLIENT_SECRET ?? '').trim();
/** Trips to Google under way: the note sent along, and where Google is to send the browser back. */
const trips = new Map<string, { redirect: string; until: number }>();
let access: { token: string; until: number } | null = null;

const form = (fields: Record<string, string>) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), signal: AbortSignal.timeout(TIMEOUT_MS) });

/** The claims of a token Google handed over itself, on a connection made to Google: read, not checked again. */
const claimsOf = (token: unknown): Record<string, unknown> => {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
};

/** A token to act with for the next while, or what stands in the way. */
async function token(): Promise<{ token: string } | { problem: string }> {
  if (!kept || kept.lapsed) return { problem: 'Google Calendar is not connected' };
  if (access && access.until > Date.now() + 30_000) return { token: access.token };
  let response: Response;
  try {
    response = await fetch(TOKEN_URL, form({ grant_type: 'refresh_token', refresh_token: kept.refresh, client_id: googleClient(), client_secret: secret() }));
  } catch {
    return { problem: 'Google could not be reached' };
  }
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!response.ok || !body.access_token) {
    /* Taken back by the owner, or run out: only connecting again helps. */
    if (body.error === 'invalid_grant') {
      kept.lapsed = true;
      save();
      return { problem: 'Google no longer accepts the connection, so it has to be connected again' };
    }
    console.error(`[meet] no token from Google (${response.status} ${body.error ?? ''})`);
    return { problem: `Google refused (${body.error ?? response.status})` };
  }
  access = { token: body.access_token, until: Date.now() + (Number(body.expires_in) || 3000) * 1000 };
  return { token: access.token };
}

/**
 * One request about the events of the owner's own calendar, for agenda.ts.
 * `path` is what follows the address of the events: '?…' for the list,
 * '/id?…' for one event. Answers with the status and the body Google gave,
 * or with the problem that kept it from being asked.
 */
export async function calendarRequest(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<{ status: number; body: unknown } | { problem: string }> {
  try {
    let response: Response | undefined;
    /* A token Google has stopped taking before its time is fetched afresh, once. */
    for (let attempt = 0; attempt < 2; attempt++) {
      const acting = await token();
      if ('problem' in acting) return { problem: acting.problem };
      response = await fetch(`${EVENTS_URL}${path}`, {
        method,
        headers: { Authorization: `Bearer ${acting.token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status !== 401) break;
      access = null;
    }
    if (!response) return { problem: 'Google could not be reached' };
    if (response.status === 401 || response.status === 403) {
      console.error(`[meet] the calendar request was refused (${response.status})`);
      return { problem: 'Google refused it: Google Calendar has to be connected again on the Visitors screen' };
    }
    return { status: response.status, body: response.status === 204 ? {} : await response.json().catch(() => ({})) };
  } catch {
    return { problem: 'Google could not be reached' };
  }
}

export const meet = {
  /**
   * unset: the server has not been given what it needs. ready: it can be
   * connected. connected: invitations can be sent. lapsed: it was connected
   * and Google has since stopped honouring it.
   */
  state(): 'unset' | 'ready' | 'connected' | 'lapsed' {
    if (!googleClient() || !secret()) return 'unset';
    return !kept ? 'ready' : kept.lapsed ? 'lapsed' : 'connected';
  },

  /** The account it is connected as. */
  account: () => (kept && !kept.lapsed ? kept.email : ''),

  /** Start connecting: the address at Google to send the owner's browser to. `redirect` is where Google sends it back, and has to be listed for the app at Google. */
  begin(redirect: string): string {
    const now = Date.now();
    for (const [note, trip] of trips) if (trip.until < now) trips.delete(note);
    const note = randomBytes(24).toString('base64url');
    trips.set(note, { redirect, until: now + TRIP_MS });
    const hint = allowedEmails()[0];
    return `${AUTH_URL}?${new URLSearchParams({ client_id: googleClient(), redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state: note, ...(hint && { login_hint: hint }) })}`;
  },

  /** The browser is back from Google with its answer. Says in a sentence how it went. */
  async finish(query: URLSearchParams): Promise<{ ok: boolean; note: string }> {
    const note = query.get('state') ?? '';
    const trip = trips.get(note);
    trips.delete(note);
    if (!trip || trip.until < Date.now()) return { ok: false, note: 'That took too long, or did not start here. Start again from the Visitors screen.' };
    const code = query.get('code');
    if (!code) return { ok: false, note: query.get('error') === 'access_denied' ? 'Nothing was connected: the request was declined at Google.' : 'Google sent no answer to work with. Try again.' };
    let response: Response;
    try {
      response = await fetch(TOKEN_URL, form({ grant_type: 'authorization_code', code, client_id: googleClient(), client_secret: secret(), redirect_uri: trip.redirect }));
    } catch {
      return { ok: false, note: 'Google could not be reached. Try again in a moment.' };
    }
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string };
    if (!response.ok || !body.access_token) {
      console.error(`[meet] the code was not accepted (${response.status} ${body.error ?? ''})`);
      return { ok: false, note: `Google did not accept it (${body.error ?? response.status}). Check GOOGLE_CLIENT_SECRET and that this address is listed as a redirect address for the app at Google.` };
    }
    const claims = claimsOf(body.id_token);
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    /* Where signing in is by Google, the calendar has to be that same account's. */
    const allowed = allowedEmails();
    if (!email || claims.email_verified !== true || (allowed.length > 0 && !allowed.includes(email))) return { ok: false, note: 'That is not the Google account that signs in here, so nothing was connected.' };
    if (!String(body.scope ?? '').split(' ').includes('https://www.googleapis.com/auth/calendar.events')) return { ok: false, note: 'The permission for calendar events was not given, so nothing was connected. Try again and leave its box ticked.' };
    if (!body.refresh_token) return { ok: false, note: 'Google gave no lasting permission. Remove this app under "Third-party apps" in your Google account, then connect again.' };
    kept = { refresh: body.refresh_token, email, at: new Date().toISOString() };
    access = { token: body.access_token, until: Date.now() + (Number(body.expires_in) || 3000) * 1000 };
    save();
    console.log('[meet] Google Calendar connected');
    return { ok: true, note: 'Google Calendar is connected. Accepting a meeting now sends the invitation.' };
  },

  /** Forget the connection, and tell Google to end it. */
  async disconnect(): Promise<void> {
    const had = kept;
    kept = null;
    access = null;
    save();
    if (had) await fetch('https://oauth2.googleapis.com/revoke', form({ token: had.refresh })).catch(() => {});
  },

  /**
   * Put a meeting on the calendar with a Google Meet link and one guest,
   * whom Google then writes to. Without a guest it is the owner's event
   * alone, and Google writes to nobody. `id` makes it the same event however
   * often it is tried, so nobody is invited twice.
   */
  async invite(event: { id: string; when: string; minutes: number; title: string; about: string; guest?: string }): Promise<{ ok: true; link: string } | { ok: false; problem: string }> {
    const key = `corvovisit${event.id}`;
    const body = {
      id: key,
      summary: event.title,
      description: event.about,
      start: { dateTime: new Date(event.when).toISOString() },
      end: { dateTime: new Date(Date.parse(event.when) + event.minutes * 60_000).toISOString() },
      ...(event.guest ? { attendees: [{ email: event.guest }], guestsCanInviteOthers: false } : {}),
      conferenceData: { createRequest: { requestId: key, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    };
    try {
      let response: Response | undefined;
      let headers: Record<string, string> = {};
      /* A token Google has stopped taking before its time is fetched afresh, once. */
      for (let attempt = 0; attempt < 2; attempt++) {
        const acting = await token();
        if ('problem' in acting) return { ok: false, problem: acting.problem };
        headers = { Authorization: `Bearer ${acting.token}`, 'Content-Type': 'application/json' };
        response = await fetch(`${EVENTS_URL}?conferenceDataVersion=1&sendUpdates=${event.guest ? 'all' : 'none'}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.status !== 401) break;
        access = null;
      }
      if (!response) return { ok: false, problem: 'Google could not be reached' };
      /* Made on an earlier try: read it back. */
      if (response.status === 409) response = await fetch(`${EVENTS_URL}/${key}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const made = (await response.json().catch(() => ({}))) as { hangoutLink?: string; htmlLink?: string; error?: { message?: string } };
      if (!response.ok) {
        console.error(`[meet] the event was not made (${response.status} ${made.error?.message ?? ''})`);
        return { ok: false, problem: response.status === 401 || response.status === 403 ? 'Google refused it: connect Google Calendar again' : `Google answered ${response.status}` };
      }
      const link = [made.hangoutLink, made.htmlLink].find((address) => typeof address === 'string' && /^https:\/\/[\w.-]+\.google\.com\//.test(address)) ?? '';
      return { ok: true, link };
    } catch {
      return { ok: false, problem: 'Google could not be reached' };
    }
  },
};
