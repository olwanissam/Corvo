/**
 * What is running here: the version in package.json, and the commit this
 * copy of the code was on when the server started. Answered at /healthz to
 * anyone who asks, signed in or not: the deploy asks it after a restart, so
 * that it knows the new code is the one answering and not the old server on
 * its way out. Neither is a secret; the repository is public.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function read(what: () => string): string {
  try {
    return what();
  } catch {
    return '';
  }
}

export const running = {
  version: read(() => String(JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')).version ?? '')),
  /* Empty where the code is not in a git checkout, such as a copy made for a test. */
  commit: read(() => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()),
};
