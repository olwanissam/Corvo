/**
 * Reading the words out of a file the user sent: PDF, Word (.docx) and plain
 * text. Only the text survives; layout and pictures do not, so a scanned
 * page comes back empty.
 */

/** The most text handed on from one file. Roughly forty pages. */
const MAX_CHARS = 120_000;

export interface ReadFile {
  name: string;
  text: string;
  /** The file held more text than is passed on. */
  clipped: boolean;
}

/** A file that could not be read, with a sentence that can be said to the user. */
export class FileError extends Error {}

const starts = (bytes: Uint8Array, ...signature: number[]) => signature.every((byte, at) => bytes[at] === byte);

export const isPdf = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-');

const SHAPED = /[\uFB50-\uFDFF\uFE70-\uFEFC]/;
const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[' };

/**
 * Some PDFs store Arabic the way it is drawn: letters in their joined shapes,
 * running left to right. Put such a line back into the order it is read in.
 */
function unshape(line: string): string {
  if (!SHAPED.test(line)) return line;
  const backwards = [...line].reverse().map((letter) => MIRROR[letter] ?? letter).join('');
  /* Latin words and numbers were the right way round to begin with. */
  return backwards.replace(/[A-Za-z0-9][A-Za-z0-9 .,:/@+%-]*[A-Za-z0-9]|[A-Za-z0-9]/g, (run) => [...run].reverse().join('')).normalize('NFKC');
}

async function pdfWords(bytes: Uint8Array): Promise<string> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  /* The reader takes the buffer for itself, so it gets a copy. */
  const task = getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    let length = 0;
    for (let number = 1; number <= pdf.numPages && length <= MAX_CHARS; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      /* Kept in the order the file stores it, which follows columns the way a reader would. */
      let words = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        words += item.str + (item.hasEOL ? '\n' : '');
      }
      page.cleanup();
      words = words.split('\n').map(unshape).join('\n');
      pages.push(words);
      length += words.length;
    }
    return pages.join('\n\n');
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'PasswordException') throw new FileError('That PDF is locked with a password, so I can\'t open it.');
    throw new FileError("I couldn't open that PDF. It may be damaged.");
  } finally {
    await task.destroy();
  }
}

async function wordWords(bytes: Uint8Array): Promise<string> {
  const { default: mammoth } = await import('mammoth');
  try {
    return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
  } catch {
    throw new FileError("I couldn't open that Word file. It may be damaged.");
  }
}

/** The words in a file, tidied. Throws a FileError for a kind of file that can't be read. */
export async function readWords(name: string, bytes: Uint8Array): Promise<ReadFile> {
  let raw: string;
  if (isPdf(bytes)) raw = await pdfWords(bytes);
  else if (starts(bytes, 0x50, 0x4b, 0x03, 0x04)) {
    if (!/\.docx$/i.test(name)) throw new FileError('I can read PDF, Word and plain text files. That one is a different kind.');
    raw = await wordWords(bytes);
  } else if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) {
    throw new FileError("That is an old-style Word file. Save it as .docx or PDF and send it again, and I'll read it.");
  } else if (bytes.subarray(0, 4000).includes(0)) {
    throw new FileError('I can read PDF, Word and plain text files. That one is a different kind.');
  } else {
    raw = new TextDecoder('utf-8').decode(bytes);
  }

  const text = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { name, text: text.slice(0, MAX_CHARS), clipped: text.length > MAX_CHARS };
}

let last: ReadFile | null = null;

/** The file most recently sent, so a tool can keep its words exactly as they are without the model retyping them. */
export const lastFile = {
  get: () => last,
  set(file: ReadFile) {
    last = file;
  },
};
