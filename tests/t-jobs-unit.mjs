/* Posting dates on found jobs: what the search is told, what it keeps and drops, and how the age is shown. Pretend model, no network. */
import { requests, state } from './fake.mjs';
const APP = process.env.APP;
const { jobSearch, searchJobs, announce } = await import(APP + '/server/jobsearch.ts');
const { applications } = await import(APP + '/server/applications.ts');
const { runTool } = await import(APP + '/server/tools.ts');
const { dayKey, postedOn, postedWords, daysSince, describeApplications, isFind, FRESH_DAYS } = await import(APP + '/src/core/items.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 520) + ']' : ''));
};
const ago = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return dayKey(d); };
const today = dayKey();
const job = (company, more = {}) => ({ company, role: 'Backend Engineer', url: 'https://jobs.example.com/' + company.toLowerCase(), location: 'Remote', fit: 'Node.js.', gaps: 'None that I can see.', posted: '', closed: false, posting: 'Backend role at ' + company + '.', ...more });
const turn = { origin: 'telegram', heard: '', pages: [] };

console.log('== the words');
check('a week is the limit', FRESH_DAYS === 7);
check('ages are said as a person would', postedWords(today) === 'posted today' && postedWords(ago(1)) === 'posted yesterday' && postedWords(ago(3)) === 'posted 3 days ago' && postedWords(null) === 'posting date not given');
check('the day is read from the posting kept with the job', postedOn({ posting: 'Found by the job search on 2026-12-14.\nPosted: 2026-12-11\nWhere: Remote' }) === '2026-12-11' && postedOn({ posting: 'Posted: the page did not say when.' }) === null && postedOn({ posting: 'It was Posted: 2026-12-11 somewhere' }) === null && postedOn({ posting: 'Posted: 2026-13-45' }) === null);
check('days are counted across a month end', daysSince('2026-11-28', '2026-12-02') === 4);

console.log('\n== a search');
await runTool('set_job_search', { brief: 'Remote backend roles for contractors.', hour: 0 }, turn);
state.report = {
  jobs: [
    job('Kite', { posted: ago(3) }),
    job('Oldco', { posted: ago(12) }),
    job('Shut', { posted: ago(1), closed: true }),
    job('Eight', { posted: ago(8) }),
    job('Nodate'),
    job('Edge', { posted: ago(7) }),
    job('Future', { posted: ago(-5) }),
    job('Nonsense', { posted: 'last Tuesday' }),
  ],
};
const result = await searchJobs();
const search = requests.filter((r) => r.kind === 'search').at(-1).body;
const finds = applications.list().filter(isFind);
const names = finds.map((a) => a.company).sort().join();
check('the model is told to find each posting\'s date and to leave out the old and the closed', /published more than 7 days ago/.test(search.system) && /closed, expired or filled/.test(search.system));
const schema = search.tools.find((t) => t.name === 'report_jobs').input_schema.properties.jobs.items;
check('and has to report the date and whether it is closed for every job', schema.required.includes('posted') && schema.required.includes('closed') && schema.properties.posted.type === 'string' && schema.properties.closed.type === 'boolean');
check('one twelve days old, one eight days old and one that is closed are dropped, whatever the model reported', result.found === 5 && names === 'Edge,Future,Kite,Nodate,Nonsense', names);
const kite = finds.find((a) => a.company === 'Kite');
check('the date is kept with the job, where the user and the résumé writer read it', postedOn(kite) === ago(3) && kite.posting.split('\n')[1] === 'Posted: ' + ago(3), kite.posting.split('\n').slice(0, 3));
check('exactly a week old is still let through', postedOn(finds.find((a) => a.company === 'Edge')) === ago(7));
const nodate = finds.find((a) => a.company === 'Nodate');
check('a posting with no date is kept and says so', postedOn(nodate) === null && nodate.posting.split('\n')[1] === 'Posted: the page did not say when.');
check('a date still to come, and one that is no date, count as not given', postedOn(finds.find((a) => a.company === 'Future')) === null && postedOn(finds.find((a) => a.company === 'Nonsense')) === null);

state.report = { jobs: [job('Oldco', { posted: ago(2) }), job('Shut', { posted: ago(1) }), job('Fresh', { posted: ago(0) })] };
const again = await searchJobs();
const shown = requests.filter((r) => r.kind === 'search').at(-1).body.messages[0].content;
const shownText = typeof shown === 'string' ? shown : shown.map((b) => b.text ?? '').join('\n');
check('the ones dropped are on the already-shown list next time, so no page is spent on them again', /Backend Engineer at Oldco/.test(shownText) && /Backend Engineer at Shut/.test(shownText) && again.found === 1 && applications.list().some((a) => a.company === 'Fresh') && !applications.list().some((a) => a.company === 'Oldco'), again);

console.log('\n== what is sent and shown');
const message = announce([{ ...job('Kite'), posted: ago(3) }, { ...job('Nodate'), posted: '' }, { ...job('Today'), posted: today }], 2);
const lines = message.split('\n');
check('the Telegram list gives each job\'s age under its title', lines.includes('Posted 3 days ago') && lines.includes('Posting date not given') && lines.includes('Posted today') && lines.indexOf('Posted 3 days ago') === lines.indexOf('1. Backend Engineer at Kite (Remote)') + 1, lines.slice(0, 6));
check('and says how many were left out', lines[0] === 'Job search: 3 jobs worth a look. I left out 2 that were more than 7 days old or already closed.', lines[0]);
check('a day with only stale postings says so too', announce([], 1) === 'Job search: nothing new today that fits what you are looking for. I left out one that was more than 7 days old or already closed.' && announce([]) === 'Job search: nothing new today that fits what you are looking for.');
const described = describeApplications(applications.list(), null);
check('Corvo is told each find\'s age with the list', new RegExp('Backend Engineer at Fresh \\(posted today\\)').test(described), described.split('\n').filter((l) => /Fresh|Kite/.test(l)));
const listed = (await runTool('get_applications', {}, turn)).content;
check('and get_applications gives it for every find', /Backend Engineer at Kite: found by the search on \d{4}-\d\d-\d\d, posted 3 days ago/.test(listed) && /at Nodate: found by the search on \d{4}-\d\d-\d\d, posting date not given/.test(listed), listed.split('\n').filter((l) => /Kite|Nodate/.test(l)));
check('no request left the machine', requests.every((r) => r.kind), requests.length + ' requests captured');

console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED');
process.exit(failed === 0 ? 0 : 1);
