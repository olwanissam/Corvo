/* Export my data: the zip that holds everything kept, read back here with a reader of its own, and what is left out of it. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, inflateRawSync } from 'node:zlib';

const APP = process.env.APP;
const DATA = APP + '/data/';
mkdirSync(DATA + 'photos', { recursive: true });
mkdirSync(DATA + 'hello/inbox', { recursive: true });
const LONG = JSON.stringify({ at: '2026-06-10T09:00:00.000Z', channel: 'chat', heard: 'what is on today', said: 'Two things: the dentist at ten, and the letter to post.', did: [] });
writeFileSync(DATA + 'knowledge.json', JSON.stringify([{ id: 'a1', kind: 'task', text: 'Post the letter' }], null, 2));
writeFileSync(DATA + 'memories.json', JSON.stringify([{ id: 'm1', kind: 'goal', text: 'قراءة كتاب كل شهر' }]));
writeFileSync(DATA + 'transcript.jsonl', Array.from({ length: 200 }, () => LONG).join('\n') + '\n');
writeFileSync(DATA + 'settings.json', '{"theme":"genz"}\n');
writeFileSync(DATA + 'empty.json', '');
/* Bytes with no pattern to them, as a photo's are: these cannot be made smaller. */
const photo = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919 + ((i * i) >> 3)) % 251 ^ (i % 256)));
writeFileSync(DATA + 'photos/p1.jpg', photo);
writeFileSync(DATA + 'photos/صورة.thumb.jpg', photo.subarray(0, 600));
writeFileSync(DATA + 'hello/inbox/r1.json', '{"id":"r1"}');
/* What must stay behind. */
writeFileSync(DATA + 'session.key', 'the-key-that-signs-the-sign-in');
writeFileSync(DATA + 'google-calendar.json', '{"refresh_token":"not-for-export"}');
writeFileSync(DATA + 'knowledge.json.tmp', 'half written');
writeFileSync(DATA + 'memories.json.unsent', '');

const { exportData, zip } = await import(APP + '/server/export.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};

/* A reader for the zip format, written from its description and not from the code under test: the list at the end, then each file where the list says it is. */
function unzip(bytes) {
  const end = bytes.length - 22;
  if (bytes.readUInt32LE(end) !== 0x06054b50) throw new Error('no end record');
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const listEnd = at + bytes.readUInt32LE(end + 12);
  const files = [];
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('bad list entry ' + i);
    const flags = bytes.readUInt16LE(at + 8), method = bytes.readUInt16LE(at + 10), crc = bytes.readUInt32LE(at + 16), packed = bytes.readUInt32LE(at + 20), size = bytes.readUInt32LE(at + 24), nameLength = bytes.readUInt16LE(at + 28), local = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    if (bytes.readUInt32LE(local) !== 0x04034b50) throw new Error('bad file header for ' + name);
    const sameName = bytes.subarray(local + 30, local + 30 + bytes.readUInt16LE(local + 26)).toString('utf8') === name;
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const body = bytes.subarray(start, start + packed);
    const content = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    files.push({ name, method, utf8: (flags & 0x0800) !== 0, sound: sameName && content.length === size && crc32(content) === crc, content, year: 1980 + (bytes.readUInt16LE(at + 14) >> 9) });
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return { files, tidy: at === listEnd && listEnd === end };
}

console.log('== the export');
const now = new Date(2026, 5, 10, 12, 0);
const out = exportData(now);
check('it is named for the assistant and the day', /^[a-z]+-data-2026-06-10\.zip$/.test(out.name), out.name);
const read = unzip(out.bytes);
const names = read.files.map((file) => file.name);
check('it reads back as a zip, every file whole and matching its checksum', read.tidy && read.files.length > 0 && read.files.every((file) => file.sound && file.utf8), read.files.filter((file) => !file.sound).map((file) => file.name));
check('it holds what is kept, under data/, folders included', ['data/knowledge.json', 'data/memories.json', 'data/transcript.jsonl', 'data/settings.json', 'data/photos/p1.jpg', 'data/photos/صورة.thumb.jpg', 'data/hello/inbox/r1.json', 'data/empty.json'].every((name) => names.includes(name)), names);
const file = (name) => read.files.find((entry) => entry.name === name);
check('word for word', file('data/transcript.jsonl').content.toString('utf8').split('\n').filter(Boolean).length === 200 && JSON.parse(file('data/memories.json').content.toString('utf8'))[0].text === 'قراءة كتاب كل شهر' && file('data/photos/p1.jpg').content.equals(photo) && file('data/empty.json').content.length === 0);
check('writing is packed small, and what cannot shrink is stored as it is', file('data/transcript.jsonl').method === 8 && out.bytes.length < 200 * LONG.length / 4 + 12000 && file('data/photos/p1.jpg').method === 0);
check('the sign-in key and the Google connection are not in it', !names.some((name) => /session\.key|google-calendar/.test(name)) && !out.bytes.includes('the-key-that-signs-the-sign-in') && !out.bytes.includes('not-for-export'));
check('nor are half-written files', !names.some((name) => /\.tmp$|\.unsent$/.test(name)));
const note = file('README.txt')?.content.toString('utf8') ?? '';
check('a note comes first and says what it is, what is left out and how many files there are', names[0] === 'README.txt' && /as it stood on 2026-06-10/.test(note) && /Left out, because they are keys/.test(note) && note.includes(`${out.files.length} files.`) && out.files.length === names.length - 1, note.slice(0, 160));
check('the files carry their dates', read.files.every((entry) => entry.year >= 2026));

console.log('== the zip writer by itself');
const none = unzip(zip([]));
check('no files at all is still a zip', none.tidy && none.files.length === 0);
const one = unzip(zip([{ path: 'a/b.txt', bytes: Buffer.from('hello hello hello hello hello hello hello') }, { path: 'c.bin', bytes: Buffer.alloc(0) }]));
check('two files come back as they went in', one.tidy && one.files.map((entry) => entry.name).join() === 'a/b.txt,c.bin' && one.files[0].content.toString() === 'hello hello hello hello hello hello hello' && one.files.every((entry) => entry.sound));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(failed ? 1 : 0);
