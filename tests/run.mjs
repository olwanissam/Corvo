#!/usr/bin/env node
/*
 * Runs the test suites, each against a brand-new copy of the app with an empty data folder.
 *
 *   node tests/run.mjs unit              the server-side suites (no browser)
 *   node tests/run.mjs page              the browser suites (needs google-chrome)
 *   node tests/run.mjs all               both
 *   node tests/run.mjs page --shard 2/6  the second sixth of them, for running in parallel jobs
 *   node tests/run.mjs --only topics-desk,topics-phone
 *   node tests/run.mjs --list
 *
 * Build first (`npm run build`): the browser suites open the built page, and one server-side suite reads it.
 *
 * Nothing here talks to a model or to any service outside the machine: each suite brings a pretend model
 * (the preload-*.mjs files) and made-up data. The copies, the servers' logs, the screenshots and each
 * suite's output go into a work folder outside the repository: TEST_WORK, or corvo-tests in the system's
 * temporary folder. The browser suites all use port 5199, so only one run at a time on a machine.
 *
 * A suite that fails is run once more on a new copy before it counts as failed, and the summary says so:
 * a browser on a busy machine misses a moment now and then. --no-retry turns that off.
 *
 * Some checks follow the clock by design (the nightly review is not due before 03:00, and the assistant
 * does not speak first at night). Late at night the suites are therefore run with the clock set to noon
 * of the same day, by time zone; --real-clock leaves the machine's own.
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const WORK = resolve(process.env.TEST_WORK ?? join(tmpdir(), 'corvo-tests'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const kind = args.find((a) => ['unit', 'page', 'all'].includes(a)) ?? (value('--only') || flag('--list') ? 'all' : undefined);
if (!kind) {
  console.error('Say which: node tests/run.mjs unit | page | all  [--shard i/n] [--only name,name] [--list] [--no-retry] [--real-clock] [--clean]');
  process.exit(2);
}

const all = JSON.parse(readFileSync(join(HERE, 'suites.json'), 'utf8'));
let suites = [...(kind !== 'page' ? all.unit.map((s) => ({ ...s, kind: 'unit' })) : []), ...(kind !== 'unit' ? all.page.map((s) => ({ ...s, kind: 'page' })) : [])];
if (value('--only')) {
  const names = value('--only').split(',');
  const unknown = names.filter((n) => !suites.some((s) => s.name === n));
  if (unknown.length) {
    console.error('No such suite: ' + unknown.join(', '));
    process.exit(2);
  }
  suites = suites.filter((s) => names.includes(s.name));
}
if (value('--shard')) {
  const [i, n] = value('--shard').split('/').map(Number);
  if (!(i >= 1 && i <= n)) {
    console.error('--shard takes i/n, such as 2/6');
    process.exit(2);
  }
  /* Dealt out in turn, except a suite that names its share: the longest one is put where the others are short. */
  let at = 0;
  suites = suites.filter((s) => (s.shard ? (s.shard - 1) % n : at++ % n) === i - 1);
}
if (flag('--list')) {
  for (const s of suites) console.log(`${s.kind}  ${s.name}  ${s.file}${s.part && s.part !== '-' ? '  ' + s.part : ''}`);
  process.exit(0);
}

/* The work folder holds a copy of these files, so that a test finds its helpers, its start scripts and the copies of the app side by side. */
mkdirSync(join(WORK, 'shots'), { recursive: true });
for (const file of readdirSync(HERE)) if (/\.(mjs|sh|json)$/.test(file) && file !== 'run.mjs') copyFileSync(join(HERE, file), join(WORK, file));
const app = join(WORK, 'app');
try {
  if (lstatSync(app).isSymbolicLink()) unlinkSync(app);
} catch {}
if (!existsSync(app)) symlinkSync(ROOT, app);
if (!existsSync(join(WORK, 'silence.wav'))) {
  /* Thirty seconds of nothing, for the browser's pretend microphone. */
  const rate = 48000, n = rate * 30, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  writeFileSync(join(WORK, 'silence.wav'), wav);
}
if (!existsSync(join(WORK, 'mic.wav'))) {
  /*
   * A minute of microphone for the voice detector: twelve seconds of nothing, four and a half of a person
   * talking, then nothing again. The talking is speech.wav, a sentence in a synthetic voice (Piper), so no
   * one's recording is in the repository.
   */
  const speech = readFileSync(join(HERE, 'speech.wav'));
  const said = speech.subarray(44);
  const lead = 576001 * 2, whole = 2954454 * 2;
  const header = Buffer.from(speech.subarray(0, 44));
  header.writeUInt32LE(36 + whole, 4);
  header.writeUInt32LE(whole, 40);
  writeFileSync(join(WORK, 'mic.wav'), Buffer.concat([header, Buffer.alloc(lead), said, Buffer.alloc(whole - lead - said.length)]));
}
if (!existsSync(join(ROOT, 'node_modules'))) {
  console.error('Nothing is installed here yet: run npm ci first.');
  process.exit(2);
}
if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
  console.error('The suites use the built page: run npm run build first.');
  process.exit(2);
}

/* No key, no service and no file of the machine's own reaches a suite. */
const QUIET = { LOCAL_VOICE: 'off', ANTHROPIC_API_KEY: 'test-not-a-key', ELEVENLABS_API_KEY: '', TELEGRAM_BOT_TOKEN: '', VITE_SUPABASE_URL: '', SUPABASE_URL: '', CALENDAR_ICS_URLS: '', ACCESS_PASSWORD: '', WAKE_WORD_MODEL: '', WAKE_WORD_PHRASE: '' };

function clock() {
  if (flag('--real-clock')) return {};
  const now = new Date();
  if (now.getHours() >= 4 && now.getHours() < 21) return {};
  const ahead = 12 - now.getUTCHours();
  /* In these names the sign is the other way round: Etc/GMT-3 is three hours ahead of UTC. */
  return { TZ: ahead === 0 ? 'UTC' : `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}` };
}

let made = 0;
async function attempt(suite) {
  const copy = `${suite.kind === 'unit' ? 'un' : 'fin'}_${suite.name}_${Date.now().toString(36)}${made++}`;
  /* Picking key points is a request of its own to the model, which would arrive in the middle of a suite's scripted answers; the suites about it turn it on. */
  const env = { ...process.env, TEST_WORK: WORK, KEY_POINTS: 'off', ...clock(), ...(suite.env ?? {}) };
  execFileSync('bash', [join(WORK, 'mkcopy.sh'), copy], { env, stdio: 'ignore' });
  const out = join(WORK, `out-${suite.name}.txt`);
  const fd = openSync(out, 'w');
  const test = `node "${join(WORK, suite.file)}"`;
  const child =
    suite.kind === 'unit'
      ? spawn('bash', ['-c', test], { cwd: join(WORK, copy), env: { ...env, ...QUIET, APP: join(WORK, copy) }, detached: true, stdio: ['ignore', fd, fd] })
      : spawn('bash', ['-c', suite.before ? `bash "${join(WORK, suite.before)}" > /dev/null && sleep 3; ${test}` : test], { cwd: WORK, env: { ...env, COPY: copy, PART: suite.part }, detached: true, stdio: ['ignore', fd, fd] });
  const seconds = suite.timeout ?? (suite.kind === 'unit' ? 300 : 460);
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }, seconds * 1000);
  await new Promise((done) => child.on('exit', done));
  clearTimeout(timer);
  /* Whatever the suite left running (a server, a browser) goes with it. */
  try { process.kill(-child.pid, 'SIGTERM'); } catch {}
  closeSync(fd);
  if (suite.kind === 'page') await sleep(2500);
  const text = readFileSync(out, 'utf8');
  const lines = text.split('\n');
  const pass = lines.filter((l) => l.startsWith('pass')).length;
  const fail = lines.filter((l) => l.startsWith('FAIL')).length;
  const clean = !late && fail === 0 && lines.some((l) => l.startsWith('ALL PASS'));
  if (clean && flag('--clean')) {
    const dir = resolve(WORK, copy);
    if (dir.startsWith(WORK + sep) && /^(un|fin)_/.test(basename(dir))) rmSync(dir, { recursive: true, force: true });
  }
  return { pass, fail, clean, late, text };
}

const started = Date.now();
const results = [];
for (const suite of suites) {
  if (suite.needs && !process.env[suite.needs]) {
    results.push({ suite, skipped: `needs ${suite.needs}` });
    console.log(`${suite.name}: skipped, it needs ${suite.needs}`);
    continue;
  }
  if (suite.needsFile && !existsSync(join(WORK, suite.needsFile))) {
    results.push({ suite, skipped: `needs ${suite.needsFile}` });
    console.log(`${suite.name}: skipped, it needs ${suite.needsFile} in the work folder`);
    continue;
  }
  const at = Date.now();
  let result = await attempt(suite);
  let again = false;
  if (!result.clean && !flag('--no-retry')) {
    const first = result;
    again = true;
    result = await attempt(suite);
    result.first = first;
  }
  results.push({ suite, ...result, again });
  const verdict = result.clean ? (again ? 'ALL PASS on the second run' : 'ALL PASS') : result.late ? 'TIMED OUT' : 'FAILED';
  console.log(`${suite.name}: ${result.pass} pass, ${result.fail} fail, ${verdict}  (${Math.round((Date.now() - at) / 1000)}s)`);
}

const ran = results.filter((r) => !r.skipped);
const bad = ran.filter((r) => !r.clean);
const twice = ran.filter((r) => r.clean && r.again);
const skipped = results.filter((r) => r.skipped);
const minutes = ((Date.now() - started) / 60000).toFixed(1);
console.log(`\n${ran.length - bad.length} clean of ${ran.length}, ${ran.reduce((n, r) => n + r.pass, 0)} checks passed, in ${minutes} minutes${skipped.length ? `; ${skipped.length} skipped` : ''}${twice.length ? `; passed on the second run: ${twice.map((r) => r.suite.name).join(', ')}` : ''}`);
const shown = (r) => {
  const lines = r.text.split('\n');
  const fails = lines.filter((l) => l.startsWith('FAIL'));
  return [...fails, ...(fails.length ? ['...'] : []), ...lines.slice(-14)].join('\n');
};
for (const r of bad) console.log(`\n===== ${r.suite.name} (${r.suite.file}${r.suite.part && r.suite.part !== '-' ? ' ' + r.suite.part : ''})\n${shown(r)}`);
for (const r of twice) console.log(`\n===== ${r.suite.name}, first run\n${shown(r.first)}`);

if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = [
    `**${ran.length - bad.length} clean of ${ran.length}** in ${minutes} minutes${skipped.length ? `, ${skipped.length} skipped (${skipped.map((r) => `${r.suite.name}: ${r.skipped}`).join('; ')})` : ''}`,
    '',
    ...(bad.length ? ['| Failed | Passed | Failed checks |', '|---|---|---|', ...bad.map((r) => `| ${r.suite.name} | ${r.pass} | ${r.late ? 'timed out' : r.fail} |`), ''] : []),
    ...(twice.length ? [`Passed on the second run: ${twice.map((r) => r.suite.name).join(', ')}`, ''] : []),
  ];
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, rows.join('\n') + '\n');
}
process.exit(bad.length ? 1 : 0);
