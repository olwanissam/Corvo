#!/usr/bin/env node
/*
 * The notes of a new version, in Markdown, on standard output: every entry of the release notes
 * (src/core/releases.ts) that was not there at the version before.
 *
 *   node deploy/notes.mjs v1.9.0      what is new since the tag v1.9.0
 *   node deploy/notes.mjs             everything, when there is no earlier version
 *
 * Used by .github/workflows/release.yml when it tags a version by itself.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const since = process.argv[2];
const { RELEASES } = await import('../src/core/releases.ts');

let before = [];
if (since) {
  /* The list as it stood at that version, read from git into a file of its own. */
  const file = join(mkdtempSync(join(tmpdir(), 'notes-')), 'releases.ts');
  writeFileSync(file, execFileSync('git', ['show', `${since}:src/core/releases.ts`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  before = (await import(pathToFileURL(file).href)).RELEASES;
}
const known = new Set(before.map((entry) => `${entry.date} ${entry.title}`));
const fresh = RELEASES.filter((entry) => !known.has(`${entry.date} ${entry.title}`));

const LABEL = { new: 'New', improved: 'Improved', fixed: 'Fixed' };
if (fresh.length === 0) {
  console.log('Work behind the scenes: nothing you would notice while using it.');
} else {
  console.log(fresh.map((entry) => `## ${entry.title}\n\n${entry.changes.map((change) => `- **${LABEL[change.kind] ?? change.kind}.** ${change.text}`).join('\n')}`).join('\n\n'));
}
