/**
 * How the app looks: the theme. A theme is a set of values for the names in
 * tokens.css, switched on by an attribute on the page's root. The choice is
 * kept by the server, so that every device wears the same one, and a copy
 * is kept in the browser so that the page is drawn right from its first
 * moment, before the server has been asked.
 */

export const THEMES = [
  { id: 'night', name: 'Night', hint: 'The look it has always had: a blue night and one cool light.' },
  { id: 'genz', name: 'Gen Z', hint: 'Loud on purpose: violet, acid lime and neon, rounder and bolder.' },
  { id: 'millennial', name: 'Millennial', hint: 'Quiet and warm: blush, sage and sand, with titles in a serif.' },
] as const;

export type Theme = (typeof THEMES)[number]['id'];

export const isTheme = (value: unknown): value is Theme => THEMES.some((theme) => theme.id === value);

/** What the server keeps of the settings that are about the look. */
export interface LookSettings {
  theme: Theme;
}

/** How large the words are. Kept by each device for itself: a phone and a desk want different sizes. */
export const SIZES = [
  { id: 'small', name: 'Small' },
  { id: 'normal', name: 'Normal' },
  { id: 'large', name: 'Large' },
] as const;

export type TextSize = (typeof SIZES)[number]['id'];

const isSize = (value: unknown): value is TextSize => SIZES.some((size) => size.id === value);

const STORAGE_KEY = 'companion.theme';
const SIZE_KEY = 'companion.text';
/** The colour a phone's browser draws its own bars in: the night of each theme. */
const BAR: Record<Theme, string> = { night: '#060b16', genz: '#0a0612', millennial: '#151214' };

let theme: Theme = 'night';
let size: TextSize = 'normal';
const listeners = new Set<() => void>();

function wear(next: Theme) {
  theme = next;
  if (typeof document === 'undefined') return;
  /* The first look needs no attribute: its values are the ones the names start with. */
  if (next === 'night') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[next]);
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* A browser that keeps nothing still wears it until it is closed. */
  }
  for (const listener of listeners) listener();
}

export const look = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  theme: () => theme,
  size: () => size,

  /** Set how large the words are on this device. */
  resize(next: TextSize) {
    size = next;
    if (typeof document !== 'undefined') {
      if (next === 'normal') delete document.documentElement.dataset.text;
      else document.documentElement.dataset.text = next;
    }
    try {
      localStorage.setItem(SIZE_KEY, next);
    } catch {
      /* It holds until the page is closed. */
    }
    for (const listener of listeners) listener();
  },

  /** At the page's start: wear what this browser wore last, then ask the server what was picked, here or on another device. */
  start() {
    try {
      const kept = localStorage.getItem(STORAGE_KEY);
      if (isTheme(kept)) wear(kept);
      const sized = localStorage.getItem(SIZE_KEY);
      if (isSize(sized)) look.resize(sized);
    } catch {
      /* Nothing kept. */
    }
    void look.refresh();
  },

  async refresh() {
    try {
      const response = await fetch('/api/settings');
      if (!response.ok) return;
      const answer = (await response.json()) as Partial<LookSettings>;
      if (isTheme(answer.theme) && answer.theme !== theme) wear(answer.theme);
    } catch {
      /* The server could not be asked: the page keeps what it wears. */
    }
  },

  /** Pick a theme. It shows at once; the server is told so that other devices follow. False when it could not be kept. */
  async pick(next: Theme): Promise<boolean> {
    wear(next);
    try {
      const response = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: next }) });
      return response.ok;
    } catch {
      return false;
    }
  },
};
