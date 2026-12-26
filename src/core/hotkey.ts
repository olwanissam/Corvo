/**
 * A key on the keyboard, alone or with Ctrl, Alt, Shift or Cmd held, written
 * as it would be in a menu: "F2", "Ctrl+Space", "Alt+M". The server reads
 * one from its settings and the page listens for it, so both use this.
 */

export interface Hotkey {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  /** The key by its place on the keyboard (a letter, a digit, Space, punctuation), which holds whatever Alt or the layout makes of it. */
  code?: string;
  /** Or by its name, for the keys that have one on every keyboard: F2, Pause, Home. */
  key?: string;
  /** As shown to the user: "Ctrl+Space". */
  label: string;
  /** Pressed, it types something, so it is left alone while the user is writing in a box. */
  types: boolean;
}

/** What a key event carries that matters here. A `KeyboardEvent` is one. */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const HELD: Record<string, 'ctrl' | 'alt' | 'shift' | 'meta'> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  super: 'meta',
};

/** Keys with a name: what they are called in the setting, and in a key event. */
const NAMED: Record<string, string> = {
  pause: 'Pause',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  scrolllock: 'ScrollLock',
  contextmenu: 'ContextMenu',
};

/** Punctuation, by sign or by name: its place on the keyboard, and how it is shown. */
const SIGNS: Record<string, [code: string, label: string]> = {
  '`': ['Backquote', '`'],
  backquote: ['Backquote', '`'],
  '\\': ['Backslash', '\\'],
  backslash: ['Backslash', '\\'],
  '/': ['Slash', '/'],
  slash: ['Slash', '/'],
  ',': ['Comma', ','],
  comma: ['Comma', ','],
  '.': ['Period', '.'],
  period: ['Period', '.'],
  ';': ['Semicolon', ';'],
  semicolon: ['Semicolon', ';'],
  "'": ['Quote', "'"],
  quote: ['Quote', "'"],
  '-': ['Minus', '-'],
  minus: ['Minus', '-'],
  '=': ['Equal', '='],
  equal: ['Equal', '='],
  '[': ['BracketLeft', '['],
  ']': ['BracketRight', ']'],
};

/**
 * Read a key as written. Null when it is not one this can listen for: no key
 * at all, more than one, or a key the page needs for itself (Enter, Tab,
 * Escape, the arrows, Backspace and Delete).
 */
export function parseHotkey(written: string): Hotkey | null {
  const parts = written
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const held = { ctrl: false, alt: false, shift: false, meta: false };
  let main: Pick<Hotkey, 'code' | 'key'> & { name: string; types: boolean } | null = null;
  for (const part of parts) {
    const modifier = HELD[part];
    if (modifier) {
      held[modifier] = true;
      continue;
    }
    if (main) return null;
    if (/^[a-z]$/.test(part)) main = { code: `Key${part.toUpperCase()}`, name: part.toUpperCase(), types: true };
    else if (/^[0-9]$/.test(part)) main = { code: `Digit${part}`, name: part, types: true };
    else if (part === 'space' || part === 'spacebar') main = { code: 'Space', name: 'Space', types: true };
    else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(part)) main = { key: part.toUpperCase(), name: part.toUpperCase(), types: false };
    else if (NAMED[part]) main = { key: NAMED[part], name: NAMED[part], types: false };
    else if (SIGNS[part]) main = { code: SIGNS[part][0], name: SIGNS[part][1], types: true };
    else return null;
  }
  if (!main) return null;
  const label = [held.ctrl && 'Ctrl', held.alt && 'Alt', held.shift && 'Shift', held.meta && 'Cmd', main.name].filter(Boolean).join('+');
  return { ...held, ...(main.code ? { code: main.code } : { key: main.key }), label, types: main.types && !held.ctrl && !held.alt && !held.meta };
}

/** Whether this press is of the key itself, whatever else is held: what tells that a held key has been let go. */
export function isKeyOf(hotkey: Hotkey, press: KeyPress) {
  return hotkey.code ? press.code === hotkey.code : press.key === hotkey.key;
}

/** Whether this press is the hotkey: its key, with exactly what is to be held with it. */
export function isHotkey(hotkey: Hotkey, press: KeyPress) {
  return isKeyOf(hotkey, press) && press.ctrlKey === hotkey.ctrl && press.altKey === hotkey.alt && press.shiftKey === hotkey.shift && press.metaKey === hotkey.meta;
}
