/* The loudness his mouth follows: how a clip is measured, and what is answered moment by moment while clips play. APP names the copy of the app. */
const APP = process.env.APP;
const { levelsOf, loudness } = await import(APP + '/src/voice/loudness.ts');

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);

const RATE = 24000;
/** A clip made of parts: [seconds, loudness of a 180 Hz tone]. */
const clip = (parts, scale = 1) => {
  const samples = new Float32Array(Math.round(parts.reduce((sum, [seconds]) => sum + seconds, 0) * RATE));
  let at = 0;
  for (const [seconds, loud] of parts) {
    const n = Math.round(seconds * RATE);
    for (let i = 0; i < n; i++) samples[at + i] = Math.sin((i / RATE) * 2 * Math.PI * 180) * loud * scale;
    at += n;
  }
  return { sampleRate: RATE, length: samples.length, getChannelData: () => samples };
};
const mean = (levels, from, to) => {
  const part = Array.from(levels.slice(Math.round(from * 100), Math.round(to * 100)));
  return part.reduce((sum, level) => sum + level, 0) / part.length;
};
const round = (n) => Math.round(n * 100) / 100;

section('measuring a clip');
/* Loud, a pause, quiet, a breath, loud again. */
const SHAPE = [[0.5, 0.5], [0.5, 0], [0.5, 0.15], [0.5, 0.02], [0.5, 0.5]];
const voice = clip(SHAPE);
const levels = levelsOf(voice);
check('one level for every hundredth of a second', levels.length === 250, levels.length);
check('the loud sounds are at the top', mean(levels, 0.05, 0.45) > 0.95 && mean(levels, 2.05, 2.45) > 0.95, [round(mean(levels, 0.05, 0.45)), round(mean(levels, 2.05, 2.45))]);
check('a pause is nothing at all', mean(levels, 0.55, 0.95) === 0, mean(levels, 0.55, 0.95));
check('a quieter sound opens the mouth part of the way, and more than its share of the loudness', mean(levels, 1.05, 1.45) > 0.3 && mean(levels, 1.05, 1.45) < 0.8, round(mean(levels, 1.05, 1.45)));
check('breath and room noise count as a pause', mean(levels, 1.55, 1.95) === 0, mean(levels, 1.55, 1.95));
check('no level is outside 0 to 1', levels.every((level) => level >= 0 && level <= 1));

const whisper = levelsOf(clip(SHAPE, 0.05));
check('a quiet voice opens the mouth as far as a loud one', Math.abs(mean(whisper, 0.05, 0.45) - mean(levels, 0.05, 0.45)) < 0.01 && Math.abs(mean(whisper, 1.05, 1.45) - mean(levels, 1.05, 1.45)) < 0.01, [round(mean(whisper, 0.05, 0.45)), round(mean(whisper, 1.05, 1.45))]);

const clicked = clip(SHAPE);
clicked.getChannelData().fill(1, RATE * 0.7, RATE * 0.71);
const withClick = levelsOf(clicked);
check('one click does not flatten the rest', mean(withClick, 0.05, 0.45) > 0.95 && mean(withClick, 1.05, 1.45) > 0.3, [round(mean(withClick, 0.05, 0.45)), round(mean(withClick, 1.05, 1.45))]);

check('a silent clip is a pause throughout', levelsOf(clip([[1, 0]])).every((level) => level === 0) && levelsOf(clip([[1, 0.0005]])).every((level) => level === 0));
check('an empty clip gives no levels and no error', levelsOf(clip([])).length === 0);
const short = levelsOf(clip([[0.004, 0.5]]));
check('a clip shorter than one step still has its level', short.length === 1 && short[0] > 0.9, Array.from(short));

section('while clips play');
check('with nothing played yet there is nothing to go by', loudness.at(performance.now()) === null);
const now = performance.now();
const cut = loudness.begin(voice, now + 100);
check('before the clip reaches the ears the mouth is shut', loudness.at(now) === 0 && loudness.at(now + 90) === 0, [loudness.at(now), loudness.at(now + 90)]);
check('it is open on the loud sound', loudness.at(now + 100 + 250) > 0.95, loudness.at(now + 350));
check('shut in the pause', loudness.at(now + 100 + 750) === 0);
check('part open on the quiet sound', loudness.at(now + 100 + 1250) > 0.3 && loudness.at(now + 100 + 1250) < 0.8, round(loudness.at(now + 100 + 1250)));
check('and shut once the clip is over', loudness.at(now + 100 + 2600) === 0 && loudness.at(now + 100 + 60000) === 0);

/* With a long delay the next clip is handed over while the last one is still being heard. */
const first = clip([[1, 0.5]]);
const second = clip([[0.3, 0], [0.7, 0.5]]);
const base = performance.now();
loudness.begin(first, base - 700);
loudness.begin(second, base + 300);
check('the end of one clip is still followed after the next is handed over', loudness.at(base + 200) > 0.95, loudness.at(base + 200));
check('and the next is followed from the moment it is heard', loudness.at(base + 400) === 0 && loudness.at(base + 700) > 0.95, [loudness.at(base + 400), loudness.at(base + 700)]);

const later = performance.now();
const stop = loudness.begin(voice, later);
check('a clip is followed', loudness.at(later + 250) > 0.95);
stop();
check('cut short, the mouth shuts at once', loudness.at(later + 250) === 0);
cut();
check('an old clip being cut changes nothing', loudness.at(later + 250) === 0);

loudness.begin(voice, performance.now());
loudness.unknown();
check('when the words are said some other way there is nothing to go by again', loudness.at(performance.now() + 250) === null);
loudness.begin(voice, performance.now());
check('and a clip after that is followed again', loudness.at(performance.now() + 250) > 0.95);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
