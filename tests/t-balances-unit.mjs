/* The server's part of the Balances screen: the shape the screen is given, how amounts are written, and what is answered when no expense tracker is connected. The figures are invented. */
const APP = process.env.APP;
const { sheetFrom, monthBefore, balanceSheet, LedgerError } = await import(APP + '/server/ledger.ts');
const { amount, monthName } = await import(APP + '/src/core/money.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { SCREENS, TOURED } = await import(APP + '/src/core/items.ts');
const { PARTS } = await import(APP + '/src/core/sections.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};

console.log('== amounts and months');
check('dollars carry the sign, other currencies their code', amount(1234.5, 'USD') === '$1,234.50' && amount(5100.25, 'EGP') === 'EGP 5,100.25' && amount(0, 'USD') === '$0.00', [amount(1234.5, 'USD'), amount(5100.25, 'EGP')]);
check('an account that is overdrawn shows a minus', amount(-20, 'USD') === '−$20.00' && amount(-3.5, 'ILS') === '−ILS 3.50', [amount(-20, 'USD'), amount(-3.5, 'ILS')]);
check('a month is named in words', monthName('2026-12') === 'December 2026' && monthName('2027-01') === 'January 2027', monthName('2026-12'));
check('the month before January is December of the year before', monthBefore('2027-01') === '2026-12' && monthBefore('2026-12') === '2026-11' && monthBefore('2026-03') === '2026-02', [monthBefore('2027-01'), monthBefore('2026-03')]);

console.log('== the sheet');
const overview = {
  units_per_usd: { USD: 1, EGP: 50 },
  rates_from: { EGP: 'the market rate, dated 2027-01-02' },
  currencies_without_a_rate: ['XTS'],
  accounts: [
    { account: 'Everyday account', currency: 'USD', balance: 1234.5, as_of: '2027-01-02', in_usd: 1234.5 },
    { account: 'Phone wallet', currency: 'EGP', balance: 5100.251, as_of: null, in_usd: 102.01 },
    { account: 'Coins from a trip', currency: 'XTS', balance: 40, as_of: null, in_usd: Number.NaN },
  ],
  net_worth: 1336.51,
  'month_2027-01': { income: 2100, spent: 1310.4, spent_by_category: [{ category: 'Rent', spent: 700 }, { category: 'Groceries', spent: 610.4 }] },
  'month_2026-12': { income: 1900, spent: 2050.75 },
};
const sheet = sheetFrom(overview, '2027-01');
check('every account comes through with its name, currency and what it holds', sheet.accounts.map((a) => `${a.name} ${a.currency} ${a.balance}`).join('; ') === 'Everyday account USD 1234.5; Phone wallet EGP 5100.25; Coins from a trip XTS 40', sheet.accounts);
check('the day a balance is from is kept, and missing where there is none', sheet.accounts[0].asOf === '2027-01-02' && sheet.accounts[1].asOf === null);
check('an account with no exchange rate has no dollar figure, rather than one that is not a number', sheet.accounts[2].inUsd === null && sheet.accounts[1].inUsd === 102.01 && !JSON.stringify(sheet).includes('NaN'), sheet.accounts.map((a) => a.inUsd));
check('one that came back from JSON with nothing for dollars is treated the same', sheetFrom(JSON.parse(JSON.stringify(overview)), '2027-01').accounts[2].inUsd === null);
check('the month and the one before it are told apart, across the turn of the year', sheet.month.key === '2027-01' && sheet.month.income === 2100 && sheet.month.spent === 1310.4 && sheet.previous.key === '2026-12' && sheet.previous.spent === 2050.75, [sheet.month.key, sheet.previous]);
check('spending by category, the total, the rates and what is missing a rate are passed on', sheet.month.byCategory.length === 2 && sheet.netWorth === 1336.51 && sheet.ratesFrom.EGP.startsWith('the market rate') && sheet.unpriced.join() === 'XTS');

console.log('== with no expense tracker connected');
const refused = await balanceSheet().then(() => null, (error) => error);
check('reading the balances fails with words for the user, not a crash', refused instanceof LedgerError && /not connected yet/.test(refused.message), refused?.message);
check('Balances is a screen he can open, and one he can take the user through', SCREENS.includes('balances') && TOURED.includes('balances') && PARTS.balances.map((p) => p.id).join() === 'balances-accounts,balances-month');
check('the model is told the two parts it can point at', JSON.stringify(TOOLS.find((t) => t.name === 'show_screen')).includes('On balances: balances-accounts, balances-month'));
let controls = [];
const turn = { origin: 'assistant', heard: '', pages: [], control: (change) => controls.push(change), page: { voice: true, hears: true, wake: 'off' } };
let out = await runTool('show_screen', { screen: 'balances', asked: true }, turn);
check('asked for the balances, he opens the screen', controls[0]?.open === 'balances' && /Balances screen is open/.test(out.content), out.content);
controls = [];
out = await runTool('show_screen', { screen: 'balances', id: 'balances-month', asked: true }, turn);
check('he can point at the month even when the figures cannot be read', controls[0]?.open === 'balances' && controls[0]?.id === 'balances-month' && /this month highlighted/.test(out.content), out.content);
controls = [];
out = await runTool('show_screen', { screen: 'balances', id: 'balances-nothing', asked: true }, turn);
check('a part that is not there is refused, with the two that are', controls.length === 0 && /balances-accounts/.test(out.content) && /balances-month/.test(out.content), out.content);
controls = [];
out = await runTool('show_screen', { screen: 'balances', tour: 'all', asked: true }, turn);
check('a tour without figures says they could not be read, and gives none', /could not be read just now/.test(out.content) && !/\$\d/.test(out.content), out.content);

console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(failed ? 1 : 0);
