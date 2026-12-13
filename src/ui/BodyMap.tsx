import type { ReactNode } from 'react';
import { GLOW_DAYS } from '../core/vitality';
import type { Muscle } from '../core/items';

/**
 * The body from the front and from the back, drawn in plain SVG. Each muscle
 * group is a shape that is lit by how lately it was trained: full for today,
 * fainter for each day since, and only an outline once it has faded.
 */

type Shape = { muscle: Muscle; draw: (side: 1 | -1) => ReactNode; both?: boolean };

/** A point mirrored about the middle of the figure, which is 100 wide. */
const x = (value: number, side: 1 | -1) => (side === 1 ? value : 100 - value);
const ellipse = (cx: number, cy: number, rx: number, ry: number, turn = 0) => (side: 1 | -1) => (
  <ellipse cx={x(cx, side)} cy={cy} rx={rx} ry={ry} transform={turn ? `rotate(${turn * side} ${x(cx, side)} ${cy})` : undefined} />
);
/** A path given for the left half; the right half is its mirror image. */
const half = (points: string) => (side: 1 | -1) => <path d={points} transform={side === 1 ? undefined : 'matrix(-1 0 0 1 100 0)'} />;

const FRONT: Shape[] = [
  { muscle: 'shoulders', draw: ellipse(27, 39, 7.5, 6.5, -12) },
  { muscle: 'chest', draw: half('M35.5 37.5 H48.6 V52 Q41 57 35 51 Q34 44 35.5 37.5 Z') },
  { muscle: 'biceps', draw: ellipse(22.3, 56, 4.6, 10.5, 6) },
  { muscle: 'forearms', draw: ellipse(16.6, 89, 3.9, 13.5, 5) },
  { muscle: 'abs', both: true, draw: () => <path d="M43 58 Q50 55.5 57 58 V88 Q50 93 43 88 Z M43.5 66.5 H56.5 M43.5 75 H56.5 M43.5 83 H56.5 M50 57 V90" /> },
  { muscle: 'obliques', draw: half('M34.8 56 Q39 58 41.2 60.5 V88 Q37 91 34 90.5 Q35.4 78 34.2 68 Z') },
  { muscle: 'quads', draw: ellipse(41, 125, 6.8, 21.5, 2) },
  { muscle: 'calves', draw: ellipse(41.2, 173, 4.3, 16) },
];

const BACK: Shape[] = [
  { muscle: 'traps', both: true, draw: () => <path d="M42 31.5 Q50 28 58 31.5 L66.5 37 L50 59 L33.5 37 Z" /> },
  { muscle: 'shoulders', draw: ellipse(27, 39, 7.5, 6.5, -12) },
  { muscle: 'lats', draw: half('M34.2 45 L48 62 V83 Q40 81 35 74 Q33.4 58 34.2 45 Z') },
  { muscle: 'triceps', draw: ellipse(22.3, 56, 4.6, 10.5, 6) },
  { muscle: 'forearms', draw: ellipse(16.6, 89, 3.9, 13.5, 5) },
  { muscle: 'lower back', both: true, draw: () => <rect x={43} y={78} width={14} height={15} rx={4} /> },
  { muscle: 'glutes', draw: ellipse(42, 104.5, 8, 7.6) },
  { muscle: 'hamstrings', draw: ellipse(41, 133, 6.6, 17.5, 2) },
  { muscle: 'calves', draw: ellipse(41.2, 171, 5.2, 14.5) },
];

/** The outline everything is drawn on. */
function Figure() {
  return (
    <g className="figure">
      <circle cx={50} cy={15} r={10} />
      <rect x={45.5} y={23} width={9} height={10} rx={3} />
      <path d="M30 34 Q50 29 70 34 L67 78 Q66 92 68.5 101 H31.5 Q34 92 33 78 Z" />
      {([1, -1] as const).map((side) => (
        <g key={side}>
          <rect x={x(22.5, side) - 5.8} y={34} width={11.6} height={38} rx={5.8} transform={`rotate(${6 * side} ${x(22.5, side)} 36)`} />
          <rect x={x(16.8, side) - 4.8} y={72} width={9.6} height={36} rx={4.8} transform={`rotate(${5 * side} ${x(16.8, side)} 72)`} />
          <circle cx={x(12.6, side)} cy={113.5} r={4.6} />
          <rect x={x(41, side) - 8.4} y={96} width={16.8} height={56} rx={8.4} />
          <rect x={x(41.2, side) - 6.2} y={148} width={12.4} height={52} rx={6.2} />
          <ellipse cx={x(40.6, side)} cy={204.5} rx={7} ry={4.2} />
        </g>
      ))}
    </g>
  );
}

const ago = (glow: number) => {
  const days = Math.round((1 - glow) * GLOW_DAYS);
  return days === 0 ? 'trained today' : days === 1 ? 'trained yesterday' : `trained ${days} days ago`;
};

function View({ name, shapes, glow }: { name: string; shapes: Shape[]; glow: Partial<Record<Muscle, number>> }) {
  return (
    <figure>
      <svg viewBox="0 0 100 212" role="img" aria-label={`${name} of the body: ${shapes.filter((shape) => glow[shape.muscle]).map((shape) => `${shape.muscle} ${ago(glow[shape.muscle]!)}`).join(', ') || 'nothing trained lately'}`}>
        <Figure />
        {shapes.map((shape) => {
          const lit = glow[shape.muscle];
          return (
            <g key={shape.muscle} className="muscle" data-muscle={shape.muscle} data-lit={lit ? lit.toFixed(1) : undefined} style={lit ? { fillOpacity: 0.22 + 0.78 * lit } : undefined}>
              <title>{`${shape.muscle[0].toUpperCase()}${shape.muscle.slice(1)}: ${lit ? ago(lit) : `not trained in the last ${GLOW_DAYS} days`}`}</title>
              {shape.draw(1)}
              {!shape.both && shape.draw(-1)}
            </g>
          );
        })}
      </svg>
      <figcaption>{name}</figcaption>
    </figure>
  );
}

/** Which muscles were trained lately, on a body seen from the front and from the back. */
export function BodyMap({ glow }: { glow: Partial<Record<Muscle, number>> }) {
  return (
    <div className="body-map">
      <div className="bodies">
        <View name="Front" shapes={FRONT} glow={glow} />
        <View name="Back" shapes={BACK} glow={glow} />
      </div>
      <p className="scale" aria-hidden="true">
        <span>Today</span>
        {Array.from({ length: GLOW_DAYS }, (_, day) => (
          <i key={day} style={{ opacity: 0.22 + 0.78 * (1 - day / GLOW_DAYS) }} />
        ))}
        <span>{GLOW_DAYS - 1} days ago</span>
      </p>
    </div>
  );
}
