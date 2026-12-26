/* The gallery on the server: what is kept of a photo, where, and what is refused. No cloud and no model; nothing leaves the machine. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { Readable } from 'node:stream';
const APP = process.env.APP;
const { photos, kindOf, MAX_IMAGE_BYTES, MAX_THUMB_BYTES, MAX_CAPTION } = await import(`${APP}/server/photos.ts`);
const { handleApi } = await import(`${APP}/server/api.ts`);
const { activity } = await import(`${APP}/server/activity.ts`);
const { SCREENS } = await import(`${APP}/src/core/items.ts`);
const { TOOLS } = await import(`${APP}/server/tools.ts`);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* Pictures by their first bytes, which is all the server goes by. */
const jpeg = (size, fill = 1) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4, fill)]);
const webp = (size, fill = 2) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(size - 12, fill)]);
const png = (size) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size - 8)]);

/* A request to the API and what was answered, pretended. */
const ask = async (method, path, body) => {
  const text = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
  const req = Object.assign(Readable.from(text === null ? [] : [Buffer.from(text)]), { method, url: path, headers: { 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' }, on: undefined });
  delete req.on;
  const res = { status: 0, headers: {}, chunks: [] };
  const finished = new Promise((resolve) => (res.done = resolve));
  res.writeHead = (status, headers = {}) => { res.status = status; Object.assign(res.headers, headers); return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.write = (chunk) => { res.chunks.push(Buffer.from(chunk)); return true; };
  res.end = (chunk) => { if (chunk !== undefined) res.chunks.push(Buffer.from(chunk)); res.done(); return res; };
  if (!handleApi(req, res)) return { status: 404, handled: false };
  await finished;
  const bytes = Buffer.concat(res.chunks);
  return { status: res.status, headers: res.headers, bytes, json: (() => { try { return JSON.parse(bytes.toString('utf8')); } catch { return null; } })() };
};
const post = (image, thumb, more = {}) => ask('POST', '/api/photos', { image: image.toString('base64'), thumb: thumb.toString('base64'), width: 1600, height: 1200, ...more });
const dir = `${APP}/data/photos`;
const files = () => (existsSync(dir) ? readdirSync(dir).sort() : []);

section('an empty gallery');
await photos.ready;
check('nothing yet', (await ask('GET', '/api/photos')).json?.length === 0);
check('what a file is, is told by how it begins', kindOf(jpeg(50)) === 'jpeg' && kindOf(webp(50)) === 'webp' && kindOf(png(50)) === null && kindOf(Buffer.from('hello there, not a picture')) === null && kindOf(Buffer.alloc(0)) === null);

section('posting');
const before = Date.now();
const first = await post(jpeg(90_000), jpeg(9_000), { caption: '  The sea at Dahab\r\n\r\n\r\n\r\nWe got there before sunrise.   \n' });
const one = first.json;
check('a photo is kept, with an id', first.status === 201 && /^[0-9a-f]{8}$/.test(one?.id ?? ''), first.json);
check('it is dated the moment it was posted', Math.abs(Date.parse(one.postedAt) - before) < 5000 && one.editedAt === one.postedAt, one.postedAt);
check('what was written is kept tidy: line ends as one kind, no trailing spaces, one blank line at most', one.caption === 'The sea at Dahab\n\nWe got there before sunrise.', JSON.stringify(one.caption));
check('with its size, so the page can leave it room', one.width === 1600 && one.height === 1200);
check('the small copy and its thumbnail are files beside the rest of the data', files().filter((f) => f.startsWith(one.id)).join() === `${one.id}.jpg,${one.id}.thumb.jpg`, files());
const stored = JSON.parse(readFileSync(`${APP}/data/photos.json`, 'utf8'));
check('the caption and its date are in the list that goes to the database, with what the files weigh', stored.length === 1 && stored[0].caption === one.caption && stored[0].postedAt === one.postedAt && stored[0].bytes === 99_000 && stored[0].kind === 'jpeg', stored);
const image = await ask('GET', `/api/photos/${one.id}/image`);
const thumb = await ask('GET', `/api/photos/${one.id}/thumb`);
check('the picture is served as it was sent, as a JPEG', image.status === 200 && image.headers['Content-Type'] === 'image/jpeg' && image.bytes.equals(jpeg(90_000)));
check('and so is its thumbnail', thumb.status === 200 && thumb.bytes.equals(jpeg(9_000)));
check('a browser is told to keep it and not to guess at its kind', /private/.test(image.headers['Cache-Control']) && /immutable/.test(image.headers['Cache-Control']) && image.headers['X-Content-Type-Options'] === 'nosniff', image.headers);
await wait(15);
const second = (await post(webp(60_000), webp(5_000), { width: 900, height: 1600 })).json;
await wait(15);
const third = (await post(jpeg(40_000), jpeg(4_000), { caption: 'Third', width: 1200, height: 1200 })).json;
check('a WebP picture is kept as one, and a photo may have nothing written about it', second.caption === '' && (await ask('GET', `/api/photos/${second.id}/image`)).headers['Content-Type'] === 'image/webp' && files().includes(`${second.id}.thumb.webp`), second);
let all = (await ask('GET', '/api/photos')).json;
check('the gallery is by date, the newest first', all.map((p) => p.id).join() === [third.id, second.id, one.id].join() && all.every((p, i) => i === 0 || p.postedAt <= all[i - 1].postedAt), all.map((p) => p.postedAt));
check('the list carries no file names and no sizes in bytes', all.every((p) => Object.keys(p).sort().join() === 'caption,editedAt,height,id,postedAt,width'), Object.keys(all[0]));

section('what is refused');
const count = () => photos.list().length;
const refused = async (label, answer, status = 400) => check(label, answer.status === status && typeof answer.json?.error === 'string' && count() === 3, [answer.status, answer.json]);
await refused('a PNG', await post(png(5_000), png(500)));
await refused('something that is not a picture at all', await post(Buffer.from('<script>alert(1)</script>'.repeat(40)), jpeg(500)));
await refused('a picture with a thumbnail of another kind', await post(jpeg(5_000), webp(500)));
await refused('no thumbnail', await ask('POST', '/api/photos', { image: jpeg(5_000).toString('base64'), width: 10, height: 10 }));
await refused('a copy larger than a small copy should be', await post(jpeg(MAX_IMAGE_BYTES + 1), jpeg(500)));
await refused('a thumbnail larger than a thumbnail should be', await post(jpeg(5_000), jpeg(MAX_THUMB_BYTES + 1)));
await refused('one that does not say how large it is', await post(jpeg(5_000), jpeg(500), { width: 0, height: 100 }));
await refused('or says something absurd', await post(jpeg(5_000), jpeg(500), { width: 1e9, height: 100 }));
await refused('more words than a caption holds', await post(jpeg(5_000), jpeg(500), { caption: 'x'.repeat(MAX_CAPTION + 1) }));
await refused('a body that is not JSON', await ask('POST', '/api/photos', 'not json'));
await refused('a body far too large to be a small copy', await ask('POST', '/api/photos', JSON.stringify({ image: 'A'.repeat(4_000_000) })), 413);
check('and none of them left a file behind', files().filter((f) => f !== 'unsent.json').length === 6, files());
check('a photo that does not exist is not found', (await ask('GET', '/api/photos/deadbeef/image')).status === 404 && (await ask('GET', '/api/photos/deadbeef/thumb')).status === 404);
const sneaky = await ask('GET', `/api/photos/..%2F..%2Fknowledge/image`);
check('and a path out of the photos folder leads nowhere', sneaky.status === 404 && !/"kind"/.test(sneaky.bytes?.toString() ?? ''), sneaky.status);

section('changing what is written');
await wait(15);
const changed = (await ask('PATCH', `/api/photos/${second.id}`, { caption: 'Cairo from the roof' })).json;
check('a caption can be added later', changed.caption === 'Cairo from the roof');
check('the photo keeps the date it was posted, and notes when the words changed', changed.postedAt === second.postedAt && changed.editedAt > second.editedAt, [changed.postedAt, changed.editedAt]);
all = (await ask('GET', '/api/photos')).json;
check('so it does not move in the gallery', all.map((p) => p.id).join() === [third.id, second.id, one.id].join());
check('a caption can be cleared', (await ask('PATCH', `/api/photos/${third.id}`, { caption: '   ' })).json.caption === '');
check('one that is too long is refused', (await ask('PATCH', `/api/photos/${third.id}`, { caption: 'x'.repeat(MAX_CAPTION + 1) })).status === 400);
check('and so is a change to a photo that is not there', (await ask('PATCH', '/api/photos/deadbeef', { caption: 'x' })).status === 404);

section('removing');
let told = 0;
const stop = photos.onChange(() => told++);
const gone = await ask('DELETE', `/api/photos/${one.id}`);
stop();
check('a removed photo is gone from the gallery', gone.status === 200 && (await ask('GET', '/api/photos')).json.map((p) => p.id).join() === [third.id, second.id].join());
check('and so are both its files', !files().some((f) => f.startsWith(one.id)), files());
check('its picture is no longer served', (await ask('GET', `/api/photos/${one.id}/image`)).status === 404);
check('the page is told the gallery changed', told === 1, told);
check('removing it twice is not found', (await ask('DELETE', `/api/photos/${one.id}`)).status === 404);

section('the record, and the assistant');
const log = activity.list().filter((entry) => entry.area === 'photo').map((entry) => `${entry.by}: ${entry.text}`);
check('posting, rewording and removing are in the activity log, as the user\'s own doing', log.length === 6 && log.every((line) => line.startsWith('screen: ')) && log.some((line) => /Posted the photo "The sea at Dahab" to the gallery/.test(line)) && log.some((line) => /Removed the photo "The sea at Dahab" from the gallery/.test(line)) && log.some((line) => /Posted a photo posted \d{4}-\d\d-\d\d to the gallery/.test(line)), log);
const show = TOOLS.find((tool) => tool.name === 'show_screen');
const screens = JSON.stringify(show.input_schema);
check('the gallery is a screen the assistant can open', SCREENS.includes('gallery') && /gallery \(their photos/.test(screens) && show.input_schema.properties.screen.enum.includes('gallery'), show.input_schema.properties.screen.enum);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
