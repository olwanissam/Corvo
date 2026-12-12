import type { Mood } from '../core/assistant';

/** Every number the face is drawn from. The rig eases between poses. */
export interface Pose {
  /** Both brows, in drawing units upward. */
  browRaise: number;
  /** Extra lift on one brow, for a quizzical look. */
  browAsym: number;
  /** Degrees; positive lifts the inner ends (soft), negative lowers them (focused). */
  browTilt: number;
  /** 0 open, 1 closed. */
  lidTop: number;
  /** 0 relaxed, 1 fully raised; a smile pushes the lower lids up. */
  lidBottom: number;
  /** -1 frown, 1 smile. */
  mouthCurve: number;
  /** 0 closed, 1 wide open. */
  mouthOpen: number;
  mouthWidth: number;
  pupil: number;
  /** Degrees. */
  headTilt: number;
  blush: number;
}

export const POSE_KEYS = [
  'browRaise',
  'browAsym',
  'browTilt',
  'lidTop',
  'lidBottom',
  'mouthCurve',
  'mouthOpen',
  'mouthWidth',
  'pupil',
  'headTilt',
  'blush',
] as const satisfies readonly (keyof Pose)[];

const base: Pose = {
  browRaise: 0,
  browAsym: 0,
  browTilt: 0,
  lidTop: 0.16,
  lidBottom: 0,
  mouthCurve: 0.45,
  mouthOpen: 0,
  mouthWidth: 1,
  pupil: 1,
  headTilt: 0,
  blush: 0.5,
};

export const POSES: Record<Mood, Pose> = {
  idle: base,
  listening: { ...base, browRaise: 8, browTilt: 2, lidTop: 0.06, mouthCurve: 0.3, mouthOpen: 0.05, mouthWidth: 0.9, pupil: 1.08, headTilt: 4 },
  thinking: { ...base, browRaise: 4, browAsym: 14, browTilt: -3, lidTop: 0.26, mouthCurve: -0.05, mouthWidth: 0.6, pupil: 0.95, headTilt: -5 },
  speaking: { ...base, browRaise: 4, mouthCurve: 0.35, mouthWidth: 0.95 },
  happy: { ...base, browRaise: 10, lidTop: 0.16, lidBottom: 0.45, mouthCurve: 1, mouthOpen: 0.35, mouthWidth: 1.1, pupil: 1.1, blush: 1 },
  surprised: { ...base, browRaise: 26, lidTop: 0, mouthCurve: 0, mouthOpen: 0.7, mouthWidth: 0.5, pupil: 0.8 },
  sleepy: { ...base, browRaise: -4, browTilt: 3, lidTop: 0.62, mouthCurve: 0.15, mouthWidth: 0.8, headTilt: 6, blush: 0.4 },
};

/** Moods in which the eyes go somewhere of their own instead of following the user. */
export const GAZE_OVERRIDE: Partial<Record<Mood, { x: number; y: number }>> = {
  thinking: { x: 0.55, y: -0.6 },
  sleepy: { x: 0, y: 0.35 },
};
