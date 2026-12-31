/* Folding the day's cards and moving them about, in the browser. PART=desk, PART=motion or PART=phone. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 700) + ')' : ''));
};

mkdirSync(V + '/' + COPY + '/data', { recursive: true });
const items = [
  { id: 'mmmm0001', kind: 'medication', text: 'Vitamin D', time: '09:00' },
  { id: 'mmmm0002', kind: 'medication', text: 'Magnesium', time: '21:00' },
  { id: 'tttt0001', kind: 'task', text: 'Renew the library card' },
  { id: 'tttt0002', kind: 'task', text: 'Book the dentist' },
  { id: 'tttt0003', kind: 'task', text: 'Send the signed form' },
  { id: 'tttt0004', kind: 'task', text: 'Buy a guitar strap' },
  { id: 'tttt0005', kind: 'task', text: 'Water the plants' },
  { id: 'tttt0006', kind: 'task', text: 'Sort the bookshelf' },
  { id: 'rrrr0001', kind: 'reminder', text: 'Call the landlord', time: '17:00' },
  { id: 'rrrr0002', kind: 'reminder', text: 'Take the bins out', time: '20:00' },
];
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify(items));
execSync('bash ' + V + '/start-' + (PART === 'corvo' ? 'hands' : 'habits') + '.sh ' + COPY);
await sleep(2500);

const state = (b) =>
  b.q(`(() => { const box = (c) => { const r = c.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) }; };
    return { left: $$('.board-col[data-side=left] .card').map((c) => c.dataset.card), right: $$('.board-col[data-side=right] .card').map((c) => c.dataset.card), row: $$('.board .card').map((c) => c.dataset.card),
      boxes: Object.fromEntries($$('.board .card').map((c) => [c.dataset.card, box(c)])), folded: $$('.card[data-folded]').map((c) => c.dataset.card), folding: $$('.card[data-folding]').length,
      pressed: Object.fromEntries($$('.card .fold').map((f) => [f.dataset.control, f.getAttribute('aria-pressed')])),
      rows: Object.fromEntries($$('.board .card[data-kind]').map((c) => [c.dataset.card, [...c.querySelectorAll('li')].filter((li) => li.getClientRects().length).length])),
      forms: Object.fromEntries($$('.board .card[data-kind]').map((c) => [c.dataset.card, c.querySelector('form')?.getClientRects().length ?? 0])),
      line: (() => { const l = $('.drop-line'); if (!l || getComputedStyle(l).display === 'none') return null; return box(l); })(), arranging: document.body.hasAttribute('data-arranging'), dragging: $('.card[data-dragging]')?.dataset.card ?? null,
      focus: document.activeElement?.className + ':' + (document.activeElement?.closest('.card')?.dataset.card ?? ''),
      layout: localStorage.getItem('companion.cardLayout'), saved: localStorage.getItem('companion.foldedCards'), win: { w: innerWidth, h: innerHeight } }; })()`);
const at = (b, selector) => b.q(`(() => { const r = $(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
const mouse = (b, type, p, extra = {}) => b.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra });
const drag = async (b, from, to, { steps = 10, held, release = true } = {}) => {
  await mouse(b, 'mouseMoved', from);
  await mouse(b, 'mousePressed', from, { button: 'left', clickCount: 1 });
  for (let i = 1; i <= steps; i++) await mouse(b, 'mouseMoved', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }, { button: 'left', buttons: 1 });
  await sleep(60);
  const seen = held ? await held() : null;
  if (release) await mouse(b, 'mouseReleased', to, { button: 'left', clickCount: 1 });
  await sleep(450);
  return seen;
};
const arrow = async (b, key) => {
  const code = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27 }[key];
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
  await sleep(350);
};
const openBoard = async (b, storage = {}) => {
  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }), ...storage });
  await b.press('.toggles button', 'Today');
  await sleep(700);
};

let b;
try {
  if (PART === 'desk' || PART === 'motion') {
    b = await browser({ port: PART === 'desk' ? 9771 : 9772, motion: PART === 'motion' });
    await openBoard(b);
    let s = await state(b);
    check('to begin with the cards stand as they always did', s.left.join() === 'date,medication' && s.right.join() === 'task,reminder', JSON.stringify([s.left, s.right]));
    check('nothing is folded and every list shows', s.folded.length === 0 && s.rows.task === 6 && s.rows.reminder === 2 && s.rows.medication === 2, JSON.stringify(s.rows));
    const open = s.boxes;
    await b.shot('arrange-1-start');

    if (PART === 'desk') {
      /* Folding. */
      await b.press('[data-card=task] .fold');
      await sleep(300);
      s = await state(b);
      check('pressing the name of Tasks folds it down to its heading', s.folded.join() === 'task' && s.boxes.task.h < 60 && s.rows.task === 0 && s.forms.task === 0, JSON.stringify([s.folded, s.boxes.task, s.rows.task]));
      check('and Reminders moves up into the room', s.boxes.reminder.y < open.reminder.y - 100 && s.rows.reminder === 2, JSON.stringify([open.reminder, s.boxes.reminder]));
      check('the fold is a switch that reads as on, with an id of its own', s.pressed['fold-task'] === 'true' && s.pressed['fold-reminder'] === 'false', JSON.stringify(s.pressed));
      check('and is remembered', s.saved === '["task"]', s.saved);
      const count = await b.q("$('[data-card=task] h2').innerText.replace(/\\s+/g, ' ')");
      check('the folded heading still says how many are left', /TASKS.*6 left/i.test(count), count);
      await b.shot('arrange-2-folded');

      await openBoard(b, { 'companion.foldedCards': s.saved });
      s = await state(b);
      check('after a reload it is still folded', s.folded.join() === 'task' && s.boxes.task.h < 60, JSON.stringify([s.folded, s.boxes.task]));
      await b.evaluate(`(() => { const i = document.querySelector('[data-card=reminder] form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'half written'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await b.press('[data-card=reminder] .fold');
      await sleep(250);
      await b.press('[data-card=reminder] .fold');
      await sleep(250);
      const kept = await b.q("$('[data-card=reminder] form input').value");
      check('folding a card and opening it again keeps what was being typed in it', kept === 'half written', kept);
      await b.press('[data-card=task] .fold');
      await sleep(300);
      s = await state(b);
      check('pressing it again opens it', s.folded.length === 0 && s.rows.task === 6 && Math.abs(s.boxes.task.h - open.task.h) <= 2 && s.saved === '[]', JSON.stringify([s.folded, s.boxes.task, open.task, s.saved]));
      check('the date has nothing to fold', (await b.q("$$('[data-card=date] .fold').length")) === 0);

      /* A press that does not travel is only a press. */
      const name = await at(b, '[data-card=reminder] .fold');
      await drag(b, name, { x: name.x + 3, y: name.y + 2 }, { steps: 2 });
      s = await state(b);
      check('a press on the name that barely moves folds the card and moves nothing', s.folded.join() === 'reminder' && s.right.join() === 'task,reminder' && s.layout === null, JSON.stringify([s.folded, s.right, s.layout]));
      await b.press('[data-card=reminder] .fold');
      await sleep(250);

      /* Dragging within a column. */
      const head = await at(b, '[data-card=reminder] h2 > span:not(.grip)');
      const target = { x: head.x, y: open.task.y + 20 };
      const mid = await drag(b, head, target, { held: () => state(b) });
      check('a card in hand is lifted, and a line shows where it would land', mid.dragging === 'reminder' && mid.arranging && mid.line && mid.line.w > 200 && mid.line.h <= 4 && mid.line.y < open.task.y && mid.line.y > open.task.y - 20, JSON.stringify([mid.dragging, mid.arranging, mid.line, open.task]));
      check('while it is held nothing has changed places', mid.right.join() === 'task,reminder');
      s = await state(b);
      check('dropped above Tasks, Reminders stands first on the right', s.right.join() === 'reminder,task' && s.left.join() === 'date,medication' && s.boxes.reminder.y < s.boxes.task.y, JSON.stringify([s.left, s.right, s.boxes]));
      check('the drop did not count as a press of the heading', s.folded.length === 0, JSON.stringify(s.folded));
      check('nothing of the drag is left behind', !s.arranging && s.dragging === null && s.line === null && (await b.q("$$('.drop-line').length")) === 0 && (await b.q("$('[data-card=reminder]').style.transform")) === '');
      check('the new places are remembered', s.layout === JSON.stringify({ left: ['date', 'calendar', 'medication'], right: ['reminder', 'task'] }), s.layout);
      await b.shot('arrange-3-swapped');

      /* Across to the other column, by the name itself. */
      const tasks = await at(b, '[data-card=task] .fold');
      const between = { x: s.boxes.date.x + 150, y: (s.boxes.date.b + s.boxes.medication.y) / 2 + 4 };
      const over = await drag(b, tasks, between, { held: async () => { await b.shot('arrange-4-carrying'); return state(b); } });
      check('carried across, the line is drawn in the left column between the date and Medication', over.line && over.line.x < over.win.w / 2 && Math.abs(over.line.y - (s.boxes.date.b + s.boxes.medication.y) / 2) <= 4, JSON.stringify([over.line, s.boxes.date, s.boxes.medication]));
      s = await state(b);
      check('dropped there, Tasks stands between them', s.left.join() === 'date,task,medication' && s.right.join() === 'reminder' && s.boxes.task.x < s.win.w / 2 && s.boxes.date.b <= s.boxes.task.y && s.boxes.task.b <= s.boxes.medication.y, JSON.stringify([s.left, s.right, s.boxes]));
      check('with its list still in it and nothing folded', s.rows.task === 6 && s.folded.length === 0, JSON.stringify(s.rows));
      const fits = s.boxes.medication.b <= s.win.h && s.boxes.date.y >= 0;
      check('and the column still fits on the screen', fits, JSON.stringify(s.boxes));
      await b.shot('arrange-5-across');

      /* Dropped where it already is, and let go of with Escape. */
      const again = await at(b, '[data-card=task] h2 > span:not(.grip)');
      const same = await drag(b, again, { x: again.x + 30, y: again.y + 40 }, { held: () => state(b) });
      s = await state(b);
      check('held over its own place there is no line, and letting go changes nothing', same.dragging === 'task' && same.line === null && s.left.join() === 'date,task,medication', JSON.stringify([same.line, s.left]));
      const grip = await at(b, '[data-card=task] .grip');
      await drag(b, grip, { x: s.boxes.reminder.x + 120, y: s.boxes.reminder.b + 60 }, { held: async () => { const seen = await state(b); await arrow(b, 'Escape'); return seen; } });
      s = await state(b);
      check('Escape while carrying puts the card back', s.left.join() === 'date,task,medication' && s.right.join() === 'reminder' && !s.arranging && s.dragging === null && (await b.q("$$('.drop-line').length")) === 0, JSON.stringify([s.left, s.right, s.arranging]));

      /* By the grip, to the end of the other column. */
      const grip2 = await at(b, '[data-card=medication] .grip');
      await drag(b, grip2, { x: s.boxes.reminder.x + 120, y: s.boxes.reminder.b + 80 });
      s = await state(b);
      check('by its grip, Medication goes to the end of the right column', s.right.join() === 'reminder,medication' && s.left.join() === 'date,task', JSON.stringify([s.left, s.right]));
      const dateAt = await at(b, '[data-card=date] strong');
      await drag(b, dateAt, { x: s.boxes.reminder.x + 120, y: s.boxes.reminder.y + 10 });
      s = await state(b);
      check('the date is picked up anywhere on it, and can lead the right column', s.right.join() === 'date,reminder,medication' && s.left.join() === 'task', JSON.stringify([s.left, s.right]));
      await drag(b, await at(b, '[data-card=task] .grip'), { x: s.boxes.reminder.x + 120, y: s.boxes.medication.b + 60 });
      s = await state(b);
      check('a column can be emptied', s.left.length === 0 && s.right.join() === 'date,reminder,medication,task', JSON.stringify([s.left, s.right]));
      await b.shot('arrange-6-one-column');
      await drag(b, await at(b, '[data-card=reminder] .grip'), { x: 160, y: 300 }, {});
      s = await state(b);
      check('and filled again by dropping a card on its side of the screen', s.left.join() === 'reminder' && s.right.join() === 'date,medication,task', JSON.stringify([s.left, s.right]));

      /* The keyboard. */
      await b.evaluate("document.querySelector('[data-card=medication] .grip').focus()");
      await arrow(b, 'ArrowUp');
      s = await state(b);
      check('with the grip in focus, the up arrow moves a card up one', s.right.join() === 'medication,date,task' && s.focus === 'grip:medication', JSON.stringify([s.right, s.focus]));
      await arrow(b, 'ArrowDown');
      await arrow(b, 'ArrowDown');
      s = await state(b);
      check('the down arrow moves it down, to the end', s.right.join() === 'date,task,medication' && s.focus === 'grip:medication', JSON.stringify([s.right, s.focus]));
      await arrow(b, 'ArrowDown');
      check('and no further', (await state(b)).right.join() === 'date,task,medication');
      await arrow(b, 'ArrowLeft');
      s = await state(b);
      check('the left arrow takes it across to the left column, and it keeps the keyboard', s.left.includes('medication') && s.right.join() === 'date,task' && s.focus === 'grip:medication', JSON.stringify([s.left, s.right, s.focus]));
      await arrow(b, 'ArrowLeft');
      check('where the left arrow does no more', (await state(b)).left.includes('medication'));
      const label = await b.q("[$('[data-card=medication] .grip').getAttribute('aria-label'), $('[data-card=medication] .grip').getAttribute('role'), $('[data-card=medication] .grip').tabIndex]");
      check('the grip says what it is for', label.join() === 'Move Medication,button,0', label.join());

      /* Cards switched off are not in the way, and come back where they were put. */
      const before = await state(b);
      await b.press('.switches button', 'Tasks');
      await sleep(400);
      s = await state(b);
      check('a card switched off leaves the others where they are', !s.row.includes('task') && s.right.join() === 'date', JSON.stringify(s.row));
      await drag(b, await at(b, '[data-card=date] strong'), { x: 160, y: 60 });
      s = await state(b);
      check('the rest can still be moved', s.left[0] === 'date' && s.right.length === 0, JSON.stringify([s.left, s.right]));
      await b.press('.switches button', 'Tasks');
      await sleep(500);
      s = await state(b);
      check('and switched on again it is back on the side it was left on', s.right.join() === 'task' && s.rows.task === 6, JSON.stringify([s.left, s.right, before.right]));

      /* Kept across a reload, folded cards and all. */
      await b.press('[data-card=task] .fold');
      await sleep(250);
      s = await state(b);
      const want = [s.left.join(), s.right.join()];
      await openBoard(b, { 'companion.cardLayout': s.layout, 'companion.foldedCards': s.saved });
      s = await state(b);
      check('after a reload every card is where it was put, and folded as it was', s.left.join() === want[0] && s.right.join() === want[1] && s.folded.join() === 'task', JSON.stringify([s.left, s.right, s.folded, want]));
      await openBoard(b, { 'companion.cardLayout': '{"left":["task","nonsense","task"],"right":"x"}', 'companion.foldedCards': '{"a":1}' });
      s = await state(b);
      check('a saved layout that makes no sense still gives every card a place', s.left.join() === 'task,date,medication' && s.right.join() === 'reminder' && s.folded.length === 0, JSON.stringify([s.left, s.right, s.folded]));

      /* The rest of the board still works on a moved, folded card. */
      await b.press('[data-card=task] .fold');
      await sleep(250);
      await b.press('[data-card=task] .fold');
      await sleep(250);
      await b.evaluate("document.querySelector('[data-card=task] li input').click()");
      await sleep(400);
      await sleep(1300);
      const ticked = await b.q("[$('[data-card=task] h2').innerText.replace(/\\s+/g, ' '), $('[data-card=task] button.finished')?.textContent ?? '', $$('[data-card=task] li').length]");
      check('ticking a task on a moved card works: it is counted as done and leaves the list', /5 left/.test(ticked[0]) && ticked[1] === '1 done' && ticked[2] === 5, JSON.stringify(ticked));
      check('the task order button is still pressed, not dragged', await b.q("(() => { const o = $('[data-card=task] .order'); o.click(); return o.getAttribute('aria-pressed') !== null; })()"));
    }

    if (PART === 'motion') {
      /* With movement on: the fold is seen going, and ends where it should. */
      const t0 = await b.now();
      await b.press('[data-card=task] .fold');
      await sleep(70);
      const going = await state(b);
      await sleep(500);
      let s = await state(b);
      check('folding down, the card shrinks through the heights between with its list still drawn', going.boxes.task.h < open.task.h && going.boxes.task.h > s.boxes.task.h && going.folding === 1 && going.rows.task > 0, JSON.stringify([open.task.h, going.boxes.task.h, s.boxes.task.h, going.folding, going.rows.task, (await b.now()) - t0]));
      check('and ends as a heading alone', s.boxes.task.h < 60 && s.folding === 0 && s.rows.task === 0, JSON.stringify([s.boxes.task, s.folding, s.rows.task]));
      await b.press('[data-card=task] .fold');
      await sleep(70);
      const opening = await state(b);
      await sleep(500);
      s = await state(b);
      check('opening, it grows back to its full height', opening.boxes.task.h > 40 && opening.boxes.task.h < open.task.h && Math.abs(s.boxes.task.h - open.task.h) <= 2 && s.folding === 0, JSON.stringify([opening.boxes.task.h, s.boxes.task.h, open.task.h]));
      /* Pressed twice quickly, it ends in the right state. */
      await b.press('[data-card=task] .fold');
      await sleep(60);
      await b.press('[data-card=task] .fold');
      await sleep(600);
      s = await state(b);
      check('pressed twice in quick succession it ends open, at full height, with nothing left half done', s.folded.length === 0 && Math.abs(s.boxes.task.h - open.task.h) <= 2 && s.folding === 0, JSON.stringify([s.folded, s.boxes.task.h, s.folding]));

      /* A dropped card glides to its place. */
      const head = await at(b, '[data-card=reminder] h2 > span:not(.grip)');
      await mouse(b, 'mouseMoved', head);
      await mouse(b, 'mousePressed', head, { button: 'left', clickCount: 1 });
      const to = { x: 200, y: open.medication.y + 10 };
      for (let i = 1; i <= 10; i++) await mouse(b, 'mouseMoved', { x: head.x + ((to.x - head.x) * i) / 10, y: head.y + ((to.y - head.y) * i) / 10 }, { button: 'left', buttons: 1 });
      await sleep(80);
      const held = await state(b);
      await mouse(b, 'mouseReleased', to, { button: 'left', clickCount: 1 });
      await sleep(60);
      const flying = await state(b);
      const anims = await b.q("$$('.board .card').map((c) => [c.dataset.card, c.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName ?? 'glide').join('+'), getComputedStyle(c).opacity])");
      await sleep(600);
      s = await state(b);
      check('carried with the pointer, well away from where it stood', Math.abs(held.boxes.reminder.x - open.reminder.x) > 400, JSON.stringify([held.boxes.reminder, open.reminder]));
      check('let go, it lands between the date and Medication', s.left.join() === 'date,reminder,medication' && s.right.join() === 'task', JSON.stringify([s.left, s.right]));
      check('gliding there from where it was let go, not jumping or fading in again', flying.left.join() === 'date,reminder,medication' && Math.abs(flying.boxes.reminder.y - s.boxes.reminder.y) + Math.abs(flying.boxes.reminder.x - s.boxes.reminder.x) > 3 && anims.every((a) => a[2] === '1' && !a[1].includes('card-in')), JSON.stringify([flying.boxes.reminder, s.boxes.reminder, anims]));
      check('and Medication slides down to make room', flying.boxes.medication.y < s.boxes.medication.y && s.boxes.medication.y > open.medication.y + 50, JSON.stringify([open.medication, flying.boxes.medication, s.boxes.medication]));
      await b.shot('arrange-7-motion');
    }
  }

  if (PART === 'corvo') {
    /* The assistant's own hand: folding a card when asked, and opening one to show what is in it. */
    b = await browser({ port: 9774 });
    await openBoard(b);
    const seen = () => JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
    const done = async (words) => { await b.type(words); for (let i = 0; i < 60; i++) { await sleep(200); const v = await b.view(); if (v.heard === words && v.said && !v.caption) break; } await sleep(500); };
    await done('see today-task');
    check('he is told of the fold as a switch he can work', /fold-task: toggle "Fold Tasks away", set to "off"/.test(seen().given), seen().given);
    await done('press fold-task=on');
    let s = await state(b);
    check('asked to fold Tasks, he folds it', s.folded.join() === 'task' && s.boxes.task.h < 60 && s.saved === '["task"]', JSON.stringify([s.folded, s.boxes.task, s.saved]));
    await done('press fold-task=on');
    check('asked again, it stays folded', (await state(b)).folded.join() === 'task');
    await done('point today tttt0003');
    await sleep(900);
    s = await state(b);
    const lit = await b.q("$$('[data-spot=true]').map((e) => [e.dataset.id, e.getClientRects().length])");
    check('when he points out a task inside the folded card, the card opens and the task is lit', s.folded.length === 0 && s.rows.task === 6 && lit.length === 1 && lit[0][0] === 'tttt0003' && lit[0][1] > 0, JSON.stringify([s.folded, s.rows, lit]));
    await done('press fold-reminder=on');
    await done('point today today-reminder');
    await sleep(900);
    s = await state(b);
    check('asked to show a folded card itself, he opens it: its heading alone would show nothing of what was asked for', s.folded.length === 0 && s.rows.reminder === 2, JSON.stringify([s.folded, s.rows]));
    await done('press fold-reminder=on');
    check('he can fold it down again', (await state(b)).folded.join() === 'reminder');
    await done('press fold-reminder=off');
    check('and open it with its own switch', (await state(b)).folded.length === 0);
  }

  if (PART === 'phone') {
    b = await browser({ port: 9773, width: 420, height: 880 });
    await openBoard(b);
    let s = await state(b);
    const open = s.boxes;
    check('on a narrow screen the cards are one row in the same order', s.row.join() === 'date,medication,task,reminder' && new Set(Object.values(s.boxes).map((box) => box.y)).size === 1, JSON.stringify([s.row, s.boxes]));
    await b.shot('arrange-phone-1');
    await b.press('[data-card=medication] .fold');
    await sleep(300);
    s = await state(b);
    check('a folded card is only as wide as its heading, so the next one comes into view', s.boxes.medication.w < open.medication.w - 80 && s.boxes.medication.h < 60 && s.boxes.task.x < open.task.x - 80, JSON.stringify([open.medication, s.boxes.medication, open.task, s.boxes.task]));
    const head = await b.q("(() => { const c = $('[data-card=medication]'), h = c.querySelector('h2'); return { over: Math.round(c.querySelector('.grip').getBoundingClientRect().right - c.getBoundingClientRect().right), under: Math.round(c.querySelector('.fold').getBoundingClientRect().left - c.getBoundingClientRect().left), lines: Math.round(h.getBoundingClientRect().height), text: h.innerText.replace(/\\s+/g, ' ') }; })()");
    check('with its heading whole, on one line', head.over <= 0 && head.under >= 0 && head.lines < 30 && /MEDICATION.*2 left/i.test(head.text), JSON.stringify(head));
    await b.shot('arrange-phone-2');
    await b.press('[data-card=medication] .fold');
    await sleep(300);

    /* The arrow keys follow the row. */
    await b.evaluate("document.querySelector('[data-card=date] .grip').focus()");
    await arrow(b, 'ArrowRight');
    s = await state(b);
    check('the right arrow moves a card along the row', s.row.join() === 'medication,date,task,reminder' && s.focus === 'grip:date', JSON.stringify([s.row, s.focus]));
    await arrow(b, 'ArrowRight');
    s = await state(b);
    check('past the end of one column into the other', s.row.join() === 'medication,task,date,reminder' && s.right.join() === 'task,date,reminder', JSON.stringify([s.row, s.left, s.right]));
    await arrow(b, 'ArrowLeft');
    await arrow(b, 'ArrowLeft');
    await arrow(b, 'ArrowLeft');
    s = await state(b);
    check('and the left arrow brings it back to the front', s.row.join() === 'date,medication,task,reminder', JSON.stringify([s.row, s.left, s.right]));
    await arrow(b, 'ArrowUp');
    check('up and down do nothing in a row', (await state(b)).row.join() === 'date,medication,task,reminder');

    /* Dragging along the row, which creeps along under a card held at its end. */
    await b.evaluate("document.querySelector('.board').scrollLeft = 0");
    await sleep(300);
    const grip = await at(b, '[data-card=date] .grip');
    const edge = { x: s.win.w - 15, y: grip.y + 30 };
    const seen = await drag(b, grip, edge, { held: async () => { await sleep(1500); await b.shot('arrange-phone-3'); return { ...(await state(b)), scroll: await b.q("$('.board').scrollLeft") }; } });
    s = await state(b);
    check('held at the end of the row, the row creeps along under the card', seen.scroll > 150 && seen.dragging === 'date', JSON.stringify([seen.scroll, seen.dragging]));
    check('and the card keeps to the row, under the pointer', Math.abs(seen.boxes.date.y - open.date.y) <= 2 && seen.boxes.date.r > 300, JSON.stringify([seen.boxes.date, open.date]));
    check('dropped there, the date has moved along the row', s.row[0] !== 'date' && s.row.includes('date'), JSON.stringify(s.row));
  }

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
