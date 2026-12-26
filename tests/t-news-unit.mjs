/* What is new in the app is told on Telegram by the running server, once, and only when there is a bot to tell it through. A pretend Telegram; nothing leaves the machine. */
import { existsSync, readFileSync } from 'node:fs';
const APP = process.env.APP;

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 600)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const calls = [];
const strays = [];
let refuse = false;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { headers: { 'Content-Type': 'application/json' } });
  if (!url.startsWith('https://api.telegram.org/bottest-token/')) {
    strays.push(url);
    return new Response('{}', { status: 500 });
  }
  const method = url.split('/').at(-1);
  if (method === 'getMe') return ok({ username: 'pretend_bot' });
  if (method === 'getUpdates') {
    for (let i = 0; i < 20; i++) {
      if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      await wait(30);
    }
    return ok([]);
  }
  if (method === 'sendMessage' && refuse) return new Response(JSON.stringify({ ok: false, error_code: 502, description: 'Bad Gateway' }), { status: 502 });
  calls.push({ method, params: JSON.parse(init.body ?? '{}') });
  return ok({ message_id: calls.length });
};
const said = () => calls.filter((c) => c.method === 'sendMessage').map((c) => c.params.text);

const { announceReleases, unannounced, newsWords, releaseKey } = await import(`${APP}/server/news.ts`);
const { RELEASES } = await import(`${APP}/src/core/releases.ts`);
const telegram = await import(`${APP}/server/telegram.ts`);
const FILE = `${APP}/data/announced.json`;
const kept = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')).latest : undefined);

const A = { date: '2026-01-01', title: 'First', changes: [{ kind: 'new', text: 'One thing.' }] };
const B = { date: '2026-01-02', title: 'Second', changes: [{ kind: 'fixed', text: 'A fault.' }, { kind: 'improved', text: 'A nicety.' }] };
const C = { date: '2026-01-02', title: 'Third', changes: [{ kind: 'new', text: 'Another thing.' }] };

section('which entries are new');
check('with nothing announced before, only the newest: not the whole history', unannounced([C, B, A], undefined).map((r) => r.title).join() === 'Third');
check('after that, everything above the last one announced, oldest first', unannounced([C, B, A], releaseKey(A)).map((r) => r.title).join() === 'Second,Third' && unannounced([C, B, A], releaseKey(B)).map((r) => r.title).join() === 'Third');
check('and nothing when the newest has been announced', unannounced([C, B, A], releaseKey(C)).length === 0);
check('two entries of one day are told apart by their titles', releaseKey(B) !== releaseKey(C));
check('an entry since renamed or removed counts as nothing announced', unannounced([C, B, A], '2025-01-01|Gone').map((r) => r.title).join() === 'Third');
check('one entry reads as a line of introduction, its title and its changes', newsWords([B]) === 'Corvo has been updated, and the change is live.\n\nSecond\n• Fixed: A fault.\n• Improved: A nicety.', newsWords([B]));
check('several are counted and follow one another', newsWords([B, C]).startsWith('Corvo has been updated, and these 2 changes are live.\n\nSecond\n') && newsWords([B, C]).endsWith('\n\nThird\n• New: Another thing.'), newsWords([B, C]));

section('with no bot, as in a copy under test');
check('nothing is announced', (await announceReleases([B, A])) === 0 && said().length === 0);
check('and nothing is remembered, so the news waits for a bot', kept() === undefined && !existsSync(FILE) || kept() === undefined, kept());

section('with the bot running');
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
const stopBot = telegram.startTelegram();
await wait(100);
check('the first time, the newest entry is told to the owner', (await announceReleases([B, A])) === 1 && said().length === 1 && said()[0] === newsWords([B]) && calls.at(-1).params.chat_id === 42, said());
check('and remembered', kept() === releaseKey(B), kept());
check('a restart with nothing new says nothing', (await announceReleases([B, A])) === 0 && said().length === 1);
check('a new entry is told once it is running', (await announceReleases([C, B, A])) === 1 && said().length === 2 && said()[1] === newsWords([C]) && kept() === releaseKey(C), said()[1]);
check('and not a second time', (await announceReleases([C, B, A])) === 0 && said().length === 2);
const D = { date: '2026-01-03', title: 'Fourth', changes: [{ kind: 'new', text: 'D.' }] };
const E = { date: '2026-01-04', title: 'Fifth', changes: [{ kind: 'new', text: 'E.' }] };
check('two that arrive together go in one message, oldest first', (await announceReleases([E, D, C, B, A])) === 2 && said().length === 3 && said()[2] === newsWords([D, E]) && kept() === releaseKey(E), said()[2]);

section('when Telegram cannot be reached');
const F = { date: '2026-01-05', title: 'Sixth', changes: [{ kind: 'fixed', text: 'F.' }] };
refuse = true;
let threw = false;
try { await announceReleases([F, E, D, C, B, A]); } catch { threw = true; }
refuse = false;
check('the failure is reported, and the entry is not counted as told', threw && said().length === 3 && kept() === releaseKey(E), kept());
check('so it goes the next time', (await announceReleases([F, E, D, C, B, A])) === 1 && said().at(-1) === newsWords([F]) && kept() === releaseKey(F));
/* Two copies starting at once, as when the dev server restarts twice in a row: the second finds it already remembered. */
const G = { date: '2026-01-06', title: 'Seventh', changes: [{ kind: 'new', text: 'G.' }] };
const both = await Promise.all([announceReleases([G, F]), announceReleases([G, F])]);
check('two starts at the same moment send it once', both.join() === '1,0' && said().filter((text) => text.includes('Seventh')).length === 1, both);

section('the real notes');
const before = said().length;
const count = await announceReleases();
check('the app\'s own notes go the same way: what is above the last entry told', count === 1 && said().length === before + 1 && said().at(-1) === newsWords([RELEASES[0]]) && kept() === releaseKey(RELEASES[0]), said().at(-1));
check('a message fits what Telegram takes in one, or is cut into several by the bot', said().every((text) => text.length <= 4000));
check('the notes say that updates are told on Telegram', RELEASES.some((release) => /tells you on Telegram/.test(JSON.stringify(release))));
check('nothing but Telegram was asked', strays.length === 0, strays);

stopBot();
await wait(100);
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
