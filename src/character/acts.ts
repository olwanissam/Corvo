import { POSES, type Pose } from './expressions';

/**
 * What the character does to pass the time on standby: a cigarette, a
 * coffee, a yawn. Each act is a script: given how many seconds in it is, it
 * says where everything stands at that moment. Nothing here draws or
 * remembers anything, so an act can be cut off at any point; the rig in
 * `Character.tsx` reads the stage and does the drawing.
 */

export type Item = 'cigarette' | 'mug';

/** Where a held thing is: the point of it that goes to the lips, in the 1000 x 1000 drawing space. */
export interface Hold {
  x: number;
  y: number;
  /** Degrees, clockwise. */
  turn: number;
  /** 0 to 1: how far it follows the mouth as the head moves, so that it stays at the lips. */
  follow: number;
}

export interface Stage {
  /** The face. It starts as the idle one. */
  pose: Pose;
  /** Where the eyes go, from -1 to 1 on each axis, and how strongly (0 leaves them with the user). */
  gaze: { x: number; y: number; pull: number };
  /** 0 to 1: both eyes turned in to the nose. */
  cross: number;
  /** Added to the head's own movement. */
  head: { x: number; y: number; turn: number };
  /** How far the shoulders are lifted, in drawing units. */
  shoulders: number;
  hand: (Hold & { item: Item }) | null;
  /** 0 to 1: how brightly the cigarette's tip burns. */
  ember: number;
  /** Puffs a second rising off the cigarette's tip. */
  wisp: number;
  /** Puffs of smoke a second breathed out. */
  breath: number;
  /** How many smoke rings have been blown by now. */
  rings: number;
  /** Puffs of steam a second off the mug. */
  steam: number;
  /** 0 to 1: the steam is being blown aside. */
  blow: number;
  /** Notes a second, and where they come from. */
  notes: number;
  notesFrom: 'mouth' | 'ears';
  /** 0 to 1: the headphones are on. */
  headphones: number;
  fly: { x: number; y: number; landed: boolean } | null;
}

export interface Act {
  id: string;
  /** What it is called where the user picks one to watch. */
  name: string;
  seconds: number;
  play(s: number, stage: Stage): void;
}

export const rest = (): Stage => ({
  pose: { ...POSES.idle },
  gaze: { x: 0, y: 0, pull: 0 },
  cross: 0,
  head: { x: 0, y: 0, turn: 0 },
  shoulders: 0,
  hand: null,
  ember: 0,
  wisp: 0,
  breath: 0,
  rings: 0,
  steam: 0,
  blow: 0,
  notes: 0,
  notesFrom: 'mouth',
  headphones: 0,
  fly: null,
});

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};
const lerp = (a: number, b: number, w: number) => a + (b - a) * w;
/** 0 before `from`, 1 after `to`, eased in between. */
const ramp = (s: number, from: number, to: number) => smooth((s - from) / (to - from));
/** Rises from `from`, holds, and is back at 0 by `to`. */
const during = (s: number, from: number, to: number, fade = 0.4) => Math.min(ramp(s, from, from + fade), 1 - ramp(s, to - fade, to));

/** Move the face toward an expression by `w`. */
function lean(stage: Stage, toward: Partial<Pose>, w: number) {
  if (w <= 0) return;
  for (const key of Object.keys(toward) as (keyof Pose)[]) stage.pose[key] = lerp(stage.pose[key], toward[key]!, w);
}

/** Turn the eyes toward a place by `pull`; the strongest pull so far wins. */
function look(stage: Stage, x: number, y: number, pull: number) {
  if (pull <= stage.gaze.pull) return;
  stage.gaze = { x, y, pull };
}

const between = (a: Hold, b: Hold, w: number): Hold => ({
  x: lerp(a.x, b.x, w),
  y: lerp(a.y, b.y, w),
  turn: lerp(a.turn, b.turn, w),
  follow: lerp(a.follow, b.follow, w),
});

/** A thing carried from place to place: each step is where to, and when the move starts and ends. */
function carry(s: number, from: Hold, steps: [to: Hold, start: number, end: number][]): Hold {
  let at = from;
  for (const [to, start, end] of steps) at = between(at, to, ramp(s, start, end));
  return at;
}

/* The cigarette: out of sight below, held by the shoulder, and at the lips. */
const CIGARETTE = {
  away: { x: 800, y: 1330, turn: 26, follow: 0 },
  held: { x: 652, y: 760, turn: 8, follow: 0 },
  lips: { x: 532, y: 656, turn: -5, follow: 1 },
} satisfies Record<string, Hold>;

const smoke: Act = {
  id: 'smoke',
  name: 'A cigarette',
  seconds: 16.4,
  play(s, stage) {
    const { away, held, lips } = CIGARETTE;
    stage.hand = {
      item: 'cigarette',
      ...carry(s, away, [
        [lips, 0, 1.4],
        [held, 3.1, 4.0],
        [lips, 8.2, 9.3],
        [held, 11.0, 11.9],
        [away, 14.6, 16.2],
      ]),
    };
    const here = ramp(s, 0.6, 1.4) * (1 - ramp(s, 14.8, 15.6));

    /* A drag: the eyes narrow, the lips close round it and the tip glows. */
    const drag = Math.max(during(s, 1.4, 3.1, 0.35), during(s, 9.3, 11.0, 0.35));
    lean(stage, { lidTop: 0.48, lidBottom: 0.2, mouthWidth: 0.42, mouthCurve: 0.05, mouthOpen: 0, browTilt: -3, browRaise: -3 }, drag);
    stage.head.x += 5 * drag;
    stage.head.turn += 2 * drag;
    stage.shoulders += 5 * drag;
    stage.ember = here * (0.3 + 0.7 * drag);
    stage.wisp = here * (1 - drag) * 6;

    /* Held in for a moment, then let out in a long stream, up and away from the hand. */
    const out = during(s, 4.1, 6.5, 0.35);
    lean(stage, { lidTop: 0.36, mouthWidth: 0.33, mouthOpen: 0.4, mouthCurve: 0, browRaise: 5 }, out);
    stage.head.turn -= 4 * out;
    stage.head.y -= 5 * out;
    stage.shoulders -= 4 * out;
    look(stage, -0.3, -0.3, out);
    stage.breath = out > 0.5 && s < 6.1 ? 13 : 0;

    /* In between, he is somewhere else. */
    const away1 = during(s, 6.6, 8.2, 0.5);
    lean(stage, { lidTop: 0.26, mouthCurve: 0.3 }, away1);
    look(stage, -0.42, -0.12, away1 * 0.8);

    /* The second one goes out as a ring, which he is rather pleased with. */
    const ring = during(s, 12.0, 13.3, 0.3);
    lean(stage, { lidTop: 0.2, mouthWidth: 0.36, mouthOpen: 0.62, mouthCurve: 0, browRaise: 7 }, ring);
    stage.head.y -= 4 * ring;
    stage.rings = s > 12.55 ? 1 : 0;
    stage.breath = Math.max(stage.breath, s > 12.75 && s < 13.15 ? 6 : 0);
    look(stage, -0.08, -0.34, during(s, 12.7, 14.3, 0.4));
    lean(stage, { mouthCurve: 0.85, browAsym: 12, lidBottom: 0.25, blush: 0.8 }, during(s, 13.4, 15.2, 0.4));
  },
};

/* The mug: its rim, where the lips go. */
const MUG = {
  away: { x: 770, y: 1300, turn: 10, follow: 0 },
  held: { x: 640, y: 742, turn: 0, follow: 0 },
  lips: { x: 505, y: 628, turn: -7, follow: 1 },
} satisfies Record<string, Hold>;

const coffee: Act = {
  id: 'coffee',
  name: 'A coffee',
  seconds: 11.6,
  play(s, stage) {
    const { away, held, lips } = MUG;
    stage.hand = {
      item: 'mug',
      ...carry(s, away, [
        [held, 0, 1.3],
        [lips, 3.5, 4.3],
        [held, 6.3, 7.1],
        [away, 10.0, 11.4],
      ]),
    };
    const here = ramp(s, 0.5, 1.3) * (1 - ramp(s, 10.2, 11.0));
    stage.steam = here * 5;

    /* Too hot: he looks down at it and blows across the top. */
    const cool = during(s, 1.5, 3.4, 0.35);
    lean(stage, { lidTop: 0.4, mouthWidth: 0.3, mouthOpen: 0.3, mouthCurve: 0, browRaise: 4 }, cool);
    look(stage, 0.34, 0.5, during(s, 1.0, 3.6, 0.4));
    stage.head.turn += 3 * cool;
    stage.head.y += 5 * cool;
    stage.blow = cool;

    const sip = during(s, 4.2, 6.3, 0.35);
    lean(stage, { lidTop: 0.92, browRaise: 7, mouthWidth: 0.5, mouthCurve: 0.1, mouthOpen: 0 }, sip);
    stage.head.turn -= 3 * sip;
    stage.head.y -= 4 * sip;

    /* That is better. */
    const better = during(s, 6.9, 9.6, 0.45);
    lean(stage, { lidTop: 0.3, lidBottom: 0.45, mouthCurve: 1, mouthOpen: 0.22 * during(s, 7.0, 8.2, 0.3), mouthWidth: 1.05, blush: 1, browRaise: 6 }, better);
    stage.shoulders -= 5 * during(s, 7.0, 8.6, 0.5);
  },
};

const yawn: Act = {
  id: 'yawn',
  name: 'A yawn',
  seconds: 6.4,
  play(s, stage) {
    /* It builds, holds, and lets go faster than it came. */
    const wide = Math.min(ramp(s, 0.3, 1.6), 1 - ramp(s, 3.1, 3.9));
    lean(stage, { browRaise: 15, browTilt: 7, lidTop: 0.34 }, ramp(s, 0, 0.7) * (1 - ramp(s, 3.2, 4.0)));
    lean(stage, { lidTop: 0.97, lidBottom: 0.3, mouthOpen: 2.1, mouthWidth: 0.8, mouthCurve: -0.08, blush: 0.75 }, wide);
    stage.head.turn -= 5 * wide;
    stage.head.y -= 12 * wide;
    stage.shoulders += 12 * wide;

    /* Afterwards: heavy eyes, and the mouth works a couple of times. */
    const after = during(s, 3.8, 6.0, 0.5);
    lean(stage, { lidTop: 0.5, browRaise: -3, mouthCurve: 0.25, mouthWidth: 0.85 }, after);
    lean(stage, { mouthOpen: 0.2, mouthWidth: 0.7 }, Math.max(during(s, 4.2, 4.6, 0.15), during(s, 4.8, 5.2, 0.15)));
    stage.shoulders -= 4 * after;
  },
};

const whistle: Act = {
  id: 'whistle',
  name: 'Whistling',
  seconds: 8.6,
  play(s, stage) {
    const on = during(s, 0.7, 7.2, 0.35);
    /* The tune: the lips tighten and loosen with it. */
    const tune = Math.sin(s * 5.2) * 0.5 + Math.sin(s * 8.3) * 0.5;
    lean(stage, { mouthWidth: 0.27, mouthOpen: 0.3 + 0.08 * tune, mouthCurve: 0, browRaise: 7 + 3 * tune, lidTop: 0.2 }, on);
    look(stage, 0.4, -0.42, during(s, 0.2, 7.5, 0.5) * 0.9);
    stage.head.turn += on * 4.5 * Math.sin((s - 0.7) * 2.6);
    stage.head.y -= on * 3;
    stage.notes = on > 0.8 ? 1.5 : 0;
    stage.notesFrom = 'mouth';
    lean(stage, { mouthCurve: 0.7, lidBottom: 0.2 }, during(s, 7.3, 8.5, 0.4));
  },
};

/** Beats a second of what he is listening to. */
const BEAT = 1.75;

const music: Act = {
  id: 'music',
  name: 'Headphones',
  seconds: 12,
  play(s, stage) {
    stage.headphones = ramp(s, 0, 0.7) * (1 - ramp(s, 10.6, 11.3));
    const into = during(s, 1.0, 10.4, 0.6);
    lean(stage, { lidTop: 0.9, lidBottom: 0.3, mouthCurve: 0.8, browRaise: 6, browTilt: 3, blush: 0.8 }, into);
    /* The head goes down on the beat and comes up slower. */
    const phase = (((s - 1) * BEAT) % 1 + 1) % 1;
    const nod = phase < 0.2 ? smooth(phase / 0.2) : Math.pow(1 - (phase - 0.2) / 0.8, 2);
    stage.head.y += into * 11 * nod;
    stage.head.turn += into * 3.5 * Math.sin((s - 1) * BEAT * Math.PI);
    stage.shoulders += into * 4 * nod;
    /* He knows the words to the chorus. */
    const chorus = during(s, 5.2, 8.6, 0.4) * into;
    lean(stage, { mouthOpen: 0.28 * Math.abs(Math.sin(s * 6.1)), mouthWidth: 0.85 }, chorus);
    stage.notes = into > 0.7 ? 1.3 : 0;
    stage.notesFrom = 'ears';
    lean(stage, { browRaise: 8, mouthCurve: 0.6 }, during(s, 10.6, 11.9, 0.4));
  },
};

/* The fly's way round his head: where it is at each second. */
const FLIGHT: [s: number, x: number, y: number][] = [
  [0, 1130, 40],
  [0.9, 820, 210],
  [1.7, 640, 330],
  [2.4, 390, 250],
  [3.1, 250, 420],
  [3.8, 330, 610],
  [4.5, 470, 640],
  [5.1, 505, 574],
  [7.1, 505, 574],
  [7.6, 600, 430],
  [8.3, 820, 300],
  [9.2, 1150, 110],
];
/** It sits on his nose between these two moments. */
const LANDS = 5.1;
const LEAVES = 7.1;

function flight(s: number): { x: number; y: number } {
  const last = FLIGHT.length - 1;
  if (s <= FLIGHT[0][0]) return { x: FLIGHT[0][1], y: FLIGHT[0][2] };
  if (s >= FLIGHT[last][0]) return { x: FLIGHT[last][1], y: FLIGHT[last][2] };
  let i = 0;
  while (s > FLIGHT[i + 1][0]) i++;
  const w = (s - FLIGHT[i][0]) / (FLIGHT[i + 1][0] - FLIGHT[i][0]);
  /* A curve through the points, so it turns instead of bouncing off them. */
  const p = (n: number, at: 1 | 2) => FLIGHT[Math.min(last, Math.max(0, n))][at];
  const through = (at: 1 | 2) => {
    const [a, b, c, d] = [p(i - 1, at), p(i, at), p(i + 1, at), p(i + 2, at)];
    return 0.5 * (2 * b + (c - a) * w + (2 * a - 5 * b + 4 * c - d) * w * w + (3 * b - a - 3 * c + d) * w * w * w);
  };
  return { x: through(1), y: through(2) };
}

const fly: Act = {
  id: 'fly',
  name: 'A fly',
  seconds: 10.6,
  play(s, stage) {
    const landed = s >= LANDS && s < LEAVES;
    const at = flight(s);
    if (s < 9.2) {
      const buzz = landed ? 0 : 1;
      stage.fly = { x: at.x + buzz * 7 * Math.sin(s * 31), y: at.y + buzz * 6 * Math.cos(s * 27), landed };
    }
    /* His eyes follow it from the moment it comes near. */
    const noticed = ramp(s, 0.5, 1.1) * (1 - ramp(s, 8.8, 9.6));
    const dx = (at.x - 500) / 420;
    const dy = (at.y - 480) / 420;
    look(stage, dx / Math.hypot(1, dx), dy / Math.hypot(1, dy), noticed);
    lean(stage, { browRaise: 6, browAsym: 9, lidTop: 0.08, mouthCurve: 0.1, mouthWidth: 0.8 }, noticed * (1 - ramp(s, 4.8, 5.2)));

    /* On his nose: he goes cross-eyed at it and holds very still. */
    const sitting = during(s, LANDS, LEAVES + 0.1, 0.3);
    stage.cross = sitting;
    lean(stage, { browRaise: 12, browTilt: -5, browAsym: 0, lidTop: 0.02, pupil: 0.82, mouthWidth: 0.5, mouthCurve: -0.15 }, sitting);
    /* Then blows it off with the corner of his mouth and a shake of the head. */
    const puff = during(s, 6.6, 7.3, 0.18);
    lean(stage, { mouthOpen: 0.34, mouthWidth: 0.32, lidTop: 0.4 }, puff);
    stage.head.turn += 6 * during(s, 6.9, 7.9, 0.2) * Math.sin((s - 6.9) * 22);
    /* And watches it go, unimpressed. */
    lean(stage, { lidTop: 0.36, browTilt: -5, browAsym: 8, mouthCurve: -0.12, mouthWidth: 0.75 }, during(s, 7.7, 10.2, 0.45));
  },
};

const stretch: Act = {
  id: 'stretch',
  name: 'A stretch',
  seconds: 8.4,
  play(s, stage) {
    const shut = during(s, 0.2, 6.3, 0.5);
    lean(stage, { lidTop: 0.94, browTilt: 5, browRaise: 3, mouthCurve: 0.12, mouthWidth: 0.8 }, shut);
    /* One side, then the other, then both shoulders up and let go. */
    const right = during(s, 0.6, 2.8, 0.7);
    const left = during(s, 2.8, 5.0, 0.7);
    stage.head.turn += 12 * right - 12 * left;
    stage.head.x += 9 * right - 9 * left;
    stage.head.y += 6 * (right + left);
    const shrug = during(s, 4.9, 6.4, 0.5);
    stage.shoulders += 5 * (right + left) + 16 * shrug;
    stage.head.y += 4 * shrug;
    lean(stage, { browRaise: 9, mouthWidth: 0.6 }, shrug);
    const eased = during(s, 6.3, 8.2, 0.5);
    stage.shoulders -= 6 * eased;
    lean(stage, { mouthCurve: 0.8, lidTop: 0.3, lidBottom: 0.2, mouthOpen: 0.16 * during(s, 6.4, 7.3, 0.3) }, eased);
  },
};

export const ACTS: Act[] = [smoke, coffee, yawn, whistle, music, fly, stretch];

/** The acts in a new chance order, without the one just seen coming first. */
export function shuffled(after: string | null, random: () => number = Math.random): Act[] {
  const bag = [...ACTS];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  if (bag.length > 1 && bag[0].id === after) bag.push(bag.shift()!);
  return bag;
}
