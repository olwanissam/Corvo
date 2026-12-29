/* Writing to the user's Google Calendar: adding, changing and removing events, the guards on guests and duplicates, and what is shown while Google's feed lags behind. A pretend Google, a pretend feed and a pretend model; nothing leaves the machine. */
import { existsSync, readFileSync } from 'node:fs';
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;
let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 700)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const has = (words, part) => String(words).includes(part);

process.env.TZ = 'Africa/Cairo';
process.env.GOOGLE_CLIENT_ID = 'client-1.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'secret-1';
process.env.GOOGLE_ALLOWED_EMAIL = 'owner@example.com';
process.env.CALENDAR_ICS_URLS = 'https://feed.example.com/private.ics';

/* The clock the server reads for how old its copy of the feed is, which the test can move forward. */
const realNow = Date.now.bind(Date);
let skew = 0;
Date.now = () => realNow() + skew;

/* The pretend Google: its events, what it was asked, and how it is to behave. */
const google = { events: new Map(), calls: [], mode: 'ok', dead: false, access: 0, next: 0 };
/* The feed is a copy Google brings up to date in its own time: here, when the test says so. */
let feed = [];
const publish = () => (feed = [...google.events.values()].map((raw) => structuredClone(raw)));
const instantOf = (edge) => new Date(edge.dateTime ?? `${edge.date}T00:00:00`).getTime();
const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const ics = () =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN']
    .concat(
      feed.flatMap((raw) => [
        'BEGIN:VEVENT',
        `UID:${raw.id}@google.com`,
        'DTSTAMP:20260101T000000Z',
        `SUMMARY:${raw.summary}`,
        raw.start.date ? `DTSTART;VALUE=DATE:${raw.start.date.replace(/-/g, '')}` : `DTSTART:${stamp(new Date(raw.start.dateTime))}`,
        raw.end.date ? `DTEND;VALUE=DATE:${raw.end.date.replace(/-/g, '')}` : `DTEND:${stamp(new Date(raw.end.dateTime))}`,
        ...(raw.location ? [`LOCATION:${raw.location}`] : []),
        'END:VEVENT',
      ]),
    )
    .concat('END:VCALENDAR')
    .join('\r\n');
const jwt = (claims) => `${Buffer.from('{"alg":"RS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const answer = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
/* What Google keeps of a start or an end: an instant for a time on a clock, a date for a whole day. */
const edge = (given, before = {}) => {
  const merged = { ...before, ...given };
  if (merged.date != null && given.dateTime == null) return { date: merged.date };
  return { dateTime: new Date(merged.dateTime).toISOString(), timeZone: merged.timeZone };
};
const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const model = globalThis.fetch;
let feedReads = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === process.env.CALENDAR_ICS_URLS) {
    feedReads++;
    return new Response(ics(), { headers: { 'Content-Type': 'text/calendar' } });
  }
  if (url === 'https://oauth2.googleapis.com/token') {
    const asked = Object.fromEntries(new URLSearchParams(init.body));
    if (asked.grant_type === 'refresh_token') return google.dead ? answer(400, { error: 'invalid_grant' }) : answer(200, { access_token: `access-${++google.access}`, expires_in: 3600 });
    return answer(200, { access_token: `access-${++google.access}`, expires_in: 3600, refresh_token: 'refresh-1', scope: 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events', id_token: jwt({ email: 'owner@example.com', email_verified: true }) });
  }
  if (url.startsWith(EVENTS)) {
    const method = init.method ?? 'GET';
    const at = new URL(url);
    const id = decodeURIComponent(at.pathname.slice(new URL(EVENTS).pathname.length + 1));
    const body = init.body ? JSON.parse(init.body) : undefined;
    google.calls.push({ method, id, query: Object.fromEntries(at.searchParams), body, bearer: init.headers?.Authorization ?? '' });
    if (google.mode === 'refuse') return answer(401, { error: { message: 'Invalid Credentials' } });
    if (google.mode === 'down') return answer(500, { error: { message: 'Backend Error' } });
    if (method === 'GET') {
      const from = Date.parse(at.searchParams.get('timeMin'));
      const to = Date.parse(at.searchParams.get('timeMax'));
      const items = [...google.events.values()].filter((raw) => instantOf(raw.start) < to && instantOf(raw.end) > from).sort((a, b) => instantOf(a.start) - instantOf(b.start));
      return answer(200, { items });
    }
    if (method === 'POST') {
      const raw = { id: `ev${++google.next}`, status: 'confirmed', ...body, start: edge(body.start), end: edge(body.end) };
      google.events.set(raw.id, raw);
      return answer(200, raw);
    }
    const raw = google.events.get(id);
    if (!raw) return answer(404, { error: { message: 'Not Found' } });
    if (method === 'DELETE') {
      google.events.delete(id);
      return answer(204);
    }
    const { start, end, ...rest } = body;
    Object.assign(raw, rest, start && { start: edge(start, raw.start) }, end && { end: edge(end, raw.end) });
    return answer(200, raw);
  }
  return model(input, init);
};

const { agenda, eventWords } = await import(`${APP}/server/agenda.ts`);
const { meet } = await import(`${APP}/server/meet.ts`);
const { eventsBetween, describeCalendar, onCalendarChange } = await import(`${APP}/server/calendar.ts`);
const { runTool, TOOLS } = await import(`${APP}/server/tools.ts`);
const { think } = await import(`${APP}/server/mind.ts`);
const { activity } = await import(`${APP}/server/activity.ts`);
const { store } = await import(`${APP}/server/store.ts`);
const { dayKey } = await import(`${APP}/src/core/items.ts`);
const SYSTEM_PROMPT = (await import(`${APP}/server/persona.ts`)).instructions();
await store.ready;

const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, page: { voice: true, hears: true, wake: 'off' } };
const run = (name, input) => runTool(name, input, turn);
const day = (ahead) => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + ahead);
  return dayKey(date);
};
const D = day(2);
const E = day(3);
const local = (date, clock) => new Date(`${date}T${clock}:00`);
const posts = () => google.calls.filter((call) => call.method === 'POST');
const patches = () => google.calls.filter((call) => call.method === 'PATCH');
const deletes = () => google.calls.filter((call) => call.method === 'DELETE');
const nextOf = (date) => {
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + 1);
  return dayKey(next);
};
const titlesOn = async (date) => (await eventsBetween(local(date, '00:00'), local(nextOf(date), '00:00'))).map((event) => event.title);
const WRITTEN = `${APP}/data/calendar-written.json`;
const pending = () => {
  if (!existsSync(WRITTEN)) return 0;
  const kept = JSON.parse(readFileSync(WRITTEN, 'utf8'));
  return kept.hidden.length + kept.extra.length;
};
/* Have the server read the feed again: its copy is older than it keeps one, and the read that notices gets the new one a moment later. */
const reread = async () => {
  skew += 61_000;
  await eventsBetween(local(D, '00:00'), local(E, '00:00'));
  await wait(60);
};
let told = 0;
onCalendarChange(() => told++);

section('before Google Calendar is connected');
check('events cannot be written', agenda.ready() === false && meet.state() === 'ready');
let out = await run('add_event', { title: 'Dentist', date: D, start: '15:00' });
check('adding says where to connect it, and asks Google nothing', out.is_error === true && has(out.content, 'Visitors screen') && has(out.content, 'nothing was changed') && google.calls.length === 0, out.content);
const state = new URL(meet.begin('https://app.example.com/api/google/calendar/callback')).searchParams.get('state');
const connected = await meet.finish(new URLSearchParams({ code: 'good', state }));
check('once connected, they can', connected.ok === true && agenda.ready() === true, connected);

section('adding');
out = await run('add_event', { title: 'Dentist', date: D, start: '15:00' });
let body = posts().at(-1)?.body;
check('an event with a start lasts an hour, on the user\'s own clock', !out.is_error && body?.summary === 'Dentist' && body.start.dateTime === `${D}T15:00:00` && body.start.timeZone === 'Africa/Cairo' && body.end.dateTime === `${D}T16:00:00`, body);
check('nobody is emailed about it', posts().at(-1).query.sendUpdates === 'none');
const dentist = { title: 'Dentist', allDay: false, start: local(D, '15:00').toISOString(), end: local(D, '16:00').toISOString() };
check('the answer says what was added, with its day and times', out.content === `Added to the calendar: ${eventWords(dentist)}.` && has(out.content, '15:00 to 16:00'), out.content);
check('it is on the Activity screen', activity.list().some((entry) => has(entry.text, 'Added to the calendar: "Dentist"')));
check('a page is told, so the Today board reads the calendar again', told === 1);
check('it shows at once, though Google\'s feed does not have it yet', (await titlesOn(D)).includes('Dentist') && feed.length === 0, await titlesOn(D));
check('and the model\'s view of the week has it', has(await describeCalendar(), '15:00-16:00: Dentist'), await describeCalendar());
check('the change is kept in a file until the feed agrees', pending() === 1);

out = await run('add_event', { title: 'dentist', date: D, start: '15:00', end: '15:30' });
check('the same title at the same time is not added twice', !out.is_error && has(out.content, 'Already on the calendar') && posts().length === 1, out.content);
out = await run('add_event', { title: 'Call with Sam', date: D, start: '15:30', end: '16:15', location: 'Office', notes: 'About the plan' });
body = posts().at(-1).body;
check('an end, a place and notes are kept', body.end.dateTime === `${D}T16:15:00` && body.location === 'Office' && body.description === 'About the plan', body);
check('what it overlaps is named', has(out.content, 'It overlaps "Dentist"') && has(out.content, 'tell the user'), out.content);
out = await run('add_event', { title: 'Birthday', date: D });
body = posts().at(-1).body;
check('with no time it lasts all day, and a whole day is not a clash', body.start.date === D && body.end.date === E && body.start.dateTime === undefined && has(out.content, 'all day') && !has(out.content, 'overlaps'), out.content);
out = await run('add_event', { title: 'Night shift', date: E, start: '23:00', end: '01:00' });
body = posts().at(-1).body;
check('an end before the start is the next day', body.start.dateTime === `${E}T23:00:00` && body.end.dateTime === `${day(4)}T01:00:00`, body);
out = await run('add_event', { title: 'Gym', date: day(5), start: '18:00', repeat: 'weekly' });
check('it can repeat', posts().at(-1).body.recurrence?.[0] === 'RRULE:FREQ=WEEKLY' && has(out.content, 'repeating weekly'), out.content);
const before = posts().length;
const bad = [
  await run('add_event', { title: 'X', date: 'Thursday', start: '15:00' }),
  await run('add_event', { title: 'X', date: D, start: '3pm' }),
  await run('add_event', { title: 'X', date: D, end: '16:00' }),
  await run('add_event', { title: '  ', date: D }),
  await run('add_event', { title: 'X', date: D, repeat: 'fortnightly' }),
];
check('a day or time that is not one, an end with no start, no title and an unknown repeat are refused, and nothing is added', bad.every((result) => result.is_error === true) && posts().length === before, bad.map((result) => result.content).join(' | '));

section('changing');
out = await run('change_event', { on: D, title: 'dentist', new_date: E, new_start: '10:00' });
let patch = patches().at(-1);
check('moved to another day and time, it keeps its length', !out.is_error && patch.id === 'ev1' && patch.body.start.dateTime === `${E}T10:00:00` && patch.body.end.dateTime === `${E}T11:00:00` && patch.body.start.date === null && patch.query.sendUpdates === 'none', patch);
check('the answer says what it is now', has(out.content, 'it is now "Dentist"') && has(out.content, '10:00 to 11:00'), out.content);
check('it shows on its new day and no longer on the old one', !(await titlesOn(D)).includes('Dentist') && (await titlesOn(E)).includes('Dentist'), `${await titlesOn(D)} / ${await titlesOn(E)}`);
out = await run('change_event', { on: E, title: 'Dentist', new_title: 'Dentist: check-up', location: 'Clinic' });
patch = patches().at(-1);
check('a new title and place change only those', !out.is_error && JSON.stringify(Object.keys(patch.body).sort()) === '["location","summary"]' && has(out.content, '"Dentist: check-up"') && has(out.content, '(at Clinic)'), patch.body);
out = await run('change_event', { on: E, title: 'check-up', new_start: '09:00', new_end: '09:30' });
check('new times on the same day', patches().at(-1).body.start.dateTime === `${E}T09:00:00` && patches().at(-1).body.end.dateTime === `${E}T09:30:00`, patches().at(-1).body);
out = await run('change_event', { on: D, title: 'Call with Sam', all_day: true });
patch = patches().at(-1);
check('it can be made to last all day', !out.is_error && patch.body.start.date === D && patch.body.start.dateTime === null && patch.body.end.date === E && has(out.content, 'all day'), patch.body);
out = await run('change_event', { on: D, title: 'Birthday', new_date: E });
check('a whole-day event moves as a whole day', patches().at(-1).body.start.date === E && patches().at(-1).body.end.date === day(4), patches().at(-1).body);
const patched = patches().length;
out = await run('change_event', { on: E, title: 'check-up' });
check('with nothing to change it says so', out.is_error === true && has(out.content, 'Say what to change') && patches().length === patched, out.content);
out = await run('change_event', { on: E, title: 'Haircut', new_start: '12:00' });
check('an event that is not there is not guessed at: the day\'s events are listed', out.is_error === true && has(out.content, 'No event on') && has(out.content, 'On that day:') && has(out.content, 'Dentist: check-up') && patches().length === patched, out.content);
await run('add_event', { title: 'Call with Lina', date: D, start: '11:00' });
await run('add_event', { title: 'Call with Omar', date: D, start: '14:00' });
out = await run('change_event', { on: D, title: 'call', new_start: '17:00' });
check('two events that match are not chosen between', out.is_error === true && has(out.content, 'More than one event') && has(out.content, 'Ask the user which one') && patches().length === patched, out.content);
out = await run('change_event', { on: D, title: 'call', at: '14:00', new_start: '17:00' });
check('its start time tells them apart', !out.is_error && has(out.content, '"Call with Omar"') && has(out.content, '17:00 to 18:00'), out.content);

section('guests and repeats');
google.events.set('team', { id: 'team', status: 'confirmed', summary: 'Team sync', start: { dateTime: local(D, '09:00').toISOString() }, end: { dateTime: local(D, '09:30').toISOString() }, attendees: [{ email: 'owner@example.com', self: true }, { email: 'a@example.com' }, { email: 'b@example.com' }] });
google.events.set('standup_1', { id: 'standup_1', status: 'confirmed', summary: 'Standup', recurringEventId: 'standup', start: { dateTime: local(D, '08:00').toISOString() }, end: { dateTime: local(D, '08:15').toISOString() } });
const asked = google.calls.filter((call) => call.method !== 'GET').length;
out = await run('change_event', { on: D, title: 'Team sync', new_start: '10:00' });
check('an event with guests is not changed until the user has agreed', !out.is_error && has(out.content, 'Nothing was changed yet') && has(out.content, '2 guests') && has(out.content, 'confirmed true') && google.calls.filter((call) => call.method !== 'GET').length === asked, out.content);
out = await run('remove_event', { on: D, title: 'Team sync' });
check('nor removed', has(out.content, 'Nothing was changed yet') && has(out.content, 'is cancelled') && google.events.has('team'), out.content);
out = await run('change_event', { on: D, title: 'Team sync', new_start: '10:00', confirmed: true });
check('with their yes it is changed, and Google tells the guests', !out.is_error && patches().at(-1).query.sendUpdates === 'all' && has(out.content, 'Google has told the guests'), out.content);
out = await run('remove_event', { on: D, title: 'Standup' });
check('of an event that repeats, only that day\'s occurrence goes', !out.is_error && deletes().at(-1).id === 'standup_1' && has(out.content, 'only this occurrence was removed'), out.content);

section('removing, and the feed catching up');
publish();
await reread();
check('once the feed agrees with every change, nothing is kept aside', pending() === 0 && (await titlesOn(E)).includes('Dentist: check-up'), `${pending()} ${await titlesOn(E)}`);
const reads = feedReads;
out = await run('remove_event', { on: E, title: 'check-up' });
check('an event is removed', !out.is_error && deletes().at(-1).id === 'ev1' && deletes().at(-1).query.sendUpdates === 'none' && !google.events.has('ev1'), out.content);
check('the answer says where it can be put back', has(out.content, 'Removed from the calendar: "Dentist: check-up"') && has(out.content, '30 days from the bin in Google Calendar'), out.content);
check('it is gone from view at once, though the feed still has it', !(await titlesOn(E)).includes('Dentist: check-up') && feed.some((raw) => raw.summary === 'Dentist: check-up') && pending() === 1, await titlesOn(E));
await reread();
check('the feed is read again within a minute of a change', feedReads > reads, `${reads} -> ${feedReads}`);
check('a feed that has not caught up does not bring it back', !(await titlesOn(E)).includes('Dentist: check-up') && pending() === 1, await titlesOn(E));
publish();
await reread();
check('and when it has, the change is settled', pending() === 0 && !(await titlesOn(E)).includes('Dentist: check-up'), `${pending()}`);
check('every change told the page', told >= 10, told);

section('in a conversation');
const chats = () => requests.filter((r) => r.kind === 'chat');
script.push(tool('add_event', { title: 'Lunch with Omar', date: E, start: '13:00', location: 'Cafe Riche' }), text('Done: lunch with Omar is on your calendar for one o\'clock.'));
let reply = '';
await think('put lunch with omar on my calendar at one, at cafe riche', 'assistant', (d) => (reply += d), {});
const first = chats()[0].body;
const shown = first.messages[0].content.map((block) => block.text ?? '').join('\n');
check('the model has the three tools', ['add_event', 'change_event', 'remove_event'].every((name) => first.tools.some((t) => t.name === name)));
check('the state says events can be written', has(shown, 'Google Calendar is connected for writing'), shown.slice(shown.indexOf('Calendar'), shown.indexOf('Calendar') + 300));
const result = chats().at(-1).body.messages.at(-1).content.find((b) => b.type === 'tool_result');
const resultText = typeof result?.content === 'string' ? result.content : (result?.content ?? []).map((b) => b.text ?? '').join('');
check('its call adds the event and comes back with what was added', has(resultText, 'Added to the calendar: "Lunch with Omar"') && has(resultText, '13:00 to 14:00 (at Cafe Riche)') && [...google.events.values()].some((raw) => raw.summary === 'Lunch with Omar'), resultText);
check('and the reply reaches the user', has(reply, 'on your calendar'), reply);
check('the instructions no longer say the calendar is read-only', !has(SYSTEM_PROMPT, "can't write to it yet") && has(SYSTEM_PROMPT, 'add_event, change_event and remove_event') && !has(TOOLS.find((t) => t.name === 'get_calendar').description, 'read-only'));

section('when Google will not play');
google.mode = 'down';
const made = posts().length;
out = await run('add_event', { title: 'Later', date: D, start: '20:00' });
check('an error at Google is said, and nothing is claimed', out.is_error === true && has(out.content, 'Google answered 500') && has(out.content, 'Nothing was changed') && posts().length === made, out.content);
google.mode = 'refuse';
out = await run('add_event', { title: 'Later', date: D, start: '20:00' });
check('a refusal says to connect again', out.is_error === true && has(out.content, 'connected again on the Visitors screen'), out.content);
google.mode = 'ok';
google.dead = true;
skew += 2 * 3600_000;
out = await run('remove_event', { on: D, title: 'Birthday' });
check('a connection Google has dropped is said to need connecting again', out.is_error === true && has(out.content, 'connected again') && meet.state() === 'lapsed', out.content);
out = await run('add_event', { title: 'Later', date: D, start: '20:00' });
check('after which nothing is asked of Google', out.is_error === true && has(out.content, 'connect Google Calendar again on the Visitors screen') && agenda.ready() === false, out.content);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
