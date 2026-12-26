/* The key points pinned above a conversation on the History screen, in the browser, with conversations and points made up and put in the copy's data folder. PART=desk or phone. COPY names a fresh copy of the app. */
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

/* Three conversations: the newest with two points, an older long one with four, and one with none. */
const at = (hoursAgo, minute = 0) => new Date(Date.now() - hoursAgo * 3_600_000 + minute * 60_000).toISOString();
const said = (when, heard, answer) => ({ at: when, channel: 'chat', heard, said: answer, did: [] });
const filler = ' ' + 'This part of the answer runs on for a few lines so that the conversation is taller than the screen. '.repeat(4);
const newest = [said(at(2), 'When does the course start', 'On 14 February.' + filler), said(at(2, 2), 'And the fee', 'It is 300 euros, due on arrival.')];
const older = Array.from({ length: 9 }, (_, i) => said(at(30, i * 2), i === 0 ? 'Help me with the scholarship form' : 'Scholarship question ' + (i + 1), 'Answer ' + (i + 1) + '.' + filler));
const plain = [said(at(60), 'What is a good bread flour', 'A strong white one.' + filler)];
writeFileSync(V + '/' + COPY + '/data/transcript.jsonl', [...plain, ...older, ...newest].map((e) => JSON.stringify(e)).join('\n') + '\n');
const point = (kind, text, from) => ({ kind, text, at: from.at });
writeFileSync(
  V + '/' + COPY + '/data/keypoints.json',
  JSON.stringify({
    talks: {
      [newest[0].at]: { readAt: at(1), points: [point('date', 'Course starts 14 February 2027', newest[0]), point('finding', 'Fee is 300 euros, due on arrival', newest[1])] },
      [older[0].at]: {
        readAt: at(29),
        points: [
          point('deadline', 'Scholarship form closes 30 September 2027', older[1]),
          point('contact', 'Dana Example at the admissions office, admissions@example.edu, for anything about the form and the papers that go with it', older[4]),
          point('decision', 'Send the form this week', older[7]),
          point('finding', 'Zanzibar is not on the list of places', older[8]),
        ],
      },
      [plain[0].at]: { readAt: at(59), points: [] },
    },
  }),
);
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);

const view = (b) =>
  b.q(`(() => {
    const s = $('.history:not(.balances):not([data-leaving])');
    if (!s) return null;
    const body = s.querySelector('.history-body');
    const panel = s.querySelector('.history-panel').getBoundingClientRect();
    const seen = (e) => { const r = e.getBoundingClientRect(); const p = body.getBoundingClientRect(); return r.height > 0 && r.top >= p.top - 1 && r.bottom <= p.bottom + 1; };
    return {
      box: { left: Math.round(panel.left), right: Math.round(panel.right) },
      over: body.scrollWidth > body.clientWidth + 1,
      talks: [...s.querySelectorAll('.talk')].map((t) => {
        const d = t.querySelector('details');
        const pins = t.querySelector('.pins');
        const ol = t.querySelector('ol');
        return {
          title: d.querySelector('summary strong').textContent,
          open: d.open,
          inside: !!pins && d.contains(pins),
          above: !!pins && pins.getBoundingClientRect().bottom <= ol.getBoundingClientRect().top + 1 && pins.getBoundingClientRect().top >= d.querySelector('summary').getBoundingClientRect().bottom - 1,
          within: !!pins && pins.getBoundingClientRect().bottom <= t.getBoundingClientRect().bottom + 1 && pins.getBoundingClientRect().height > 0,
          pins: pins ? [...pins.querySelectorAll('button')].map((x) => ({ kind: x.dataset.kind, label: x.querySelector('small').textContent, text: x.querySelector('span').textContent, right: Math.round(x.getBoundingClientRect().right), high: Math.round(x.getBoundingClientRect().height) })) : null,
          found: [...t.querySelectorAll('li[data-found]')].map((li) => ({ said: li.querySelector('.you').lastChild.textContent, seen: seen(li) })),
        };
      }),
    };
  })()`);
const until = async (b, ready, tries = 60) => {
  let v = null;
  for (let i = 0; i < tries; i++) {
    v = await view(b);
    if (v && ready(v)) return v;
    await sleep(150);
  }
  return v;
};
const openHistory = async (b) => {
  await b.press('[data-control=menu]');
  await sleep(500);
  await b.press('.menu button', 'History');
  return until(b, (v) => v.talks.length === 3 && v.talks[0].pins?.length === 2);
};
const fill = (b, selector, value) =>
  b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9863 });
    await b.open({ 'companion.voice': 'off' });
    let v = await openHistory(b);
    const [first, second, third] = v.talks;
    check('the newest conversation is open, with its key points under the heading and above what was said', first.open && first.inside && first.above && first.pins.map((p) => p.label + ': ' + p.text).join(' | ') === 'Date: Course starts 14 February 2027 | Finding: Fee is 300 euros, due on arrival', first);
    check('a closed conversation shows its key points all the same, inside its own block', !second.open && !second.inside && second.within && second.pins.length === 4 && second.pins.map((p) => p.label).join() === 'Deadline,Contact,Decision,Finding', second.pins?.map((p) => p.label));
    check('a conversation with nothing pinned has no strip', third.pins === null && third.title === 'What is a good bread flour', third);
    check('a long point wraps inside the panel instead of running out of it', !v.over && second.pins.every((p) => p.right <= v.box.right) && second.pins[1].high > second.pins[0].high, second.pins.map((p) => [p.right, p.high]));
    await b.shot('keypoints-desk-0-list');

    await b.evaluate("[...document.querySelectorAll('.talk .pins button')].find((e) => e.textContent.includes('Decision')).scrollIntoView({ block: 'center' })");
    await sleep(300);
    await b.press('.talk .pins button', 'Decision');
    v = await until(b, (now) => now.talks[1].found.length === 1 && now.talks[1].found[0].seen);
    check('pressing a point opens its conversation and brings the exchange it comes from into view, marked', v.talks[1].open && v.talks[1].found[0]?.said === 'Scholarship question 8' && v.talks[1].found[0].seen, v.talks[1].found);
    check('opened, the points sit above what was said and are not shown twice', v.talks[1].inside && v.talks[1].pins.length === 4 && (await b.q("$$('.talk')[1].querySelectorAll('.pins').length")) === 1);
    await b.shot('keypoints-desk-1-found');
    await sleep(3000);
    v = await view(b);
    check('the mark goes away by itself', v.talks[1].found.length === 0, v.talks[1].found);

    await b.evaluate("document.querySelectorAll('.talk')[1].querySelector('summary').scrollIntoView({ block: 'center' })");
    await sleep(300);
    await b.press('.talk summary', 'Help me with the scholarship form');
    v = await until(b, (now) => !now.talks[1].open && now.talks[1].within);
    check('closed again by its heading, it keeps the points in sight', !v.talks[1].open && v.talks[1].within && v.talks[1].pins?.length === 4, { open: v.talks[1].open, within: v.talks[1].within, pins: v.talks[1].pins?.length ?? null });

    await fill(b, '.history input[type=search]', 'zanzibar');
    v = await until(b, (now) => now.talks.length === 1);
    check('a search finds a conversation by the words of a key point', v.talks.length === 1 && v.talks[0].title === 'Scholarship question 9' && v.talks[0].open && v.talks[0].pins.length === 1 && v.talks[0].pins[0].text.startsWith('Zanzibar'), v.talks.map((t) => [t.title, t.pins]));
    await fill(b, '.history input[type=search]', '');
    v = await until(b, (now) => now.talks.length === 3);
    check('with the search cleared everything is back as it was', v.talks.length === 3 && v.talks[0].open && !v.talks[1].open && v.talks[1].pins.length === 4, v.talks.map((t) => t.open));
    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }

  if (PART === 'phone') {
    b = await browser({ port: 9864, width: 390, height: 844 });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open({ 'companion.voice': 'off' });
    let v = await openHistory(b);
    check('on a phone the points fit the screen, the long one wrapped', !!v && !v.over && v.talks[1].pins.every((p) => p.right <= 390) && v.talks[1].pins[1].high > v.talks[1].pins[0].high, v?.talks[1].pins.map((p) => [p.right, p.high]));
    check('each is tall enough to press with a thumb', v.talks[1].pins.every((p) => p.high >= 36), v.talks[1].pins.map((p) => p.high));
    await b.shot('keypoints-phone-0-list');
    await b.evaluate("[...document.querySelectorAll('.talk .pins button')].find((e) => e.textContent.includes('Deadline')).scrollIntoView({ block: 'center' })");
    await sleep(300);
    await b.press('.talk .pins button', 'Deadline');
    v = await until(b, (now) => now.talks[1].found.length === 1 && now.talks[1].found[0].seen);
    check('pressing one goes to its exchange', v.talks[1].open && v.talks[1].found[0]?.said === 'Scholarship question 2' && v.talks[1].found[0].seen, v.talks[1].found);
    await b.shot('keypoints-phone-1-found');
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
