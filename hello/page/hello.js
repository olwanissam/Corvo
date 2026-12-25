/* The public page: a short conversation with the assistant, or, when it cannot be asked, a plain form. */
(() => {
  const TEXT = {
    en: {
      role: (owner) => `AI assistant for ${owner}`,
      languages: 'Language',
      aloud: 'Read replies aloud',
      aloudHint: 'Your device speaks each reply, in English or Arabic.',
      hear: 'Listen',
      stop: 'Stop',
      noVoice: 'This device has no voice for this language, so the reply was not read aloud.',
      loading: 'One moment…',
      states: {
        unknown: ['This link is not active', 'Ask the person who gave it to you for a new one.'],
        closed: ['No requests are being taken right now', 'Please come back later.'],
        full: ['That is all for today', 'This door has had as many visits as it takes in a day. Please come back tomorrow.'],
        fault: ['Something went wrong', 'It is on this side. Please try again in a little while.'],
      },
      fault: 'Something went wrong on this side. Please try again in a little while.',
      greeting: (owner) => `Hello, I'm Corvo, an AI assistant for ${owner}. I can pass a message on to them, or ask them for a 30-minute online meeting. I can't promise anything on their behalf. Who am I speaking with?`,
      starters: {
        message: ['Leave a message', (owner) => `I'd like to leave a message for ${owner}.`],
        meeting: ['Ask for a meeting', (owner) => `I'd like to ask ${owner} for a meeting.`],
      },
      words: 'Write a message…',
      both: 'You can write in English or Arabic.',
      send: 'Send',
      thinking: 'Corvo is writing',
      left: (count) => (count === 1 ? '1 message left in this conversation.' : `${count} messages left in this conversation.`),
      over: 'This conversation has reached its length.',
      passed: {
        message: ['Message passed on', (owner) => `${owner} has been notified.`],
        meeting: ['Meeting requested', (owner) => `Not confirmed yet. ${owner} has been notified.`],
      },
      next: (owner) => `${owner} will get in touch personally if they take it up. No confirmation is sent from here.`,
      formTitle: 'Leave a message',
      formWhy: (owner) => `The assistant cannot answer just now. You can leave a message for ${owner} here instead.`,
      formOver: (owner) => `You can still leave a message for ${owner} here.`,
      name: 'Your name',
      contact: 'Email address or phone number',
      contactHint: (owner) => `So that ${owner} can get back to you.`,
      message: 'What is it about?',
      wrong: { name: 'Please give your name.', contact: 'Please give an email address or a phone number.', words: 'Please say what it is about, in a sentence or two.' },
      sentTitle: 'Sent',
      sent: (owner) => `${owner} has been notified of your message and will get in touch personally if they take it up. No confirmation is sent from here.`,
      rate: { ask: 'How was this page to use?', more: 'Thank you. Anything you would change? (optional)', done: (owner) => `Thank you. That goes to ${owner} without your name.`, failed: 'That could not be sent just now.' },
      good: 'Easy',
      bad: 'Not easy',
      rateWords: 'A word or two…',
      rateOpen: 'Give feedback',
      close: 'Close',
      privacy: 'What happens to what you write',
      privacyText: (owner) => `You are writing to an AI assistant (Claude, a model made by Anthropic), not to a person, and what you write is processed by it. Your name, your contact details and a summary of what you ask are passed to ${owner} and kept for up to 30 days after your request is dealt with, then deleted. The conversation itself is not stored. If you say how this page was to use, that is passed on without your name. Please do not write anything here that you would not put in an email to someone you have not met.`,
      policy: 'Privacy policy',
      terms: 'Terms of service',
    },
    ar: {
      role: (owner) => `مساعد ذكاء اصطناعي لدى ${owner}`,
      languages: 'اللغة',
      aloud: 'قراءة الردود بصوت مسموع',
      aloudHint: 'يقرأ جهازك كل ردّ، بالعربية أو الإنجليزية.',
      hear: 'استمع',
      stop: 'إيقاف',
      noVoice: 'لا يوجد على هذا الجهاز صوت لهذه اللغة، فلم يُقرأ الرد.',
      loading: 'لحظة من فضلك…',
      states: {
        unknown: ['هذا الرابط غير مفعّل', 'اطلب رابطاً جديداً ممن أرسله إليك.'],
        closed: ['لا تُستقبل الطلبات في الوقت الحالي', 'يُرجى المحاولة لاحقاً.'],
        full: ['اكتفى هذا الباب لليوم', 'بلغ الحد الأقصى من الزيارات لهذا اليوم. يُرجى العودة غداً.'],
        fault: ['حدث خطأ', 'الخطأ من جهتنا. يُرجى المحاولة بعد قليل.'],
      },
      fault: 'حدث خطأ من جهتنا. يُرجى المحاولة بعد قليل.',
      greeting: (owner) => `مرحباً، أنا كورفو، مساعد ذكاء اصطناعي لدى ${owner}. يمكنني إيصال رسالة إليه، أو طلب اجتماع عبر الإنترنت معه مدته 30 دقيقة. لا أستطيع أن أعد بشيء نيابةً عنه. مع من أتحدث؟`,
      starters: {
        message: ['ترك رسالة', (owner) => `أودّ ترك رسالة إلى ${owner}.`],
        meeting: ['طلب اجتماع', (owner) => `أودّ طلب اجتماع مع ${owner}.`],
      },
      words: 'اكتب رسالة…',
      both: 'يمكنك الكتابة بالعربية أو الإنجليزية.',
      send: 'إرسال',
      thinking: 'كورفو يكتب',
      left: (count) => `بقي ${count} من الرسائل في هذه المحادثة.`,
      over: 'بلغت هذه المحادثة حدّها الأقصى.',
      passed: {
        message: ['تم إيصال الرسالة', (owner) => `أُبلِغ ${owner} بها.`],
        meeting: ['طُلب الاجتماع', (owner) => `لم يُؤكَّد بعد. أُبلِغ ${owner} بالطلب.`],
      },
      next: (owner) => `سيتواصل ${owner} معك شخصياً إذا رغب في المتابعة. لا يُرسَل تأكيد من هنا.`,
      formTitle: 'اترك رسالة',
      formWhy: (owner) => `لا يستطيع المساعد الرد الآن. يمكنك ترك رسالة إلى ${owner} هنا.`,
      formOver: (owner) => `ما زال بإمكانك ترك رسالة إلى ${owner} هنا.`,
      name: 'اسمك',
      contact: 'البريد الإلكتروني أو رقم الهاتف',
      contactHint: (owner) => `ليتمكّن ${owner} من الرد عليك.`,
      message: 'ما الموضوع؟',
      wrong: { name: 'يُرجى كتابة اسمك.', contact: 'يُرجى كتابة بريد إلكتروني أو رقم هاتف.', words: 'يُرجى ذكر الموضوع في جملة أو جملتين.' },
      sentTitle: 'أُرسلت',
      sent: (owner) => `أُبلِغ ${owner} برسالتك وسيتواصل معك شخصياً إذا رغب في المتابعة. لا يُرسَل تأكيد من هنا.`,
      rate: { ask: 'كيف وجدت استخدام هذه الصفحة؟', more: 'شكراً لك. هل تودّ تغيير شيء؟ (اختياري)', done: (owner) => `شكراً لك. يصل ذلك إلى ${owner} دون اسمك.`, failed: 'تعذّر الإرسال الآن.' },
      good: 'سهلة',
      bad: 'ليست سهلة',
      rateWords: 'كلمة أو كلمتان…',
      rateOpen: 'شاركنا رأيك',
      close: 'إغلاق',
      privacy: 'ماذا يحدث لما تكتبه',
      privacyText: (owner) => `أنت تكتب إلى مساعد ذكاء اصطناعي (Claude، نموذج من Anthropic) وليس إلى شخص، وما تكتبه يعالجه هذا النموذج. يُرسَل اسمك وبيانات الاتصال بك وملخص طلبك إلى ${owner} وتُحفظ مدة لا تتجاوز 30 يوماً بعد معالجة طلبك ثم تُحذف. المحادثة نفسها لا تُحفظ. وإذا أبديت رأيك في استخدام هذه الصفحة فإنه يصل دون اسمك. يُرجى ألا تكتب هنا ما لا تكتبه في بريد إلكتروني إلى شخص لم تلتقِ به.`,
      policy: 'سياسة الخصوصية',
      terms: 'شروط الاستخدام',
    },
  };

  /* The picture that stands for each state of the whole page. */
  const PICTURE = { unknown: 'alert', closed: 'clock', full: 'clock', fault: 'alert', sent: 'check', loading: 'clock' };

  const $ = (id) => document.getElementById(id);
  const main = document.querySelector('.door');
  const link = (/^\/v\/([A-Za-z0-9_-]{16,64})\/?$/.exec(location.pathname) ?? [])[1];
  let zone;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* The assistant asks instead. */
  }
  let language = (navigator.language ?? 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en';
  let owner = '';
  /* loading, unknown, closed, full, fault, talk, form or sent. */
  let state = 'loading';
  let left = null;
  let formWhy = 'formWhy';
  let busy = false;
  /* The conversation has reached its length and nothing more can be written. */
  let ended = false;
  /* Which fields of the form are wrong, by name. */
  let wrong = {};
  /*
   * What is on the thread, so that it can be drawn again in the other
   * language where the words are the page's own. by: corvo, mine, waiting,
   * passed (something was passed on) or note (a line from the page itself).
   */
  const thread = [];
  /* How many of them have been drawn already: only the new ones move as they arrive. */
  let drawn = 0;
  /*
   * A word about the page itself. It is offered once, when something has
   * been passed on, and can be asked for before that. ask: easy or not;
   * more: anything to add; then done, or failed.
   */
  const rate = { open: false, step: 'ask', rating: null, offered: false };
  let privacyOpen = false;

  const icon = (name) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  };
  const made = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  /*
   * Replies read aloud, for a visitor who asks for it: all of them with the
   * switch, or one with the button under it. The voice is the browser's own:
   * nothing is sent anywhere for it, and the door needs no key for it. A
   * browser lets a page speak only after it has been touched, which both
   * the switch and the button are, and the first thing said is said inside
   * that touch.
   */
  const synth = 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null;
  let aloud = false;
  let unspoken = false;
  /* Held here so that the browser does not drop it in the middle of a sentence. */
  let saying = null;
  /* Which entry of the thread is being read right now, if any. */
  let reading = null;
  const voiceFor = (code) => {
    const voices = synth.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith(code));
    return voices.find((voice) => voice.default) ?? voices.find((voice) => voice.localService) ?? voices[0] ?? null;
  };
  function speak(entry) {
    const words = entry ? wordsOf(entry) : '';
    if (!synth || !words) return;
    synth.cancel();
    /* A reply is in the language it was written in, which need not be the page's. */
    const code = /[\u0600-\u06ff]/.test(words) ? 'ar' : 'en';
    const voice = voiceFor(code);
    /* With voices to choose from and none for this language, another would only mangle it. */
    unspoken = !voice && synth.getVoices().length > 0;
    reading = null;
    if (!unspoken) {
      const mine = new SpeechSynthesisUtterance(words);
      mine.lang = voice ? voice.lang : code === 'ar' ? 'ar-SA' : 'en-US';
      if (voice) mine.voice = voice;
      /* Stopping one to start another ends the first a moment later: only the one being said may say that reading is over. */
      const over = () => {
        if (saying !== mine) return;
        saying = null;
        reading = null;
        markReading();
      };
      mine.onend = over;
      mine.onerror = over;
      saying = mine;
      reading = entry;
      synth.speak(mine);
    }
    markReading();
  }
  function hush() {
    saying = null;
    reading = null;
    synth?.cancel();
    markReading();
  }

  /** Show which reply is being read, without drawing the thread again: the reader may have scrolled back to it. */
  function markReading() {
    const text = TEXT[language];
    $('aloud-note').textContent = unspoken ? text.noVoice : '';
    for (const button of document.querySelectorAll('.hear')) {
      const on = thread[Number(button.dataset.entry)] === reading;
      button.setAttribute('aria-pressed', String(on));
      button.firstChild.firstChild.setAttribute('href', on ? '#i-stop' : '#i-speaker');
      button.lastChild.textContent = on ? text.stop : text.hear;
    }
  }

  const call = async (path, body) => {
    const answer = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json().catch(() => ({})) };
  };

  /** What an entry of the thread says, in the page's language where the words are the page's own. */
  function wordsOf(entry) {
    const text = TEXT[language];
    if (!entry.key) return entry.text;
    return typeof text[entry.key] === 'function' ? text[entry.key](owner) : text[entry.key];
  }

  function entryOf(entry, index) {
    const text = TEXT[language];
    const item = made('li', entry.by === 'corvo' ? '' : entry.by);
    if (entry.by === 'passed') {
      const badge = made('span', 'badge');
      badge.append(icon('check'));
      const says = made('div');
      const [title, line] = text.passed[entry.kind];
      says.append(made('strong', '', title), made('span', '', line(owner)), made('span', '', text.next(owner)));
      item.append(badge, says);
      return item;
    }
    if (entry.by === 'note') {
      item.textContent = wordsOf(entry);
      return item;
    }
    const bubble = made('div', 'bubble');
    bubble.dir = 'auto';
    if (entry.by === 'waiting') {
      bubble.append(made('i'), made('i'), made('i'));
      bubble.setAttribute('role', 'img');
      bubble.setAttribute('aria-label', text.thinking);
    } else bubble.textContent = wordsOf(entry);
    item.append(bubble);
    if (entry.by === 'corvo' && synth) {
      const hear = made('button', 'hear');
      hear.type = 'button';
      hear.dataset.entry = String(index);
      hear.append(icon('speaker'), made('span'));
      item.append(hear);
    }
    return item;
  }

  function draw() {
    const text = TEXT[language];
    const list = $('thread');
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    main.dataset.state = state;
    $('role').textContent = owner ? text.role(owner) : '';
    $('languages').setAttribute('aria-label', text.languages);
    $('lang-en').setAttribute('aria-pressed', String(language === 'en'));
    $('lang-ar').setAttribute('aria-pressed', String(language === 'ar'));

    const whole = !['talk', 'form'].includes(state);
    $('state').hidden = !whole;
    if (whole) {
      const [title, line] = state === 'sent' ? [text.sentTitle, text.sent(owner)] : state === 'loading' ? ['', text.loading] : text.states[state];
      $('state-title').textContent = title;
      $('notice').textContent = line;
      $('state-icon').setAttribute('href', `#i-${PICTURE[state]}`);
    } else $('notice').textContent = '';

    $('talk').hidden = state !== 'talk';
    $('aloud-row').hidden = !synth;
    $('aloud-row').dataset.on = String(aloud);
    $('aloud-title').textContent = text.aloud;
    $('aloud-hint').textContent = text.aloudHint;
    $('aloud').setAttribute('aria-checked', String(aloud));
    $('starters').hidden = ended || busy || thread.some((entry) => entry.by === 'mine');
    $('starter-message').textContent = text.starters.message[0];
    $('starter-meeting').textContent = text.starters.meeting[0];
    $('say').hidden = ended;
    $('words-label').textContent = text.words;
    $('words').placeholder = text.words;
    $('send-label').textContent = text.send;
    $('send').title = text.send;
    $('both').textContent = ended ? '' : text.both;
    $('left').textContent = !ended && left !== null && left <= 5 && left > 0 ? text.left(left) : '';

    $('form').hidden = state !== 'form';
    $('form-title').textContent = text.formTitle;
    $('form-why').textContent = text[formWhy](owner);
    $('l-name').textContent = text.name;
    $('l-contact').textContent = text.contact;
    $('h-contact').textContent = owner ? text.contactHint(owner) : '';
    $('l-words').textContent = text.message;
    for (const field of ['name', 'contact', 'words']) {
      $(`e-${field}`).textContent = wrong[field] ? text.wrong[field] : '';
      $(`f-${field}`).setAttribute('aria-invalid', String(Boolean(wrong[field])));
    }
    $('form-wrong').textContent = wrong.fault ? text.fault : '';
    $('f-send').textContent = text.send;

    const visiting = ['talk', 'form', 'sent'].includes(state);
    $('rate').hidden = !(rate.open && visiting);
    $('rate-title').textContent = typeof text.rate[rate.step] === 'function' ? text.rate[rate.step](owner) : text.rate[rate.step];
    $('rate-choices').hidden = rate.step !== 'ask';
    $('rate-more').hidden = rate.step !== 'more';
    $('rate-good').textContent = text.good;
    $('rate-bad').textContent = text.bad;
    $('rate-words-label').textContent = text.rateWords;
    $('rate-words').placeholder = text.rateWords;
    $('rate-send').textContent = text.send;
    $('rate-close-label').textContent = text.close;
    $('rate-close').title = text.close;
    $('rate-open').hidden = !visiting || rate.open || rate.step === 'done';
    $('rate-open').textContent = text.rateOpen;
    $('p-toggle').setAttribute('aria-expanded', String(privacyOpen));
    $('p-more').hidden = !privacyOpen;
    $('p-title').textContent = text.privacy;
    $('p-text').textContent = text.privacyText(owner);
    $('p-policy').textContent = text.policy;
    $('p-terms').textContent = text.terms;

    const grown = thread.length > drawn;
    list.replaceChildren(
      ...thread.map((entry, index) => {
        const item = entryOf(entry, index);
        if (index >= drawn) item.classList.add('new');
        return item;
      }),
    );
    drawn = thread.length;
    markReading();
    /* The newest line stays in sight: when one arrives, and when the page is redrawn around a reader who was at the end. */
    if (grown || atEnd) list.scrollTop = list.scrollHeight;
  }

  /** The small sum that shows a browser is on the other end: a number that gives the challenge a hash starting with so many zero bits. */
  async function prove(challenge, bits) {
    const encoder = new TextEncoder();
    for (let nonce = 0; ; nonce++) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${challenge}.${nonce}`)));
      let zero = true;
      for (let bit = 0; bit < bits && zero; bit++) if (digest[bit >> 3] & (0x80 >> (bit & 7))) zero = false;
      if (zero) return String(nonce);
    }
  }

  /** Once something has been passed on, ask how the page was to use: once, and it can be closed. */
  function offerRating() {
    if (rate.offered) return;
    rate.offered = true;
    rate.open = true;
  }

  function toForm(why) {
    hush();
    formWhy = why;
    state = 'form';
    draw();
    $('f-name').focus();
  }

  async function open() {
    if (!link) {
      state = 'unknown';
      return draw();
    }
    try {
      const opened = await call('/api/open', { link });
      if (opened.body.closed || opened.body.unknown) {
        state = opened.body.closed ? 'closed' : 'unknown';
        return draw();
      }
      if (opened.status !== 200) throw new Error('open');
      owner = opened.body.owner;
      draw();
      const nonce = await prove(opened.body.challenge, opened.body.bits);
      const started = await call('/api/start', { link, challenge: opened.body.challenge, nonce, zone, language });
      if (started.status === 429) {
        state = 'full';
        return draw();
      }
      if (started.body.closed || started.body.unknown) {
        state = started.body.closed ? 'closed' : 'unknown';
        return draw();
      }
      if (!started.body.ok) throw new Error('start');
      left = started.body.left;
      if (!started.body.assistant) return toForm('formWhy');
      thread.push({ by: 'corvo', key: 'greeting' });
      state = 'talk';
      draw();
      /* Not on a phone, where it would bring the keyboard up over the page before it has been read. */
      if (matchMedia('(pointer: fine)').matches) $('words').focus();
    } catch {
      state = 'fault';
      draw();
    }
  }

  async function say(words) {
    if (busy) return;
    busy = true;
    $('send').disabled = true;
    thread.push({ by: 'mine', text: words }, { by: 'waiting' });
    draw();
    const settle = () => {
      thread.splice(thread.findIndex((entry) => entry.by === 'waiting'), 1);
      drawn = Math.min(drawn, thread.length);
      busy = false;
      $('send').disabled = !$('words').value.trim();
    };
    try {
      let answer = await call('/api/say', { text: words, language });
      /* Sent too soon after the last one: wait as long as it says, once. */
      if (answer.status === 429 && answer.body.wait) {
        await new Promise((done) => setTimeout(done, answer.body.wait * 1000 + 200));
        answer = await call('/api/say', { text: words, language });
      }
      settle();
      if (answer.body.closed) {
        state = 'closed';
        return draw();
      }
      if (answer.body.over) {
        thread.push({ by: 'note', key: 'over' });
        if (answer.body.form) return toForm('formOver');
        ended = true;
        return draw();
      }
      if (answer.body.fallback || answer.status === 401) return toForm('formWhy');
      if (answer.status !== 200 || typeof answer.body.reply !== 'string') throw new Error('say');
      const reply = { by: 'corvo', text: answer.body.reply };
      thread.push(reply);
      if (answer.body.passed) {
        thread.push({ by: 'passed', kind: answer.body.passed });
        offerRating();
      }
      left = answer.body.left;
      draw();
      if (aloud) speak(reply);
      if (matchMedia('(pointer: fine)').matches) $('words').focus();
    } catch {
      if (busy) settle();
      thread.push({ by: 'note', key: 'fault' });
      draw();
    }
  }

  function send(words) {
    if (!words || busy) return;
    $('words').value = '';
    $('words').style.height = '';
    hush();
    void say(words);
  }

  $('say').addEventListener('submit', (event) => {
    event.preventDefault();
    send($('words').value.trim());
  });
  $('words').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $('say').requestSubmit();
    }
  });
  $('words').addEventListener('input', () => {
    $('words').style.height = '';
    $('words').style.height = `${$('words').scrollHeight}px`;
    $('send').disabled = busy || !$('words').value.trim();
  });
  $('starters').addEventListener('click', (event) => {
    const starter = event.target.closest('[data-starter]');
    if (starter) send(TEXT[language].starters[starter.dataset.starter][1](owner));
  });

  $('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const body = { name: $('f-name').value.trim(), contact: $('f-contact').value.trim(), words: $('f-words').value.trim() };
    const missing = body.name.length < 2 ? 'name' : !body.contact ? 'contact' : body.words.length < 10 ? 'words' : null;
    const mark = (field) => {
      wrong = { [field]: true };
      draw();
      $(`f-${field}`)?.focus();
    };
    if (missing) return mark(missing);
    busy = true;
    $('f-send').disabled = true;
    try {
      const answer = await call('/api/form', body);
      if (answer.body.closed) state = 'closed';
      else if (answer.status === 400 && answer.body.field) return mark(answer.body.field);
      else if (answer.status === 429) state = 'full';
      else if (!answer.body.ok) state = 'fault';
      else {
        state = 'sent';
        offerRating();
      }
      draw();
    } catch {
      wrong = { fault: true };
      draw();
    } finally {
      busy = false;
      $('f-send').disabled = false;
    }
  });
  $('form').addEventListener('input', () => {
    if (!Object.keys(wrong).length) return;
    wrong = {};
    draw();
  });

  $('aloud').addEventListener('click', () => {
    aloud = !aloud;
    unspoken = false;
    /* Turned on: what the assistant said last is read at once, which is also what lets the browser speak later. */
    if (aloud) speak(thread.findLast((entry) => entry.by === 'corvo'));
    else hush();
    draw();
  });
  $('thread').addEventListener('click', (event) => {
    const hear = event.target.closest('.hear');
    if (!hear) return;
    const entry = thread[Number(hear.dataset.entry)];
    unspoken = false;
    if (entry === reading) hush();
    else speak(entry);
  });
  window.addEventListener('pagehide', hush);

  $('rate-open').addEventListener('click', () => {
    rate.open = true;
    rate.offered = true;
    draw();
  });
  $('rate-close').addEventListener('click', () => {
    rate.open = false;
    draw();
  });
  /* The rating goes at the press, so that it is not lost if nothing more is written. */
  $('rate-choices').addEventListener('click', async (event) => {
    const choice = event.target.closest('[data-rating]');
    if (!choice || rate.step !== 'ask') return;
    rate.rating = choice.dataset.rating;
    rate.step = 'more';
    draw();
    if (matchMedia('(pointer: fine)').matches) $('rate-words').focus();
    const answer = await call('/api/feedback', { rating: rate.rating }).catch(() => null);
    if (answer?.body.ok || rate.step !== 'more') return;
    rate.step = 'failed';
    draw();
  });
  $('rate-more').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (rate.step !== 'more') return;
    const words = $('rate-words').value.trim();
    rate.step = 'done';
    draw();
    if (!words) return;
    const answer = await call('/api/feedback', { rating: rate.rating, words }).catch(() => null);
    if (answer?.body.ok) return;
    rate.step = 'failed';
    draw();
  });
  $('p-toggle').addEventListener('click', () => {
    privacyOpen = !privacyOpen;
    draw();
  });

  for (const code of ['en', 'ar']) {
    $(`lang-${code}`).addEventListener('click', () => {
      if (language === code) return;
      language = code;
      draw();
    });
  }

  /*
   * A phone's keyboard covers the lower part of the page without telling the
   * layout. The page is kept to the part that can still be seen, so that the
   * line being written and the last reply stay in sight, and it says when
   * there is little room. Left alone while the page is zoomed, when the
   * part in sight is small for another reason.
   */
  const view = window.visualViewport;
  function fit(event) {
    if (!view) return;
    const plain = Math.abs(view.scale - 1) < 0.01;
    if (plain) document.documentElement.style.setProperty('--tall', `${Math.round(view.height)}px`);
    else document.documentElement.style.removeProperty('--tall');
    main.toggleAttribute('data-short', plain && view.height < 520);
    /* The phone has moved the page up to show the field; it fits now, so it goes back. */
    if (plain && window.scrollY) window.scrollTo(0, 0);
    /* The room has changed, as when the keyboard comes up: the last reply stays in sight. */
    if (state === 'talk' && event?.type === 'resize') $('thread').scrollTop = $('thread').scrollHeight;
  }
  view?.addEventListener('resize', fit);
  view?.addEventListener('scroll', fit);
  fit();

  draw();
  void open();
})();
