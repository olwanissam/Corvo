import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Speech to text for recorded audio, using the Whisper program installed on
 * this machine, so recordings never leave it. Set WHISPER_MODEL for a larger
 * (slower, more accurate) model, or WHISPER_BIN if the program is elsewhere.
 */

const BIN = process.env.WHISPER_BIN ?? 'whisper';
const MODEL = process.env.WHISPER_MODEL ?? 'base';
const LIMIT_MS = 10 * 60_000;

/** Returns what was said in the recording; an empty string if nothing was. */
export async function transcribe(audio: Uint8Array, extension = 'ogg'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'companion-voice-'));
  try {
    const file = join(dir, `note.${extension}`);
    await writeFile(file, audio);
    await run(BIN, [file, '--model', MODEL, '--output_format', 'txt', '--output_dir', dir, '--fp16', 'False', '--verbose', 'False']);
    const text = await readFile(join(dir, 'note.txt'), 'utf8');
    return text.replace(/\s+/g, ' ').trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function run(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'], timeout: LIMIT_MS });
    let complaints = '';
    child.stderr.on('data', (chunk) => (complaints = (complaints + chunk).slice(-2000)));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}: ${complaints.trim()}`)),
    );
  });
}
