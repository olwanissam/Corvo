/* In the browser: the owner connects a calendar from the Visitors screen, and accepting a meeting sends an invitation to an email address or sets a reminder to call a phone number. A pretend model and a pretend Google. PART: desk or phone. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) + ')' : ''));
};
const INBOX = `${V}/${COPY}/data/hello/inbox/`;
mkdirSync(INBOX, { recursive: true });
execSync(`bash ${V}/start-meet.sh ${COPY}`);
await sleep(2500);
const APP = 'http://localhost:5199';
let n = 0;
const drop = (request) => { const id = (++n).toString(16).padStart(12, '0'); writeFileSync(`${INBOX}${id}.json`, JSON.stringify({ id, at: new Date().toISOString(), language: 'en', zone: 'Europe/Berlin', kind: 'meeting', ...request })); return id; };
const inDays = (days) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + days * 86_400_000).toISOString();
const serverLog = () => readFileSync(`${V}/server-${COPY}.log`, 'utf8');

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9885, motion: false }) : await browser({ port: 9886, width: 390, height: 844, motion: false });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const go = async (url) => { await b.send('Page.navigate', { url }); await sleep(1500); };
  const openVisitors = async () => {
    await b.open({ 'companion.voice': 'off' });
    await b.press('[data-control=menu]');
    await sleep(400);
    await b.press('.menu button', 'Visitors');
    await sleep(900);
  };
  const click = async (selector) => { await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`); await sleep(150); await b.press(selector); };
  const screen = () => b.q("$('.visitors:not([data-leaving])')?.innerText ?? null");
  const has = (selector) => b.q(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
  const row = (id) => b.q(`document.querySelector('.visitors .request[data-id="${id}"]')?.innerText ?? null`);
  const came = () => b.q("document.querySelector('.visitors .came')?.innerText ?? null");
  const api = (path, method = 'GET', body) => b.evaluate(`fetch(${JSON.stringify(path)}, { method: ${JSON.stringify(method)}${body ? `, headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))}` : ''} }).then((r) => r.json()).then(JSON.stringify)`, true).then(JSON.parse);
  const wide = () => b.q('document.documentElement.scrollWidth - document.documentElement.clientWidth');

  console.log('== before the calendar is connected');
  await openVisitors();
  check('the page is titled with his name', (await b.q('document.title')) === 'Corvo', await b.q('document.title'));
  await api('/api/visitors', 'PATCH', { owner: 'Sam Example', brief: 'Sam is a software engineer.' });
  const byMail = drop({ name: 'Omar Haddad', contact: 'omar@example.org', words: 'Omar wants to discuss a project.', times: [inDays(3)] });
  const byPhone = drop({ name: 'Huda Karim', contact: '+20 100 123 4567', words: 'Huda would like to talk about a talk.', times: [inDays(4)] });
  const earlyPhone = drop({ name: 'Basma Nour', contact: '+20 100 765 4321', words: 'Basma would like to talk about a trial.', times: [inDays(5)] });
  for (let i = 0; i < 60 && !((await row(byMail)) && (await row(byPhone)) && (await row(earlyPhone))); i++) await sleep(200);
  let text = await screen();
  check('the screen says what accepting a meeting does, by the contact they gave', /When you accept a meeting/i.test(text) && /If they gave an email address, the meeting goes on your Google Calendar with a Google Meet link/.test(text) && /If they gave a phone number, a reminder to call them is set/.test(text), text);
  check('and that the calendar is not connected yet, with a button to connect it', /Google Calendar is not connected yet, so no invitations go out\./.test(text) && (await has('[data-control="connect-calendar"]')) && !(await has('[data-control="disconnect-calendar"]')));
  check('a meeting asked for with a phone number is listed like any other', /Huda Karim/.test(await row(byPhone)) && /\+20 100 123 4567/.test(await row(byPhone)), await row(byPhone));
  await click(`.visitors [data-control="accept-${byMail}-0"]`);
  await sleep(900);
  check('accepting now says that no invitation went and why', /^Accepted for .+\. No invitation was sent, since Google Calendar is not connected \(Visitors screen\)\. Write to omar@example\.org yourself\.$/.test((await came()) ?? ''), await came());
  check('and the request shows that nothing was sent', /Accepted for .+\. Nothing was sent to them\./.test(await row(byMail)) && !(await has(`[data-control="invite-${byMail}"]`)), await row(byMail));
  await click(`.visitors [data-control="accept-${earlyPhone}-0"]`);
  for (let i = 0; i < 30 && !/reminder/.test((await came()) ?? ''); i++) await sleep(150);
  check('a phone-number meeting accepted now gets its reminder and no more is said', /^Accepted for .+\. A reminder to call Basma Nour on \+20 100 765 4321 is set for then\.$/.test((await came()) ?? '') && !(await has(`[data-control="invite-${earlyPhone}"]`)), await came());

  console.log('\n== connecting');
  const sentTo = await fetch(`${APP}/api/google/calendar/connect`, { redirect: 'manual' });
  const at = new URL(sentTo.headers.get('location') ?? 'http://none/');
  check('the button sends the browser to Google, to come back to this app', sentTo.status === 302 && at.origin === 'https://accounts.google.com' && at.searchParams.get('redirect_uri') === `${APP}/api/google/calendar/callback` && at.searchParams.get('scope') === 'openid email https://www.googleapis.com/auth/calendar.events', sentTo.headers.get('location'));
  await go(`${APP}/api/google/calendar/callback?code=good&state=made-up`);
  check('coming back with an answer that did not start here connects nothing', /did not start here/.test(await b.q('document.body.innerText')) && (await b.q("document.querySelector('p').dataset.ok")) === 'false', await b.q('document.body.innerText'));
  await go(`${APP}/api/google/calendar/callback?code=good&state=${encodeURIComponent(at.searchParams.get('state'))}`);
  check('coming back with Google\'s answer connects it, and says so', /Google Calendar is connected\. Accepting a meeting now sends the invitation\./.test(await b.q('document.body.innerText')) && (await b.q("document.querySelector('p').dataset.ok")) === 'true', await b.q('document.body.innerText'));
  if (PART === 'phone') check('that page fits a phone', (await wide()) <= 1, await wide());
  await b.press('a');
  await sleep(1500);
  check('with a way back to the app', (await b.q('location.pathname')) === '/' && (await has('[data-control=menu]')));

  console.log('\n== an email address: the invitation');
  await openVisitors();
  text = await screen();
  check('the screen now says the calendar is connected, and as whom', /Google Calendar is connected, as owner@example\.com\./.test(text) && (await has('[data-control="disconnect-calendar"]')) && !(await has('[data-control="connect-calendar"]')), text);
  check('the meeting accepted earlier has a button to send its invitation', await has(`[data-control="invite-${byMail}"]`));
  await click(`.visitors [data-control="invite-${byMail}"]`);
  for (let i = 0; i < 30 && !/went to/.test((await came()) ?? ''); i++) await sleep(150);
  check('which sends it and says where it went', /^An invitation with a Google Meet link went to omar@example\.org, and the meeting is on your calendar\.$/.test((await came()) ?? ''), await came());
  check('the request then shows it, with the meeting\'s link', /An invitation went to them, with the meeting's link\./.test(await row(byMail)) && (await b.q(`document.querySelector('.visitors .request[data-id="${byMail}"] .when a')?.href`)) === 'https://meet.google.com/abc-defg-hij' && !(await has(`[data-control="invite-${byMail}"]`)), await row(byMail));
  const event = JSON.parse(/\[pretend google\] event (.+)/.exec(serverLog())?.[1] ?? '{}');
  check('Google was asked for an event with the visitor as its guest, titled with the owner\'s name', event.summary === 'Meeting with Sam Example' && JSON.stringify(event.attendees) === '[{"email":"omar@example.org"}]' && event.conferenceData?.createRequest?.conferenceSolutionKey?.type === 'hangoutsMeet', event);
  await b.shot(`meet-${PART}-1-invited`);

  console.log('\n== a phone number: the reminder, and the calendar');
  await click(`.visitors [data-control="accept-${byPhone}-0"]`);
  for (let i = 0; i < 30 && !/reminder/.test((await came()) ?? ''); i++) await sleep(150);
  check('accepting says a reminder to call them is set, and gives the meeting\'s link to send them', /^Accepted for .+\. A reminder to call Huda Karim on \+20 100 123 4567 is set for then, and the meeting is on your calendar, with a Google Meet link you can send them: https:\/\/meet\.google\.com\/abc-defg-hij$/.test((await came()) ?? ''), await came());
  check('and the request shows both, with the link', /A reminder to call them is set\. It is on your calendar, with a link to send them\./.test(await row(byPhone)) && (await b.q(`document.querySelector('.visitors .request[data-id="${byPhone}"] .when a')?.href`)) === 'https://meet.google.com/abc-defg-hij' && !(await has(`[data-control="invite-${byPhone}"]`)), await row(byPhone));
  const own = JSON.parse([...serverLog().matchAll(/\[pretend google\] event (.+)/g)].at(-1)?.[1] ?? '{}');
  check('Google was asked for an event with no guest, titled with none of the visitor\'s words', own.summary === 'Meeting with a visitor' && own.attendees === undefined && own.conferenceData?.createRequest?.conferenceSolutionKey?.type === 'hangoutsMeet', own);
  check('the one accepted before the calendar was connected has a button to put it there', (await b.q(`document.querySelector('[data-control="invite-${earlyPhone}"]')?.innerText ?? null`)) === 'Put it on my calendar' && /A reminder to call them is set\.$/.test((await row(earlyPhone)).split('\n').find((line) => /Accepted for/.test(line)) ?? ''), await row(earlyPhone));
  await click(`.visitors [data-control="invite-${earlyPhone}"]`);
  for (let i = 0; i < 30 && !/Basma/.test((await came()) ?? ''); i++) await sleep(150);
  check('which does, and gives the link', /^A reminder to call Basma Nour on \+20 100 765 4321 is set for then, and the meeting is on your calendar, with a Google Meet link you can send them: https:\/\/meet\.google\.com\/abc-defg-hij$/.test((await came()) ?? ''), await came());
  check('and the button is gone, with the link in its place', !(await has(`[data-control="invite-${earlyPhone}"]`)) && /It is on your calendar, with a link to send them\./.test(await row(earlyPhone)), await row(earlyPhone));
  const items = JSON.stringify(await api('/api/items'));
  check('the reminder is among his own, with the number and none of the visitor\'s words', /Call the visitor who asked for a meeting: \+20 100 123 4567/.test(items) && !/Huda|talk about a talk|Basma|about a trial/.test(items), items.slice(0, 400));
  check('and one reminder for each of the two, not a second for the one put on the calendar afterwards', (items.match(/Call the visitor who asked for a meeting/g) ?? []).length === 2, (items.match(/Call the visitor who asked for a meeting/g) ?? []).length);
  if (PART === 'phone') check('the screen fits a phone', (await wide()) <= 1, await wide());
  await b.shot(`meet-${PART}-2-reminder`);

  console.log('\n== disconnecting');
  await click('.visitors [data-control="disconnect-calendar"]');
  for (let i = 0; i < 30 && !(await has('[data-control="connect-calendar"]')); i++) await sleep(150);
  check('the screen goes back to not connected', /Google Calendar is not connected yet/.test(await screen()) && (await has('[data-control="connect-calendar"]')));

  const noise = b.errors.filter((line) => !/Failed to fetch/.test(line));
  console.log(noise.length ? 'page messages:\n' + [...new Set(noise)].join('\n') : 'no page errors');
  failed += noise.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(`${V}/server-${COPY}.pid`, 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
