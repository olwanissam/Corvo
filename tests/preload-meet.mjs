/* The pretend model of the visitors checks, and a pretend Google beside it: its token exchange, its calendar and its revoking. Nothing leaves the machine. */
await import('./preload-visitors.mjs');
const before = globalThis.fetch;
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const jwt = (claims) => `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
let access = 0;
globalThis.fetch = (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === 'https://oauth2.googleapis.com/token') {
    const asked = Object.fromEntries(new URLSearchParams(init.body));
    if (asked.client_secret !== 'secret-1') return Promise.resolve(answer(401, { error: 'invalid_client' }));
    if (asked.grant_type === 'refresh_token') return Promise.resolve(answer(200, { access_token: `access-${++access}`, expires_in: 3600 }));
    if (asked.code !== 'good') return Promise.resolve(answer(400, { error: 'invalid_grant' }));
    return Promise.resolve(answer(200, { access_token: `access-${++access}`, expires_in: 3600, refresh_token: 'refresh-1', scope: 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events', id_token: jwt({ email: 'owner@example.com', email_verified: true }) }));
  }
  if (url === 'https://oauth2.googleapis.com/revoke') return Promise.resolve(answer(200, {}));
  if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
    if (process.env.GOOGLE_LOG && init.method === 'POST') console.log('[pretend google] event ' + init.body);
    return Promise.resolve(answer(200, { hangoutLink: 'https://meet.google.com/abc-defg-hij', htmlLink: 'https://www.google.com/calendar/event?eid=1' }));
  }
  return before(input, init);
};
