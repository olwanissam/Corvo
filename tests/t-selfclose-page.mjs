/* In the browser: a screen the assistant opens by its own choice closes again by itself; one that was asked for, one the user takes up, and one meant for reading stay. A pretend model. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) + ')' : ''));
};
execSync('bash ' + V + '/start-ideas.sh ' + COPY);
await sleep(2500);

let b;
try {
  b = await browser({ port: 9881 });
  await b.open({ 'companion.voice': 'off' });
  const front = () => b.q("(() => { const s = [...document.querySelectorAll('.history:not([data-leaving])')].at(-1); return s ? { name: s.getAttribute('aria-label'), soon: s.hasAttribute('data-closing-soon') } : null; })()");
  /* The reply is over once the box is empty of a caption and what was said is on the page. */
  const replied = async () => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.said && !v.caption && !v.working) return true; } return false; };
  const opens = async (name) => { for (let i = 0; i < 40; i++) { await sleep(150); if ((await front())?.name === name) return true; } return false; };
  const closeIt = async () => { await b.key('Escape'); await sleep(500); };

  console.log('== opened by its own choice');
  await b.type('own memory');
  check('the screen opens to show what was changed', await opens('Memory'), await front());
  await replied();
  const done = Date.now();
  await sleep(1200);
  check('once the reply has ended it is marked as about to close', (await front())?.soon === true, await front());
  await b.shot('selfclose-1-running-out');
  await sleep(3300);
  check('it is still there some seconds later', (await front())?.name === 'Memory', Date.now() - done + ' ms after the reply');
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) { await sleep(200); gone = (await front()) === null; }
  const took = Date.now() - done;
  check('and closes by itself between 5 and 10 seconds after the reply', gone && took > 5000 && took < 10500, took + ' ms');

  console.log('\n== taken up by the user');
  await b.type('own memory');
  await opens('Memory');
  await replied();
  await sleep(1000);
  await b.press('.history-panel header h2, .history-panel header');
  await sleep(300);
  check('a touch on the screen takes the mark off', (await front())?.soon === false, await front());
  await sleep(9500);
  check('and it stays', (await front())?.name === 'Memory');
  await closeIt();

  console.log('\n== asked for');
  await b.type('show memory');
  await opens('Memory');
  await replied();
  await sleep(1000);
  check('a screen that was asked for is not marked', (await front())?.soon === false, await front());
  await sleep(9500);
  check('and stays', (await front())?.name === 'Memory');
  await closeIt();

  console.log('\n== one meant for reading');
  await b.type('own documents');
  check('the Documents screen opens', await opens('Documents'), await front());
  await replied();
  await sleep(10500);
  check('and is left open, though it was his own choice', (await front())?.name === 'Documents' && (await front())?.soon === false, await front());
  await closeIt();

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(`${V}/server-${COPY}.pid`, 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
