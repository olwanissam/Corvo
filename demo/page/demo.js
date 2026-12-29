/*
 * The demo page. Three things run here: the scenes, which are scripted and
 * play against a copy of a made-up day, one of several that the server
 * hands out so that the page is not the same on every visit; the question box,
 * which sends what is typed to this site's own server and shows the answer;
 * and the waiting-list form. Nothing is loaded from anywhere else, and every
 * word that comes back from the server is put on the page as text.
 */
(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** An element with a class, some text and children: el('p', 'note', 'words'). */
  function el(tag, name, text, ...children) {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (text !== undefined && text !== null) node.textContent = text;
    for (const child of children) if (child) node.append(child);
    return node;
  }
  function icon(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${id}`);
    svg.append(use);
    return svg;
  }
  const money = (state, amount) => `${state.money.currency}${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

  /* ---- What a scene shows beside its conversation ---- */

  function card(title, symbol, rows) {
    const list = el('ul');
    for (const row of rows) list.append(row);
    return el('section', 'card', null, el('h4', null, null, icon(symbol), el('span', null, title)), list);
  }
  function row(state, key, parts, { done = false } = {}) {
    const item = el('li', [done && 'done', state.fresh.has(key) && 'fresh'].filter(Boolean).join(' '));
    item.append(el('span', `tick${done ? ' on' : ''}`, null, done ? icon('i-check') : null));
    for (const part of parts) item.append(part);
    return item;
  }

  const PANELS = {
    board(state) {
      const board = el('div', 'board');
      board.append(
        card('Calendar', 'i-calendar', state.calendar.map((event) => el('li', null, null, el('time', null, event.at), el('span', null, event.what), el('small', null, event.where)))),
        card('Medication', 'i-pill', state.medications.flatMap((medication) => medication.doses.map((dose) => row(state, `dose:${medication.name}:${dose.at}`, [el('time', null, dose.at), el('span', null, medication.name)], { done: dose.taken })))),
        card('Tasks', 'i-list', state.tasks.map((task) => row(state, `task:${task.text}`, [el('span', null, task.text), el('small', null, task.done ? 'done' : task.due)], { done: Boolean(task.done) }))),
        card('Reminders', 'i-bell', state.reminders.map((reminder) => el('li', state.fresh.has(`reminder:${reminder.text}`) ? 'fresh' : '', null, el('time', null, reminder.at), el('span', null, reminder.text)))),
      );
      return board;
    },

    briefing(state) {
      const rings = el('ul', 'rings');
      for (const habit of state.habits) {
        const ring = el('span', 'ring');
        ring.style.setProperty('--part', String(Math.min(habit.done / habit.goal, 1)));
        rings.append(el('li', null, null, ring, el('strong', null, habit.name), el('small', null, `${habit.done} of ${habit.goal}`)));
      }
      const weather = el('p', 'weather', null, icon('i-sun'), el('span', null, `${state.person.city} · ${state.weather.now}, ${state.weather.note}`));
      return el('div', 'stack', null, weather, PANELS.board(state), el('section', 'card', null, el('h4', null, null, icon('i-ring'), el('span', null, 'Habits this week')), rings));
    },

    money(state) {
      const month = state.money.month;
      const most = Math.max(...month.byCategory.map((category) => category.amount));
      const bars = el('ul', 'bars');
      for (const category of month.byCategory) {
        const bar = el('span', 'bar');
        bar.style.setProperty('--part', String(category.amount / most));
        bars.append(el('li', state.fresh.has(`category:${category.name}`) ? 'fresh' : '', null, el('span', null, category.name), bar, el('strong', null, money(state, category.amount))));
      }
      const accounts = el('ul', 'accounts');
      for (const account of state.money.accounts) accounts.append(el('li', state.fresh.has(`account:${account.name}`) ? 'fresh' : '', null, el('small', null, account.name), el('strong', null, money(state, account.balance))));
      const receipts = el('ul');
      for (const entry of state.recorded ?? []) receipts.append(el('li', 'fresh', null, el('time', null, entry.when), el('span', null, entry.what), el('strong', null, `−${money(state, entry.amount)}`)));
      return el(
        'div',
        'stack',
        null,
        accounts,
        el('section', 'card', null, el('h4', null, null, icon('i-coin'), el('span', null, `Spent this month: ${money(state, month.spent)}`)), bars),
        (state.recorded ?? []).length > 0 ? el('section', 'card', null, el('h4', null, null, icon('i-list'), el('span', null, 'Just recorded')), receipts) : null,
      );
    },

    ideas(state) {
      const list = el('div', 'stack');
      for (const idea of state.ideas) {
        const open = el('ul', 'open');
        for (const point of idea.open ?? []) open.append(el('li', null, point));
        list.append(
          el(
            'section',
            `card idea${state.fresh.has(`idea:${idea.title}`) ? ' fresh' : ''}`,
            null,
            el('h4', null, null, icon('i-bulb'), el('span', null, idea.title), el('small', `state ${idea.state}`, idea.state === 'paused' ? 'Paused' : 'Thinking it over')),
            (idea.open ?? []).length > 0 ? el('p', 'label', 'Still open') : null,
            (idea.open ?? []).length > 0 ? open : null,
            idea.next ? el('p', 'next', idea.next) : null,
          ),
        );
      }
      if (state.ideas.length === 0) list.append(el('p', 'empty', 'Nothing on the To consider board yet.'));
      return list;
    },

    voice(state) {
      const wave = el('div', `wave${state.speaking ? ' on' : ''}`);
      for (let bar = 0; bar < 9; bar++) wave.append(el('span'));
      const figure = el('img', 'figure');
      figure.src = '/corvo.svg';
      figure.alt = '';
      const list = card('Reminders', 'i-bell', state.reminders.map((reminder) => el('li', state.fresh.has(`reminder:${reminder.text}`) ? 'fresh' : '', null, el('time', null, reminder.at), el('span', null, reminder.text))));
      return el('div', 'stack voice', null, el('div', 'speaker', null, figure, wave, el('p', 'subtitle', state.subtitle ?? 'Listening for "Hey Corvo"')), list);
    },

    door(state) {
      const request = state.request;
      if (!request) return el('div', 'stack', null, el('p', 'empty', `No requests waiting. ${state.person.name} sees them here and on Telegram.`));
      const [day, hour] = request.times[0].split(' ');
      const actions = el('div', 'choices');
      if (request.status === 'new') actions.append(el('span', 'pressable primary', `Accept ${request.times[0]}`), el('span', 'pressable', `Accept ${request.times[1]}`), el('span', 'pressable', 'Decline'));
      const calendar = request.status === 'accepted' ? card(`Calendar, ${DAYS[day] ?? day}`, 'i-calendar', [el('li', 'fresh', null, el('time', null, hour), el('span', null, `${request.name}: ${request.about}`), el('small', null, 'Google Meet, 30 min'))]) : null;
      return el(
        'div',
        'stack',
        null,
        el(
          'section',
          `card request${state.fresh.has('request') ? ' fresh' : ''}`,
          null,
          el('h4', null, null, icon('i-door'), el('span', null, 'A meeting request'), el('small', `state ${request.status}`, request.status === 'new' ? 'Waiting for you' : 'Accepted')),
          el('p', 'who', `${request.name} · ${request.contact}`),
          el('p', null, request.about),
          request.status === 'new' ? actions : el('p', 'next', 'Invitation sent to their address. Nothing was promised before you said yes.'),
        ),
        calendar,
      );
    },
  };

  /* ---- The scenes: who says what, and what changes on the panel as it is said ---- */

  const DAYS = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
  const cents = (amount) => Math.round(amount * 100) / 100;

  /*
   * The six moments are the same for every made-up person; the words and the
   * figures are that person's, from the "scenes" part of their day.
   */
  function scenesOf(day) {
    const name = day.person.name;
    const told = day.scenes;
    const bought = told.receipt;
    const after = cents(day.money.month.byCategory.find((category) => category.name === bought.category).amount + bought.total);
    const first = told.door.request.times[0];
    return [
      {
        id: 'morning',
        tab: [told.morning.at, 'The morning briefing'],
        where: 'On Telegram',
        panel: 'briefing',
        caption: 'Every morning Corvo sends the day to your phone: the weather, the calendar, what is due and how the week\'s habits stand. A reminder arrives with a Done button, and one press ticks it off.',
        start(state) {
          for (const medication of state.medications) for (const dose of medication.doses) dose.taken = false;
        },
        steps: [
          ...told.morning.lines.map((text) => ({ who: 'corvo', text })),
          { who: 'corvo', text: told.morning.reminder, button: 'Done', pressed: told.morning.pressed },
          {
            who: 'effect',
            apply(state) {
              for (const [medication, at] of told.morning.tick) {
                const dose = state.medications.find((entry) => entry.name === medication)?.doses.find((entry) => entry.at === at);
                if (!dose) continue;
                dose.taken = true;
                state.fresh.add(`dose:${medication}:${at}`);
              }
            },
          },
        ],
      },
      {
        id: 'tell',
        tab: [told.tell.at, 'Tell it once'],
        where: 'In the app, typed',
        panel: 'board',
        caption: 'Say it the way you would say it to a person. Corvo works out what is a reminder, what is a task and what is already done, and the board changes as you speak.',
        steps: [
          { who: 'you', text: told.tell.say1 },
          {
            who: 'corvo',
            text: told.tell.reply1,
            apply(state) {
              state.reminders.unshift({ ...told.tell.reminder });
              /* A new task goes below what is still to do and above what is done. */
              const done = state.tasks.findIndex((task) => task.done);
              state.tasks.splice(done < 0 ? state.tasks.length : done, 0, { ...told.tell.task });
              state.fresh.add(`reminder:${told.tell.reminder.text}`).add(`task:${told.tell.task.text}`);
            },
          },
          { who: 'you', text: told.tell.say2 },
          {
            who: 'corvo',
            text: told.tell.reply2,
            apply(state) {
              const task = state.tasks.find((entry) => entry.text === told.tell.done);
              if (task) task.done = true;
              state.fresh.clear();
              state.fresh.add(`task:${told.tell.done}`);
            },
          },
        ],
      },
      {
        id: 'receipt',
        tab: [bought.at, 'A receipt'],
        where: 'On Telegram',
        panel: 'money',
        caption: 'Send a photo of a receipt and Corvo reads the total, the shop and the date, records it, and says back what it read so that a misreading is caught on the spot.',
        steps: [
          { who: 'you', receipt: { shop: bought.shop, lines: bought.items, total: `${day.money.currency}${bought.totalText}` }, text: 'receipt' },
          {
            who: 'corvo',
            text: `Read it: ${day.money.currency}${bought.totalText} at ${bought.shop}, today. Recorded under ${bought.category}, paid from ${bought.account}.`,
            apply(state) {
              const category = state.money.month.byCategory.find((entry) => entry.name === bought.category);
              const account = state.money.accounts.find((entry) => entry.name === bought.account);
              category.amount = cents(category.amount + bought.total);
              state.money.month.spent = cents(state.money.month.spent + bought.total);
              account.balance = cents(account.balance - bought.total);
              state.recorded = [{ when: 'Today', what: `${bought.shop} · ${bought.category}`, amount: bought.total }];
              state.fresh.add(`category:${bought.category}`).add(`account:${bought.account}`);
            },
          },
          { who: 'you', text: bought.ask },
          { who: 'corvo', text: bought.answer.replace('{after}', money(day, after)) },
        ],
      },
      {
        id: 'idea',
        tab: [told.idea.at, 'An idea'],
        where: 'In the app, talking it over',
        panel: 'ideas',
        caption: 'Ideas are talked over, not filed. Corvo keeps what is decided and what is still open on a board of things to consider, and brings one up again when it is time.',
        start(state) {
          state.ideas = state.ideas.filter((idea) => idea.title !== told.idea.title);
        },
        steps: [
          { who: 'you', text: told.idea.say1 },
          { who: 'corvo', text: told.idea.reply1 },
          { who: 'you', text: told.idea.say2 },
          {
            who: 'corvo',
            text: told.idea.reply2,
            apply(state) {
              const kept = day.ideas.find((idea) => idea.title === told.idea.title);
              state.ideas.unshift({ title: told.idea.title, state: 'open', open: [...(kept?.open ?? [])], next: told.idea.next });
              state.fresh.add(`idea:${told.idea.title}`);
            },
          },
        ],
      },
      {
        id: 'voice',
        tab: [told.voice.at, 'Out loud'],
        where: 'In the app, spoken',
        panel: 'voice',
        caption: 'Say "Hey Corvo" and talk. It answers out loud with its words on the screen, and stops talking the moment you cut in.',
        steps: [
          {
            who: 'you',
            spoken: true,
            text: told.voice.say1,
            apply(state) {
              state.subtitle = 'Listening…';
              state.speaking = true;
            },
          },
          {
            who: 'corvo',
            spoken: true,
            text: told.voice.reply1,
            apply(state) {
              /* The line on the screen is what is being said, without its closing remark. */
              state.subtitle = told.voice.reply1.replace(/\s[^.]*\.$/, '');
            },
          },
          { who: 'you', spoken: true, text: told.voice.say2 },
          {
            who: 'corvo',
            spoken: true,
            text: told.voice.reply2,
            apply(state) {
              const moved = state.reminders.find((reminder) => reminder.text === told.voice.move.text);
              if (moved) moved.at = told.voice.move.at;
              state.subtitle = told.voice.reply2;
              state.speaking = false;
              state.fresh.add(`reminder:${told.voice.move.text}`);
            },
          },
        ],
      },
      {
        id: 'door',
        tab: ['Any time', 'Your front door'],
        where: `On ${name}'s public page, a visitor writing`,
        panel: 'door',
        caption: 'People with your link talk to a separate assistant that knows only the few lines you wrote about yourself. Requests come to you on Telegram, and nothing is booked until you say yes.',
        steps: [
          { who: 'them', text: told.door.say },
          {
            who: 'corvo',
            text: `I've passed that on to ${name} as a request, not a booking. ${name} has been notified and will get in touch personally if they take it up.`,
            apply(state) {
              state.request = { ...told.door.request, status: 'new' };
              state.fresh.add('request');
            },
          },
          { who: 'aside', text: `On ${name}'s phone, a minute later: Accept ${first}` },
          {
            who: 'effect',
            apply(state) {
              state.request.status = 'accepted';
            },
          },
        ],
      },
    ];
  }

  /* ---- Playing a scene ---- */

  let world = null;
  let SCENES = [];
  let playing = 0;
  let current = null;
  const stage = $('[data-stage]');
  const thread = $('[data-thread]');
  const panel = $('[data-panel]');
  const tabs = $('[data-tabs]');

  const copy = (value) => JSON.parse(JSON.stringify(value));
  function begin(scene) {
    const state = copy(world);
    state.fresh = new Set();
    scene.start?.(state);
    return state;
  }
  function show(scene, state) {
    panel.replaceChildren(PANELS[scene.panel](state));
  }
  function bubble(step) {
    if (step.who === 'aside') return el('p', 'aside', step.text);
    const node = el('div', `bubble ${step.who === 'corvo' ? 'said' : step.who === 'them' ? 'heard them' : 'heard'}${step.spoken ? ' spoken' : ''}`);
    if (step.receipt) {
      const slip = el('div', 'slip');
      slip.append(el('strong', null, step.receipt.shop));
      for (const [what, cost] of step.receipt.lines) slip.append(el('span', null, null, el('i', null, what), el('b', null, cost)));
      slip.append(el('span', 'total', null, el('i', null, 'Total'), el('b', null, step.receipt.total)));
      node.append(slip);
    }
    if (step.spoken) node.append(icon(step.who === 'corvo' ? 'i-voice' : 'i-mic'));
    node.append(el('span', null, step.text));
    if (step.button) node.append(el('span', 'pressable', step.button));
    return node;
  }

  async function play(scene, { at = 'start' } = {}) {
    const run = ++playing;
    current = scene;
    const state = begin(scene);
    for (const tab of tabs.children) {
      const on = tab.dataset.scene === scene.id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    $('[data-where]').textContent = scene.where;
    $('[data-caption]').textContent = scene.caption;
    stage.dataset.scene = scene.id;
    delete stage.dataset.done;
    thread.replaceChildren();
    show(scene, state);
    const quick = still || at === 'end';
    for (const step of scene.steps) {
      if (step.who !== 'effect') {
        if (!quick) {
          if (step.who === 'corvo') {
            const dots = el('div', 'bubble said typing', null, el('span'), el('span'), el('span'));
            thread.append(dots);
            thread.scrollTop = thread.scrollHeight;
            await sleep(850);
            if (run !== playing) return;
            dots.remove();
          } else {
            await sleep(700);
            if (run !== playing) return;
          }
        }
        const node = bubble(step);
        thread.append(node);
        thread.scrollTop = thread.scrollHeight;
        if (step.button) {
          if (!quick) await sleep(1100);
          if (run !== playing) return;
          const pressed = $('.pressable', node);
          pressed.classList.add('pressed');
          pressed.replaceChildren(icon('i-check'), el('span', null, step.pressed));
        }
      } else if (!quick) {
        await sleep(900);
        if (run !== playing) return;
      }
      if (step.apply) {
        step.apply(state);
        show(scene, state);
      }
      if (!quick) await sleep(step.who === 'you' || step.who === 'them' ? 500 : 1300);
      if (run !== playing) return;
    }
    stage.dataset.done = scene.id;
  }

  /* The tabs and the first moment of the day now in hand. */
  function layScenes({ from = 'end' } = {}) {
    SCENES = scenesOf(world);
    tabs.replaceChildren();
    for (const scene of SCENES) {
      const tab = el('button', null, null, el('small', null, scene.tab[0]), el('span', null, scene.tab[1]));
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.dataset.scene = scene.id;
      tab.addEventListener('click', () => void play(scene));
      tabs.append(tab);
    }
    void play(SCENES[0], { at: from });
  }

  function setUpScenes() {
    /* The arrow keys move along the moments, as they do along any row of tabs. */
    tabs.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const next = SCENES[(SCENES.indexOf(current) + step + SCENES.length) % SCENES.length];
      void play(next);
      $(`[data-scene="${next.id}"]`, tabs).focus();
      event.preventDefault();
    });
    $('[data-replay]').addEventListener('click', () => void play(current));
    /* The first moment waits, finished, until it is scrolled to; then it plays once from the start. */
    layScenes();
    if (still || !('IntersectionObserver' in window)) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        if (current === SCENES[0]) void play(SCENES[0]);
      },
      { threshold: 0.35 },
    );
    seen.observe(stage);
  }

  /* Everything on the page that names the made-up person, or shows a piece of their day outside the scenes. */
  function nameDay() {
    const { name } = world.person;
    document.documentElement.dataset.day = world.id;
    for (const node of document.querySelectorAll('[data-name]')) node.textContent = name;
    for (const node of document.querySelectorAll('[data-names]')) node.textContent = `${name}'s`;
    $('[data-hero-line]').textContent = world.hero;
    $('[data-day-of]').textContent = `${world.today.weekday} ${world.today.date}, ${world.person.city}. ${name} is ${world.person.work}.`;
    $('[data-question-label]').textContent = `Your question about ${name}'s day`;
    $('#question').placeholder = `Ask about ${name}'s day`;
    const state = copy(world);
    state.fresh = new Set();
    $('[data-hero-board]').replaceChildren(
      card('Today', 'i-calendar', state.calendar.map((event) => el('li', null, null, el('time', null, event.at), el('span', null, event.what)))),
      card('Tasks', 'i-list', state.tasks.map((task) => row(state, `task:${task.text}`, [el('span', null, task.text)], { done: Boolean(task.done) }))),
    );
  }

  /*
   * Which day to show. A link can name one (?day=maya); otherwise the server
   * picks, and is told which one this browser saw last so as to pick another.
   */
  const KEPT = 'corvo.demo.day';
  const last = () => {
    try {
      return localStorage.getItem(KEPT) ?? '';
    } catch {
      return '';
    }
  };
  async function fetchDay(query) {
    const response = await fetch(`/world.json${query}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('no day');
    const day = await response.json();
    try {
      localStorage.setItem(KEPT, day.id);
    } catch {
      /* A browser that keeps nothing gets a day at random each time, which is as good. */
    }
    return day;
  }
  const one = (name) => encodeURIComponent(name.slice(0, 20));
  function firstDay() {
    const named = new URLSearchParams(location.search).get('day');
    return fetchDay(named ? `?who=${one(named)}` : `?not=${one(last())}`);
  }

  /** What the question box does when the day changes; set by the box itself. */
  let greet = () => {};

  function setUpAnother() {
    const button = $('[data-another]');
    if (!(world.count > 1)) return;
    button.hidden = false;
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        world = await fetchDay(`?not=${one(world.id)}`);
        nameDay();
        layScenes({ from: 'start' });
        greet();
      } catch {
        /* The day in hand stays. */
      }
      button.disabled = false;
    });
  }

  /* ---- Talking to this site's own server ---- */

  async function post(path, body) {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    let answer = {};
    try {
      answer = await response.json();
    } catch {
      /* Not an answer of this site's. */
    }
    return { status: response.status, ...answer };
  }
  /* The small sum the server asks for before a first question or a place on the list. */
  async function prove(challenge, bits) {
    const encoder = new TextEncoder();
    for (let nonce = 0; ; nonce++) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${challenge}.${nonce}`)));
      let zero = true;
      for (let bit = 0; bit < bits && zero; bit++) if (digest[bit >> 3] & (0x80 >> (bit & 7))) zero = false;
      if (zero) return String(nonce);
    }
  }
  async function proof() {
    const opened = await post('/api/open', {});
    if (!opened.challenge) throw new Error('closed');
    return { opened, challenge: opened.challenge, nonce: await prove(opened.challenge, opened.bits) };
  }

  /* ---- The question box ---- */

  function setUpAsking() {
    const box = $('[data-asker]');
    const answers = $('[data-answers]');
    const form = $('[data-ask-form]');
    const input = $('input', form);
    const note = $('[data-ask-note]');
    const kept = note.cloneNode(true);
    let started = false;
    let busy = false;

    const greeting = () => `I have ${world.person.name}'s ${world.today.weekday} in front of me. What would you like to know?`;
    /* Another day on the page: what was asked about the last one is cleared away with it. */
    greet = () => {
      const first = el('div', 'bubble said', greeting());
      first.dataset.greeting = '';
      answers.replaceChildren(first);
    };
    const say = (name, text) => {
      const node = el('div', `bubble ${name}`, text);
      answers.append(node);
      answers.scrollTop = answers.scrollHeight;
      return node;
    };
    const close = (words) => {
      box.dataset.closed = 'true';
      input.disabled = true;
      for (const control of box.querySelectorAll('button')) control.disabled = true;
      note.textContent = words;
    };
    const RESTING = 'The live part is resting for today. The scenes above show the same assistant at work.';

    async function ask(words) {
      const text = words.replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!text || busy || box.dataset.closed) return;
      busy = true;
      box.dataset.busy = 'true';
      input.value = '';
      say('heard', text);
      const dots = el('div', 'bubble said typing', null, el('span'), el('span'), el('span'));
      answers.append(dots);
      answers.scrollTop = answers.scrollHeight;
      try {
        /* The server is told which day is on the page, so that the answer is about the same one. */
        const about = world?.id;
        let answer = await post('/api/ask', started ? { text, world: about } : { text, world: about, ...(await proof()) });
        /* The visit lapsed while the page was left open: earn it again, once. */
        if (answer.error === 'proof') answer = await post('/api/ask', { text, world: about, ...(await proof()) });
        if (answer.error === 'wait') {
          await sleep((answer.wait ?? 2) * 1000);
          answer = await post('/api/ask', { text, world: about });
        }
        dots.remove();
        if (answer.reply) {
          started = true;
          say('said', answer.reply);
          if (answer.left === 0) close('That was the last question of this visit. The scenes above show the rest of what it does.');
          else note.replaceChildren(document.createTextNode(`${answer.left} ${answer.left === 1 ? 'question' : 'questions'} left. `), ...[...kept.childNodes].map((node) => node.cloneNode(true)));
        } else if (answer.over) close('That is all the questions this page takes from one visitor today. The scenes above show the rest of what it does.');
        else if (answer.resting) close(RESTING);
        else say('said problem', 'Something went wrong on this side. Try that again in a moment.');
      } catch {
        dots.remove();
        say('said problem', 'That did not reach the server. Check your connection and try again.');
      }
      busy = false;
      delete box.dataset.busy;
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void ask(input.value);
    });
    for (const chip of $('[data-chips]').children) chip.addEventListener('click', () => void ask(chip.textContent));
    /* Whether a question would be answered at all today is asked once, quietly. */
    post('/api/open', {}).then(
      (opened) => {
        if (opened.live === false) close(RESTING);
        else if (opened.left === 0) close('You have used this visit\'s questions. The scenes above show the rest of what it does.');
      },
      () => {},
    );
  }

  /* ---- The waiting list ---- */

  function setUpJoining() {
    const form = $('[data-join-form]');
    const problem = $('[data-join-problem]');
    const button = $('button', form);
    const fail = (words) => {
      problem.textContent = words;
      problem.hidden = false;
    };
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      problem.hidden = true;
      const email = form.elements.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        fail('That does not look like an email address.');
        form.elements.email.focus();
        return;
      }
      button.disabled = true;
      button.textContent = 'Adding you…';
      try {
        const { challenge, nonce } = await proof();
        const answer = await post('/api/join', { email, note: form.elements.note.value, website: form.elements.website.value, challenge, nonce });
        if (answer.ok) {
          form.hidden = true;
          $('[data-join-thanks]').hidden = false;
          return;
        }
        fail(answer.error === 'email' ? 'That does not look like an email address.' : answer.error === 'full' ? 'That is as many as this page takes from one place in a day. Try again tomorrow.' : 'Something went wrong on this side. Try again in a moment.');
      } catch {
        fail('That did not reach the server. Check your connection and try again.');
      }
      button.disabled = false;
      button.textContent = 'Join the waiting list';
    });
  }

  /*
   * A link can carry the name of the person it is sent to (?for=Ahmed), and
   * the page greets them by it. Only a name is taken: letters of any script
   * with spaces, hyphens, apostrophes and full stops between them, three words
   * and thirty characters at most. Anything else, such as a web address or a
   * sentence somebody would like this page to say, shows nothing. The name is
   * put on the page as text and is sent nowhere by this script.
   */
  function guestOf(search) {
    const given = (new URLSearchParams(search).get('for') ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!/^\p{L}[\p{L}\p{M}' .-]{0,29}$/u.test(given) || !/[\p{L}\p{M}]$/u.test(given)) return '';
    /* A full stop ends a title ("Dr. Ahmed"), so a space follows it; between letters it would make a web address. */
    if (given.split(' ').length > 3 || /[' .-]{2}/.test(given.replace(/\. /g, ' ')) || /\.\p{L}/u.test(given)) return '';
    return given;
  }
  function setUpWelcome() {
    const guest = guestOf(location.search);
    if (!guest) return;
    $('[data-guest]').textContent = guest;
    $('[data-welcome]').hidden = false;
  }

  setUpWelcome();
  setUpAsking();
  setUpJoining();
  firstDay()
    .then((loaded) => {
      world = loaded;
      nameDay();
      greet();
      setUpScenes();
      setUpAnother();
      document.documentElement.dataset.ready = 'true';
    })
    .catch(() => {
      $('#scenes').dataset.failed = 'true';
    });
})();
