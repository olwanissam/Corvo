/*
 * The demo page. Three things run here: the scenes, which are scripted and
 * play against a copy of the made-up day in world.json; the question box,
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
      if (!request) return el('div', 'stack', null, el('p', 'empty', 'No requests waiting. Sam sees them here and on Telegram.'));
      const actions = el('div', 'choices');
      if (request.status === 'new') actions.append(el('span', 'pressable primary', `Accept ${request.times[0]}`), el('span', 'pressable', `Accept ${request.times[1]}`), el('span', 'pressable', 'Decline'));
      const calendar = request.status === 'accepted' ? card('Calendar, Friday', 'i-calendar', [el('li', 'fresh', null, el('time', null, '14:00'), el('span', null, `${request.name}: ${request.about}`), el('small', null, 'Google Meet, 30 min'))]) : null;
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

  const SCENES = [
    {
      id: 'morning',
      tab: ['07:30', 'The morning briefing'],
      where: 'On Telegram',
      panel: 'briefing',
      caption: 'Every morning Corvo sends the day to your phone: the weather, the calendar, what is due and how the week\'s habits stand. A reminder arrives with a Done button, and one press ticks it off.',
      start(state) {
        for (const medication of state.medications) for (const dose of medication.doses) dose.taken = false;
      },
      steps: [
        { who: 'corvo', text: 'Good morning, Sam. 19° in Lisbon and light rain after three, so take a jacket to the dentist.' },
        { who: 'corvo', text: 'Today: stand-up at 9:30, lunch with Noor at 1, dentist at 4. The invoice to Harbour Studio is due.' },
        { who: 'corvo', text: 'This week: gym 2 of 3, reading 4 of 5, guitar 3 of 5.' },
        { who: 'corvo', text: 'Reminder, 08:00: Vitamin D and your allergy tablet.', button: 'Done', pressed: 'Taken at 08:02' },
        {
          who: 'effect',
          apply(state) {
            for (const medication of state.medications) {
              medication.doses[0].taken = true;
              state.fresh.add(`dose:${medication.name}:${medication.doses[0].at}`);
            }
          },
        },
      ],
    },
    {
      id: 'tell',
      tab: ['10:15', 'Tell it once'],
      where: 'In the app, typed',
      panel: 'board',
      caption: 'Say it the way you would say it to a person. Corvo works out what is a reminder, what is a task and what is already done, and the board changes as you speak.',
      steps: [
        { who: 'you', text: 'Remind me to water the plants at half twelve. And I need to book the train to Porto for Saturday.' },
        {
          who: 'corvo',
          text: 'Done. A reminder at 12:30 to water the plants, and the train to Porto is on your tasks for Saturday.',
          apply(state) {
            state.reminders.unshift({ at: '12:30', text: 'Water the plants' });
            state.tasks.splice(2, 0, { text: 'Book the train to Porto', due: 'Saturday' });
            state.fresh.add('reminder:Water the plants').add('task:Book the train to Porto');
          },
        },
        { who: 'you', text: 'Oh, and I sent Harbour Studio their invoice.' },
        {
          who: 'corvo',
          text: 'Ticked off. That leaves the gym membership for Friday and the train for Saturday.',
          apply(state) {
            const task = state.tasks.find((entry) => entry.text.startsWith('Send the invoice'));
            task.done = true;
            state.fresh.clear();
            state.fresh.add(`task:${task.text}`);
          },
        },
      ],
    },
    {
      id: 'receipt',
      tab: ['13:40', 'A receipt'],
      where: 'On Telegram',
      panel: 'money',
      caption: 'Send a photo of a receipt and Corvo reads the total, the shop and the date, records it, and says back what it read so that a misreading is caught on the spot.',
      steps: [
        { who: 'you', receipt: { shop: 'Mercado Fresco', lines: [['Tomatoes', '3.10'], ['Bread', '2.40'], ['Olive oil', '8.90'], ['Cheese', '9.00']], total: '23.40' }, text: 'receipt' },
        {
          who: 'corvo',
          text: 'Read it: €23.40 at Mercado Fresco, today. Recorded under Groceries, paid from Cash.',
          apply(state) {
            const groceries = state.money.month.byCategory.find((category) => category.name === 'Groceries');
            groceries.amount = 235.4;
            state.money.month.spent = 1263.4;
            state.money.accounts[0].balance = 61.6;
            state.recorded = [{ when: 'Today', what: 'Mercado Fresco · Groceries', amount: 23.4 }];
            state.fresh.add('category:Groceries').add('account:Cash');
          },
        },
        { who: 'you', text: 'How am I doing on groceries?' },
        { who: 'corvo', text: '€235.40 so far this month. It is your second largest after rent.' },
      ],
    },
    {
      id: 'idea',
      tab: ['15:10', 'An idea'],
      where: 'In the app, talking it over',
      panel: 'ideas',
      caption: 'Ideas are talked over, not filed. Corvo keeps what is decided and what is still open on a board of things to consider, and brings one up again when it is time.',
      start(state) {
        state.ideas = state.ideas.filter((idea) => idea.state === 'paused');
      },
      steps: [
        { who: 'you', text: 'I keep thinking about taking a ceramics class at the weekend.' },
        { who: 'corvo', text: 'What is holding it back: the cost, or finding the time?' },
        { who: 'you', text: 'Both, really. I don\'t know what it costs, and my Saturdays are full.' },
        {
          who: 'corvo',
          text: 'Then those are the two open questions. I\'ve kept it on your To consider board with both, and I\'ll bring it up again next week.',
          apply(state) {
            state.ideas.unshift({ title: 'A weekend ceramics class', state: 'open', open: ['what it costs', 'which evening is free'], next: 'Corvo raises it again next week.' });
            state.fresh.add('idea:A weekend ceramics class');
          },
        },
      ],
    },
    {
      id: 'voice',
      tab: ['17:50', 'Out loud'],
      where: 'In the app, spoken',
      panel: 'voice',
      caption: 'Say "Hey Corvo" and talk. It answers out loud with its words on the screen, and stops talking the moment you cut in.',
      steps: [
        {
          who: 'you',
          spoken: true,
          text: 'Hey Corvo. What\'s left today?',
          apply(state) {
            state.subtitle = 'Listening…';
            state.speaking = true;
          },
        },
        {
          who: 'corvo',
          spoken: true,
          text: 'Guitar practice at six, your allergy tablet at eight, and the bins at half nine. The dentist is done.',
          apply(state) {
            state.subtitle = 'Guitar practice at six, your allergy tablet at eight, and the bins at half nine.';
          },
        },
        { who: 'you', spoken: true, text: 'Push guitar to seven.' },
        {
          who: 'corvo',
          spoken: true,
          text: 'Moved to seven.',
          apply(state) {
            state.reminders[0].at = '19:00';
            state.subtitle = 'Moved to seven.';
            state.speaking = false;
            state.fresh.add(`reminder:${state.reminders[0].text}`);
          },
        },
      ],
    },
    {
      id: 'door',
      tab: ['Any time', 'Your front door'],
      where: 'On Sam\'s public page, a visitor writing',
      panel: 'door',
      caption: 'People with your link talk to a separate assistant that knows only the few lines you wrote about yourself. Requests come to you on Telegram, and nothing is booked until you say yes.',
      steps: [
        { who: 'them', text: 'Hi, I\'m Lena from Harbour Studio. Could I get half an hour with Sam about the next project? Friday at 2 or Thursday at 3 would suit. I\'m at lena@harbour.example.' },
        {
          who: 'corvo',
          text: 'I\'ve passed that on to Sam as a request, not a booking. Sam has been notified and will get in touch personally if they take it up.',
          apply(state) {
            state.request = { name: 'Lena', contact: 'lena@harbour.example', about: 'Half an hour about the next project', times: ['Fri 14:00', 'Thu 15:00'], status: 'new' };
            state.fresh.add('request');
          },
        },
        { who: 'aside', text: 'On Sam\'s phone, a minute later: Accept Fri 14:00' },
        {
          who: 'effect',
          apply(state) {
            state.request.status = 'accepted';
          },
        },
      ],
    },
  ];

  /* ---- Playing a scene ---- */

  let world = null;
  let playing = 0;
  let current = SCENES[0];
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
      slip.append(el('span', 'total', null, el('i', null, 'Total'), el('b', null, `€${step.receipt.total}`)));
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

  function setUpScenes() {
    for (const scene of SCENES) {
      const tab = el('button', null, null, el('small', null, scene.tab[0]), el('span', null, scene.tab[1]));
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.dataset.scene = scene.id;
      tab.addEventListener('click', () => void play(scene));
      tabs.append(tab);
    }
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
    void play(SCENES[0], { at: 'end' });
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

  function setUpHero() {
    const state = copy(world);
    state.fresh = new Set();
    $('[data-hero-board]').replaceChildren(
      card('Today', 'i-calendar', state.calendar.map((event) => el('li', null, null, el('time', null, event.at), el('span', null, event.what)))),
      card('Tasks', 'i-list', state.tasks.map((task) => row(state, `task:${task.text}`, [el('span', null, task.text)], { done: Boolean(task.done) }))),
    );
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
        let answer = await post('/api/ask', started ? { text } : { text, ...(await proof()) });
        /* The visit lapsed while the page was left open: earn it again, once. */
        if (answer.error === 'proof') answer = await post('/api/ask', { text, ...(await proof()) });
        if (answer.error === 'wait') {
          await sleep((answer.wait ?? 2) * 1000);
          answer = await post('/api/ask', { text });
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

  setUpAsking();
  setUpJoining();
  fetch('/world.json')
    .then((response) => response.json())
    .then((loaded) => {
      world = loaded;
      setUpHero();
      setUpScenes();
      document.documentElement.dataset.ready = 'true';
    })
    .catch(() => {
      $('#scenes').dataset.failed = 'true';
    });
})();
