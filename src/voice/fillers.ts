/**
 * What the assistant says while an answer is on its way, so that a wait is
 * not a silence: a "hmm" after a second or so, and a word that he is still
 * at it when the wait goes on. A quick answer gets none, and now and then a
 * slower one gets none either, as a person does not hum before every reply.
 *
 * To change what he says, change the lists. Each line is made by the same
 * voice as his replies, once, and kept for as long as the page is open.
 */

export interface Filler {
  /** Milliseconds after the question. */
  afterMs: number;
  text: string;
}

/* The first sound, while he gathers the answer. */
const SOON = ['Hmm.', 'Mm.', 'Um, let me see.', 'Let me see.', 'Let me think.', 'One moment.', 'Okay.', 'Right.'];
/* When it is taking a while. Nothing here promises how long is left: he does not know. */
const LATER = ['Still on it.', 'Bear with me.', 'One more moment.', 'Just a little longer.', 'Hang on.'];
const SOON_ARABIC = ['ممم.', 'لحظة.', 'طيب.', 'خليني أشوف.'];
const LATER_ARABIC = ['لحظة كمان.', 'خليك معي.'];

/** An answer quicker than this gets no sound at all. */
const FIRST_MS = [1100, 1900] as const;
/** How often a wait that long gets its "hmm". */
const FIRST_CHANCE = 0.75;
/** How long after one sound the next comes, if the answer still has not. */
const SECOND_MS = [7000, 9500] as const;
const THIRD_MS = [12_000, 16_000] as const;
/** Of each list, this many of the last ones chosen are not chosen again yet. */
const REMEMBERED = 3;

const recent = new Map<string[], string[]>();

function pick(from: string[], random: () => number) {
  const lately = recent.get(from) ?? [];
  const fresh = from.filter((text) => !lately.includes(text));
  const pool = fresh.length ? fresh : from;
  const text = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  recent.set(from, [...lately, text].slice(-Math.min(REMEMBERED, from.length - 1)));
  return text;
}

const within = ([from, to]: readonly [number, number], random: () => number) => Math.round(from + random() * (to - from));

/** The sounds for one wait, in order, each with when it comes. `heard` is what the user said: an answer to Arabic is waited for in Arabic. */
export function fillersFor(heard: string, random: () => number = Math.random): Filler[] {
  const arabic = /[؀-ۿ]/.test(heard);
  const soon = arabic ? SOON_ARABIC : SOON;
  const later = arabic ? LATER_ARABIC : LATER;
  const plan: Filler[] = [];
  const first = within(FIRST_MS, random);
  if (random() < FIRST_CHANCE) plan.push({ afterMs: first, text: pick(soon, random) });
  const second = first + within(SECOND_MS, random);
  plan.push({ afterMs: second, text: pick(later, random) });
  plan.push({ afterMs: second + within(THIRD_MS, random), text: pick(later, random) });
  return plan;
}
