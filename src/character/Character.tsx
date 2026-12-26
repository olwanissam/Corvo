import { useEffect, useRef } from 'react';
import { assistant } from '../core/assistant';
import { thread } from '../core/thread';
import { loudness } from '../voice/loudness';
import { voiceSettings } from '../voice/settings';
import { ACTS, rest, shuffled, type Act } from './acts';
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
/** And how long the eyes are given to get back, before he counts as standing by. */
const SETTLE_MS = 1500;
/** How far the mouth opens on his loudest sounds, and how quickly it gets there and back, in seconds. */
const MOUTH_LOUDEST = 0.66;
const MOUTH_OPENS_S = 0.03;
const MOUTH_SHUTS_S = 0.07;
/** Standing by, a frame is drawn no sooner than this after the last one: 30 a second on a 60 Hz screen, and on a 120 Hz one. */
const RESTING_FRAME_MS = 30;

const SKIN = '#e9b68f';
const SKIN_SHADE = '#cf9670';
const HAIR = '#2b1c18';
const INK = '#2a1a1a';
/* A hand in front of the face is the face's own colour, so it is drawn with a line round it. */
const SKIN_LINE = '#a66f4b';
const SLEEVE = '#3a4966';
const CUFF = '#273250';

/* Standby: how long he does nothing before the first act, and between one and the next. */
const FIRST_ACT_S = [9, 18] as const;
const NEXT_ACT_S = [16, 36] as const;
/** After he has been talking or listening, he waits at least this long before starting one. */
const SETTLE_S = 7;
/** How long a hand, a fly or a pair of headphones takes to get out of the way when he is needed. */
const PUT_AWAY_S = 0.4;
/** The cigarette's length, from the lips to the tip, in its own drawing space. */
const CIGARETTE = 150;
/** The hand is drawn small and shown this much larger. */
const HAND = 1.16;

/* What floats: smoke and steam, smoke rings, and notes. Each kind has its own few shapes, used again and again. */
const PUFFS = 44;
const RINGS = 2;
const NOTES = 6;
type Floating = 'puff' | 'ring' | 'note';
interface Float {
  kind: Floating;
  slot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  /** How much larger it gets each second, as a share of its size. */
  grow: number;
  /** How strongly it rises of its own accord. */
  lift: number;
  sway: number;
  phase: number;
  /** As opaque as it gets. */
  peak: number;
}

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

    /* What each attribute was last set to: a value that has not changed is not written again, so the browser has nothing to redo for it. */
    const written = new WeakMap<Element, Record<string, string>>();
    const put = (name: string, attribute: string, value: string) => {
      const part = el[name];
      if (!part) return;
      let was = written.get(part);
      if (!was) written.set(part, (was = {}));
      if (was[attribute] === value) return;
      was[attribute] = value;
      part.setAttribute(attribute, value);
    };

    let raf = 0;
    let last = performance.now() / 1000;
    let drawn = -Infinity;
    /* How far his voice has the mouth open, 0 to 1, eased from one frame to the next. */
    let voice = 0;

    /* Standby: the act being played, how far in, and when the next is due. */
    const turn = { act: null as Act | null, s: 0, leaving: 0, next: last + rand(...FIRST_ACT_S), bag: [] as Act[], last: null as string | null, asked: assistant.getState().asked?.n ?? 0, rings: 0 };
    /* The head and shoulders' extra movement in an act, eased so that being cut off is not a jolt. */
    const extra = { x: 0, y: 0, turn: 0, shoulders: 0, cross: 0, pull: 0 };
    const owed = { wisp: 0, breath: 0, steam: 0, notes: 0 };
    const floats: Float[] = [];
    const used: Record<Floating, boolean[]> = { puff: Array(PUFFS).fill(false), ring: Array(RINGS).fill(false), note: Array(NOTES).fill(false) };
    const float = (kind: Floating, made: Omit<Float, 'kind' | 'slot' | 'age' | 'phase'>) => {
      const slot = used[kind].indexOf(false);
      if (slot < 0) return;
      used[kind][slot] = true;
      floats.push({ kind, slot, age: 0, phase: rand(0, 6.3), ...made });
    };
    const begin = (act: Act) => {
      turn.act = act;
      turn.s = 0;
      turn.leaving = 0;
      turn.rings = 0;
      turn.last = act.id;
      owed.wisp = owed.breath = owed.steam = owed.notes = 0;
      svg.dataset.act = act.id;
    };
    const end = (t: number) => {
      turn.act = null;
      turn.next = t + rand(...NEXT_ACT_S);
      delete svg.dataset.act;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      /*
       * Standing by, he is drawn about 30 times a second, not the screen's 60 or 120:
       * breathing and blinking look the same at that rate, and the device does half
       * the work or less for as long as the page is open. Anything else (listening,
       * speaking, an act, the pointer moving) is drawn on every frame.
       */
      const state = assistant.getState();
      const resting = (state.mood === 'idle' || state.mood === 'sleepy') && !state.reaction && !state.lookAt && state.working === null && !turn.act && now - pointer.at > ATTENTION_MS + SETTLE_MS;
      if (resting && now - drawn < RESTING_FRAME_MS) return;
      drawn = now;
      const t = now / 1000;
      const dt = Math.min(0.05, Math.max(0, t - last));
      last = t;

      const { mood, reaction, lookAt, working, asked } = assistant.getState();
      const shown = reaction ?? mood;

      /* Standby: with nothing asked of him, now and then he does something to pass the time. Anything else puts it away at once. */
      const free = (mood === 'idle' || mood === 'sleepy') && !reaction && !lookAt && working === null;
      if (asked && asked.n !== turn.asked) {
        turn.asked = asked.n;
        const wanted = ACTS.find((act) => act.id === asked.act);
        if (wanted && free) begin(wanted);
      }
      if (!turn.act) {
        if (!free) turn.next = Math.max(turn.next, t + SETTLE_S);
        else if (t > turn.next && !calm && voiceSettings.get().standby) {
          if (!turn.bag.length) turn.bag = shuffled(turn.last);
          begin(turn.bag.shift()!);
        }
      } else if (turn.leaving > 0 || !free) {
        turn.leaving += dt / PUT_AWAY_S;
        if (turn.leaving >= 1) end(t);
      } else {
        turn.s += dt;
        if (turn.s >= turn.act.seconds) end(t);
      }
      const stage = rest();
      const acting = turn.act !== null && turn.leaving === 0;
      if (turn.act) turn.act.play(turn.s, stage);
      const gone = Math.min(1, turn.leaving);

      const target = acting ? stage.pose : POSES[shown];
      const k = ease(dt, 10);
      for (const key of POSE_KEYS) pose[key] += (target[key] - pose[key]) * k;
      const e = ease(dt, 14);
      extra.x += ((acting ? stage.head.x : 0) - extra.x) * e;
      extra.y += ((acting ? stage.head.y : 0) - extra.y) * e;
      extra.turn += ((acting ? stage.head.turn : 0) - extra.turn) * e;
      extra.shoulders += ((acting ? stage.shoulders : 0) - extra.shoulders) * e;
      extra.cross += ((acting ? stage.cross : 0) - extra.cross) * e;
      extra.pull += ((acting ? stage.gaze.pull : 0) - extra.pull) * e;

      /* Gaze: a card being presented first, then the moving pointer, otherwise the viewer. In an act, wherever the act has him look. */
      const override = lookAt ? toward(lookAt.x, lookAt.y) : GAZE_OVERRIDE[shown];
      const watching = now - pointer.at < ATTENTION_MS;
      const ownX = override ? override.x : watching ? pointer.x : 0;
      const ownY = override ? override.y : watching ? pointer.y : 0;
      const aimX = ownX + (stage.gaze.x - ownX) * extra.pull;
      const aimY = ownY + (stage.gaze.y - ownY) * extra.pull;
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

      /*
       * While he speaks the mouth follows how loud his voice is at this moment:
       * open on the loud sounds, shut in the pauses. It opens faster than it
       * shuts, as a jaw does. A passing look (surprise, a smile) does not stop
       * it: he is still speaking. Where the loudness is not known (the browser's own
       * voice, or words shown without a sound) it moves on its own.
       */
      /* In the text chat nothing is said aloud: his words are written out, and the mouth stays shut. */
      const talking = mood === 'speaking' && !thread.isOn();
      const heard = talking ? loudness.at(now) : null;
      const wanted = heard ?? 0;
      voice += (wanted - voice) * (1 - Math.exp(-dt / (wanted > voice ? MOUTH_OPENS_S : MOUTH_SHUTS_S)));
      const chatter = !talking ? 0 : heard === null ? 0.12 + 0.5 * Math.abs(Math.sin(t * 11)) * (0.6 + 0.4 * Math.sin(t * 3.7)) : MOUTH_LOUDEST * voice;
      /* A look that has the mouth open already (a smile at the start of a greeting) leaves the voice that much less to add, so he still speaks through it. */
      const open = Math.max(0, pose.mouthOpen + chatter * (1 - Math.min(1, Math.max(0, pose.mouthOpen))));

      const breath = Math.sin(t * 1.6) * life;

      /* Layers move by different amounts so the head reads as a volume. */
      const headX = gaze.x * 16 + extra.x;
      const headY = gaze.y * 10 - breath * 4 + extra.y;
      const headTurn = pose.headTilt + gaze.x * 3 + extra.turn;
      put('body', 'transform', `translate(${gaze.x * 5} ${breath * 3 - extra.shoulders})`);
      put('head', 'transform', `translate(${headX} ${headY}) rotate(${headTurn} ${NECK})`);
      put('face', 'transform', `translate(${gaze.x * 20} ${gaze.y * 14})`);
      put('cheeks', 'opacity', String(0.03 + pose.blush * 0.22));

      /* Where a point on the face is in the drawing, once the head has moved: what is held to the lips has to follow them. */
      const sin = Math.sin((headTurn * Math.PI) / 180);
      const cos = Math.cos((headTurn * Math.PI) / 180);
      const onFace = (x: number, y: number) => {
        const dx = x + gaze.x * 20 - 500;
        const dy = y + gaze.y * 14 - 780;
        return { x: 500 + dx * cos - dy * sin + headX, y: 780 + dx * sin + dy * cos + headY };
      };
      const lips = onFace(500, MOUTH_Y);

      /* The hand, and what is in it. */
      const held = stage.hand;
      put('cigarette', 'display', held?.item === 'cigarette' ? 'inline' : 'none');
      put('mug', 'display', held?.item === 'mug' ? 'inline' : 'none');
      if (held) {
        const x = held.x + held.follow * (lips.x - 500);
        const y = held.y + held.follow * (lips.y - MOUTH_Y) + gone * gone * 760;
        put(held.item, 'transform', `translate(${x} ${y}) rotate(${held.turn}) scale(${HAND})`);
        const angle = (held.turn * Math.PI) / 180;
        if (held.item === 'cigarette') {
          const glow = stage.ember * (0.9 + 0.1 * Math.sin(t * 23));
          put('glow', 'opacity', String(glow));
          put('ember', 'fill', glow > 0.55 ? '#ffb347' : '#e0602c');
          owed.wisp += (acting ? stage.wisp : 0) * dt;
          for (; owed.wisp >= 1; owed.wisp--)
            float('puff', { x: x + HAND * CIGARETTE * Math.cos(angle), y: y + HAND * CIGARETTE * Math.sin(angle) - 8, vx: rand(-5, 5), vy: rand(-70, -52), life: rand(2.2, 3), size: rand(6, 9), grow: 0.85, lift: 18, sway: 13, peak: 0.46 });
        } else {
          owed.steam += (acting ? stage.steam : 0) * dt;
          for (; owed.steam >= 1; owed.steam--) {
            const along = rand(-46, 46) * HAND;
            float('puff', { x: x + along * Math.cos(angle), y: y + along * Math.sin(angle) - 4, vx: rand(-6, 6) + stage.blow * rand(70, 130), vy: rand(-50, -32) + stage.blow * 14, life: rand(1.4, 2.1), size: rand(9, 13), grow: 0.8, lift: 10, sway: 10, peak: 0.26 * (1 - 0.4 * stage.blow) });
          }
        }
      }

      /* What he breathes out: a stream of smoke, up and to the side away from the hand, and now and then a ring. */
      owed.breath += (acting ? stage.breath : 0) * dt;
      for (; owed.breath >= 1; owed.breath--)
        float('puff', { x: lips.x - 8 + rand(-4, 4), y: lips.y + rand(-4, 4), vx: rand(-330, -240), vy: rand(-170, -110), life: rand(2.6, 3.6), size: rand(13, 18), grow: 1.5, lift: 14, sway: 12, peak: 0.6 });
      if (acting && stage.rings > turn.rings) {
        turn.rings = stage.rings;
        float('ring', { x: lips.x, y: lips.y, vx: -26, vy: -34, life: 4.2, size: 13, grow: 0.95, lift: 0, sway: 0, peak: 0.6 });
      }
      owed.notes += (acting ? stage.notes : 0) * dt;
      for (; owed.notes >= 1; owed.notes--) {
        if (stage.notesFrom === 'mouth') float('note', { x: lips.x + 26, y: lips.y - 16, vx: rand(46, 92), vy: rand(-96, -64), life: rand(2.2, 2.9), size: rand(0.8, 1.05), grow: 0.1, lift: 0, sway: 16, peak: 0.9 });
        else {
          const side = Math.random() < 0.5 ? -1 : 1;
          const ear = onFace(500 + side * 300, 400);
          float('note', { x: ear.x, y: ear.y, vx: side * rand(34, 76), vy: rand(-90, -58), life: rand(2.2, 2.9), size: rand(0.8, 1.05), grow: 0.1, lift: 0, sway: 16, peak: 0.9 });
        }
      }
      for (let i = floats.length - 1; i >= 0; i--) {
        const f = floats[i];
        f.age += dt;
        const name = `${f.kind}${f.slot}`;
        if (f.age >= f.life) {
          put(name, 'opacity', '0');
          used[f.kind][f.slot] = false;
          floats.splice(i, 1);
          continue;
        }
        /* It slows as it leaves the mouth, and drifts upward. */
        f.vx *= Math.exp(-dt * 1.5);
        f.vy = f.vy * Math.exp(-dt * 0.8) - f.lift * dt;
        f.x += (f.vx + f.sway * Math.sin(f.phase + f.age * 1.9)) * dt;
        f.y += f.vy * dt;
        const size = f.size * (1 + f.grow * f.age);
        const left = 1 - f.age / f.life;
        put(name, 'opacity', String(f.peak * Math.min(1, f.age / 0.22) * Math.pow(left, 1.15)));
        if (f.kind === 'ring') {
          put(name, 'transform', `translate(${f.x} ${f.y})`);
          put(name, 'rx', String(size));
          put(name, 'ry', String(size * 1.12));
          put(name, 'stroke-width', String(Math.max(4, 11 - f.age * 1.8)));
        } else if (f.kind === 'note') put(name, 'transform', `translate(${f.x} ${f.y}) rotate(${12 * Math.sin(f.phase + f.age * 2.4)}) scale(${size})`);
        else put(name, 'transform', `translate(${f.x} ${f.y}) scale(${size})`);
      }

      put('headphones', 'opacity', String(Math.min(1, stage.headphones * 1.7) * (1 - gone)));
      put('headphones', 'transform', `translate(0 ${-(1 - stage.headphones) * 270 - gone * 120})`);

      const insect = stage.fly;
      put('fly', 'display', insect ? 'inline' : 'none');
      if (insect) {
        /* Once it has landed it is on his nose, wherever his nose goes. */
        const at = insect.landed ? onFace(insect.x, insect.y) : insect;
        put('fly', 'transform', `translate(${at.x} ${at.y - gone * 500})`);
        put('fly', 'opacity', String(1 - gone));
        put('wings', 'transform', `scale(1 ${insect.landed ? 0.45 : 0.35 + 0.65 * Math.abs(Math.sin(t * 75))})`);
      }

      EYE_X.forEach((x, i) => {
        put(`iris${i}`, 'transform', `translate(${x + gaze.x * 19 + (i === 0 ? 1 : -1) * extra.cross * 17} ${EYE_Y + gaze.y * 12 + extra.cross * 5})`);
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
        <radialGradient id="puff">
          <stop offset="0" stopColor="#eef3fa" stopOpacity="1" />
          <stop offset="0.55" stopColor="#dfe7f2" stopOpacity="0.55" />
          <stop offset="1" stopColor="#dfe7f2" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="glow">
          <stop offset="0" stopColor="#ffd08a" stopOpacity="1" />
          <stop offset="0.35" stopColor="#ff8a3d" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ff6a2a" stopOpacity="0" />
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

        {/* Headphones, for when he puts some music on */}
        <g ref={part('headphones')} data-prop="headphones" opacity="0" pointerEvents="none">
          <path d="M 224 450 C 188 -6 812 -6 776 450" fill="none" stroke="#131926" strokeWidth="34" strokeLinecap="round" />
          <path d="M 300 196 C 400 100 600 100 700 196" fill="none" stroke="#2b3652" strokeWidth="12" strokeLinecap="round" />
          {[-1, 1].map((side) => (
            <g key={side} transform={`translate(${500 + side * 276} 510)`}>
              <rect x="-44" y="-96" width="88" height="192" rx="40" fill="#1a2233" stroke="#0d1220" strokeWidth="5" />
              <rect x={side < 0 ? 8 : -30} y="-78" width="22" height="156" rx="11" fill="#2b3652" />
              <circle cx={side * 12} cy="0" r="15" fill="none" stroke="#74ecff" strokeWidth="5" opacity="0.85" />
            </g>
          ))}
        </g>
      </g>

      {/* What he does on standby is drawn in front of him. None of it can be pressed. */}
      <g pointerEvents="none">
        {/* A hand with a cigarette. Its own space starts at the end that goes to the lips. */}
        <g ref={part('cigarette')} data-prop="cigarette" display="none">
          <path d="M 150 268 L 320 760" fill="none" stroke={SLEEVE} strokeWidth="134" strokeLinecap="round" />
          <path d="M 141 240 L 153 276" fill="none" stroke={CUFF} strokeWidth="140" />
          {/* The finger behind it */}
          <path d="M 131 132 L 122 -30" fill="none" stroke={SKIN_LINE} strokeWidth="39" strokeLinecap="round" />
          <path d="M 131 132 L 122 -30" fill="none" stroke="#dca57c" strokeWidth="31" strokeLinecap="round" />
          <rect x="0" y="-8.5" width={CIGARETTE} height="17" rx="6" fill="#f5f2ea" />
          <rect x="0" y="-8.5" width="48" height="17" rx="6" fill="#d79a52" />
          <rect x="44" y="-8.5" width="5" height="17" fill="#b97f3d" />
          <rect x={CIGARETTE - 16} y="-8.5" width="10" height="17" fill="#a7a39b" />
          <circle ref={part('glow')} cx={CIGARETTE - 2} cy="0" r="34" fill="url(#glow)" opacity="0" />
          <circle ref={part('ember')} cx={CIGARETTE - 3} cy="0" r="8.5" fill="#e0602c" />
          {/* The finger in front, the hand and the thumb */}
          <path d="M 99 136 L 88 -34" fill="none" stroke={SKIN_LINE} strokeWidth="42" strokeLinecap="round" />
          <path d="M 66 136 C 60 106 84 94 106 97 L 152 101 C 182 105 192 132 190 162 L 184 232 C 180 266 152 276 126 274 C 92 272 74 254 72 218 Z" fill={SKIN} stroke={SKIN_LINE} strokeWidth="4.5" strokeLinejoin="round" />
          <path d="M 99 136 L 88 -34" fill="none" stroke={SKIN} strokeWidth="33" strokeLinecap="round" />
          <path d="M 152 232 L 122 168" fill="none" stroke={SKIN_LINE} strokeWidth="42" strokeLinecap="round" />
          <path d="M 152 232 L 122 168" fill="none" stroke={SKIN} strokeWidth="33.5" strokeLinecap="round" />
          <path d="M 78 60 Q 90 56 101 60 M 112 62 Q 124 58 134 63" fill="none" stroke={SKIN_SHADE} strokeWidth="4" strokeLinecap="round" />
        </g>

        {/* A hand with a mug. Its own space starts at the middle of the rim. */}
        <g ref={part('mug')} data-prop="mug" display="none">
          <path d="M 168 150 L 350 700" fill="none" stroke={SLEEVE} strokeWidth="134" strokeLinecap="round" />
          <path d="M 158 128 L 170 162" fill="none" stroke={CUFF} strokeWidth="140" />
          <path d="M 70 40 C 150 30 152 136 64 128" fill="none" stroke="#b9b2a2" strokeWidth="30" strokeLinecap="round" />
          <path d="M 70 40 C 150 30 152 136 64 128" fill="none" stroke="#e9e4d8" strokeWidth="21" strokeLinecap="round" />
          <path d="M -80 0 L -71 152 Q -69 174 -46 174 H 46 Q 69 174 71 152 L 80 0 Z" fill="#e9e4d8" />
          <path d="M -76 64 L -74 104 H 74 L 76 64 Z" fill="#3d8fa6" />
          <path d="M 44 6 L 38 168 Q 62 168 66 150 L 76 6 Z" fill="#bdb6a6" opacity="0.45" />
          <ellipse cx="0" cy="0" rx="80" ry="14" fill="#cdc6b6" />
          <ellipse cx="0" cy="1" rx="69" ry="9.5" fill="#4a2c1a" />
          {/* The fingers through the handle, and the thumb over the top of it */}
          <path d="M 96 46 C 96 26 120 22 140 25 C 172 30 184 56 182 90 C 180 128 162 150 130 150 C 104 150 92 132 94 108 Z" fill={SKIN} stroke={SKIN_LINE} strokeWidth="4.5" strokeLinejoin="round" />
          <path d="M 98 70 H 134 M 97 96 H 136 M 100 122 H 132" fill="none" stroke={SKIN_SHADE} strokeWidth="4" strokeLinecap="round" />
          <path d="M 158 48 L 92 30" fill="none" stroke={SKIN_LINE} strokeWidth="40" strokeLinecap="round" />
          <path d="M 158 48 L 92 30" fill="none" stroke={SKIN} strokeWidth="31" strokeLinecap="round" />
        </g>

        {/* Smoke and steam, smoke rings, notes */}
        {Array.from({ length: PUFFS }, (_, i) => (
          <circle key={i} ref={part(`puff${i}`)} r="1" fill="url(#puff)" opacity="0" />
        ))}
        {Array.from({ length: RINGS }, (_, i) => (
          <ellipse key={i} ref={part(`ring${i}`)} rx="1" ry="1" fill="none" stroke="#e4ebf5" strokeWidth="10" opacity="0" />
        ))}
        {Array.from({ length: NOTES }, (_, i) => (
          <g key={i} ref={part(`note${i}`)} fill="#9fe8f5" opacity="0">
            <ellipse cx="-9" cy="0" rx="12" ry="8.5" transform="rotate(-22 -9 0)" />
            <path d="M -1 -2 V -54 L 27 -43 V -29 L 6 -37 V -1 Z" />
          </g>
        ))}

        <g ref={part('fly')} data-prop="fly" display="none">
          <g ref={part('wings')} fill="#e3f1ff" opacity="0.75">
            <ellipse cx="-10" cy="-9" rx="12" ry="6.5" transform="rotate(-28 -10 -9)" />
            <ellipse cx="10" cy="-9" rx="12" ry="6.5" transform="rotate(28 10 -9)" />
          </g>
          <ellipse cx="0" cy="0" rx="9.5" ry="7.5" fill="#0b0e15" />
          <circle cx="0" cy="-7" r="5" fill="#1b2130" />
        </g>
      </g>
    </svg>
  );
}
