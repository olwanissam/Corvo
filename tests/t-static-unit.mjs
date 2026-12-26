/* The production server's files: sent compressed to a browser that takes it, each with how long it may be kept; and longer JSON answers compressed. Run from a copy whose dist was built with the compressed copies. */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

const APP = process.env.APP;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 500) + ')' : ''));
};
const PORT = 5187;
/* Something for the history to be long with. */
mkdirSync(`${APP}/data`, { recursive: true });
writeFileSync(`${APP}/data/transcript.jsonl`, Array.from({ length: 30 }, (_, i) => JSON.stringify({ at: new Date(Date.now() - (40 - i) * 60_000).toISOString(), channel: 'chat', heard: `Question number ${i} about the plans for the week`, said: `Answer number ${i}, with a sentence or two of detail to it.`, did: [] })).join('\n') + '\n');
const child = spawn('node', ['server/index.ts'], { cwd: APP, env: { ...process.env, PORT: String(PORT), HELLO_PORT: '', HELLO_URL: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (chunk) => (log += chunk));
child.stderr.on('data', (chunk) => (log += chunk));
for (let tries = 0; tries < 100 && !log.includes('Companion is on'); tries++) await new Promise((done) => setTimeout(done, 100));

/* Plain http, so that nothing is decompressed for us and the headers are as sent. */
const get = (path, accept, method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: PORT, path, method, headers: accept === null ? {} : { 'Accept-Encoding': accept } }, (res) => {
      const parts = [];
      res.on('data', (part) => parts.push(part));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    });
    req.on('error', reject);
    req.end();
  });

try {
  const assets = readdirSync(`${APP}/dist/assets`);
  {
    const robots = await get('/robots.txt', null);
    const page = await get('/', 'gzip');
    const api = await get('/api/items', null);
    const health = await get('/healthz', null);
    const told = JSON.parse(health.body.toString());
    check('asked whether it is up, it says so and which version, signed in or not', health.status === 200 && told.ok === true && told.version === JSON.parse(readFileSync(`${APP}/package.json`, 'utf8')).version && typeof told.commit === 'string' && health.headers['cache-control'] === 'no-store', health.body.toString());
    check('search engines are told to stay out of the private app: a robots file that closes everything', robots.status === 200 && robots.body.toString() === 'User-agent: *\nDisallow: /\n', robots.body.toString());
    check('and a header on the page, on a file and on an answer of the server', [robots, page, api].every((answer) => answer.headers['x-robots-tag'] === 'noindex, nofollow') && /<meta name="robots" content="noindex, nofollow"/.test(readFileSync(`${APP}/index.html`, 'utf8')), `${page.headers['x-robots-tag']} | ${api.headers['x-robots-tag']}`);
  }
  /* The folder also holds the files of earlier builds, kept for pages still open on them; the page names the ones that are its own. */
  const named = readFileSync(`${APP}/dist/index.html`, 'utf8');
  const script = /\/assets\/(index-[^"]+\.js)"/.exec(named)?.[1];
  const style = /\/assets\/(index-[^"]+\.css)"/.exec(named)?.[1];
  const whole = readFileSync(`${APP}/dist/assets/${script}`);
  check('the build left compressed copies beside the script', assets.includes(`${script}.br`) && assets.includes(`${script}.gz`), assets.join(' '));

  console.log('== the page\'s files');
  const br = await get(`/assets/${script}`, 'gzip, deflate, br, zstd');
  check('a browser that takes brotli is sent the script that way, a quarter of the size or so', br.status === 200 && br.headers['content-encoding'] === 'br' && br.body.length < whole.length * 0.35 && brotliDecompressSync(br.body).equals(whole), `${br.headers['content-encoding']} ${br.body.length} of ${whole.length}`);
  check('its length is the compressed length, and the answer says it varies by what the browser takes', Number(br.headers['content-length']) === br.body.length && /accept-encoding/i.test(br.headers.vary ?? ''), `${br.headers['content-length']} ${br.headers.vary}`);
  check('it may be kept for a year without asking, since its name changes with its contents', br.headers['cache-control'] === 'private, max-age=31536000, immutable', br.headers['cache-control']);
  check('it is still served as a script', /^text\/javascript/.test(br.headers['content-type'] ?? ''), br.headers['content-type']);
  const gz = await get(`/assets/${script}`, 'gzip, deflate');
  check('one that only takes gzip is sent gzip', gz.headers['content-encoding'] === 'gzip' && gunzipSync(gz.body).equals(whole), gz.headers['content-encoding']);
  const plain = await get(`/assets/${script}`, null);
  check('one that says nothing is sent the file as it is', plain.headers['content-encoding'] === undefined && plain.body.equals(whole), plain.headers['content-encoding']);
  const refused = await get(`/assets/${script}`, 'br;q=0, gzip;q=0, identity');
  check('and so is one that refuses both', refused.headers['content-encoding'] === undefined && refused.body.equals(whole), refused.headers['content-encoding']);
  const weighted = await get(`/assets/${style}`, 'gzip;q=0.8, br;q=1.0');
  check('weights on what it takes do not confuse it', weighted.headers['content-encoding'] === 'br' && brotliDecompressSync(weighted.body).equals(readFileSync(`${APP}/dist/assets/${style}`)), weighted.headers['content-encoding']);
  const head = await get(`/assets/${script}`, 'br', 'HEAD');
  check('asked for the headers alone, it sends no body', head.status === 200 && head.body.length === 0 && Number(head.headers['content-length']) === br.body.length, `${head.body.length}`);

  console.log('== the page itself and the rest');
  const page = await get('/', 'br, gzip');
  check('the page is asked for afresh every time, so a new build is seen at once', page.status === 200 && page.headers['cache-control'] === 'no-cache' && /text\/html/.test(page.headers['content-type'] ?? '') && page.body.toString().includes(script), page.headers['cache-control']);
  const deep = await get('/some/screen', 'br');
  check('an address that is no file is the page too, kept the same way', deep.status === 200 && deep.headers['cache-control'] === 'no-cache' && deep.body.toString().includes(script), deep.headers['cache-control']);
  const icon = await get('/favicon-32.png', 'br, gzip');
  check('a picture is sent as it is, and may be kept a day', icon.status === 200 && icon.headers['content-encoding'] === undefined && icon.headers['cache-control'] === 'private, max-age=86400' && icon.body.equals(readFileSync(`${APP}/dist/favicon-32.png`)), `${icon.headers['content-encoding']} ${icon.headers['cache-control']}`);
  const wasm = await get('/vad/ort-wasm-simd-threaded.wasm', 'br, gzip');
  const wasmWhole = readFileSync(`${APP}/dist/vad/ort-wasm-simd-threaded.wasm`);
  check('the voice detector\'s runtime goes out at under a quarter of its size, still as wasm, kept a week', wasm.headers['content-encoding'] === 'br' && wasm.body.length < wasmWhole.length * 0.25 && wasm.headers['content-type'] === 'application/wasm' && wasm.headers['cache-control'] === 'private, max-age=604800' && brotliDecompressSync(wasm.body).equals(wasmWhole), `${wasm.body.length} of ${wasmWhole.length}, ${wasm.headers['cache-control']}`);
  const missing = await get('/assets/nothing-here.js', 'br');
  check('a file that is not there is still not found, and nothing says to keep that', missing.status === 404 && missing.headers['cache-control'] === undefined, `${missing.status} ${missing.headers['cache-control']}`);
  const outside = await get('/assets/..%2F..%2Fpackage.json', 'br');
  check('and nothing outside the built folder is handed out', !outside.body.toString().includes('"dependencies"'), outside.status);

  console.log('== answers from the API');
  const find = async (paths, fits) => {
    for (const path of paths) {
      const raw = await get(path, null);
      if (raw.status === 200 && fits(raw.body.length)) return [path, raw];
    }
    return [null, null];
  };
  const [longPath, raw] = await find(['/api/history', '/api/guitar', '/api/usage', '/api/health'], (size) => size >= 1024);
  check('there is a longer answer to try', longPath !== null);
  if (longPath) {
    const packed = await get(longPath, 'gzip, br');
    check(`a longer answer (${longPath}) is sent gzipped, and reads the same`, packed.headers['content-encoding'] === 'gzip' && gunzipSync(packed.body).toString() === raw.body.toString() && packed.body.length < raw.body.length && Number(packed.headers['content-length']) === packed.body.length && packed.headers['cache-control'] === 'no-store', `${packed.headers['content-encoding']} ${packed.body.length} of ${raw.body.length}`);
    check('but as it is to a browser that did not ask', raw.headers['content-encoding'] === undefined && JSON.parse(raw.body.toString()) !== undefined, raw.headers['content-encoding']);
    const viaFetch = await (await fetch(`http://127.0.0.1:${PORT}${longPath}`)).json();
    check('an ordinary fetch reads it without knowing any of this', JSON.stringify(viaFetch) === JSON.stringify(JSON.parse(raw.body.toString())));
  }
  const [shortPath] = await find(['/api/model', '/api/zone', '/api/wake', '/api/opener', '/api/visitors', '/api/weather'], (size) => size < 1024);
  check('there is a short answer to try', shortPath !== null);
  if (shortPath) {
    const short = await get(shortPath, 'gzip, br');
    check(`a short answer (${shortPath}) is left alone`, short.headers['content-encoding'] === undefined && JSON.parse(short.body.toString()) !== undefined, `${short.body.length} ${short.headers['content-encoding']}`);
  }
} catch (error) {
  failed++;
  console.log('Error', error?.stack ?? error);
} finally {
  child.kill();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
