import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { ASSISTANT_NAME } from '../src/config.ts';
import { dayKey } from '../src/core/items.ts';

/**
 * Export my data: everything the assistant keeps, in one zip file, for the
 * user to hold a copy of. That is the data folder as it stands: the day's
 * items, the memory, the conversations, the documents, the photos, the
 * logs and the settings. Two files are left out because they are keys and
 * not the user's data: the one that signs the sign-in, and the connection
 * to Google Calendar. The zip is written here, with what Node has, so that
 * no package is needed for it.
 */

const DATA = fileURLToPath(new URL('../data/', import.meta.url));

/** Keys and half-written files: never in an export. */
const LEFT_OUT = new Set(['session.key', 'google-calendar.json']);
const leftOut = (path: string) => LEFT_OUT.has(path) || /\.(tmp|unsent)$/.test(path);

/** The zip format without its extension for large archives: enough for a personal assistant's data, and refused beyond it. */
const MOST_BYTES = 0xffff_ffff;
const MOST_FILES = 0xffff;

export class ExportError extends Error {}

/** Every file under a folder, as paths from it with forward slashes, in order. */
function filesUnder(dir: string, prefix = ''): string[] {
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const path = prefix + name;
    const stat = statSync(join(dir, name), { throwIfNoEntry: false });
    if (!stat) return [];
    if (stat.isDirectory()) return filesUnder(join(dir, name), `${path}/`);
    return stat.isFile() && !leftOut(path) ? [path] : [];
  });
}

/** A date and time as the zip format keeps them: two seconds fine, from 1980 on. */
function dosTime(when: Date): [number, number] {
  const year = Math.max(1980, when.getFullYear());
  return [(when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()];
}

/** A zip of the given files: each one deflated, then the list of them all. */
export function zip(files: { path: string; bytes: Buffer; at?: Date }[]): Buffer {
  if (files.length > MOST_FILES) throw new ExportError('There are too many files for one export.');
  const parts: Buffer[] = [];
  const listed: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path, 'utf8');
    const packed = deflateRawSync(file.bytes, { level: 6 });
    /* Photos are packed already: one that would not shrink is stored as it is. */
    const stored = packed.length >= file.bytes.length;
    const body = stored ? file.bytes : packed;
    const [time, date] = dosTime(file.at ?? new Date());
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    /* Bit 11: the name is UTF-8. */
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(stored ? 0 : 8, 8);
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    head.writeUInt32LE(crc32(file.bytes), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(file.bytes.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    head.copy(entry, 8, 6, 30);
    entry.writeUInt32LE(offset, 42);
    parts.push(head, name, body);
    listed.push(entry, name);
    offset += head.length + name.length + body.length;
    if (offset > MOST_BYTES) throw new ExportError('There is too much to fit in one export.');
  }
  const list = Buffer.concat(listed);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, list, end]);
}

/** Everything kept, as a zip with a note on what it holds. */
export function exportData(now = new Date()): { name: string; bytes: Buffer; files: string[] } {
  const paths = filesUnder(DATA);
  const files = paths.flatMap((path) => {
    try {
      return [{ path: `data/${path}`, bytes: readFileSync(join(DATA, path)), at: statSync(join(DATA, path)).mtime }];
    } catch {
      /* Gone between the listing and the reading: a file that was being replaced. */
      return [];
    }
  });
  const note = [
    `Everything ${ASSISTANT_NAME} keeps, as it stood on ${dayKey(now)}.`,
    '',
    'The files are the ones in the data folder of the app, under the same names:',
    '- knowledge.json: tasks, reminders, medications and calendar notes.',
    '- memories.json, thoughts.json, topics.json: what is remembered, the ideas and the saved topics.',
    '- transcript.jsonl: every exchange of every conversation, one to a line. keypoints.json: the key points picked from them.',
    '- documents.json, applications.json, jobsearch.json: documents, job applications and the job search.',
    '- photos.json and the photos folder: the gallery, with its small copies and thumbnails.',
    '- health.json, habits.json, guitar.json, language.json: the Health, Habits, Guitar and Language screens.',
    '- usage.jsonl, activity.jsonl: what each request to the model cost, and the log of what was done.',
    '- settings.json, model.json and the rest: settings and working state.',
    '',
    'Left out, because they are keys and not your data: the key that signs the sign-in, and the connection to Google Calendar.',
    'Your finances are kept by the expense tracker, not here, and what is in .env is not part of an export.',
    `${files.length} files.`,
    '',
  ].join('\n');
  return { name: `${ASSISTANT_NAME.toLowerCase()}-data-${dayKey(now)}.zip`, bytes: zip([{ path: 'README.txt', bytes: Buffer.from(note, 'utf8'), at: now }, ...files]), files: files.map((file) => file.path) };
}
