import { conversation } from '../voice/conversation';
import { speaker } from '../voice/speaker';
import { assistant } from './assistant';
import type { PastExchange } from './items';

/**
 * Text chat: the conversation kept as a column of messages to be read, with
 * the voice silent. The user types, the answers are written out as they
 * arrive, and nothing is spoken or listened for. It is a way of using the
 * same assistant, not another conversation: what is typed here is answered
 * as anything else is, and what was said aloud before is still above.
 *
 * The lines are kept from the moment the page opens, whether or not the chat
 * is showing, so switching to it mid-conversation shows what led up to it.
 */

export interface Line {
  id: number;
  who: 'you' | 'them';
  text: string;
  /** A reply still being written. */
  live?: boolean;
  /** From before this page was opened: read back from the history. */
  earlier?: boolean;
}

/** The most lines kept on the page; the History screen has all of them. */
const MOST = 200;
/** How much of today's earlier conversation is brought back when the chat first opens. */
const EARLIER = 8;
const STORAGE_KEY = 'companion.textChat';

/** 'voice' or 'mute' when the chat is on, naming how the voice was before it; anything else is off. */
const kept = localStorage.getItem(STORAGE_KEY);
let on = kept === 'voice' || kept === 'mute';
let voiceBefore = kept === 'voice';
let lines: Line[] = [];
let next = 1;
/** The reply being written, by the utterance it belongs to. */
let writing: { utterance: number; line: number } | null = null;
let asked = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function commit(nextLines: Line[]) {
  lines = nextLines.slice(-MOST);
  tell();
}

assistant.onTurn((turn) => {
  if (turn.kind === 'heard') {
    /* A message whose reply failed is noted a second time before the apology; it is one message. */
    const last = lines.at(-1);
    if (last?.who === 'you' && last.text === turn.words) return;
    writing = null;
    return commit([...lines, { id: next++, who: 'you', text: turn.words }]);
  }
  if (turn.kind === 'cut') {
    if (!writing) return;
    const { line } = writing;
    writing = null;
    /* What was written before the reply was cut stays; a reply cut before its first word leaves nothing. */
    return commit(lines.flatMap((entry) => (entry.id !== line ? [entry] : entry.text.trim() ? [{ ...entry, live: false }] : [])));
  }
  if (!turn.text.trim()) return;
  if (writing?.utterance !== turn.id) {
    writing = { utterance: turn.id, line: next++ };
    lines = [...lines, { id: writing.line, who: 'them', text: '', live: true }];
  }
  const { line } = writing;
  const done = turn.kind === 'said';
  if (done) writing = null;
  commit(lines.map((entry) => (entry.id === line ? { ...entry, text: done ? turn.text : turn.text.trimStart(), live: !done } : entry)));
});

/* The chat is for reading: anything that gives him his voice back (the wake word, the speaker button's tool) ends it. */
speaker.subscribe(() => {
  if (!on || !speaker.isEnabled()) return;
  on = false;
  localStorage.removeItem(STORAGE_KEY);
  tell();
});
/* Kept from the last visit: the voice stays off until the chat is left. */
if (on && speaker.isEnabled()) speaker.setEnabled(false);

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Today's conversation from before the page was opened, once, so the chat does not open on nothing. */
async function earlier() {
  if (asked) return;
  asked = true;
  try {
    const response = await fetch('/api/history');
    if (!response.ok) return;
    const today = new Date();
    const past = ((await response.json()) as PastExchange[])
      .filter((exchange) => sameDay(new Date(exchange.at), today))
      .slice(0, EARLIER)
      .reverse();
    /* What is already on the page was said here; the history has it too. */
    const here = new Set(lines.filter((line) => line.who === 'you').map((line) => line.text));
    const before: Line[] = past
      .filter((exchange) => !here.has(exchange.heard))
      .flatMap((exchange) => [
        { id: next++, who: 'you' as const, text: exchange.heard, earlier: true },
        ...(exchange.said.trim() ? [{ id: next++, who: 'them' as const, text: exchange.said.trim(), earlier: true }] : []),
      ]);
    if (before.length > 0) commit([...before, ...lines]);
  } catch (error) {
    console.error(error);
  }
}

export const thread = {
  isOn: () => on,
  getLines: () => lines,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Switch the text chat on or off. On, the voice falls silent and listening ends; off, the voice is as it was before. */
  set(wanted: boolean) {
    if (wanted === on) return;
    if (wanted) {
      voiceBefore = speaker.isEnabled();
      on = true;
      localStorage.setItem(STORAGE_KEY, voiceBefore ? 'voice' : 'mute');
      conversation.end();
      speaker.setEnabled(false);
      void earlier();
    } else {
      on = false;
      localStorage.removeItem(STORAGE_KEY);
      if (voiceBefore) speaker.setEnabled(true);
    }
    tell();
  },

  /** Called when the chat is drawn, so one kept from the last visit also gets today's earlier lines. */
  opened() {
    void earlier();
  },
};
