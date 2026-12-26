import { randomBytes } from 'node:crypto';
import type { Paper } from '../src/core/items.ts';
import { activity, clip } from './activity.ts';
import { synced } from './synced.ts';

/**
 * Longer texts kept whole: what the assistant writes for the user to read,
 * copy and send (a letter, a statement, a plan), and the résumé on file,
 * which the job hunt looks after (see applications.ts) and which is only
 * read here. The user reads and corrects them on the Documents screen.
 */

interface Kept {
  id: string;
  /** A document's title; for the résumé, the name of the file it came from. */
  name: string;
  text: string;
  savedAt: string;
  updatedAt: string;
}

/** The résumé's place in the list. */
export const RESUME_ID = 'resume';
/** The most text kept for one document. */
export const MAX_DOCUMENT = 40_000;
const MAX_TITLE = 120;

const list = synced<Kept, { id: string; name: string; text: string; created_at: string; updated_at: string }>({
  name: 'documents',
  table: 'companion_documents',
  toRow: (paper) => ({ id: paper.id, name: paper.name, text: paper.text, created_at: paper.savedAt, updated_at: paper.updatedAt }),
  fromRow: (row) => ({ id: row.id, name: row.name, text: row.text, savedAt: row.created_at, updatedAt: row.updated_at }),
});

const listeners = new Set<() => void>();
function save(next: Kept[]) {
  list.set(next);
  listeners.forEach((listener) => listener());
}

/** The list as it is kept, résumé included, for the job hunt to read and write its one entry. */
export const papers = { ready: list.ready, get: () => list.get(), set: save };

const tidy = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
/** Line ends as one kind, and no blank lines at either end: the count the user is told is then the count a form will make. */
const clean = (text: string) => text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim().slice(0, MAX_DOCUMENT);
const shown = (paper: Kept): Paper => ({ id: paper.id, title: paper.name, text: paper.text, savedAt: paper.savedAt, updatedAt: paper.updatedAt });
const written = () => list.get().filter((paper) => paper.id !== RESUME_ID);
const quoted = (paper: Kept) => `"${clip(paper.name)}"`;

/** How long a text is, as the forms it is pasted into count it: every character, spaces and line ends included. */
export const sizeOf = (text: string) => ({ characters: text.length, words: text.split(/\s+/).filter(Boolean).length });
export const sizeInWords = (text: string) => {
  const { characters, words } = sizeOf(text);
  return `${characters.toLocaleString('en-US')} characters with spaces, ${words.toLocaleString('en-US')} words`;
};

activity.undoable('document-written', ({ id }) => {
  if (!documents.remove(String(id))) throw new Error('That document is no longer there.');
});
activity.undoable('document-changed', ({ before }) => {
  const earlier = before as Kept;
  if (!documents.change(earlier.id, { title: earlier.name, text: earlier.text })) throw new Error('That document is no longer there to change back.');
});
activity.undoable(
  'document-removed',
  ({ paper }) => void documents.restore(paper as Kept),
  ({ paper }) => ({ kind: 'document', text: (paper as Kept).name }),
);

export const documents = {
  ready: list.ready,

  /** What was written for the user, the latest changed first. */
  list: (): Paper[] =>
    written()
      .map(shown)
      /* Of two changed in the same instant, the one written later comes first. */
      .reverse()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),

  /** The same with the résumé on file after them, for the screen. */
  all(): Paper[] {
    const resume = list.get().find((paper) => paper.id === RESUME_ID);
    return [...documents.list(), ...(resume ? [{ ...shown(resume), title: 'Résumé', kept: 'resume' as const, ...(resume.name && { from: resume.name }) }] : [])];
  },

  get(id: string): Paper | null {
    const paper = written().find((other) => other.id === id);
    return paper ? shown(paper) : null;
  },

  write(title: string, text: string): Paper {
    const now = new Date().toISOString();
    const paper: Kept = { id: randomBytes(3).toString('hex'), name: tidy(title) || 'Untitled', text: clean(text), savedAt: now, updatedAt: now };
    save([...list.get(), paper]);
    activity.note({ area: 'document', text: `Wrote the document ${quoted(paper)}`, where: { screen: 'documents', id: paper.id }, undo: { how: 'document-written', id: paper.id } });
    return shown(paper);
  },

  change(id: string, patch: { title?: string; text?: string }): Paper | null {
    const current = written().find((paper) => paper.id === id);
    if (!current) return null;
    /* An empty title or text is no change: a document always has both. */
    const next: Kept = { ...current, name: tidy(patch.title ?? '') || current.name, text: clean(patch.text ?? '') || current.text };
    if (next.name === current.name && next.text === current.text) return shown(current);
    next.updatedAt = new Date().toISOString();
    save(list.get().map((paper) => (paper.id === id ? next : paper)));
    activity.note({
      area: 'document',
      text: next.text === current.text ? `Renamed the document ${quoted(current)} to ${quoted(next)}` : `Rewrote the document ${quoted(next)}`,
      where: { screen: 'documents', id },
      undo: { how: 'document-changed', before: current },
    });
    return shown(next);
  },

  remove(id: string): Paper | null {
    const current = written().find((paper) => paper.id === id);
    if (!current) return null;
    save(list.get().filter((paper) => paper.id !== id));
    activity.note({ area: 'document', text: `Removed the document ${quoted(current)}`, where: { screen: 'documents' }, undo: { how: 'document-removed', paper: current } });
    return shown(current);
  },

  /** Put back a document that was removed, as it was. Does nothing when it is still there. */
  restore(paper: Kept) {
    if (list.get().some((other) => other.id === paper.id)) return;
    save([...list.get(), paper]);
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** The documents as a line each for the language model: enough to know what exists, not what they say. */
  describe(): string {
    const all = documents.list();
    if (all.length === 0) return 'Documents you have written for the user (the Documents screen), and ones they write there themselves: none yet.';
    return `Documents you have written for the user (the Documents screen), and ones they wrote there themselves, the latest changed first. A line says only that one exists: read it with get_document before you change it, quote it or answer about what it says. Asked to look at one, read it and say what you think; rewrite it only when they ask.\n${all
      .map((paper) => `- [${paper.id}] ${JSON.stringify(paper.title)}: ${sizeInWords(paper.text)}, last changed ${paper.updatedAt.slice(0, 10)}`)
      .join('\n')}`;
  },
};
