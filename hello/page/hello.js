/* The public page: a short conversation with the assistant, or, when it cannot be asked, a plain form. */
(() => {
  const TEXT = {
    en: {
      role: (owner) => `AI assistant for ${owner}`,
      other: 'عربي',
      aloud: 'Read aloud',
      aloudHint: 'Read the assistant\'s replies aloud, with this device\'s own voice',
      noVoice: 'This device has no voice for this language, so the reply was not read aloud.',
      loading: 'One moment…',
      unknown: 'This link is not active. Ask the person who gave it to you for a new one.',
      closed: 'No requests are being taken here right now. Please come back later.',
      full: 'This door has had as many visits as it takes in a day. Please come back tomorrow.',
      fault: 'Something went wrong on this side. Please try again in a little while.',
      greeting: (owner) => `Hello, I'm Corvo, an AI assistant for ${owner}. I can pass a message on to them, or ask them for a 30-minute online meeting. I can't promise anything on their behalf. Who am I speaking with?`,
      words: 'Your message',
      send: 'Send',
      thinking: '…',
      left: (count) => (count === 1 ? '1 message left in this conversation.' : `${count} messages left in this conversation.`),
      over: 'This conversation has reached its length.',
      passed: { message: (owner) => `Message passed on. ${owner} has been notified.`, meeting: (owner) => `Meeting requested, not yet confirmed. ${owner} has been notified.` },
      formWhy: (owner) => `The assistant cannot answer just now. You can leave a message for ${owner} here instead.`,
      formOver: (owner) => `You can still leave a message for ${owner} here.`,
      name: 'Your name',
      contact: 'Email address or phone number',
      message: 'What is it about?',
      wrong: { name: 'Please give your name.', contact: 'Please give an email address or a phone number.', words: 'Please say what it is about, in a sentence or two.' },
      sent: (owner) => `Sent. ${owner} has been notified of your message and will get in touch personally if they take it up. No confirmation is sent from here.`,
      privacy: 'What happens to what you write',
      privacyText: (owner) => `You are writing to an AI assistant (Claude, a model made by Anthropic), not to a person, and what you write is processed by it. Your name, your contact details and a summary of what you ask are passed to ${owner} and kept for up to 30 days after your request is dealt with, then deleted. The conversation itself is not stored. Please do not write anything here that you would not put in an email to someone you have not met.`,
    },
    ar: {
      role: (owner) => `مساعد ذكاء اصطناعي لدى ${owner}`,
      other: 'English',
      aloud: 'قراءة صوتية',
      aloudHint: 'قراءة ردود المساعد بصوت مسموع، بصوت هذا الجهاز',
      noVoice: 'لا يوجد على هذا الجهاز صوت لهذه اللغة، فلم يُقرأ الرد.',
      loading: 'لحظة من فضلك…',
      unknown: 'هذا الرابط غير مفعّل. اطلب رابطاً جديداً ممن أرسله إليك.',
      closed: 'لا تُستقبل الطلبات هنا في الوقت الحالي. يُرجى المحاولة لاحقاً.',
      full: 'بلغ هذا الباب الحد الأقصى من الزيارات لهذا اليوم. يُرجى العودة غداً.',
      fault: 'حدث خطأ من جهتنا. يُرجى المحاولة بعد قليل.',
      greeting: (owner) => `مرحباً، أنا كورفو، مساعد ذكاء اصطناعي لدى ${owner}. يمكنني إيصال رسالة إليه، أو طلب اجتماع عبر الإنترنت معه مدته 30 دقيقة. لا أستطيع أن أعد بشيء نيابةً عنه. مع من أتحدث؟`,
      words: 'رسالتك',
      send: 'إرسال',
      thinking: '…',
      left: (count) => `بقي ${count} من الرسائل في هذه المحادثة.`,
      over: 'بلغت هذه المحادثة حدّها الأقصى.',
      passed: { message: (owner) => `تم إيصال الرسالة. أُبلِغ ${owner} بها.`, meeting: (owner) => `طُلب الاجتماع ولم يُؤكَّد بعد. أُبلِغ ${owner} بالطلب.` },
      formWhy: (owner) => `لا يستطيع المساعد الرد الآن. يمكنك ترك رسالة إلى ${owner} هنا.`,
      formOver: (owner) => `ما زال بإمكانك ترك رسالة إلى ${owner} هنا.`,
      name: 'اسمك',
      contact: 'البريد الإلكتروني أو رقم الهاتف',
      message: 'ما الموضوع؟',
      wrong: { name: 'يُرجى كتابة اسمك.', contact: 'يُرجى كتابة بريد إلكتروني أو رقم هاتف.', words: 'يُرجى ذكر الموضوع في جملة أو جملتين.' },
      sent: (owner) => `أُرسلت. أُبلِغ ${owner} برسالتك وسيتواصل معك شخصياً إذا رغب في المتابعة. لا يُرسَل تأكيد من هنا.`,
      privacy: 'ماذا يحدث لما تكتبه',
      privacyText: (owner) => `أنت تكتب إلى مساعد ذكاء اصطناعي (Claude، نموذج من Anthropic) وليس إلى شخص، وما تكتبه يعالجه هذا النموذج. يُرسَل اسمك وبيانات الاتصال بك وملخص طلبك إلى ${owner} وتُحفظ مدة لا تتجاوز 30 يوماً بعد معالجة طلبك ثم تُحذف. المحادثة نفسها لا تُحفظ. يُرجى ألا تكتب هنا ما لا تكتبه في بريد إلكتروني إلى شخص لم تلتقِ به.`,
    },
  };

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
  /* What is on the thread, so that it can be drawn again in the other language where the words are the page's own. */
  const thread = [];

  /*
   * Replies read aloud, for a visitor who asks for it. The voice is the
   * browser's own: nothing is sent anywhere for it, and the door needs no
   * key for it. A browser lets a page speak only after it has been touched,
   * which the button is, and the first thing said is said inside that touch.
   */
  const synth = 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null;
  let aloud = false;
  let unspoken = false;
  /* Held here so that the browser does not drop it in the middle of a sentence. */
  let saying = null;
  const voiceFor = (code) => {
    const voices = synth.getVoices().filter((voice) => voice.lang.toLowerCase().startsWith(code));
    return voices.find((voice) => voice.default) ?? voices.find((voice) => voice.localService) ?? voices[0] ?? null;
  };
  function speak(words) {
    if (!synth || !aloud || !words) return;
    synth.cancel();
    /* A reply is in the language it was written in, which need not be the page's. */
    const code = /[\u0600-\u06ff]/.test(words) ? 'ar' : 'en';
    const voice = voiceFor(code);
    /* With voices to choose from and none for this language, another would only mangle it. */
    unspoken = !voice && synth.getVoices().length > 0;
    if (!unspoken) {
      saying = new SpeechSynthesisUtterance(words);
      saying.lang = voice ? voice.lang : code === 'ar' ? 'ar-SA' : 'en-US';
      if (voice) saying.voice = voice;
      synth.speak(saying);
    }
    $('aloud-note').textContent = unspoken ? TEXT[language].noVoice : '';
  }
  const hush = () => synth?.cancel();

  const call = async (path, body) => {
    const answer = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json().catch(() => ({})) };
  };

  /** What an entry of the thread says, in the page's language where the words are the page's own. */
  function wordsOf(entry) {
    const text = TEXT[language];
    return entry.key ? (entry.kind ? text[entry.key][entry.kind](owner) : typeof text[entry.key] === 'function' ? text[entry.key](owner) : text[entry.key]) : entry.text;
  }

  function draw() {
    const text = TEXT[language];
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    main.dataset.state = state;
    $('role').textContent = owner ? text.role(owner) : '';
    $('language').textContent = text.other;
    $('aloud').hidden = !synth || state !== 'talk';
    $('aloud').textContent = text.aloud;
    $('aloud').title = text.aloudHint;
    $('aloud').setAttribute('aria-pressed', String(aloud));
    $('aloud-note').textContent = aloud && unspoken ? text.noVoice : '';
    $('notice').textContent = state === 'sent' ? text.sent(owner) : (text[state] ?? '');
    if (typeof $('notice').textContent !== 'string' || ['talk', 'form'].includes(state)) $('notice').textContent = '';
    $('talk').hidden = state !== 'talk';
    $('form').hidden = state !== 'form';
    $('words-label').textContent = text.words;
    $('words').placeholder = text.words;
    $('send').textContent = text.send;
    $('left').textContent = left !== null && left <= 5 && left > 0 ? text.left(left) : '';
    $('form-why').textContent = text[formWhy](owner);
    $('l-name').textContent = text.name;
    $('l-contact').textContent = text.contact;
    $('l-words').textContent = text.message;
    $('f-send').textContent = text.send;
    $('p-title').textContent = text.privacy;
    $('p-text').textContent = text.privacyText(owner);
    const list = $('thread');
    list.replaceChildren(
      ...thread.map((entry) => {
        const item = document.createElement('li');
        item.dir = 'auto';
        if (entry.by !== 'corvo') item.className = entry.by;
        item.textContent = wordsOf(entry);
        return item;
      }),
    );
    list.scrollTop = list.scrollHeight;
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

  function toForm(why) {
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
      $('words').focus();
    } catch {
      state = 'fault';
      draw();
    }
  }

  async function say(words) {
    if (busy) return;
    busy = true;
    $('send').disabled = true;
    thread.push({ by: 'mine', text: words }, { by: 'waiting', key: 'thinking' });
    draw();
    const settle = () => {
      thread.splice(thread.findIndex((entry) => entry.by === 'waiting'), 1);
      busy = false;
      $('send').disabled = false;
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
        thread.push({ by: 'passed', key: 'over' });
        draw();
        if (answer.body.form) toForm('formOver');
        else $('say').hidden = true;
        return;
      }
      if (answer.body.fallback || answer.status === 401) return toForm('formWhy');
      if (answer.status !== 200 || typeof answer.body.reply !== 'string') throw new Error('say');
      thread.push({ by: 'corvo', text: answer.body.reply });
      if (answer.body.passed) thread.push({ by: 'passed', key: 'passed', kind: answer.body.passed });
      left = answer.body.left;
      draw();
      speak(answer.body.reply);
      $('words').focus();
    } catch {
      if (busy) settle();
      thread.push({ by: 'passed', key: 'fault' });
      draw();
    }
  }

  $('say').addEventListener('submit', (event) => {
    event.preventDefault();
    const words = $('words').value.trim();
    if (!words || busy) return;
    $('words').value = '';
    $('words').style.height = '';
    hush();
    void say(words);
  });
  $('words').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $('say').requestSubmit();
    }
  });
  $('words').addEventListener('input', () => {
    $('words').style.height = '';
    $('words').style.height = `${$('words').scrollHeight + 2}px`;
  });

  $('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const text = TEXT[language];
    const body = { name: $('f-name').value.trim(), contact: $('f-contact').value.trim(), words: $('f-words').value.trim() };
    const missing = body.name.length < 2 ? 'name' : !body.contact ? 'contact' : body.words.length < 10 ? 'words' : null;
    if (missing) return void ($('form-wrong').textContent = text.wrong[missing]);
    busy = true;
    $('f-send').disabled = true;
    try {
      const answer = await call('/api/form', body);
      if (answer.body.closed) state = 'closed';
      else if (answer.status === 400 && answer.body.field) return void ($('form-wrong').textContent = text.wrong[answer.body.field]);
      else if (answer.status === 429) state = 'full';
      else if (!answer.body.ok) state = 'fault';
      else state = 'sent';
      draw();
    } catch {
      $('form-wrong').textContent = text.fault;
    } finally {
      busy = false;
      $('f-send').disabled = false;
    }
  });
  $('form').addEventListener('input', () => ($('form-wrong').textContent = ''));

  $('aloud').addEventListener('click', () => {
    aloud = !aloud;
    unspoken = false;
    /* Turned on: what the assistant said last is read at once, which is also what lets the browser speak later. */
    if (aloud) speak(wordsOf(thread.findLast((entry) => entry.by === 'corvo') ?? { text: '' }));
    else hush();
    draw();
  });
  window.addEventListener('pagehide', hush);

  $('language').addEventListener('click', () => {
    language = language === 'ar' ? 'en' : 'ar';
    draw();
  });

  draw();
  void open();
})();
