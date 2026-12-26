/**
 * The key points of a past conversation: what someone would want to find
 * again without rereading it. They are picked out once the conversation is
 * over and pinned above it on the History screen.
 */
export const POINT_KINDS = ['deadline', 'date', 'contact', 'decision', 'finding'] as const;
export type PointKind = (typeof POINT_KINDS)[number];

export interface KeyPoint {
  kind: PointKind;
  /** One line, complete by itself: the actual date, name or figure. */
  text: string;
  /** When the exchange it comes from arrived, which is how the screen finds its place. */
  at: string;
}

/** The word shown before each point. */
export const POINT_LABELS: Record<PointKind, string> = { deadline: 'Deadline', date: 'Date', contact: 'Contact', decision: 'Decision', finding: 'Finding' };
