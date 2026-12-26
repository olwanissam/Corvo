/* The standby acts and the thinking sounds, as written: every act starts and ends at rest, nothing in one jumps, and the sounds come when they should. No browser, no model. */
import { register } from 'node:module';

/* The page's files import each other without ".ts", as the bundler lets them. */
register('data:text/javascript,' + encodeURIComponent("export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith('.') && !/\\.\\w+$/.test(s)) return n(s + '.ts', c); throw e; } }"));
const APP = process.env.APP;
const { ACTS, rest, shuffled } = await import(APP + '/src/character/acts.ts');
const { POSES, POSE_KEYS } = await import(APP + '/src/character/expressions.ts');
const { fillersFor } = await import(APP + '/src/voice/fillers.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(detail).slice(0, 500) + ']' : ''));
};
const at = (act, s) => {
  const stage = rest();
  act.play(s, stage);
  return stage;
};
const numbers = (stage) => [...POSE_KEYS.map((k) => stage.pose[k]), stage.gaze.x, stage.gaze.y, stage.gaze.pull, stage.cross, stage.head.x, stage.head.y, stage.head.turn, stage.shoulders, stage.ember, stage.wisp, stage.breath, stage.rings, stage.steam, stage.blow, stage.notes, stage.headphones, ...(stage.hand ? [stage.hand.x, stage.hand.y, stage.hand.turn, stage.hand.follow] : []), ...(stage.fly ? [stage.fly.x, stage.fly.y] : [])];
/* Out of the picture: a hand below it, a fly beyond its edge. */
const handAway = (stage) => !stage.hand || stage.hand.y - 60 > 1150;
const flyAway = (stage) => !stage.fly || stage.fly.x > 1080 || stage.fly.x < -80 || stage.fly.y < -80;
const atRest = (stage) => {
  const idle = POSES.idle;
  const off = POSE_KEYS.filter((k) => Math.abs(stage.pose[k] - idle[k]) > (k === 'browRaise' || k === 'browAsym' || k === 'browTilt' || k === 'headTilt' ? 0.6 : 0.03));
  const wrong = [...off];
  if (Math.abs(stage.head.x) + Math.abs(stage.head.y) + Math.abs(stage.head.turn) > 0.5) wrong.push('head');
  if (Math.abs(stage.shoulders) > 0.5) wrong.push('shoulders');
  if (stage.gaze.pull > 0.03) wrong.push('gaze');
  if (stage.cross > 0.02) wrong.push('cross');
  if (stage.wisp || stage.breath || stage.steam || stage.notes) wrong.push('still giving something off');
  if (stage.ember > 0.02) wrong.push('ember');
  if (stage.headphones > 0.02) wrong.push('headphones');
  if (!handAway(stage)) wrong.push('hand in the picture at y ' + stage.hand.y);
  if (!flyAway(stage)) wrong.push('fly in the picture');
  return wrong;
};

console.log('== the acts');
check('there are seven, each with its own id and a name', ACTS.length === 7 && new Set(ACTS.map((a) => a.id)).size === 7 && ACTS.every((a) => a.name && a.seconds > 3 && a.seconds < 20), ACTS.map((a) => a.id + ' ' + a.seconds).join(', '));
check('a cigarette is among them', ACTS.some((a) => a.id === 'smoke'));
for (const act of ACTS) {
  const begins = atRest(at(act, 0));
  const ends = atRest(at(act, act.seconds));
  check(act.id + ': begins at rest, with nothing of it in the picture', begins.length === 0, begins.join(', '));
  check(act.id + ': ends at rest, with everything put away', ends.length === 0, ends.join(', '));
  let bad = null;
  let jump = null;
  let range = null;
  let before = at(act, 0);
  const frame = 1 / 60;
  for (let s = frame; s <= act.seconds; s += frame) {
    const now = at(act, s);
    if (!bad && numbers(now).some((n) => !Number.isFinite(n))) bad = s.toFixed(2);
    if (!range && (now.pose.lidTop < -0.01 || now.pose.lidTop > 1.01 || now.pose.mouthOpen < -0.01 || now.pose.mouthWidth < 0.2 || now.pose.pupil < 0.5 || now.ember < 0 || now.ember > 1.001 || now.headphones < 0 || now.headphones > 1.001 || now.cross < 0 || now.cross > 1.001 || now.gaze.pull < 0 || now.gaze.pull > 1.001 || Math.abs(now.gaze.x) > 1 || Math.abs(now.gaze.y) > 1))
      range = s.toFixed(2);
    if (!jump) {
      /* In one frame: a hand under 30 units, the head under 3 degrees and 4 units, a lid under a sixth of the eye. */
      if (now.hand && before.hand && Math.hypot(now.hand.x - before.hand.x, now.hand.y - before.hand.y) > 30) jump = 'hand at ' + s.toFixed(2);
      else if (Math.abs(now.head.turn - before.head.turn) > 3 || Math.abs(now.head.y - before.head.y) > 4 || Math.abs(now.head.x - before.head.x) > 4) jump = 'head at ' + s.toFixed(2);
      else if (Math.abs(now.pose.lidTop - before.pose.lidTop) > 0.17 || Math.abs(now.pose.mouthOpen - before.pose.mouthOpen) > 0.3) jump = 'face at ' + s.toFixed(2);
      else if (now.fly && before.fly && !now.fly.landed && !before.fly.landed && Math.hypot(now.fly.x - before.fly.x, now.fly.y - before.fly.y) > 22) jump = 'fly at ' + s.toFixed(2);
      else if (Math.abs(now.headphones - before.headphones) > 0.08) jump = 'headphones at ' + s.toFixed(2);
    }
    before = now;
  }
  check(act.id + ': every number is a number all the way through', bad === null, bad ?? '');
  check(act.id + ': the face and the eyes stay within what can be drawn', range === null, range ?? '');
  check(act.id + ': nothing jumps from one frame to the next', jump === null, jump ?? '');
}

console.log('\n== the cigarette');
const smoke = ACTS.find((a) => a.id === 'smoke');
const samples = [];
for (let s = 0; s <= smoke.seconds; s += 0.05) samples.push([s, at(smoke, s)]);
const lips = samples.filter(([, st]) => st.hand.follow > 0.97);
const drags = lips.reduce((n, [s], i) => n + (i === 0 || s - lips[i - 1][0] > 0.5 ? 1 : 0), 0);
check('it is a cigarette in the hand from start to end', samples.every(([, st]) => st.hand?.item === 'cigarette'));
check('it goes to the lips twice', drags === 2, drags);
check('at the lips the tip burns bright, and it is at the mouth', lips.some(([, st]) => st.ember > 0.95) && lips.every(([, st]) => Math.abs(st.hand.x - 532) < 12 && Math.abs(st.hand.y - 656) < 25));
check('smoke is breathed out only once the cigarette has left the lips', samples.filter(([, st]) => st.breath > 0).length > 20 && samples.filter(([, st]) => st.breath > 0).every(([, st]) => st.hand.follow < 0.2));
check('no smoke rises off the tip while he draws on it', lips.filter(([, st]) => st.ember > 0.95).every(([, st]) => st.wisp < 0.4), Math.max(...lips.filter(([, st]) => st.ember > 0.95).map(([, st]) => st.wisp)));
const rings = samples.map(([, st]) => st.rings);
check('one ring is blown, near the end', rings[0] === 0 && rings.at(-1) === 1 && rings.every((n, i) => i === 0 || n >= rings[i - 1]) && samples.find(([, st]) => st.rings === 1)[0] > smoke.seconds * 0.6);
check('between drags the hand is held where it can be seen', samples.some(([s, st]) => s > 5 && s < 8 && st.hand.follow < 0.05 && st.hand.y < 800 && st.hand.y > 700));

console.log('\n== the others');
const coffee = ACTS.find((a) => a.id === 'coffee');
const sip = [];
for (let s = 0; s <= coffee.seconds; s += 0.05) { const st = at(coffee, s); if (st.hand.follow > 0.97) sip.push(st); }
check('coffee: a mug, and his eyes are shut while he drinks', sip.length > 10 && sip.every((st) => st.hand.item === 'mug') && sip.some((st) => st.pose.lidTop > 0.85));
check('coffee: it steams, and he blows on it before drinking', at(coffee, 2.4).steam > 3 && at(coffee, 2.4).blow > 0.9 && at(coffee, 5).blow === 0);
const yawn = ACTS.find((a) => a.id === 'yawn');
check('yawn: the mouth opens wide and the eyes close', at(yawn, 2.4).pose.mouthOpen > 1.5 && at(yawn, 2.4).pose.lidTop > 0.9 && at(yawn, 2.4).shoulders > 8);
const whistle = ACTS.find((a) => a.id === 'whistle');
check('whistle: pursed lips and notes from the mouth', at(whistle, 3).pose.mouthWidth < 0.35 && at(whistle, 3).notes > 0 && at(whistle, 3).notesFrom === 'mouth' && at(whistle, 8).notes === 0);
const music = ACTS.find((a) => a.id === 'music');
check('music: headphones on, eyes shut, notes from the ears, and the head moves on the beat', at(music, 5).headphones === 1 && at(music, 5).pose.lidTop > 0.8 && at(music, 5).notesFrom === 'ears' && at(music, 5).notes > 0 && new Set([5, 5.1, 5.2, 5.3, 5.4].map((s) => Math.round(at(music, s).head.y))).size > 2);
check('music: the headphones are off again before the end', at(music, 11.5).headphones === 0);
const fly = ACTS.find((a) => a.id === 'fly');
check('fly: it comes in from outside the picture and leaves it again', at(fly, 0).fly.x > 1080 && at(fly, 9.15).fly.x > 1080 && at(fly, 9.5).fly === null);
check('fly: his eyes follow it', at(fly, 2.4).gaze.pull > 0.9 && at(fly, 2.4).gaze.x < -0.1 && at(fly, 1.2).gaze.x > 0.2);
check('fly: on his nose he goes cross-eyed, and not before', at(fly, 6).fly.landed && at(fly, 6).cross > 0.95 && at(fly, 4).cross === 0 && at(fly, 4).fly.landed === false);
const stretch = ACTS.find((a) => a.id === 'stretch');
check('stretch: the head goes to one side and then the other', at(stretch, 1.8).head.turn > 9 && at(stretch, 4).head.turn < -9);

console.log('\n== the order');
let firstAgain = 0;
let incomplete = 0;
for (let i = 0; i < 300; i++) {
  const last = ACTS[i % ACTS.length].id;
  const bag = shuffled(last);
  if (bag[0].id === last) firstAgain++;
  if (bag.length !== ACTS.length || new Set(bag.map((a) => a.id)).size !== ACTS.length) incomplete++;
}
check('a round has every act once', incomplete === 0);
check('a new round never opens with the act just seen', firstAgain === 0);
const orders = new Set(Array.from({ length: 40 }, () => shuffled(null).map((a) => a.id).join()));
check('the order changes from round to round', orders.size > 20, orders.size);

console.log('\n== the thinking sounds');
const fixed = (value) => () => value;
const early = fillersFor('what is on today', fixed(0.1));
check('the first comes a little over a second in, and is a short one', early.length === 3 && early[0].afterMs === 1180 && /^(Hmm|Mm|Um|Let me|One moment|Okay|Right)/.test(early[0].text), JSON.stringify(early));
check('the next comes only after seven seconds more, and the one after that later still', early[1].afterMs - early[0].afterMs >= 7000 && early[2].afterMs - early[1].afterMs >= 12000, JSON.stringify(early.map((f) => f.afterMs)));
check('the later ones say he is still at it, and promise nothing', early.slice(1).every((f) => /Still on it|Bear with me|One more moment|little longer|Hang on/.test(f.text)) && early[1].text !== early[2].text, JSON.stringify(early.map((f) => f.text)));
const none = fillersFor('what is on today', fixed(0.9));
check('now and then a wait gets no first sound at all', none.length === 2 && none[0].afterMs > 8000, JSON.stringify(none));
let repeats = 0;
let lastText = '';
const seen = new Set();
let withFirst = 0;
for (let i = 0; i < 400; i++) {
  const plan = fillersFor('hello');
  if (plan.length === 3) {
    withFirst++;
    if (plan[0].text === lastText) repeats++;
    lastText = plan[0].text;
    seen.add(plan[0].text);
  }
  if (plan.some((f, n) => n > 0 && f.afterMs <= plan[n - 1].afterMs)) repeats += 1000;
}
check('the same sound is never made twice running, and they vary', repeats === 0 && seen.size >= 6, repeats + ' ' + seen.size);
check('about three waits in four get the first sound', withFirst > 250 && withFirst < 350, withFirst);
const arabic = fillersFor('شو الأخبار اليوم', fixed(0.1));
check('a question in Arabic is waited for in Arabic', arabic.every((f) => /[؀-ۿ]/.test(f.text)), JSON.stringify(arabic.map((f) => f.text)));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
