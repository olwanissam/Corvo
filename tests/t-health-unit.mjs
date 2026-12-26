/* The server's part of the Health screen, with the pretend model: the log, the profile, the medications taken, the score and the tools. */
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;
const { think } = await import(APP + '/server/mind.ts');
const { runTool } = await import(APP + '/server/tools.ts');
const { store } = await import(APP + '/server/store.ts');
const { health } = await import(APP + '/server/health.ts');
const { activity } = await import(APP + '/server/activity.ts');
const { dayKey } = await import(APP + '/src/core/items.ts');
const { vitality, adherence, gymWeek, weightNow, muscleGlow, dayAfter, weekStart, cardioDays, cardioDayWords, WEEK_DAYS } = await import(APP + '/src/core/vitality.ts');
await Promise.all([store.ready, health.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + detail + ']' : ''));
};
const today = dayKey();
const turn = { origin: 'assistant', heard: '', pages: [] };
const run = (name, input) => runTool(name, input, turn);
const chats = () => requests.filter((r) => r.kind === 'chat');
const stateOf = (body) => body.messages.flatMap((m) => (m.role === 'user' ? m.content : [])).filter((b) => b.type === 'text').map((b) => b.text).join('\n');

console.log('== logging by talking');
let out = await run('log_health', { workout: { muscles: ['triceps', 'chest'] }, cardio: { minutes: 10, speed_kmh: 8.5 } });
let now = health.get();
check('a workout and a run said together are both logged, for today', now.entries.length === 2 && now.entries.every((e) => e.day === today) && !out.is_error, out.content);
check('the muscles are kept in the body map\'s order', JSON.stringify(now.entries.find((e) => e.kind === 'workout').muscles) === '["chest","triceps"]');
check('the model is told what was logged, the week so far and the score', /Logged \[\w+\] .*trained chest and triceps; \[\w+\] .*10 minutes of cardio at 8\.5 km\/h\. This week: 1 of 4 training days\. Vitality \d+ of 100/.test(out.content), out.content);
out = await run('log_health', { workout: { muscles: ['shoulders'] } });
now = health.get();
check('a second workout on the same day adds its muscles to the first', now.entries.filter((e) => e.kind === 'workout').length === 1 && JSON.stringify(now.entries.find((e) => e.kind === 'workout').muscles) === '["chest","shoulders","triceps"]' && /1 of 4/.test(out.content));
await run('log_health', { weight_kg: 82.04 });
await run('log_health', { weight_kg: 81.6 });
now = health.get();
check('a second weight on the same day replaces the first', now.entries.filter((e) => e.kind === 'weight').length === 1 && now.entries.find((e) => e.kind === 'weight').kg === 81.6);
out = await run('log_health', { workout: { muscles: [] }, date: dayAfter(today, -2) });
check('"went to the gym" with no muscles counts as a day, on the day given', !out.is_error && health.get().entries.some((e) => e.kind === 'workout' && e.day === dayAfter(today, -2) && e.muscles.length === 0), out.content);
check('each is in the activity log, by the assistant\'s hand or the screen\'s', activity.list(undefined, 10).filter((e) => e.area === 'health').length >= 5, activity.list(undefined, 3).map((e) => e.text).join(' | '));

console.log('\n== what is refused');
out = await run('log_health', { workout: { muscles: ['wings'] } });
check('a muscle that is not kept, with the ones that are', out.is_error && /Not a muscle group I keep: wings\. Use: chest, shoulders/.test(out.content), out.content);
check('cardio of no length', (await run('log_health', { cardio: { minutes: 0 } })).is_error);
check('a weight that cannot be', (await run('log_health', { weight_kg: 900 })).is_error);
check('a day still to come', (await run('log_health', { weight_kg: 80, date: dayAfter(today, 1) })).is_error);
check('nothing at all', (await run('log_health', {})).is_error);
check('and nothing was logged by any of them', health.get().entries.length === 4, String(health.get().entries.length));

console.log('\n== the profile');
out = await run('set_health_profile', { height_cm: 180, training_days_a_week: 5, conditions: ['Asthma', 'asthma ', 'Hay fever'] });
now = health.get();
check('height, target and conditions are set, a condition given twice kept once', now.profile.heightCm === 180 && now.profile.gymTarget === 5 && now.profile.conditions.join() === 'Asthma,Hay fever' && !out.is_error, JSON.stringify(now.profile));
await run('set_health_profile', { goal_weight_kg: 78 });
await run('set_health_profile', { goal_weight_kg: null });
check('a goal weight is set and cleared again, and the rest is left alone', health.get().profile.goalKg === undefined && health.get().profile.heightCm === 180);
check('a target of no days is refused', (await run('set_health_profile', { training_days_a_week: 0 })).is_error);
await run('set_health_profile', { training_days_a_week: 4, conditions: ['Asthma'] });

console.log('\n== asking, and taking out');
out = await run('get_health', {});
check('get_health gives the profile, weight with BMI, the week, cardio, the score and the entries with ids', /height 180 cm/.test(out.content) && /Weight: 81\.6 kg on .* BMI 25\.2 \(a little over the healthy range\)/.test(out.content) && /Training this week \(from Saturday\): \d of 4 days/.test(out.content) && /Cardio, each day added up .*: 1 day logged; the first, \d{4}-\d\d-\d\d: 10 minutes of running at 8\.5 km\/h, 1\.4 km\./.test(out.content) && /Vitality: \d+ of 100/.test(out.content) && /- \[\w+\] \d{4}-\d\d-\d\d: weighed 81\.6 kg/.test(out.content), out.content.replace(/\n/g, ' / ').slice(0, 400));
const cardioId = health.get().entries.find((e) => e.kind === 'cardio').id;
out = await run('remove_health_entry', { id: cardioId });
check('an entry is taken out by its id', !out.is_error && !health.get().entries.some((e) => e.id === cardioId), out.content);
check('an id that is not there is said to be so', (await run('remove_health_entry', { id: 'nope' })).is_error);
const removal = activity.list(undefined, 5).find((e) => /Removed from the health log/.test(e.text));
const undone = await activity.undo([removal.id]);
check('and Undo in the activity log puts it back', undone.undone.length === 1 && health.get().entries.some((e) => e.id === cardioId), JSON.stringify(undone));

console.log('\n== medications taken');
const pill = store.add({ kind: 'medication', text: 'Vitamin D', time: '09:00' }, 'screen');
const other = store.add({ kind: 'medication', text: 'Iron' }, 'screen');
check('a new medication is counted from today', health.get().since[pill.id] === today && health.get().since[other.id] === today);
store.update(pill.id, { doneOn: today }, 'screen');
check('ticking one is remembered against the day', JSON.stringify(health.get().taken[today]) === JSON.stringify([pill.id]));
let meds = store.list().filter((i) => i.kind === 'medication');
let taken = adherence(health.get(), meds);
check('today counts for the one taken and not yet against the other', taken.find((e) => e.id === pill.id).taken === 1 && taken.find((e) => e.id === pill.id).of === 1 && taken.find((e) => e.id === other.id).of === 0, JSON.stringify(taken.map((e) => [e.name, e.taken, e.of])));
store.update(pill.id, { doneOn: undefined }, 'screen');
check('unticking takes it back', (health.get().taken[today] ?? []).length === 0);

console.log('\n== the arithmetic');
const monday = weekStart(today);
check('the week starts on a Saturday', new Date(monday + 'T12:00').getDay() === 6 && monday <= today && dayAfter(monday, 7) > today);
check('a Tuesday belongs to the week that began the Saturday before, a Saturday begins its own, and a Friday ends one', weekStart('2026-12-22') === '2026-12-19' && weekStart('2026-12-19') === '2026-12-19' && weekStart('2026-12-25') === '2026-12-19' && weekStart('2026-12-26') === '2026-12-26' && weekStart('2027-01-01') === '2026-12-26');
check('its days are named in that order', WEEK_DAYS.join() === 'Saturday,Sunday,Monday,Tuesday,Wednesday,Thursday,Friday');
const made = (entries, profile = {}, taken = {}, since = {}) => ({ profile: { conditions: [], gymTarget: 4, cardioTarget: 2, ...profile }, entries: entries.map((e, i) => ({ id: 'e' + i, ...e })), taken, since });
const ago = (n) => dayAfter(today, -n);
let h = made([]);
check('with nothing logged there is no score', vitality(h, []).score === null && vitality(h, []).parts.every((p) => p.score === null));
/* Four weeks of training exactly on target, cardio twice a week going further each time, a weight in range, and every dose taken. */
const full = [];
for (let d = 27; d >= 0; d--) {
  if (d % 7 < 4) full.push({ day: ago(d), kind: 'workout', muscles: ['chest'] });
  if (d % 7 === 5 || d % 7 === 2) full.push({ day: ago(d), kind: 'cardio', minutes: 10 + (27 - d), speed: 8.5 });
}
full.push({ day: ago(20), kind: 'weight', kg: 76 }, { day: ago(1), kind: 'weight', kg: 75.5 });
const med = { id: 'm1', kind: 'medication', text: 'Pill' };
const everyDay = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [ago(i), ['m1']]));
h = made(full, { heightCm: 178 }, everyDay, { m1: ago(40) });
let v = vitality(h, [med]);
check('everything on target scores 100', v.score === 100 && v.parts.every((p) => p.score === 100), JSON.stringify(v.parts.map((p) => [p.key, p.score])));
h = made(full.filter((e) => e.kind !== 'workout' || Number(e.day.slice(-2)) % 2 === 0), { heightCm: 178 }, everyDay, { m1: ago(40) });
v = vitality(h, [med]);
const training = v.parts.find((p) => p.key === 'training').score;
check('training on half the days asked for scores about half for training, and pulls the whole down', training >= 35 && training <= 65 && v.score < 100 && v.score > 60, training + ' / ' + v.score);
h = made(full, { heightCm: 178 }, Object.fromEntries(Array.from({ length: 7 }, (_, i) => [ago(i * 2), ['m1']])), { m1: ago(40) });
check('a medication taken every other day scores 50 for medication', vitality(h, [med]).parts.find((p) => p.key === 'medication').score === 50);
h = made([{ day: ago(21), kind: 'weight', kg: 86 }, { day: ago(0), kind: 'weight', kg: 85 }], { heightCm: 178 });
let w = vitality(h, []).parts.find((p) => p.key === 'weight');
check('over the healthy range but coming down scores well', w.score >= 80 && /heading towards it/.test(w.why), w.score + ' ' + w.why);
h = made([{ day: ago(21), kind: 'weight', kg: 85 }, { day: ago(0), kind: 'weight', kg: 86 }], { heightCm: 178 });
w = vitality(h, []).parts.find((p) => p.key === 'weight');
check('over it and going up scores badly', w.score <= 20 && /heading away from it/.test(w.why), w.score + ' ' + w.why);
/* The day it was noticed: a run, then a short walk on the treadmill, then the walk to the gym, all on one day. */
const cardioOf = (entries) => vitality(made(entries, { cardioTarget: 3 }), []).parts.find((p) => p.key === 'cardio');
const run10 = { day: ago(0), kind: 'cardio', minutes: 10, speed: 8.5 };
const justRun = cardioOf([run10]).score;
const withShort = cardioOf([run10, { day: ago(0), kind: 'cardio', minutes: 5, note: 'treadmill walk' }]).score;
const withBoth = cardioOf([run10, { day: ago(0), kind: 'cardio', minutes: 5, note: 'treadmill walk' }, { day: ago(0), kind: 'cardio', minutes: 25, note: 'walk to the gym' }]).score;
check('a short walk after a run, and the walk to the gym, leave the cardio score where the run put it', justRun === withShort && withShort === withBoth, [justRun, withShort, withBoth].join(' '));
check('so does a walk whose slow pace was said', cardioOf([run10, { day: ago(0), kind: 'cardio', minutes: 5, speed: 5 }]).score === justRun);
let days = cardioDays(made([run10, { day: ago(0), kind: 'cardio', minutes: 5 }, { day: ago(0), kind: 'cardio', minutes: 25 }]));
check('a day\'s cardio is added up: every minute, and the running in it', days.length === 1 && days[0].minutes === 40 && days[0].runMinutes === 10 && days[0].speed === 8.5 && days[0].km === 1.42 && cardioDayWords(days[0]) === '40 minutes of cardio, 10 of them running at 8.5 km/h, 1.4 km', JSON.stringify(days));
days = cardioDays(made([{ day: ago(0), kind: 'cardio', minutes: 10, speed: 8 }, { day: ago(0), kind: 'cardio', minutes: 10, speed: 10 }]));
check('two runs on one day are one run of their minutes at their average pace', days.length === 1 && days[0].runMinutes === 20 && days[0].speed === 9 && days[0].km === 3 && cardioDayWords(days[0]) === '20 minutes of running at 9 km/h, 3 km', JSON.stringify(days));
const earlier = { day: ago(3), kind: 'cardio', minutes: 10, speed: 8.5 };
const further = cardioOf([earlier, { day: ago(0), kind: 'cardio', minutes: 14, speed: 8.5 }]);
const furtherAndWalk = cardioOf([earlier, { day: ago(1), kind: 'cardio', minutes: 20, note: 'walk' }, { day: ago(0), kind: 'cardio', minutes: 14, speed: 8.5 }, { day: ago(0), kind: 'cardio', minutes: 5, note: 'cool down' }]);
check('a later run that goes further is progress, and a day of only walking in between takes nothing from it', /the runs go 120% of the first day's/.test(further.why) && /the runs go 120% of the first day's/.test(furtherAndWalk.why) && furtherAndWalk.score >= further.score, further.why + ' / ' + furtherAndWalk.why);
const shorter = cardioOf([earlier, { day: ago(0), kind: 'cardio', minutes: 5, speed: 8.5 }]);
check('a later run that is half as long does count against it', shorter.score < further.score && /the runs go 75% of the first day's/.test(shorter.why), shorter.why);
const walks = cardioOf([{ day: ago(3), kind: 'cardio', minutes: 20 }, { day: ago(0), kind: 'cardio', minutes: 30 }]);
check('with no runs at all, the days are compared by their minutes', /the minutes are 125% of the first day's/.test(walks.why), walks.why);
h = made([{ day: ago(0), kind: 'weight', kg: 85 }], {});
check('a weight with no height or goal is not judged', vitality(h, []).parts.find((p) => p.key === 'weight').score === null);
check('the change in weight is over the last four weeks', weightNow(made([{ day: ago(60), kind: 'weight', kg: 90 }, { day: ago(21), kind: 'weight', kg: 86 }, { day: ago(0), kind: 'weight', kg: 85 }])).change.kg === -1);
const glow = muscleGlow(made([{ day: ago(0), kind: 'workout', muscles: ['chest'] }, { day: ago(3), kind: 'workout', muscles: ['quads', 'chest'] }, { day: ago(5), kind: 'workout', muscles: ['lats'] }]));
check('a muscle is lit fully today, fainter after three days, and not at all after five', glow.chest === 1 && Math.abs(glow.quads - 0.4) < 1e-9 && glow.lats === undefined, JSON.stringify(glow));
const wk = gymWeek(made([{ day: monday, kind: 'workout', muscles: [] }, { day: ago(8), kind: 'workout', muscles: [] }]));
check('the week counts only this week\'s days', wk.done === 1 && wk.days[0] === true && wk.target === 4, JSON.stringify(wk));
/* Trained on Friday, Saturday, Monday and Tuesday, read on the Tuesday: Friday was last week's, and the other three are this week's first, third and fourth days. */
const sat = gymWeek(made(['2026-12-18', '2026-12-19', '2026-12-21', '2026-12-22'].map((day) => ({ day, kind: 'workout', muscles: [] }))), '2026-12-22');
check('trained Friday, Saturday, Monday and Tuesday is three days of this week, in the order Saturday, Monday, Tuesday, with today the fourth day', sat.done === 3 && sat.days.map((d) => (d ? 'x' : '.')).join('') === 'x.xx...' && sat.today === 3, JSON.stringify(sat));
check('and on the Friday the same week is still the one counted, with today its last day', gymWeek(made([{ day: '2026-12-19', kind: 'workout', muscles: [] }, { day: '2026-12-25', kind: 'workout', muscles: [] }]), '2026-12-25').days.map((d) => (d ? 'x' : '.')).join('') === 'x.....x' && gymWeek(made([]), '2026-12-25').today === 6);
check('on the Saturday after, a new week begins with nothing in it', gymWeek(made([{ day: '2026-12-25', kind: 'workout', muscles: [] }]), '2026-12-26').done === 0);

console.log('\n== in a conversation');
script.push(tool('log_health', { cardio: { minutes: 12, speed_kmh: 9 } }), text('Logged, nice run.'));
let reply = '';
const events = [];
await think('ran 12 minutes at 9', 'assistant', (d) => (reply += d), { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => events.push(e) });
const first = stateOf(chats().at(-2).body);
check('the model is told how health stands in one line', /Health: \d of 4 training days this week; last weight 81\.6 kg on \d{4}-\d\d-\d\d; vitality \d+ of 100\. get_health has the rest\./.test(first), (first.match(/Health:.*/) ?? ['none'])[0]);
check('and the run it logged is in the log', health.get().entries.filter((e) => e.kind === 'cardio').length === 2 && reply === 'Logged, nice run.');
script.push(tool('show_screen', { screen: 'health', asked: true }), text('Here it is.'));
await think('open my health', 'assistant', () => {}, { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => events.push(e) });
check('"open my health" opens the Health screen', events.some((e) => e.type === 'control' && e.open === 'health'), JSON.stringify(events.filter((e) => e.type === 'control')));
script.push(tool('log_health', { weight_kg: 81 }), text('Noted.'));
await think('I weighed 81 this morning', 'telegram', () => {}, { screen: false });
check('it works from Telegram too', health.get().entries.find((e) => e.kind === 'weight' && e.day === today).kg === 81);

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(0);
