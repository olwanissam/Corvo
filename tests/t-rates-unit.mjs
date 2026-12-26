/* The day's live exchange rates: when the rate service is asked, what is stored, and which rate the finances then use. A pretend rate service and a pretend database; nothing leaves the machine. */
import { readFileSync } from 'node:fs';
const APP = process.env.APP;
const TRACKER = process.env.EXPENSE_TRACKER_DIR;
const { freshRates, forgetRates, RATES_URL } = await import(`${APP}/server/rates.ts`);
const { ratesOf } = await import(`${APP}/server/ledger.ts`);
const { tracker } = await import(`${APP}/server/tracker.ts`);
const { dayKey } = await import(`${APP}/src/core/items.ts`);
const lib = await tracker();

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${typeof detail === 'string' ? detail : JSON.stringify(detail)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);

/* Noon today, so that an hour either way is still today. */
const noon = new Date();
noon.setHours(12, 0, 0, 0);
const NOW = noon.getTime();
const HOUR = 60 * 60_000;
const day = (ms) => dayKey(new Date(ms));
const today = day(NOW);
const yesterday = day(NOW - 24 * HOUR);

/* The pretend service: counts what it is asked, and answers as told. */
const service = { asked: [], table: { USD: 1, EGP: 53.9318514, ILS: 3.324246, EUR: 0.934632, JOD: 0.709, BAD: -1, ODD: 'x' }, updated: NOW - 6 * HOUR, next: NOW + 18 * HOUR, fail: null, wait: null };
const get = async (url, init) => {
  service.asked.push({ url: String(url), signal: Boolean(init?.signal) });
  if (service.wait) await service.wait;
  if (service.fail === 'throw') throw new Error('pretend network down');
  if (service.fail === 'status') return new Response('no', { status: 503 });
  if (service.fail === 'error') return Response.json({ result: 'error', 'error-type': 'quota-reached' });
  return Response.json({ result: 'success', base_code: 'USD', time_last_update_unix: Math.round(service.updated / 1000), time_next_update_unix: Math.round(service.next / 1000), rates: service.table });
};
/* The pretend database side. */
const made = () => {
  const store = { saved: [], accounts: ['USD', 'USD'], failSave: false, currencies: async () => store.accounts, save: async (rows) => { if (store.failSave) throw new Error('pretend database down'); store.saved.push(...rows); } };
  return store;
};
const row = (quote, rate, source, date, created = '2026-01-01T00:00:00Z') => ({ date, base: 'USD', quote, rate, source, created_at: created });
const picked = (rows) => Object.fromEntries(Object.values(lib.pickRates(rows)).map((c) => [c.quote, `${c.rate} ${c.source} ${c.date}`]));
const quiet = async (work) => { const keep = [console.error, console.log]; console.error = () => {}; console.log = () => {}; try { return await work(); } finally { [console.error, console.log] = keep; } };

section('the first time the finances are read in a day');
const ODD = [row('EGP', 5.341246, 'derived', yesterday)];
check('to begin with, the rate in use is the one worked out from a statement row', picked(ODD).EGP === `5.341246 derived ${yesterday}`, picked(ODD));
let store = made();
let rows = await quiet(() => freshRates(ODD, store, [], NOW, get));
check('the rate service is asked once, with a limit on how long it may take', service.asked.length === 1 && service.asked[0].url === RATES_URL && service.asked[0].signal, service.asked);
check('it is the service the expense tracker\'s own button asks', readFileSync(`${TRACKER}/src/lib/rates.ts`, 'utf8').includes(`'${RATES_URL}'`), RATES_URL);
check('pounds and shekels are stored as fetched rates for the day of the service\'s table, rounded to six places', JSON.stringify(store.saved) === JSON.stringify([{ date: today, base: 'USD', quote: 'EGP', rate: 53.931851, source: 'api' }, { date: today, base: 'USD', quote: 'ILS', rate: 3.324246, source: 'api' }]), store.saved);
check('and the finances now use the live rate, by the tracker\'s own ranking', picked(rows).EGP === `53.931851 api ${today}` && picked(rows).ILS === `3.324246 api ${today}`, picked(rows));
check('what was already stored is still there', rows.length === 3 && rows.includes(ODD[0]));

section('the rest of the day');
const STORED = [...store.saved.map((r) => ({ ...r, created_at: new Date(NOW).toISOString() })), ...ODD];
store = made();
rows = await freshRates(STORED, store, [], NOW + 2 * HOUR, get);
check('with today\'s rates stored, nothing is asked and nothing is written', service.asked.length === 1 && store.saved.length === 0 && rows === STORED);
forgetRates();
rows = await freshRates(STORED, store, [], NOW + 3 * HOUR, get);
check('nor after a restart', service.asked.length === 1 && store.saved.length === 0 && rows === STORED);
const MANUAL = [row('EGP', 50, 'manual', '2026-06-01'), ...STORED];
check('a rate typed in by hand still comes first', picked(await freshRates(MANUAL, store, [], NOW + 3 * HOUR, get)).EGP === '50 manual 2026-06-01');

section('other currencies');
forgetRates();
service.asked.length = 0;
store = made();
store.accounts = ['USD', 'JOD', 'usd', 'USD'];
rows = await quiet(() => freshRates(ODD, store, [], NOW, get));
check('the currency of one of the user\'s accounts is kept too, and the dollar itself is not', store.saved.map((r) => r.quote).join() === 'EGP,ILS,JOD', store.saved.map((r) => r.quote).join());
const WITH = [...store.saved.map((r) => ({ ...r, created_at: new Date(NOW).toISOString() })), ...ODD];
store = made();
rows = await quiet(() => freshRates(WITH, store, ['EUR', 'USD'], NOW + HOUR, get));
check('a currency an answer needs is stored from the table already fetched, without asking again', service.asked.length === 1 && JSON.stringify(store.saved) === JSON.stringify([{ date: today, base: 'USD', quote: 'EUR', rate: 0.934632, source: 'api' }]) && picked(rows).EUR === `0.934632 api ${today}`, [service.asked.length, store.saved]);
store = made();
rows = await quiet(() => freshRates(WITH, store, ['XXX', 'eur', 'BAD', 'ODD', 'DOLLARS'], NOW + HOUR, get));
check('one the service does not know, or gives no usable figure for, is left alone and costs no request', service.asked.length === 1 && store.saved.length === 0 && rows === WITH, [service.asked.length, store.saved]);

section('when the service or the database is down');
for (const fail of ['throw', 'status', 'error']) {
  forgetRates();
  service.asked.length = 0;
  service.fail = fail;
  store = made();
  rows = await quiet(() => freshRates(ODD, store, [], NOW, get));
  const again = await quiet(() => freshRates(ODD, store, [], NOW + 30 * 60_000, get));
  check(`${fail === 'throw' ? 'no network' : fail === 'status' ? 'an error page' : 'a refusal'}: the stored rates come back as they were, and it is not asked again within the hour`, rows === ODD && again === ODD && service.asked.length === 1 && store.saved.length === 0, [service.asked.length, store.saved.length]);
}
service.fail = null;
rows = await quiet(() => freshRates(ODD, store, [], NOW + HOUR + 1000, get));
check('an hour on it is asked again, and this time the rate is stored', service.asked.length === 2 && store.saved.length === 2 && picked(rows).EGP.startsWith('53.931851 api'), [service.asked.length, store.saved.length]);
forgetRates();
service.asked.length = 0;
store = made();
store.failSave = true;
rows = await quiet(() => freshRates(ODD, store, [], NOW, get));
check('if the rate cannot be stored it is still used for this answer', picked(rows).EGP === `53.931851 api ${today}` && store.saved.length === 0);
store.failSave = false;
rows = await quiet(() => freshRates(ODD, store, [], NOW + 60_000, get));
check('and stored at the next one, from the same table', service.asked.length === 1 && store.saved.length === 2, [service.asked.length, store.saved.length]);

section('the service\'s day and ours');
forgetRates();
service.asked.length = 0;
/* Just past midnight here: the service's table is still yesterday's, and the next is due in two hours. */
const night = new Date(NOW);
night.setHours(0, 30, 0, 0);
const NIGHT = night.getTime();
service.updated = NIGHT - 22 * HOUR;
service.next = NIGHT + 2 * HOUR;
const OLD = [row('EGP', 53.7, 'api', day(NIGHT - 22 * HOUR)), row('ILS', 3.3, 'api', day(NIGHT - 22 * HOUR))];
store = made();
rows = await freshRates(OLD, store, [], NIGHT, get);
const soon = await freshRates(OLD, store, [], NIGHT + HOUR, get);
check('before the service has a table for today it is asked once, and what is stored for yesterday is kept as it is', service.asked.length === 1 && store.saved.length === 0 && rows === OLD && soon === OLD, [service.asked.length, store.saved]);
service.updated = NIGHT + 2 * HOUR;
service.next = NIGHT + 26 * HOUR;
service.table = { ...service.table, EGP: 54.1 };
rows = await quiet(() => freshRates(OLD, store, [], NIGHT + 2 * HOUR + 5 * 60_000, get));
check('once the new table is due it is fetched and stored for today', service.asked.length === 2 && store.saved.map((r) => `${r.quote} ${r.rate} ${r.date}`).join() === `EGP 54.1 ${day(NIGHT + 2 * HOUR)},ILS 3.324246 ${day(NIGHT + 2 * HOUR)}`, [service.asked.length, store.saved]);
forgetRates();
service.asked.length = 0;
service.updated = NOW - 6 * HOUR;
service.next = NOW - HOUR;
store = made();
await quiet(() => freshRates(ODD, store, [], NOW, get));
await quiet(() => freshRates(ODD, store, ['EUR'], NOW + 10 * 60_000, get));
check('a service whose next table is overdue is not asked again and again', service.asked.length === 1, service.asked.length);
service.next = NOW + 18 * HOUR;

section('two answers at once');
forgetRates();
service.asked.length = 0;
let open;
service.wait = new Promise((resolve) => (open = resolve));
store = made();
const both = Promise.all([quiet(() => freshRates(ODD, store, [], NOW, get)), freshRates(ODD, store, [], NOW, get)]);
await new Promise((resolve) => setTimeout(resolve, 30));
open();
const [one, two] = await both;
service.wait = null;
check('share one request, and both get the live rate', service.asked.length === 1 && picked(one).EGP.startsWith('54.1 api') && picked(two).EGP.startsWith('54.1 api'), [service.asked.length, picked(one).EGP, picked(two).EGP]);

section('through the finances');
/* A pretend database: each table answers with its rows, and what is written to the rates is kept. */
const written = [];
const tables = { exchange_rates: [...ODD], accounts: [{ id: 'a1', name: 'Wallet', currency: 'EGP', is_active: true }, { id: 'a2', name: 'Closed', currency: 'JOD', is_active: false }, { id: 'a3', name: 'Card', currency: 'USD', is_active: true }] };
const db = { from: (table) => { const q = { select: () => q, order: () => q, limit: () => q, upsert: (rows, options) => { written.push({ table, rows, options }); return q; }, then: (done, fail) => Promise.resolve({ data: written.length && table === 'exchange_rates' && q.wrote ? null : tables[table], error: null }).then(done, fail) }; const upsert = q.upsert; q.upsert = (...args) => { q.wrote = true; return upsert(...args); }; return q; } };
forgetRates();
service.asked.length = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = get;
let out;
try {
  out = await quiet(() => ratesOf(db, lib, ['EUR']));
} finally {
  globalThis.fetch = realFetch;
}
check('the finances read the live rate and say where it came from', out.table.EGP === 54.1 && out.table.USD === 1 && out.from.EGP === `the live rate, dated ${today}` && out.table.EUR === 0.934632, out);
check('the rates are written the way the expense tracker writes them: one row a day for each currency and source', written.length === 1 && written[0].table === 'exchange_rates' && written[0].options.onConflict === 'user_id,date,quote,source' && written[0].rows.map((r) => r.quote).sort().join() === 'EGP,EUR,ILS' && written[0].rows.every((r) => r.source === 'api' && r.base === 'USD' && r.date === today), written);
check('a closed account\'s currency is not fetched for', !written[0].rows.some((r) => r.quote === 'JOD'));
forgetRates();
service.fail = 'throw';
globalThis.fetch = get;
try {
  out = await quiet(() => ratesOf(db, lib));
} finally {
  globalThis.fetch = realFetch;
}
service.fail = null;
check('with no live rate to be had, the worked-out one is used and said to be doubtful', out.table.EGP === 5.341246 && /worked out from a bank statement row, so it may be well off, dated/.test(out.from.EGP), out);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
