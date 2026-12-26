/**
 * The kinds of work the model does, each of which can be given a model of
 * its own on the Settings screen. One left alone follows the rule beside it.
 */
export const FEATURES = [
  { id: 'chat', name: 'Everyday chat', hint: 'What you say and type to him, and what he does about it.', follows: 'switch' },
  { id: 'discussion', name: 'Discussion mode', hint: 'Longer talks about an idea or a saved topic, with more thought per answer.', follows: 'switch' },
  { id: 'search', name: 'Web searches', hint: 'Looking something up while you talk. With a model of its own, the search is handed to that model, which reads the pages and reports back.', follows: 'conversation' },
  { id: 'job search', name: 'Morning job search', hint: 'Finding openings and reading the postings.', follows: 'switch' },
  { id: 'application', name: 'Job applications', hint: 'Writing a résumé and a note for one opening.', follows: 'switch' },
  { id: 'review', name: 'Nightly review', hint: 'Reading the day back and tending the memory.', follows: 'switch' },
  { id: 'opener', name: 'Speaking first', hint: 'The one line he may say when you come back to the screen.', follows: 'cheaper' },
  { id: 'key points', name: 'Key points in History', hint: 'Picking what to pin above a finished conversation.', follows: 'cheaper' },
] as const;

export type Feature = (typeof FEATURES)[number]['id'];
export const isFeature = (value: unknown): value is Feature => FEATURES.some((feature) => feature.id === value);

/** A model that can be picked. The prices are dollars per million tokens in and out, null when not listed in the app. */
export interface PickableModel {
  id: string;
  name: string;
  input: number | null;
  output: number | null;
}

/** What /api/models answers. */
export interface ModelSettings {
  /** Which of the two the main switch is on. */
  use: 'main' | 'cheaper';
  main: string;
  cheaper: string;
  /** Every model that can take the app's requests, newest first. */
  models: PickableModel[];
  /** False when the list could not be fetched and is the one the app knows by heart. */
  live: boolean;
  features: {
    id: Feature;
    /** The model picked for it, or null when it follows its rule. */
    chosen: string | null;
    /** The model it uses when left alone. */
    otherwise: string;
  }[];
}

/** "claude-opus-5-5" as "Claude Opus 5.5", for a model the list gave no name for. */
export const modelName = (id: string) => {
  const [, family, ...version] = id.split('-');
  const numbers = version.filter((part) => /^\d+$/.test(part) && part.length < 3);
  return family ? `Claude ${family[0].toUpperCase()}${family.slice(1)} ${numbers.join('.')}`.trim() : id;
};
