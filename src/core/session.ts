import { assistant } from './assistant';
import type { Finding, Mode } from './items';
import { RELEASES } from './releases';

/**
 * How the user is talking to the assistant right now, and what it last found
 * on the web for them.
 */

export type { Finding, Mode } from './items';

export interface Search {
  /** What was searched for; empty while the first search is still running. */
  query: string;
  results: Finding[];
  /** A search is in progress. */
  busy: boolean;
}

export interface SessionState {
  mode: Mode;
  /** The idea from the To consider board whose page is beside the character, by its id: loaded for discussion, or taken up in either mode as the talk turned to it. */
  about: string | null;
  /** The web results on screen, or null when the panel is closed. */
  search: Search | null;
  /** The chat history screen is open. */
  history: boolean;
  /** The screen listing what the assistant remembers is open. */
  memory: boolean;
  /** The job applications screen is open. */
  jobs: boolean;
  /** An application the assistant has just written a résumé or note for, until the user has looked. */
  fresh: string | null;
  /** The Gallery is open. */
  gallery: boolean;
  /** The Documents screen is open. */
  documents: boolean;
  /** The document picked there to read, or none: the latest is then the one on the page. */
  document: string | null;
  /** The photo the Gallery is to open at, until it has. */
  photo: string | null;
  /** The To consider board, the user's own ideas, is open. */
  consider: boolean;
  /** Whether that board lists the ideas or draws them as a map. */
  considerView: 'list' | 'map';
  /** The screen of abilities worth building next is open. */
  ideas: boolean;
  /** The release notes are open. */
  news: boolean;
  /** How many release notes have been added since the user last opened them. */
  unseen: number;
  /** The screen showing what the model has cost is open. */
  usage: boolean;
  /** The Settings screen: which model does each kind of work. */
  settings: boolean;
  /** The Balances screen: the accounts in the expense tracker and the month's spending. */
  balances: boolean;
  health: boolean;
  habits: boolean;
  /** The Guitar screen is open. */
  guitar: boolean;
  /** The Language screen is open. */
  language: boolean;
  /** The Settings screen was opened at its Voice part. */
  voice: boolean;
  /** The log of every change is open. */
  activity: boolean;
  /** The recycle bin is open. */
  bin: boolean;
  /** The Visitors screen is open. */
  visitors: boolean;
}

const MODE_KEY = 'companion.mode';
const ABOUT_KEY = 'companion.about';
/** How many release notes there were when the user last looked. */
const SEEN_KEY = 'companion.releases.seen';

function unseenReleases(): number {
  const stored = localStorage.getItem(SEEN_KEY);
  const seen = Number(stored);
  /* A browser that has never opened them is pointed at the latest one only. */
  if (stored === null || !Number.isInteger(seen) || seen < 0) return 1;
  return Math.max(0, RELEASES.length - seen);
}

let state: SessionState = {
  mode: localStorage.getItem(MODE_KEY) === 'discuss' ? 'discuss' : 'assist',
  about: localStorage.getItem(MODE_KEY) === 'discuss' ? localStorage.getItem(ABOUT_KEY) : null,
  search: null,
  history: false,
  memory: false,
  jobs: false,
  fresh: null,
  consider: false,
  considerView: 'list',
  ideas: false,
  gallery: false,
  documents: false,
  document: null,
  photo: null,
  news: false,
  unseen: unseenReleases(),
  usage: false,
  balances: false,
  settings: false,
  health: false,
  habits: false,
  guitar: false,
  language: false,
  voice: false,
  activity: false,
  bin: false,
  visitors: false,
};
const listeners = new Set<() => void>();

function set(patch: Partial<SessionState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
let glance: ReturnType<typeof setTimeout> | undefined;

/** Turn the character's eyes to the results panel for a moment. */
async function lookAtResults() {
  await nextFrame();
  await nextFrame();
  const panel = document.querySelector<HTMLElement>('[data-panel="findings"]');
  if (!panel) return;
  const box = panel.getBoundingClientRect();
  assistant.lookAt({ x: box.left + box.width / 2, y: box.top + Math.min(box.height, 240) / 2 });
  clearTimeout(glance);
  glance = setTimeout(() => assistant.lookAt(null), 3500);
}

export const session = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Leaving discussion mode puts away the idea that was loaded for it. */
  setMode(mode: Mode) {
    localStorage.setItem(MODE_KEY, mode);
    if (mode === 'assist') localStorage.removeItem(ABOUT_KEY);
    set(mode === 'assist' ? { mode, about: null } : { mode });
  },

  /** Load an idea from the To consider board for discussion, which switches to discussion mode; null puts it away and stays in that mode. */
  discuss(id: string | null) {
    if (id) {
      localStorage.setItem(MODE_KEY, 'discuss');
      localStorage.setItem(ABOUT_KEY, id);
      set({ mode: 'discuss', about: id });
    } else {
      localStorage.removeItem(ABOUT_KEY);
      set({ about: null });
    }
  },

  /**
   * The talk has turned to one of the user's ideas: its page goes beside the
   * character and the mode stays as it is. Outside discussion mode it is not
   * kept across a reload, since it belongs to the talk and not to a choice of the user's.
   */
  adopt(id: string) {
    if (state.mode === 'discuss') localStorage.setItem(ABOUT_KEY, id);
    set({ about: id });
  },

  /** A web search has started. */
  searching() {
    set({ search: { query: state.search?.query ?? '', results: state.search?.results ?? [], busy: true } });
  },

  /** A web search came back. Results of several searches in one answer are shown together. */
  found(query: string, results: Finding[], fresh: boolean) {
    const earlier = fresh ? [] : state.search?.results ?? [];
    const seen = new Set(earlier.map((result) => result.url));
    set({ search: { query, busy: false, results: [...earlier, ...results.filter((result) => !seen.has(result.url))] } });
    void lookAtResults();
  },

  /** The answer is over; a search still marked as running never came back. */
  settle() {
    if (!state.search?.busy) return;
    set({ search: state.search.results.length > 0 ? { ...state.search, busy: false } : null });
  },

  showHistory(open: boolean) {
    set({ history: open });
  },

  showMemory(open: boolean) {
    set({ memory: open });
  },

  /** Closing the screen counts as having seen what was new on it. */
  showJobs(open: boolean) {
    set(open ? { jobs: true } : { jobs: false, fresh: null });
  },

  /** The assistant wrote a résumé or a note for this application. */
  wrote(id: string) {
    set({ fresh: id });
  },

  showConsider(open: boolean) {
    set({ consider: open });
  },

  setConsiderView(view: 'list' | 'map') {
    set({ considerView: view });
  },

  showIdeas(open: boolean) {
    set({ ideas: open });
  },

  /** Open or close the Documents screen; opened with an id, on that document. */
  showDocuments(open: boolean, id: string | null = null) {
    set(open ? { documents: true, document: id } : { documents: false });
  },

  readDocument(id: string | null) {
    set({ document: id });
  },

  /** Open or close the Gallery; opened with an id, at that photo. */
  showGallery(open: boolean, id: string | null = null) {
    set(open ? { gallery: true, photo: id } : { gallery: false, photo: null });
  },

  /** The Gallery has opened the photo it was asked for. */
  photoShown() {
    set({ photo: null });
  },

  showNews(open: boolean) {
    set({ news: open });
  },

  showHealth(open: boolean) {
    set({ health: open });
  },

  showGuitar(open: boolean) {
    set({ guitar: open });
  },

  showLanguage(open: boolean) {
    set({ language: open });
  },

  showHabits(open: boolean) {
    set({ habits: open });
  },

  showUsage(open: boolean) {
    set({ usage: open });
  },

  showBalances(open: boolean) {
    set({ balances: open });
  },

  showSettings(open: boolean) {
    set(open ? { settings: true } : { settings: false, voice: false });
  },

  /** The voice settings are a part of the Settings screen: this opens it there. */
  showVoice(open: boolean) {
    set({ settings: open, voice: open });
  },

  showActivity(open: boolean) {
    set({ activity: open });
  },

  showBin(open: boolean) {
    set({ bin: open });
  },

  showVisitors(open: boolean) {
    set({ visitors: open });
  },

  /** Close every screen that covers the character, as when it is called by name. */
  closeScreens() {
    set({ history: false, memory: false, jobs: false, fresh: null, consider: false, ideas: false, documents: false, gallery: false, health: false, habits: false, guitar: false, language: false, news: false, usage: false, balances: false, settings: false, voice: false, activity: false, bin: false, visitors: false });
  },

  /** The user has the release notes in front of them. */
  sawNews() {
    localStorage.setItem(SEEN_KEY, String(RELEASES.length));
    set({ unseen: 0 });
  },

  closeSearch() {
    clearTimeout(glance);
    set({ search: null });
    assistant.lookAt(null);
  },
};
