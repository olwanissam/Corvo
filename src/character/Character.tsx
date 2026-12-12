import { useEffect, useRef } from 'react';
import { assistant } from '../core/assistant';
import { GAZE_OVERRIDE, POSES, POSE_KEYS, type Pose } from './expressions';

/* Geometry, in the 1000 x 1000 drawing space. */
const EYE_X = [395, 605] as const;
const EYE_Y = 480;
const EYE_RX = 50;
const EYE_RY = 42;
const BROW_Y = 404;
const MOUTH_Y = 655;
const NECK = '500 780';

/** How long after the pointer stops before the eyes return to the viewer. */
const ATTENTION_MS = 3500;

const SKIN = '#e9b68f';
const SKIN_SHADE = '#cf9670';
const HAIR = '#2b1c18';
const INK = '#2a1a1a';

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const ease = (dt: number, speed: number) => 1 - Math.exp(-dt * speed);

/**
 * The character. It renders once; after that a single animation loop reads
 * the assistant's mood and the pointer, and writes straight to the SVG.
 */
export function Character() {
  const svgRef = useRef<SVGSVGElement>(null);
  const parts = useRef<Record<string, SVGElement | null>>({});
  const part = (name: string) => (el: SVGElement | null) => {
    parts.current[name] = el;
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const el = parts.current;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const life = calm ? 0 : 1;

    const pose: Pose = { ...POSES.idle };
    const gaze = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0, at: -Infinity };
    const saccade = { x: 0, y: 0, next: 0 };
    const blink = { start: -1, next: rand(1, 3), again: false };

    /* Where the eyes sit on screen, to turn pointer position into a gaze. */
    let anchor = { x: 0, y: 0, reach: 1 };
    const measure = () => {
      const box = svg.getBoundingClientRect();
      const scale = Math.min(box.width, box.height) / 1000;
      anchor = {
        x: box.left + box.width / 2,
        y: box.bottom - (1000 - EYE_Y) * scale,
        reach: Math.max(1, scale * 420),
      };
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(svg);

    /* The gaze, from -1 to 1 on each axis, that points the eyes at a place on screen. */
    const toward = (x: number, y: number) => {
      const dx = (x - anchor.x) / anchor.reach;
      const dy = (y - anchor.y) / anchor.reach;
      return { x: dx / Math.hypot(1, dx), y: dy / Math.hypot(1, dy) };
    };

    const onPointer = (event: PointerEvent) => {
      Object.assign(pointer, toward(event.clientX, event.clientY), { at: performance.now() });
    };
    const onLeave = () => {
      pointer.at = -Infinity;
    };
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('pointerdown', onPointer, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);

    const put = (name: string, attribute: string, value: string) =>
      el[name]?.setAttribute(attribute, value);

    let raf = 0;
    let last = performance.now() / 1000;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const t = now / 1000;
      const dt = Math.min(0.05, Math.max(0, t - last));
      last = t;

      const { mood, reaction, lookAt } = assistant.getState();
      const shown = reaction ?? mood;
      const target = POSES[shown];
      const k = ease(dt, 10);
      for (const key of POSE_KEYS) pose[key] += (target[key] - pose[key]) * k;

      /* Gaze: a card being presented first, then the moving pointer, otherwise the viewer. */
      const override = lookAt ? toward(lookAt.x, lookAt.y) : GAZE_OVERRIDE[shown];
      const watching = now - pointer.at < ATTENTION_MS;
      const aimX = override ? override.x : watching ? pointer.x : 0;
      const aimY = override ? override.y : watching ? pointer.y : 0;
      if (t > saccade.next) {
        saccade.x = rand(-0.04, 0.04) * life;
        saccade.y = rand(-0.03, 0.03) * life;
        saccade.next = t + rand(1.2, 3.5);
      }
      const g = ease(dt, 12);
      gaze.x += (aimX + saccade.x - gaze.x) * g;
      gaze.y += (aimY + saccade.y - gaze.y) * g;

      /* Blink. */
      if (blink.start < 0 && t > blink.next) {
        blink.start = t;
        blink.again = !blink.again && Math.random() < 0.18;
      }
      let closed = 0;
      if (blink.start >= 0) {
        const progress = (t - blink.start) / 0.16;
        if (progress >= 1) {
          blink.start = -1;
          blink.next = t + (blink.again ? 0.12 : rand(2.2, 6));
        } else {
          closed = Math.sin(Math.PI * progress);
        }
      }
      const lidTop = pose.lidTop + (1 - pose.lidTop) * closed;

      /* The mouth moves on its own while speaking. */
      const talking = shown === 'speaking';
      const chatter = talking
        ? 0.12 + 0.5 * Math.abs(Math.sin(t * 11)) * (0.6 + 0.4 * Math.sin(t * 3.7))
        : 0;
      const open = Math.max(0, pose.mouthOpen + chatter);

      const breath = Math.sin(t * 1.6) * life;

      /* Layers move by different amounts so the head reads as a volume. */
      put('body', 'transform', `translate(${gaze.x * 5} ${breath * 3})`);
      put(
        'head',
        'transform',
        `translate(${gaze.x * 16} ${gaze.y * 10 - breath * 4}) rotate(${pose.headTilt + gaze.x * 3} ${NECK})`,
      );
      put('face', 'transform', `translate(${gaze.x * 20} ${gaze.y * 14})`);
      put('cheeks', 'opacity', String(0.03 + pose.blush * 0.22));

      EYE_X.forEach((x, i) => {
        put(`iris${i}`, 'transform', `translate(${x + gaze.x * 19} ${EYE_Y + gaze.y * 12})`);
        put(`pupil${i}`, 'transform', `scale(${pose.pupil})`);
        put(`lidTop${i}`, 'transform', `translate(0 ${lidTop * (2 * EYE_RY + 18)})`);
        put(`lidBottom${i}`, 'transform', `translate(0 ${-pose.lidBottom * EYE_RY * 1.3})`);
        const side = i === 0 ? -1 : 1;
        const raise = pose.browRaise + (i === 1 ? pose.browAsym : 0);
        put(`brow${i}`, 'transform', `translate(${x} ${BROW_Y - raise}) rotate(${side * pose.browTilt})`);
      });

      const half = 66 * pose.mouthWidth;
      const curve = pose.mouthCurve * 38;
      const corner = MOUTH_Y - curve * 0.35;
      put(
        'mouth',
        'd',
        `M ${500 - half} ${corner} ` +
          `Q 500 ${MOUTH_Y + curve - open * 12} ${500 + half} ${corner} ` +
          `Q 500 ${MOUTH_Y + curve + open * 60} ${500 - half} ${corner} Z`,
      );
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <svg
      ref={svgRef}
      className="character"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="xMidYMax meet"
      role="img"
      aria-label="Your assistant, looking at you"
    >
      <defs>
        <radialGradient id="halo">
          <stop offset="0" stopColor="#6fb7e6" stopOpacity="0.28" />
          <stop offset="1" stopColor="#6fb7e6" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="skin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f0c29d" />
          <stop offset="1" stopColor={SKIN} />
        </linearGradient>
        <linearGradient id="knit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#40506e" />
          <stop offset="1" stopColor="#222c40" />
        </linearGradient>
        <radialGradient id="iris" cx="0.5" cy="0.65" r="0.6">
          <stop offset="0" stopColor="#9a6338" />
          <stop offset="1" stopColor="#4a2a17" />
        </radialGradient>
        {EYE_X.map((x, i) => (
          <clipPath id={`eye${i}`} key={x}>
            <ellipse cx={x} cy={EYE_Y} rx={EYE_RX} ry={EYE_RY} />
          </clipPath>
        ))}
      </defs>

      <ellipse cx="500" cy="480" rx="640" ry="580" fill="url(#halo)" />

      <g ref={part('body')}>
        {/* Shoulders, neck, collar */}
        <path d="M 40 1300 V 1040 C 40 900 250 850 400 815 Q 500 900 600 815 C 750 850 960 900 960 1040 V 1300 Z" fill="url(#knit)" />
        <path d="M 404 690 H 596 V 830 Q 500 905 404 830 Z" fill={SKIN_SHADE} />
        <ellipse cx="500" cy="796" rx="100" ry="30" fill="#a9744f" opacity="0.45" />
        <path d="M 398 812 Q 500 912 602 812" fill="none" stroke="#161d2c" strokeWidth="26" strokeLinecap="round" />
      </g>

      <g ref={part('head')} className="head" onPointerDown={() => assistant.react('surprised', 700)}>
        {/* Hair behind the head */}
        <path d="M 234 500 C 200 215 390 132 510 134 C 650 136 800 215 766 500 Z" fill={HAIR} />

        {/* Ears */}
        <ellipse cx="238" cy="508" rx="32" ry="50" fill={SKIN} />
        <ellipse cx="762" cy="508" rx="32" ry="50" fill={SKIN} />
        <path d="M 232 486 Q 246 508 234 532 M 768 486 Q 754 508 766 532" fill="none" stroke={SKIN_SHADE} strokeWidth="6" strokeLinecap="round" />

        {/* Face */}
        <path d="M 248 450 C 248 250 752 250 752 450 C 752 610 700 730 600 768 Q 500 790 400 768 C 300 730 248 610 248 450 Z" fill="url(#skin)" />
        {/* Stubble */}
        <path d="M 256 540 C 270 660 320 738 400 768 Q 500 790 600 768 C 680 738 730 660 744 540 C 720 640 660 610 600 600 Q 500 580 400 600 C 340 610 280 640 256 540 Z" fill={HAIR} opacity="0.2" />

        <g ref={part('face')}>
          <g ref={part('cheeks')} fill="#f0806f">
            <ellipse cx="326" cy="590" rx="48" ry="28" />
            <ellipse cx="674" cy="590" rx="48" ry="28" />
          </g>

          {EYE_X.map((x, i) => (
            <g key={x}>
              <g clipPath={`url(#eye${i})`}>
                <ellipse cx={x} cy={EYE_Y} rx={EYE_RX} ry={EYE_RY} fill="#ffffff" />
                <g ref={part(`iris${i}`)}>
                  <circle r="30" fill="url(#iris)" />
                  <circle ref={part(`pupil${i}`)} r="14" fill="#140c08" />
                  <circle cx="-10" cy="-11" r="8" fill="#ffffff" />
                  <circle cx="9" cy="10" r="3.5" fill="#ffffff" opacity="0.8" />
                </g>
                <g ref={part(`lidTop${i}`)}>
                  <path
                    d={`M ${x - 80} ${EYE_Y - EYE_RY - 220} H ${x + 80} V ${EYE_Y - EYE_RY} Q ${x} ${EYE_Y - EYE_RY - 26} ${x - 80} ${EYE_Y - EYE_RY} Z`}
                    fill="#dca57c"
                    stroke={INK}
                    strokeWidth="5"
                  />
                </g>
                <circle
                  ref={part(`lidBottom${i}`)}
                  cx={x}
                  cy={EYE_Y + EYE_RY + 106}
                  r="100"
                  fill={SKIN}
                  stroke={SKIN_SHADE}
                  strokeWidth="5"
                />
              </g>
              <ellipse cx={x} cy={EYE_Y} rx={EYE_RX} ry={EYE_RY} fill="none" stroke="#8a5a3c" strokeOpacity="0.45" strokeWidth="3" />
              <path
                ref={part(`brow${i}`)}
                d="M -54 6 Q 0 -9 54 6"
                fill="none"
                stroke={HAIR}
                strokeWidth="20"
                strokeLinecap="round"
              />
            </g>
          ))}

          <path d="M 492 548 Q 480 592 498 600 Q 512 604 520 594" fill="none" stroke={SKIN_SHADE} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          <path ref={part('mouth')} fill="#5a2323" stroke="#a5654f" strokeWidth="7" strokeLinejoin="round" />
        </g>

        {/* Fringe */}
        <path d="M 240 452 C 214 262 340 160 505 158 C 670 156 790 262 760 452 C 750 390 728 340 690 304 C 610 322 470 318 372 268 C 318 300 262 366 240 452 Z" fill={HAIR} />
        <path d="M 380 214 Q 500 182 640 218" fill="none" stroke="#5a3d30" strokeWidth="10" strokeLinecap="round" opacity="0.5" />
      </g>
    </svg>
  );
}
