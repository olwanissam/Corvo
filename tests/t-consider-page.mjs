/* The To consider board in the browser, with a pretend model and made-up ideas. PART=desk, talk or phone. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const day = (daysAgo) => iso(daysAgo).slice(0, 10);
const SEEN = V + '/seen-' + COPY + '.json';
const seen = () => JSON.parse(readFileSync(SEEN, 'utf8'));

const blank = { what: '', why: '', questions: [], decisions: [], notes: [], phases: [], tasks: [], links: [] };
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify([{ id: 'tk000001', kind: 'task', text: 'Ask the market what a pitch costs' }, { id: 'tk000002', kind: 'task', text: 'Bake a trial batch of forty loaves' }, { id: 'tk000009', kind: 'task', text: 'Call the bank' }]));
writeFileSync(
  V + '/' + COPY + '/data/thoughts.json',
  JSON.stringify([
    { ...blank, id: 'aaaa0001', title: 'A weekend bread stall', stage: 'project', what: 'A weekend stall selling sourdough and flatbread at the local market, run by one person.', why: 'It would test whether baking could pay before any shop is rented.', questions: ['What does a market pitch cost?'], decisions: [{ on: day(9), text: 'Start with two kinds of bread only.' }], phases: ['Research', 'Trial', 'Review'], tasks: [{ id: 'tk000001', text: 'Ask the market what a pitch costs', phase: 'Research' }, { id: 'tk000007', text: 'Price flour for a month', phase: 'Research', doneOn: day(2) }, { id: 'tk000002', text: 'Bake a trial batch of forty loaves', phase: 'Trial' }], links: [{ to: 'aaaa0003', how: 'the same customers' }], savedAt: iso(30), touchedAt: iso(2) },
    { ...blank, id: 'aaaa0002', title: 'Write a short guide to moving abroad as a student', stage: 'exploring', what: 'A plain guide for students moving country for a degree.', questions: ['Who is it for, exactly?'], savedAt: iso(40), touchedAt: iso(12) },
    { ...blank, id: 'aaaa0003', title: 'A bread subscription for the building', stage: 'seed', notes: [{ on: day(25), text: 'Neighbours keep asking for loaves.' }], savedAt: iso(25), touchedAt: iso(25) },
    { ...blank, id: 'aaaa0004', title: 'Learn to repair bicycles', stage: 'shaped', what: 'A course of six evenings at the workshop in town.', why: 'To stop paying for small repairs.', savedAt: iso(60), touchedAt: iso(20) },
    { ...blank, id: 'aaaa0005', title: 'A podcast about small trades', stage: 'dropped', dropped: 'No time for it this year.', savedAt: iso(90), touchedAt: iso(50) },
  ]),
);
writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-consider.sh ' + COPY);
await sleep(2500);

const board = (b) =>
  b.q(`(() => { const d = $('.consider:not([data-leaving])'); if (!d) return null; return { view: d.dataset.view, count: d.querySelector('header .spacer').textContent, groups: [...d.querySelectorAll('.history-body > section')].map((s) => ({ stage: s.dataset.stage, name: s.querySelector('h3').childNodes[0].textContent.trim(), ideas: [...s.querySelectorAll('details')].map((e) => ({ id: e.dataset.id, title: e.querySelector('summary strong').textContent, standing: e.querySelector('summary span')?.textContent ?? '', open: e.open, loaded: e.hasAttribute('data-loaded') })) })) }; })()`);
const idea = async (id) => (await api('/api/thoughts')).find((t) => t.id === id);
const fill = (b, selector, value, then) =>
  b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.focus(); Object.getOwnPropertyDescriptor(i.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(String(value))}); i.dispatchEvent(new Event('input', { bubbles: true })); ${then === 'blur' ? "if (document.activeElement === i) i.blur(); else i.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));" : then === 'submit' ? 'i.form.requestSubmit();' : ''} })()`);
const choose = (b, selector, value) => b.evaluate(`(() => { const s = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(String(value))}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const click = (b, selector, text) => b.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => ${text ? 'e.textContent.trim().startsWith(' + JSON.stringify(text) + ')' : 'true'}).click()`);
/* A real press, on something first brought into view. */
const tap = async (b, selector, text) => {
  await b.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => ${text ? 'e.textContent.trim().startsWith(' + JSON.stringify(text) + ')' : 'true'})?.scrollIntoView({ block: 'center' })`);
  await sleep(250);
  await b.press(selector, text);
};
const openIdea = async (b, id) => { await b.evaluate(`(() => { const d = document.querySelector('.consider [data-id="${id}"]'); d.open = true; d.scrollIntoView({ block: 'start' }); })()`); await sleep(350); };
const openBoard = async (b) => { await b.press('.more > button'); await sleep(350); await b.press('.menu button', 'To consider'); await sleep(700); };
const answered = async (b, words) => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
const side = (b) =>
  b.q(`(() => { const p = $('.side .discussing'); if (!p) return null; const r = $('.side').getBoundingClientRect(); return { title: p.querySelector('h3').textContent, text: p.innerText.replace(/\\s+/g, ' '), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), tall: innerHeight }; })()`);
const snap = (b) =>
  b.q(`(() => { const lit = document.querySelector('[data-spot=tour]'); const front = [...document.querySelectorAll('.history:not([data-leaving])')].at(-1); let box = lit?.parentElement; while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement; const r = lit?.getBoundingClientRect(); const frame = (box ?? document.documentElement).getBoundingClientRect(); const bubble = document.querySelector('.bubble');
    return { lit: lit?.dataset.id ?? null, seen: r ? Math.round((Math.min(r.bottom, frame.bottom, innerHeight) - Math.max(r.top, frame.top, 0)) / Math.min(r.height, Math.min(frame.height, innerHeight)) * 100) : null, place: document.querySelector('.tour-bar:not([data-leaving]) .tour-place')?.innerText ?? null, caption: bubble && !bubble.hidden ? bubble.textContent || null : null, screen: front ? front.className : 'none' }; })()`);
const numberSpoken = (caption) => (caption && /Number (\d+) is/.test(caption) ? Number(/Number (\d+) is/.exec(caption)[1]) : null);
const say = async (b, words) => { for (let i = 0; i < 150 && !(await b.view()).live; i++) await sleep(100); return b.t('__t.say(' + JSON.stringify(words) + ')'); };

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9741, motion: false });
    await b.open();

    console.log('== the board');
    await b.press('.more > button');
    await sleep(350);
    const menu = await b.q("$$('.menu button').map((e) => e.textContent.trim())");
    check('the menu has To consider, and the old Ideas board is now Corvo\'s ideas', menu.some((m) => m.startsWith('To consider')) && menu.some((m) => m.startsWith("Corvo's ideas")) && !menu.some((m) => /^Ideas/.test(m)), menu.join(' | '));
    await b.press('.menu button', 'To consider');
    await sleep(700);
    let v = await board(b);
    check('it opens as a list, the furthest along first, with the dropped last', v?.view === 'list' && v.groups.map((g) => g.stage).join() === 'project,shaped,exploring,seed,dropped' && v.groups.every((g) => g.ideas.length === 1), JSON.stringify(v?.groups.map((g) => [g.stage, g.ideas.length])));
    check('the count leaves the dropped out', v.count === '4 ideas', v.count);
    const first = v.groups[0].ideas[0];
    check('a project says how far its plan is and when it was last touched', first.id === 'aaaa0001' && /1 of 3 tasks done · Research · touched 2 days ago/.test(first.standing), JSON.stringify(first));
    check('nothing is open to begin with', v.groups.every((g) => g.ideas.every((i) => !i.open)));
    await b.shot('consider-desk-list');

    console.log('\n== adding a seed');
    await fill(b, '.consider .memory-add input', 'Teach a bread class on Sundays', 'submit');
    await sleep(700);
    v = await board(b);
    const seeds = v.groups.find((g) => g.stage === 'seed').ideas;
    const made = (await api('/api/thoughts')).find((t) => t.title === 'Teach a bread class on Sundays');
    check('a line typed at the bottom becomes a seed', made?.stage === 'seed' && seeds.some((i) => i.id === made.id) && v.count === '5 ideas', JSON.stringify(seeds));
    check('and the box is emptied for the next', (await b.q("$('.consider .memory-add input').value")) === '');
    await fill(b, '.consider .memory-add input', 'teach a bread class on sundays', 'submit');
    await sleep(600);
    const problem = await b.q("$('.consider .history-panel > .problem')?.textContent ?? null");
    check('the same line again is refused, in words', /already on the board/.test(problem ?? '') && (await api('/api/thoughts')).filter((t) => /bread class/i.test(t.title)).length === 1, String(problem));

    console.log('\n== writing its page');
    await openIdea(b, made.id);
    await fill(b, `.consider [data-id="${made.id}"] .passage textarea`, 'Four people at my table, two hours, one loaf each to take home.', 'blur');
    await sleep(700);
    let t = await idea(made.id);
    v = await board(b);
    check('writing what it is saves on leaving the box, and moves the seed to exploring', t.what.startsWith('Four people') && t.stage === 'exploring' && v.groups.find((g) => g.stage === 'exploring').ideas.some((i) => i.id === made.id && i.open), t.stage);
    await fill(b, `.consider [data-id="${made.id}"] section[aria-label="Open questions"] input`, 'What would people pay?', 'submit');
    await sleep(500);
    await fill(b, `.consider [data-id="${made.id}"] section[aria-label="Decisions"] input`, 'Sundays only.', 'submit');
    await sleep(500);
    t = await idea(made.id);
    check('a question and a decision are added from the page', t.questions.join() === 'What would people pay?' && t.decisions.length === 1 && t.decisions[0].text === 'Sundays only.' && t.decisions[0].on === day(0), JSON.stringify([t.questions, t.decisions]));
    await click(b, `.consider [data-id="${made.id}"] section[aria-label="Open questions"] li button`);
    await sleep(500);
    check('and a question is taken off', (await idea(made.id)).questions.length === 0);
    await choose(b, `.consider [data-id="${made.id}"] .bar select`, 'shaped');
    await sleep(600);
    v = await board(b);
    check('its stage is set from the page, and it moves to that group still open', (await idea(made.id)).stage === 'shaped' && v.groups.find((g) => g.stage === 'shaped').ideas.some((i) => i.id === made.id && i.open), JSON.stringify(v.groups.find((g) => g.stage === 'shaped')));

    console.log('\n== a plan');
    await fill(b, `.consider [data-id="${made.id}"] .plan input:not(.phase-name)`, 'Ask two friends to be the first class');
    await fill(b, `.consider [data-id="${made.id}"] .plan .phase-name`, 'Try it', 'submit');
    await sleep(800);
    t = await idea(made.id);
    let items = await api('/api/items');
    check('the first step makes it a project, and the step is a task on the board', t.stage === 'project' && t.tasks.length === 1 && t.tasks[0].phase === 'Try it' && items.some((i) => i.id === t.tasks[0].id && i.kind === 'task' && i.text === 'Ask two friends to be the first class'), JSON.stringify(t.tasks));
    await click(b, `.consider [data-id="${made.id}"] .plan li input[type=checkbox]`);
    await sleep(800);
    t = await idea(made.id);
    v = await board(b);
    check('ticking it on the page ticks the task, and the plan shows it done', t.tasks[0].doneOn === day(0) && (await api('/api/items')).find((i) => i.id === t.tasks[0].id)?.doneOn === day(0) && /1 of 1 tasks done/.test(v.groups[0].ideas.find((i) => i.id === made.id)?.standing ?? ''), JSON.stringify(v.groups[0].ideas));
    await openIdea(b, 'aaaa0001');
    const plan = await b.q(`$$('.consider [data-id=aaaa0001] .plan .phase').map((p) => ({ name: p.querySelector('h5').childNodes[0].textContent, tasks: [...p.querySelectorAll('li')].map((li) => ({ text: li.textContent.replace('×', '').trim(), done: li.dataset.done === 'true', can: !li.querySelector('input').disabled })) }))`);
    check('a plan is laid out by phase, with what is done struck', plan.map((p) => p.name + ':' + p.tasks.length).join() === 'Research:2,Trial:1,Review:0' && plan[0].tasks[1].done && !plan[0].tasks[0].done, JSON.stringify(plan));
    check('a finished task the board has let go of is shown done and cannot be unticked', plan[0].tasks[1].can === false && plan[0].tasks[0].can === true);
    await api('/api/items/tk000001', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doneOn: day(0) }) });
    await sleep(800);
    v = await board(b);
    check('a task ticked elsewhere shows here at once', /2 of 3 tasks done · Trial/.test(v.groups[0].ideas.find((i) => i.id === 'aaaa0001').standing), v.groups[0].ideas.find((i) => i.id === 'aaaa0001').standing);
    await b.shot('consider-desk-page');

    console.log('\n== related ideas');
    const rel = await b.q("$$('.consider [data-id=aaaa0001] .related li').map((li) => li.textContent.trim())");
    check('what an idea is tied to is on its page, with how', rel.length === 1 && /A bread subscription for the building/.test(rel[0]) && /the same customers/.test(rel[0]), rel.join(' | '));
    await choose(b, '.consider [data-id=aaaa0001] .related select', made.id);
    await fill(b, '.consider [data-id=aaaa0001] .related input', 'the class would sell the bread', 'submit');
    await sleep(700);
    check('another is tied from the page', (await idea('aaaa0001')).links.some((l) => l.to === made.id && l.how === 'the class would sell the bread'));
    await click(b, '.consider [data-id=aaaa0001] .related .chip', 'A bread subscription');
    await sleep(900);
    const went = await b.q("(() => { const e = $('.consider [data-id=aaaa0003]'); return { open: e.open, lit: e.dataset.spot ?? null }; })()");
    check('pressing a related idea goes to it', went.open && went.lit !== null, JSON.stringify(went));

    console.log('\n== the map');
    await b.press('.consider .views button', 'Map');
    await sleep(800);
    let map = await b.q(`(() => { const s = $('.consider .map svg').getBoundingClientRect(); return { view: $('.consider').dataset.view, dots: $$('.consider .map .dot').map((d) => { const r = d.querySelector('.body').getBoundingClientRect(); const all = d.getBoundingClientRect(); return { id: d.dataset.idea, stage: d.dataset.stage, label: d.getAttribute('aria-label'), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), inside: all.left >= s.left - 1 && all.right <= s.right + 1 && all.top >= s.top - 1 && all.bottom <= s.bottom + 1, ring: Boolean(d.querySelector('.done')) }; }), ties: $$('.consider .map .tie').map((t) => t.querySelector('text')?.textContent ?? ''), told: $$('.consider .map .tie title').map((t) => t.textContent), legend: $$('.consider .legend li').map((l) => l.textContent) }; })()`);
    check('the map draws a dot for each idea still alive, coloured by stage', map.view === 'map' && map.dots.length === 5 && !map.dots.some((d) => d.id === 'aaaa0005') && map.legend.join() === 'Seed,Exploring,Shaped,Project', JSON.stringify(map.dots.map((d) => [d.id, d.stage])));
    check('with a line for each tie, saying how in as many words as fit along it', map.ties.length === 2 && map.told.includes('the same customers') && map.told.includes('the class would sell the bread') && map.ties.every((t) => t.length >= 8 && t.startsWith('the ')), map.ties.join(' | '));
    check('every name fits inside the map', map.dots.every((d) => d.inside), JSON.stringify(map.dots.filter((d) => !d.inside)));
    const dist = (a, c) => Math.hypot(map.dots.find((d) => d.id === a).x - map.dots.find((d) => d.id === c).x, map.dots.find((d) => d.id === a).y - map.dots.find((d) => d.id === c).y);
    const apart = Math.min(...map.dots.flatMap((d, i) => map.dots.slice(i + 1).map((e) => Math.hypot(d.x - e.x, d.y - e.y))));
    check('no two ideas sit on top of each other, and tied ones sit closer than untied', apart >= 80 && dist('aaaa0001', 'aaaa0003') < dist('aaaa0003', 'aaaa0004') && dist('aaaa0001', made.id) < dist(made.id, 'aaaa0002'), 'closest ' + Math.round(apart) + ', tied ' + Math.round(dist('aaaa0001', 'aaaa0003')) + ' and ' + Math.round(dist('aaaa0001', made.id)));
    check('a project wears a ring for its plan, and says so to a screen reader', map.dots.find((d) => d.id === 'aaaa0001').ring && !map.dots.find((d) => d.id === 'aaaa0002').ring && /^A weekend bread stall: Project, 2 of 3 tasks done · Trial · touched/.test(map.dots.find((d) => d.id === 'aaaa0001').label), map.dots.find((d) => d.id === 'aaaa0001').label);
    await b.shot('consider-desk-map');
    await tap(b, '.consider .map [data-idea=aaaa0004] .body');
    await sleep(400);
    let card = await b.q("(() => { const c = $('.consider .picked'); return c && { title: c.querySelector('h3').textContent, text: c.innerText.replace(/\\s+/g, ' '), buttons: [...c.querySelectorAll('.ends button')].map((x) => x.textContent.trim()) }; })()");
    check('picking an idea shows where it stands', card?.title === 'Learn to repair bicycles' && /Shaped · touched/.test(card.text) && /A course of six evenings/.test(card.text) && card.buttons.join() === 'Relate to another,Open its page,Discuss', JSON.stringify(card));
    await tap(b, '.consider .picked .ends button', 'Relate to another');
    await sleep(300);
    check('"relate to another" then asks for the other one', (await b.q("$('.consider .picked .ends button').textContent")) === 'Now pick the other idea');
    await tap(b, '.consider .map [data-idea=aaaa0002] .body');
    await sleep(900);
    map.ties = await b.q("$$('.consider .map .tie').length");
    check('and picking it ties the two, with a new line on the map', map.ties === 3 && (await idea('aaaa0004')).links.some((l) => l.to === 'aaaa0002'), String(map.ties));
    card = await b.q("(() => { const c = $('.consider .picked'); return c && { title: c.querySelector('h3').textContent, related: [...c.querySelectorAll('li')].map((x) => x.textContent.trim()) }; })()");
    check('the first idea stays picked and lists the new relation', card?.title === 'Learn to repair bicycles' && card.related.some((r) => r.startsWith('Write a short guide')), JSON.stringify(card));
    await b.evaluate("document.querySelector('.consider .map [data-idea=aaaa0003]').focus()");
    await b.key('Enter');
    await sleep(400);
    check('the map works from the keyboard too', (await b.q("$('.consider .picked h3').textContent")) === 'A bread subscription for the building');
    await tap(b, '.consider .picked .ends button', 'Open its page');
    await sleep(900);
    v = await board(b);
    check('"open its page" goes back to the list with that idea open', v.view === 'list' && v.groups.find((g) => g.stage === 'seed').ideas.find((i) => i.id === 'aaaa0003')?.open === true);

    console.log('\n== dropping and removing');
    await choose(b, '.consider [data-id=aaaa0003] .bar select', 'dropped');
    await sleep(700);
    v = await board(b);
    check('an idea is dropped from its page and joins the dropped', (await idea('aaaa0003')).stage === 'dropped' && v.groups.find((g) => g.stage === 'dropped').ideas.length === 2 && v.count === '4 ideas', v.count);
    await fill(b, '.consider [data-id=aaaa0003] .bar + .passage input', 'The stall comes first.', 'blur');
    await sleep(600);
    check('with the reason kept', (await idea('aaaa0003')).dropped === 'The stall comes first.');
    await openIdea(b, 'aaaa0005');
    await click(b, '.consider [data-id=aaaa0005] .ends .quiet');
    await sleep(900);
    check('one can be removed for good', (await idea('aaaa0005')) === undefined && !(await board(b)).groups.some((g) => g.ideas.some((i) => i.id === 'aaaa0005')));
    const log = (await api('/api/activity')).map((e) => e.text);
    check('what was done here is in the activity log', log.some((x) => /Put the idea "Teach a bread class on Sundays" on the To consider board/.test(x)) && log.some((x) => /Removed the idea "A podcast about small trades"/.test(x)) && log.some((x) => /dropped it/.test(x)), log.slice(0, 5).join(' | '));

    console.log('\n== discussing one');
    await openIdea(b, 'aaaa0001');
    await click(b, '.consider [data-id=aaaa0001] .ends .go');
    let view = await b.view();
    let asked = '';
    for (let i = 0; i < 50 && !/Where shall we start\?/.test(asked); i++) { await sleep(150); view = await b.view(); asked += ' ' + (view.caption ?? '') + ' ' + (view.said ?? ''); }
    let p = await side(b);
    const mode = await b.q("$$('.toggles button').find((x) => x.textContent.trim() === 'Discuss')?.getAttribute('aria-pressed')");
    check('Discuss closes the board, turns discussion mode on and puts its page beside him', (await board(b)) === null && mode === 'true' && p?.title === 'A weekend bread stall' && /What it is A weekend stall selling/i.test(p.text) && /Research/.test(p.text), JSON.stringify(p).slice(0, 300));
    check('he asks where to begin, without a call to the model', /A weekend bread stall\./.test(asked) && /Where shall we start\?/.test(asked) && seen().count === undefined, asked);
    check('the box says what is being discussed', view.placeholder === 'Discussing “A weekend bread stall”', view.placeholder);
    await b.type('it is a weekend stall, to test whether baking pays');
    await answered(b, 'it is a weekend stall, to test whether baking pays');
    await sleep(600);
    p = await side(b);
    t = await idea('aaaa0001');
    check('he is sent the page of the idea, in discussion mode', seen().loaded === 'aaaa0001' && /discussion mode/.test(seen().stamp), JSON.stringify([seen().loaded, seen().stamp]));
    check('what he writes shows on the page beside him as he talks', t.questions.includes('Where would the bread be baked?') && /Where would the bread be baked\?/.test(p.text) && /Start with two kinds of bread only\./.test(p.text), p.text.slice(0, 400));
    await b.type('at home, in my own oven');
    await answered(b, 'at home, in my own oven');
    await sleep(600);
    p = await side(b);
    check('an answered question comes off and its answer is among the decisions', !/Where would the bread be baked/.test(p.text) && /Bake at home to begin with\./.test(p.text), p.text.slice(0, 500));
    await b.type('let us make it a project');
    await answered(b, 'let us make it a project');
    await sleep(700);
    p = await side(b);
    items = await api('/api/items');
    check('"make it a project" puts its tasks on the board, and the page shows them by phase', items.some((i) => i.text === 'Book a pitch for one Saturday') && items.some((i) => i.text === 'Decide whether to carry on') && /Review/.test(p.text) && /Decide whether to carry on/.test(p.text), p.text.slice(-400));
    check('the page stays inside its panel on the left', p.left >= 0 && p.right < 520 && p.bottom <= p.tall, JSON.stringify(p).slice(-80));
    await b.shot('consider-desk-discuss');
    await b.open({ 'companion.mode': 'discuss', 'companion.about': 'aaaa0001' });
    await sleep(1200);
    p = await side(b);
    check('a reload comes back to the same idea in discussion', p?.title === 'A weekend bread stall' && (await b.view()).placeholder === 'Discussing “A weekend bread stall”');
    await click(b, '.side .discussing button', '×');
    await sleep(500);
    view = await b.view();
    check('the × puts the idea away and leaves discussion mode on', (await side(b)) === null && !/Discussing “/.test(view.placeholder) && (await b.q("$$('.toggles button').find((x) => x.textContent.trim() === 'Discuss')?.getAttribute('aria-pressed')")) === 'true', view.placeholder);
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }

  if (PART === 'talk') {
    b = await browser({ port: 9742, mic: true, motion: true });
    b.settle = 6000;
    await b.open();
    await b.press('.composer .mic');

    console.log('== said in passing');
    check('he was listening', await say(b, 'I have been thinking I could sell jam at the market'));
    let made;
    for (let i = 0; i < 60 && !made; i++) { await sleep(200); made = (await api('/api/thoughts')).find((t) => /sell jam/i.test(t.title)); }
    check('an idea said in passing is noted as a seed, in the words it was said in', made?.stage === 'seed' && made.notes[0]?.text === 'I have been thinking I could sell jam at the market', JSON.stringify(made));
    check('he was shown the board, with the one left untouched for weeks named once', /To consider, the ideas of their own/.test(seen().shown) && /Left untouched for 25 days: \[aaaa0003\] A bread subscription for the building\. Bring it up once/.test(seen().shown), seen().shown.slice(seen().shown.indexOf('To consider'), seen().shown.indexOf('To consider') + 300));
    for (let i = 0; i < 100 && !(await b.view()).live; i++) await sleep(150);

    console.log('\n== loading one by asking');
    await say(b, 'let us discuss aaaa0002');
    let p = null;
    /* The idea just noted is beside him already; this waits for the one asked for to take its place. */
    for (let i = 0; i < 60 && p?.title !== 'Write a short guide to moving abroad as a student'; i++) { await sleep(200); p = await side(b); }
    check('"let us discuss my guide" loads it: discussion mode, its page beside him', p?.title === 'Write a short guide to moving abroad as a student' && (await b.q("$$('.toggles button').find((x) => x.textContent.trim() === 'Discuss')?.getAttribute('aria-pressed')")) === 'true', JSON.stringify(p).slice(0, 200));
    for (let i = 0; i < 100 && !(await b.view()).live; i++) await sleep(150);
    await say(b, 'read aaaa0002');
    for (let i = 0; i < 60 && seen().said !== 'read aaaa0002'; i++) await sleep(200);
    await sleep(800);
    check('and what he is sent next has that page loaded', seen().loaded === 'aaaa0002', JSON.stringify(seen().loaded));
    await b.press('.toggles button', 'Discuss');
    await sleep(600);
    check('leaving discussion mode puts the idea away', (await side(b)) === null);

    console.log('\n== a tour, and pointing');
    for (let i = 0; i < 100 && !(await b.view()).live; i++) await sleep(150);
    const ids = ['aaaa0001', 'aaaa0004', 'aaaa0002', made.id, 'aaaa0003'];
    check('he was listening', await say(b, 'tour consider'));
    const samples = [];
    const began = Date.now();
    while (Date.now() - began < 45000) {
      const s = await snap(b);
      samples.push(s);
      if (numberSpoken(s.caption) === ids.length && samples.filter((x) => numberSpoken(x.caption) === ids.length).length > 6) break;
      await sleep(40);
    }
    const spoken = samples.filter((s) => numberSpoken(s.caption) !== null);
    const outOfStep = spoken.filter((s) => s.lit !== ids[numberSpoken(s.caption) - 1]);
    const order = [...new Set(samples.map((s) => s.lit).filter(Boolean))];
    check('"take me through my ideas": each is lit in turn, in the order of the board', order.join() === ids.join(), order.join(' '));
    check('whichever he is speaking of is the one lit, and in view', spoken.length > 16 && outOfStep.length === 0 && ids.every((id) => spoken.filter((s) => s.lit === id).at(-1)?.seen >= 90), spoken.length + ' moments, ' + outOfStep.length + ' out of step, seen ' + ids.map((id) => spoken.filter((s) => s.lit === id).at(-1)?.seen).join(' '));
    check('on the To consider board, as a list', spoken.every((s) => /consider/.test(s.screen)) && (await board(b))?.view === 'list');
    await b.shot('consider-talk-tour');
    for (let i = 0; i < 100; i++) { const s = await snap(b); if (s.lit === null && s.place === null && (await b.view()).live) break; await sleep(150); }
    await b.press('.consider .views button', 'Map');
    await sleep(500);
    await say(b, 'point consider aaaa0004');
    let lit = null;
    for (let i = 0; i < 60 && lit !== 'aaaa0004'; i++) { await sleep(150); lit = await b.q("document.querySelector('.consider [data-spot=true]')?.dataset.id ?? null"); }
    const shown = await b.q("(() => { const e = $('.consider [data-id=aaaa0004]'); return { view: $('.consider').dataset.view, open: e?.open ?? null }; })()");
    check('"show me the bicycle idea" goes from the map to the list and opens it there', lit === 'aaaa0004' && shown.view === 'list' && shown.open === true, JSON.stringify([lit, shown]));

    console.log('\n== pressing its controls by voice');
    for (let i = 0; i < 100 && !(await b.view()).live; i++) await sleep(150);
    const named = await api('/api/controls').catch(() => null);
    void named;
    const names = await b.q("$$('.consider [data-id=aaaa0004] .ends button').map((x) => x.textContent.trim())");
    check('the page of an idea has its Pause, Remove and Discuss buttons', names.join() === 'Pause,Remove,Discuss', names.join());
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }

  if (PART === 'phone') {
    b = await browser({ port: 9743, width: 390, height: 844, motion: false });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open();
    await openBoard(b);
    console.log('== on a phone');
    const over = (scope) => b.q(`(() => { const body = $('.consider .history-body').getBoundingClientRect(); return $$(${JSON.stringify(scope)} + ' *').filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > body.right + 1 || r.left < body.left - 1); }).map((e) => e.tagName + '.' + e.className).slice(0, 6); })()`);
    let wide = await over('.consider .history-body');
    check('the list fits the width', wide.length === 0, wide.join(' '));
    await b.shot('consider-phone-list');
    await openIdea(b, 'aaaa0001');
    wide = await over('.consider [data-id=aaaa0001]');
    check('an open page fits too, plan and all', wide.length === 0, wide.join(' '));
    await b.shot('consider-phone-page');
    await b.evaluate("document.querySelector('.consider [data-id=aaaa0001] .related').scrollIntoView({ block: 'center' })");
    await sleep(300);
    await b.shot('consider-phone-page-2');
    await b.press('.consider .views button', 'Map');
    await sleep(800);
    const map = await b.q(`(() => { const s = $('.consider .map svg').getBoundingClientRect(); const body = $('.consider .history-body').getBoundingClientRect(); return { fits: s.left >= body.left - 1 && s.right <= body.right + 1, dots: $$('.consider .map .dot').map((d) => { const all = d.getBoundingClientRect(); const r = d.querySelector('.halo').getBoundingClientRect(); return { id: d.dataset.idea, inside: all.left >= s.left - 1 && all.right <= s.right + 1 && all.bottom <= s.bottom + 1, size: Math.round(r.width), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }) }; })()`);
    const apart = Math.min(...map.dots.flatMap((d, i) => map.dots.slice(i + 1).map((e) => Math.hypot(d.x - e.x, d.y - e.y))));
    check('the map is redrawn tall for the narrow screen, every name inside it', map.fits && map.dots.length === 4 && map.dots.every((d) => d.inside), JSON.stringify(map.dots.filter((d) => !d.inside)));
    check('with each dot big enough for a thumb and clear of the others', map.dots.every((d) => d.size >= 44) && apart >= 70, 'size ' + map.dots[0].size + ', closest ' + Math.round(apart));
    await b.shot('consider-phone-map');
    await tap(b, '.consider .map [data-idea=aaaa0001] .body');
    await sleep(400);
    wide = await over('.consider .picked');
    check('picking one shows its card within the width', (await b.q("$('.consider .picked h3')?.textContent")) === 'A weekend bread stall' && wide.length === 0, wide.join(' '));
    await b.evaluate("document.querySelector('.consider .picked').scrollIntoView({ block: 'end' })");
    await sleep(300);
    await b.shot('consider-phone-map-2');
    await tap(b, '.consider .picked .ends button', 'Discuss');
    await sleep(1500);
    const p = await b.q("(() => { const e = $('.discussing'); if (!e) return null; const r = $('.side').getBoundingClientRect(); const c = $('.composer').getBoundingClientRect(); return { title: e.querySelector('h3').textContent, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), composerTop: Math.round(c.top), wide: innerWidth }; })()");
    check('discussing it on a phone shows its page without covering the box to type in', p?.title === 'A weekend bread stall' && p.left >= 0 && p.right <= p.wide && p.bottom <= p.composerTop + 1, JSON.stringify(p));
    await b.shot('consider-phone-discuss');
    console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
    failed += b.errors.length;
  }
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
