/* The Balances screen, in the browser: the accounts and the month as the server gives them, with made-up figures stood in for the expense tracker's. PART=desk or phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 800) + ')' : ''));
};

/* What the server would answer with the tracker connected. The names and figures are invented. */
const SHEET = {
  accounts: [
    { name: 'Everyday account', currency: 'USD', balance: 1234.5, asOf: '2026-12-20', inUsd: 1234.5 },
    { name: 'Savings', currency: 'USD', balance: 4000, asOf: null, inUsd: 4000 },
    { name: 'Phone wallet', currency: 'EGP', balance: 5100.25, asOf: '2026-12-24', inUsd: 102.01 },
    { name: 'Coins from a trip', currency: 'XTS', balance: 40, asOf: null, inUsd: null },
  ],
  netWorth: 5336.51,
  month: { key: '2026-12', income: 2100, spent: 1310.4, byCategory: [{ category: 'Rent', spent: 700 }, { category: 'Groceries', spent: 350.4 }, { category: 'Transport', spent: 175 }, { category: 'A category with quite a long name to it', spent: 85 }] },
  previous: { key: '2026-11', income: 1900, spent: 2050.75 },
  ratesFrom: { EGP: 'the market rate, dated 2026-12-25' },
  unpriced: ['XTS'],
};
/* Stands in for /api/balances once window.__sheet is set, and counts how often it was asked. */
const STUB = `(() => {
  const real = window.fetch.bind(window);
  window.__asked = 0;
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.endsWith('/api/balances') && window.__sheet) { window.__asked++; return new Response(JSON.stringify(window.__sheet), { headers: { 'Content-Type': 'application/json' } }); }
    return real(input, init);
  };
})()`;

writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);

const screen = (b) =>
  b.q(`(() => {
    const s = $('.balances:not([data-leaving])');
    if (!s) return null;
    const p = s.querySelector('.history-panel').getBoundingClientRect();
    const text = (e) => e?.textContent.replace(/\\s+/g, ' ').trim() ?? null;
    return {
      box: { left: Math.round(p.left), right: Math.round(p.right), top: Math.round(p.top), bottom: Math.round(p.bottom) },
      over: s.querySelector('.history-body').scrollWidth > s.querySelector('.history-body').clientWidth + 1,
      hint: [...s.querySelectorAll('.hint')].map(text),
      worth: text(s.querySelector('.worth strong')),
      accounts: [...s.querySelectorAll('.accounts li')].map((li) => ({ name: li.querySelector('.name').firstChild.textContent, asOf: text(li.querySelector('.name small')), holds: text(li.querySelector('.holds strong')), about: text(li.querySelector('.holds small')), right: Math.round(li.getBoundingClientRect().right) })),
      month: text(s.querySelector('.month h3')),
      totalsRight: Math.max(0, ...[...s.querySelectorAll('.totals div')].map((d) => Math.round(d.getBoundingClientRect().right))),
      cut: [...s.querySelectorAll('.totals dd')].some((d) => d.scrollWidth > d.clientWidth + 1),
      totals: [...s.querySelectorAll('.totals div')].map((d) => text(d.querySelector('dt')) + ': ' + text(d.querySelector('dd')) + (d.dataset.short !== undefined ? ' (short)' : '')),
      spent: [...s.querySelectorAll('.spent li')].map((li) => ({ name: text(li.querySelector('.name')), sum: text(li.querySelector('.sum')), bar: Math.round(li.querySelector('.bar i').getBoundingClientRect().width), right: Math.round(li.getBoundingClientRect().right) })),
      again: text(s.querySelector('[data-control=read-balances]')),
      lit: [...s.querySelectorAll('[data-spot=true]')].map((e) => e.dataset.id),
    };
  })()`);
const until = async (b, ready, tries = 60) => {
  let s = null;
  for (let i = 0; i < tries; i++) {
    s = await screen(b);
    if (s && ready(s)) return s;
    await sleep(150);
  }
  return s;
};

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9861 });
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
    await b.open({ 'companion.voice': 'off' });

    await b.press('[data-control=menu]');
    await sleep(500);
    const entry = await b.q(`(() => { const row = $$('.menu button').find((e) => e.textContent.trim().startsWith('Balances')); return row ? { group: row.closest('[role=group]')?.getAttribute('aria-label'), text: row.textContent.replace(/\\s+/g, ' ').trim() } : null; })()`);
    check('the Menu has Balances, with the other screens about your own life', entry?.group === 'Life and practice', entry);
    await b.press('.menu button', 'Balances');
    let s = await until(b, (now) => now.hint.some((hint) => !/^Reading/.test(hint)));
    check('with no expense tracker connected, the screen opens and says so in words', !!s && s.accounts.length === 0 && /not connected yet|could not be read/.test(s.hint.join(' ')), s?.hint);
    await b.shot('balances-desk-0-none');
    await b.key('Escape');
    await sleep(500);
    check('Escape closes it', (await screen(b)) === null);

    await b.evaluate(`window.__sheet = { sheet: ${JSON.stringify(SHEET)} }`);
    await b.press('[data-control=menu]');
    await sleep(400);
    await b.press('.menu button', 'Balances');
    s = await until(b, (now) => now.accounts.length === 4);
    check('every account is a row, with what it holds in its own currency', JSON.stringify(s.accounts.map((a) => a.name + ': ' + a.holds)) === JSON.stringify(['Everyday account: $1,234.50', 'Savings: $4,000.00', 'Phone wallet: EGP 5,100.25', 'Coins from a trip: XTS 40.00']), s.accounts);
    check('one in another currency also says what it comes to in dollars', s.accounts[2].about === 'about $102.01' && s.accounts[0].about === null, s.accounts.map((a) => a.about));
    check('one with no exchange rate says so, and is named as missing from the total', s.accounts[3].about === 'no exchange rate' && s.hint.some((h) => /Not in the total.*XTS/.test(h)), s.hint);
    check('a balance taken from a statement says of which day', s.accounts[0].asOf === 'as of 20 Dec 2026' && s.accounts[1].asOf === null, s.accounts.map((a) => a.asOf));
    check('all together, in dollars, above them', s.worth === '$5,336.51', s.worth);
    check('the month is named, with what came in, what was spent and what is left', s.month === 'December 2026' && s.totals.join(' | ') === 'Came in: $2,100.00 | Spent: $1,310.40 | Left over: $789.60', s.totals);
    check('spending is listed by category, the largest first with the longest bar', s.spent.map((r) => r.name + ' ' + r.sum).slice(0, 3).join(', ') === 'Rent $700.00, Groceries $350.40, Transport $175.00' && s.spent[0].bar > s.spent[1].bar && s.spent[1].bar > s.spent[2].bar && s.spent[3].bar >= 2, s.spent);
    check('the month before is given in a line, for comparison', s.hint.some((h) => /^November 2026: \$1,900\.00 came in and \$2,050\.75 was spent\./.test(h)), s.hint);
    check('everything is inside the panel', !s.over && s.accounts.every((a) => a.right <= s.box.right) && s.spent.every((r) => r.right <= s.box.right) && s.totalsRight <= s.box.right && !s.cut, s.box);
    await b.shot('balances-desk-1-sheet');

    const before = await b.t('window.__asked');
    await b.evaluate(`window.__sheet = { sheet: ${JSON.stringify({ ...SHEET, netWorth: 5000, month: { ...SHEET.month, income: 1000 } })} }`);
    await b.press('[data-control=read-balances]');
    s = await until(b, (now) => now.worth === '$5,000.00');
    check('Read again asks the server once more and shows the new figures', (await b.t('window.__asked')) === before + 1 && s.worth === '$5,000.00', { asked: await b.t('window.__asked'), before, worth: s.worth });
    check('a month that ran over says by how much', s.totals[2] === 'Over: $310.40 (short)', s.totals);

    await b.key('Escape');
    await sleep(500);
    await b.type('point balances balances-month');
    s = await until(b, (now) => now.lit.length > 0, 80);
    check('asked to show it, the assistant opens the screen and points at the month', !!s && s.lit.join() === 'balances-month', s?.lit);
    await b.shot('balances-desk-2-pointed');
    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }

  if (PART === 'phone') {
    b = await browser({ port: 9862, width: 390, height: 844 });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB + `; window.__sheet = { sheet: ${JSON.stringify(SHEET)} };` });
    await b.open({ 'companion.voice': 'off' });
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.press('.menu button', 'Balances');
    const s = await until(b, (now) => now.accounts.length === 4);
    check('on a phone the accounts and the month fit the screen, nothing running off the side', !!s && !s.over && s.box.left >= 0 && s.box.right <= 390 && s.accounts.every((a) => a.right <= 390) && s.spent.every((r) => r.right <= 390) && s.totalsRight <= 390 && !s.cut, { box: s?.box, totalsRight: s?.totalsRight, cut: s?.cut });
    check('the three figures of the month are side by side and whole', s.totals.length === 3 && s.totals[0] === 'Came in: $2,100.00', s.totals);
    await b.shot('balances-phone-0-sheet');
    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }
} catch (error) {
  failed++;
  console.log('FAIL  the run itself  (' + (error?.stack ?? error) + ')');
} finally {
  await b?.close();
  try { process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim())); } catch { /* gone */ }
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
