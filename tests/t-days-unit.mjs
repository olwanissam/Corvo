/* How a day is named above a list, the same on History and Activity. No server, no browser. */
const APP = process.env.APP;
let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)}]` : ''}`);
};
const { dayName } = await import(APP + '/src/core/days.ts');
const now = new Date(2026, 11, 26, 9, 30);
const at = (y, m, d, h = 12, min = 0) => new Date(y, m, d, h, min).toISOString();

check('today, whatever the hour', dayName(at(2026, 11, 26, 0, 1), now) === 'Today' && dayName(at(2026, 11, 26, 23, 59), now) === 'Today');
check('yesterday, even a minute before midnight', dayName(at(2026, 11, 25, 23, 59), now) === 'Yesterday', dayName(at(2026, 11, 25, 23, 59), now));
check('an earlier day of this year by weekday and date, without the year', dayName(at(2026, 11, 21), now) === 'Monday 21 December', dayName(at(2026, 11, 21), now));
check('a day of another year says which year', dayName(at(2025, 11, 31), now) === 'Wednesday 31 December 2025', dayName(at(2025, 11, 31), now));
check('on the first of January, the day before is still yesterday', dayName(at(2026, 11, 31), new Date(2027, 0, 1, 8)) === 'Yesterday');
check('a clock change in between does not move a day', dayName(at(2026, 2, 28), new Date(2026, 2, 30, 9)) === 'Saturday 28 March', dayName(at(2026, 2, 28), new Date(2026, 2, 30, 9)));
check('a date is taken as well as a written time', dayName(new Date(2026, 11, 26, 3), now) === 'Today');

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
