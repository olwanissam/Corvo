import type { IncomingMessage, ServerResponse } from 'node:http';
import { APPLICATION_STATUSES, KINDS, clockTimes, endProblem, ending, isClock, isDay, withDoseTimes, type ApplicationStatus, type Kind } from '../src/core/items.ts';
import { applications, resume, type ApplicationPatch } from './applications.ts';
import { resumeAsWord, resumeFileName } from './docx.ts';
import { JobSearchError, jobSearch, jobSearchSetUp, searchJobs, startJobSearch } from './jobsearch.ts';
import { calendarConnected, onCalendarChange, upcoming } from './calendar.ts';
import { weatherFor } from './weather.ts';
import { handleSpeak, hostedVoice, micKey, voiceSpeed } from './speech.ts';
import { handleChat, handleFile } from './chat.ts';
import { BodyTooLarge, fail, readBytes, readJson, send } from './http.ts';
import { store, type ItemPatch } from './store.ts';
import { topics } from './topics.ts';
import { history } from './transcript.ts';
import { memory } from './memory.ts';
import { MAX_DOCUMENT, documents } from './documents.ts';
import { MAX_CAPTION, MAX_IMAGE_BYTES, MAX_THUMB_BYTES, photos } from './photos.ts';
import { reflect, startReflection } from './reflect.ts';
import { opener } from './opener.ts';
import { keyPoints, keyPointsOn, startKeyPoints } from './keypoints.ts';
import { thinking } from './mind.ts';
import { startReminders } from './remind.ts';
import { startEndings } from './ends.ts';
import { startBriefing } from './briefing.ts';
import { MEMORY_KINDS, type MemoryKind } from '../src/core/items.ts';
import { adoptZone, restoreZone } from './zone.ts';
import { canPick, cheaperModel, chooseFor, chooseModel, mainModel, modelChoice, modelSettings } from './models.ts';
import { isFeature } from '../src/core/models.ts';
import { changeSettings, onFeaturesChange, onHoursChange, settings } from './settings.ts';
import { ties } from './ties.ts';
import { SWITCHABLE } from '../src/core/abilities.ts';
import { overLimit } from './limit.ts';
import { ExportError, exportData } from './export.ts';
import type { SettingsShown } from '../src/core/settings.ts';
import { priceOf, spentToday, usageSummary } from './usage.ts';
import { LedgerError, balanceSheet } from './ledger.ts';
import { activity } from './activity.ts';
import { visitors } from './visitors.ts';
import { waitlist } from './waitlist.ts';
import { meet } from './meet.ts';
import { handleWake } from './wake.ts';
import { GuitarError, guitar } from './guitar.ts';
import { LanguageError, language } from './language.ts';
import { hands } from './hands.ts';
import { HabitError, habits } from './habits.ts';
import { HealthError, health } from './health.ts';
import { ThoughtError, thoughts } from './thoughts.ts';

restoreZone();
startReflection();
startKeyPoints();
startJobSearch();
startReminders();
startEndings();
startBriefing();

/**
 * Every /api route. Returns false when the request is not for the API, so
 * the caller can go on to serve the page.
 *
 *   POST   /api/chat        talk to the assistant
 *   POST   /api/file        the same, with a file attached (a form: file, text, mode)
 *   GET    /api/items       everything it keeps track of
 *   POST   /api/items       add an item from a card; { times } for a medication taken more than once a day
 *   PATCH  /api/items/:id   change one; { doses } sets a medication's dose times, { dose, done } ticks one dose, { dose, announced } notes it was spoken of
 *   DELETE /api/items/:id   remove one
 *   POST   /api/items/restore  put back one that was just removed
 *   GET    /api/topics      things saved to dig into later
 *   POST   /api/topics      save one: { title, note, results }
 *   PATCH  /api/topics/:id  { done } marks it read or unread
 *   DELETE /api/topics/:id  remove one
 *   GET    /api/thoughts    the user's own ideas, on the To consider board
 *   POST   /api/thoughts    { title, note } note a new one, as a seed
 *   PATCH  /api/thoughts/:id  { title, stage, what, why, questions, decisions, notes, note, phases, related, unrelated, reading, not_reading, taskPhase, dropped, paused, paused_because } change one
 *   DELETE /api/thoughts/:id  remove one
 *   POST   /api/thoughts/:id/tasks      { text, phase, date } add a task to its plan, which also puts it on the board
 *   DELETE /api/thoughts/:id/tasks/:task  take a task out of its plan, and off the board
 *   GET    /api/memories    what the assistant remembers about the user
 *   POST   /api/memories    { kind, text } add one
 *   DELETE /api/memories/:id forget one
 *   GET    /api/documents   what the assistant has written out for the user, and the résumé on file
 *   POST   /api/documents   { title, text } keep one the user wrote on the screen
 *   PATCH  /api/documents/:id { title, text } correct one
 *   DELETE /api/documents/:id remove one
 *   GET    /api/photos      the gallery, the newest first
 *   POST   /api/photos      { image, thumb, caption, width, height } post one; the two pictures in base64, already made small by the page
 *   PATCH  /api/photos/:id  { caption } change what is written about one
 *   DELETE /api/photos/:id  remove one, with its files
 *   GET    /api/photos/:id/image, /api/photos/:id/thumb  the picture itself, and its thumbnail
 *   POST   /api/reflect     review recent conversations and tidy the memory now
 *   GET    /api/applications            job applications, and the résumé on file
 *   PATCH  /api/applications/:id        { status, followUpOn, note }
 *   DELETE /api/applications/:id        remove one
 *   GET    /api/applications/:id/resume the résumé written for one, as a Word file
 *   PUT    /api/resume      { text } replace the résumé on file
 *   GET    /api/job-search  the morning job search: its settings and how the last run went
 *   PUT    /api/job-search  { on, brief, hour, weekdays } change it
 *   POST   /api/job-search/run  search now, in the background
 *   GET    /api/health      the health profile, the log of workouts, cardio and weights, and the medications taken by day
 *   POST   /api/health/entries      { kind, day, ... } log a workout, cardio or a weight
 *   DELETE /api/health/entries/:id  remove one
 *   PUT    /api/health/profile      { heightCm, goalKg, gymTarget, cardioTarget, conditions } change the profile
 *   GET    /api/habits      the habits and the days each was done on
 *   POST   /api/habits      { name, icon, target, source, item } start tracking one
 *   PUT    /api/habits/:id  { name, icon, target, item } change one
 *   DELETE /api/habits/:id  stop tracking one
 *   PUT    /api/habits/:id/days/:day  { done } mark it as done, or not, on a day
 *   GET    /api/guitar      the guitar practice log and the minutes a day aimed for
 *   POST   /api/guitar/sessions  what a stretch of practice on the Guitar screen measured
 *   DELETE /api/guitar/sessions/:id  take one out
 *   PUT    /api/guitar/aim  { minutes } a day to aim for
 *   GET    /api/language    the language coach's record: level, how each word stands, sessions, corrections
 *   POST   /api/language/recall  { word, right } one word recalled, or not
 *   POST   /api/language/sessions  { kind, seconds, right, of, passage } what a stretch of practice came to
 *   PUT    /api/language/settings  { level, fresh } the level taught at and the new words a day
 *   POST   /api/control/answer  { token, ok, text } what came of a control the assistant asked the page to work
 *   GET    /api/calendar    today's and tomorrow's calendar events
 *   GET    /api/usage       what the model cost per day and purpose; ?days=14
 *   GET    /api/model       the two models, their list prices and which is in use
 *   PUT    /api/model       { use: 'main' | 'cheaper' } pick one, from the next request on
 *   GET    /api/activity    every change made, newest first; ?before=<ISO time> for older ones
 *   POST   /api/activity/undo  { ids } take those changes back
 *   GET    /api/wake        the wake word: the phrase and the model files to load
 *   GET    /api/wake/:file  one of those files
 *   GET    /api/voice       whether a hosted voice is configured, its pace, and the keyboard's key for the microphone
 *   POST   /api/speak       { text } as MP3 audio in the hosted voice
 *   GET    /api/weather     the weather where the user is
 *   GET    /api/history     past exchanges, newest first; ?before=<ISO time> for older ones
 *   GET    /api/export      everything kept in the data folder, as a zip to download (keys left out)
 *   GET    /api/settings    the settings picked on the Settings screen (theme, daily spending limit, quiet hours, background work); PUT with any of them changes those
 *   GET    /api/models      which model each kind of work uses and the models that can be picked; PUT { feature, model | null } picks one
 *   GET    /api/keypoints   the key points picked from finished conversations, each with the time of its exchange
 *   POST   /api/zone        { zone } the user's time zone, as their browser reports it
 *   GET    /api/events      server-sent events: one message per change to an item, a named event
 *                           when the topics, the ideas to consider, the memory, the job hunt, the health log, the habits or the guitar log change, and an `activity`
 *                           event carrying each new entry of the activity log
 */
/** The browser a request came from, in two or three words, for the voice log. */
function browserOf(agent: string): string {
  const phone = /iPhone|iPad|iPod/.test(agent) ? 'iPhone' : /Android/.test(agent) ? 'Android' : '';
  const name = /CriOS|Chrome\//.test(agent) && !/Edg|OPR|SamsungBrowser/.test(agent) ? 'Chrome' : /Edg/.test(agent) ? 'Edge' : /SamsungBrowser/.test(agent) ? 'Samsung Internet' : /FxiOS|Firefox/.test(agent) ? 'Firefox' : /Safari/.test(agent) ? 'Safari' : 'another browser';
  return phone ? `${name} on ${phone}` : name;
}

export function handleApi(req: IncomingMessage, res: ServerResponse): boolean {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (!pathname.startsWith('/api/')) return false;

  route(req, res, pathname).catch((error) => {
    console.error('[api]', error);
    if (!res.headersSent) fail(res, 500, 'Something went wrong on my side.');
  });
  return true;
}

async function route(req: IncomingMessage, res: ServerResponse, pathname: string) {
  if (pathname === '/api/chat') return handleChat(req, res);
  if (pathname === '/api/file') return handleFile(req, res);
  if (pathname === '/api/events' && req.method === 'GET') return events(req, res);
  /* How a spoken message ended, and a reply that made no sound, in numbers and never in words: written to the log, where a failure can be looked up. */
  if (pathname === '/api/voice/trace' && req.method === 'POST') {
    const trace = (await readJson(req)) as Record<string, unknown>;
    const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : -1);
    const word = (value: unknown) => (typeof value === 'string' ? value.replace(/[^\w -]/g, '').slice(0, 40) : '');
    const on = browserOf(String(req.headers['user-agent'] ?? ''));
    /* What the voice detector said of itself (src/voice/ears.ts): a few fixed words and numbers. */
    const detector = typeof trace.detector === 'string' ? trace.detector.replace(/[^\w -]/g, '').slice(0, 150) : '';
    const heardBy = detector ? `, detector ${detector}` : '';
    if (trace.kind === 'over') {
      const what =
        trace.what === 'spoken'
          ? `reply spoken over${number(trace.since) >= 0 ? `, ${number(trace.since)} ms into his speaking` : ', before he spoke'}`
          : trace.what === 'paused'
            ? `reply paused for a voice, on a phone${number(trace.since) >= 0 ? `, ${number(trace.since)} ms into his speaking` : ', before he spoke'}`
            : trace.what === 'carried'
              ? 'no word followed, so the reply carried on'
              : trace.what === 'unused'
                ? 'reply heard out with the detector listening'
                : `replies cannot be spoken over: ${trace.what === 'off' ? 'the setting is off' : trace.what === 'browser' ? 'not possible in this browser' : trace.what === 'voice' ? "he speaks in the browser's own voice" : trace.what === 'detector' ? 'the voice detector did not start' : 'unknown'}`;
      console.log(`[voice] ${what}${heardBy}, ${on}`);
      return send(res, 200, {});
    }
    if (trace.kind === 'silent') {
      const what = trace.reason === 'browser voice' ? "reply spoken in the browser's own voice" : `reply not heard: ${word(trace.reason) || 'unknown'}`;
      console.log(`[voice] ${what}, output ${word(trace.output) || 'unknown'}, ${on}`);
      return send(res, 200, {});
    }
    const why = ['pause', 'limit', 'stop', 'engine', 'first', 'hidden'].includes(String(trace.why)) ? String(trace.why) : 'unknown';
    console.log(
      `[voice] message ended: ${why}, ${number(trace.length)} characters, ${number(trace.sinceWord)} ms after the last word, voice ${number(trace.sinceVoice)} ms ago, waiting ${number(trace.patience)} ms, ${number(trace.restarts)} restarts, ${number(trace.revived)} revived, ${number(trace.runs)} runs over ${number(trace.lasted)} ms${word(trace.error) ? `, error ${word(trace.error)}` : ''}${trace.phone === true ? ', phone' : ''}${heardBy}, ${on}`,
    );
    return send(res, 200, {});
  }

  if (pathname === '/api/items') {
    if (req.method === 'GET') {
      await store.ready;
      return send(res, 200, store.shown());
    }
    if (req.method === 'POST') {
      const body = (await readJson(req)) as Record<string, unknown>;
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!KINDS.includes(body.kind as Kind) || !text) return fail(res, 400, 'An item needs a kind and a text.');
      const item = store.add(
        {
          kind: body.kind as Kind,
          text,
          time: isClock(body.time) ? body.time : undefined,
          ...(body.kind === 'medication' && Array.isArray(body.times) && { times: clockTimes(body.times) }),
          repeat: body.kind !== 'medication' && body.repeat === 'daily' ? 'daily' : undefined,
          important: body.important === true ? true : undefined,
        },
        'screen',
      );
      ties.keptInView(item);
      return send(res, 201, item);
    }
  }

  if (pathname === '/api/items/restore' && req.method === 'POST') {
    const body = (await readJson(req)) as Record<string, unknown>;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!KINDS.includes(body.kind as Kind) || !text || typeof body.id !== 'string' || !/^[0-9a-f]{4,16}$/.test(body.id)) return fail(res, 400, 'That is not an item I removed.');
    const kind = body.kind as Kind;
    const repeat = body.repeat === 'daily' || body.repeat === 'weekly' ? body.repeat : undefined;
    await store.ready;
    return send(
      res,
      200,
      store.restore(
        {
          id: body.id,
          kind,
          text,
          ...(isClock(body.time) && { time: body.time }),
          ...(isDay(body.date) && { date: body.date }),
          ...(repeat && { repeat }),
          ...(repeat === 'weekly' && Number.isInteger(body.weekday) && { weekday: Math.min(6, Math.max(0, body.weekday as number)) }),
          ...(body.important === true && { important: true }),
          ...(ending(body.ends) && { ends: ending(body.ends) }),
          ...(isDay(body.doneOn) && { doneOn: body.doneOn }),
          ...(isDay(body.announcedOn) && { announcedOn: body.announcedOn }),
          /* A medication's doses, as they stood: `settled` in the store drops whatever is not one. */
          ...(kind === 'medication' && Array.isArray(body.doses) && { doses: (body.doses as Record<string, unknown>[]).filter((dose) => dose && isClock(dose.time)).map((dose) => ({ time: dose.time as string, ...(isDay(dose.doneOn) && { doneOn: dose.doneOn }), ...(isDay(dose.announcedOn) && { announcedOn: dose.announcedOn }) })) }),
        },
        'screen',
      ),
    );
  }

  if (pathname === '/api/zone' && req.method === 'POST') {
    adoptZone(((await readJson(req)) as { zone?: unknown }).zone);
    return send(res, 200, {});
  }

  if (pathname === '/api/memories') {
    await memory.ready;
    if (req.method === 'GET') return send(res, 200, memory.list());
    if (req.method === 'POST') {
      const body = (await readJson(req)) as Record<string, unknown>;
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 600) : '';
      if (!text) return fail(res, 400, 'A memory needs some text.');
      const kind = (MEMORY_KINDS as readonly unknown[]).includes(body.kind) ? (body.kind as MemoryKind) : 'about';
      return send(res, 201, memory.add(kind, text));
    }
  }
  if (pathname === '/api/photos' && req.method === 'GET') {
    await photos.ready;
    return send(res, 200, photos.list());
  }
  if (pathname === '/api/photos' && req.method === 'POST') {
    await photos.ready;
    let body: Record<string, unknown>;
    try {
      /* Base64 is a third larger than what it carries, and the caption comes with it. */
      body = JSON.parse((await readBytes(req, Math.ceil(((MAX_IMAGE_BYTES + MAX_THUMB_BYTES) * 4) / 3) + MAX_CAPTION * 6 + 2000)).toString('utf8')) as Record<string, unknown>;
    } catch (error) {
      return error instanceof BodyTooLarge ? fail(res, 413, 'That photo is too large to keep.') : fail(res, 400, 'That could not be read as a photo.');
    }
    const bytes = (value: unknown) => (typeof value === 'string' ? Buffer.from(value, 'base64') : Buffer.alloc(0));
    const caption = typeof body.caption === 'string' ? body.caption : '';
    if (caption.length > MAX_CAPTION) return fail(res, 400, `What is written about a photo can be ${MAX_CAPTION.toLocaleString('en-US')} characters at most.`);
    const kept = photos.add({ image: bytes(body.image), thumb: bytes(body.thumb), caption, width: Number(body.width), height: Number(body.height) });
    return typeof kept === 'string' ? fail(res, 400, kept) : send(res, 201, kept);
  }
  const picture = /^\/api\/photos\/([0-9a-f]+)\/(image|thumb)$/.exec(pathname);
  if (picture && req.method === 'GET') {
    await photos.ready;
    const file = await photos.file(picture[1], picture[2] as 'image' | 'thumb');
    if (!file) return fail(res, 404, 'No such photo.');
    /* A photo never changes once posted, so the browser need not ask for it twice. Private: it is behind the sign-in. */
    res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.bytes.length, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    res.end(file.bytes);
    return true;
  }
  if (/^\/api\/photos\/[0-9a-f]+$/.test(pathname)) {
    await photos.ready;
    const id = pathname.slice('/api/photos/'.length);
    if (req.method === 'DELETE') return photos.remove(id) ? send(res, 200, {}) : fail(res, 404, 'No such photo.');
    if (req.method === 'PATCH') {
      const body = (await readJson(req)) as Record<string, unknown>;
      if (typeof body.caption !== 'string') return fail(res, 400, 'Give the caption.');
      if (body.caption.length > MAX_CAPTION) return fail(res, 400, `What is written about a photo can be ${MAX_CAPTION.toLocaleString('en-US')} characters at most.`);
      const changed = photos.change(id, body.caption);
      return changed ? send(res, 200, changed) : fail(res, 404, 'No such photo.');
    }
  }
  if (pathname === '/api/documents' && req.method === 'GET') {
    await documents.ready;
    return send(res, 200, documents.all());
  }
  if (pathname === '/api/documents' && req.method === 'POST') {
    await documents.ready;
    const body = (await readJson(req)) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const text = typeof body.text === 'string' ? body.text : '';
    if (!title) return fail(res, 400, 'A document needs a title.');
    if (!text.trim()) return fail(res, 400, 'A document needs some text.');
    if (text.length > MAX_DOCUMENT) return fail(res, 400, `A document holds ${MAX_DOCUMENT.toLocaleString('en-US')} characters at most.`);
    return send(res, 200, documents.write(title, text));
  }
  if (pathname.startsWith('/api/documents/')) {
    await documents.ready;
    const id = pathname.slice('/api/documents/'.length);
    if (req.method === 'DELETE') return documents.remove(id) ? send(res, 200, {}) : fail(res, 404, 'No such document.');
    if (req.method === 'PATCH') {
      const body = (await readJson(req)) as Record<string, unknown>;
      const title = typeof body.title === 'string' ? body.title : undefined;
      const text = typeof body.text === 'string' ? body.text : undefined;
      if (text !== undefined && !text.trim()) return fail(res, 400, 'A document needs some text. Remove it instead.');
      if (text !== undefined && text.length > MAX_DOCUMENT) return fail(res, 400, `A document holds ${MAX_DOCUMENT.toLocaleString('en-US')} characters at most.`);
      const changed = documents.change(id, { ...(title !== undefined && { title }), ...(text !== undefined && { text }) });
      return changed ? send(res, 200, changed) : fail(res, 404, 'No such document.');
    }
  }

  if (pathname.startsWith('/api/memories/') && req.method === 'DELETE') {
    await memory.ready;
    return memory.remove(pathname.slice('/api/memories/'.length)) ? send(res, 200, {}) : fail(res, 404, 'No such memory.');
  }

  if (pathname === '/api/reflect' && req.method === 'POST') return send(res, 200, await reflect());

  /* The user has come back to the page: a line to open with, or null, which is the usual answer. */
  if (pathname === '/api/opener' && req.method === 'POST') return send(res, 200, { say: thinking() ? null : await opener() });

  if (pathname === '/api/applications' && req.method === 'GET') {
    await applications.ready;
    return send(res, 200, { resume: resume.get(), applications: applications.list() });
  }
  if (pathname === '/api/resume' && req.method === 'PUT') {
    await applications.ready;
    const body = (await readJson(req)) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 40_000) : '';
    if (text.length < 200) return fail(res, 400, 'That is too short to be a résumé.');
    return send(res, 200, resume.set(text));
  }
  if (pathname === '/api/job-search') {
    await applications.ready;
    if (req.method === 'GET') return send(res, 200, jobSearch.get());
    if (req.method === 'PUT') {
      const body = (await readJson(req)) as Record<string, unknown>;
      return send(
        res,
        200,
        jobSearch.set({
          ...(typeof body.brief === 'string' && { brief: body.brief }),
          ...(typeof body.hour === 'number' && { hour: body.hour }),
          ...(typeof body.on === 'boolean' && { on: body.on }),
          ...(typeof body.weekdays === 'boolean' && { weekdays: body.weekdays }),
        }),
      );
    }
  }
  if (pathname === '/api/job-search/run' && req.method === 'POST') {
    await applications.ready;
    if (!jobSearch.get().brief) return fail(res, 400, 'Say what to look for first.');
    searchJobs().catch((error) => {
      if (!(error instanceof JobSearchError)) console.error('[jobsearch]', error instanceof Error ? error.message : error);
    });
    return send(res, 202, jobSearch.get());
  }
  const application = /^\/api\/applications\/([\w-]+)(\/resume)?$/.exec(pathname);
  if (application) {
    await applications.ready;
    const [, applicationId, file] = application;
    if (file && req.method === 'GET') {
      const found = applications.get(applicationId);
      if (!found?.resume) return fail(res, 404, 'No résumé was written for that one.');
      const name = resumeFileName(found.company, found.role);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        'Cache-Control': 'no-store',
      });
      return void res.end(await resumeAsWord(found.resume));
    }
    if (!file && req.method === 'PATCH') {
      const body = (await readJson(req)) as Record<string, unknown>;
      const patch: ApplicationPatch = {};
      if ((APPLICATION_STATUSES as readonly unknown[]).includes(body.status)) patch.status = body.status as ApplicationStatus;
      if (isDay(body.followUpOn)) patch.followUpOn = body.followUpOn;
      else if (body.followUpOn === null) patch.followUpOn = undefined;
      if (typeof body.note === 'string') patch.note = body.note.trim().slice(0, 40_000);
      const changed = applications.update(applicationId, patch, 'screen');
      return changed ? send(res, 200, changed) : fail(res, 404, 'No such application.');
    }
    if (!file && req.method === 'DELETE') {
      return applications.remove(applicationId, 'screen') ? send(res, 200, {}) : fail(res, 404, 'No such application.');
    }
  }

  if (pathname === '/api/activity' && req.method === 'GET') {
    const before = new URL(req.url ?? '/', 'http://localhost').searchParams.get('before');
    return send(res, 200, activity.list(before && !Number.isNaN(Date.parse(before)) ? before : undefined));
  }
  if (pathname === '/api/bin' && req.method === 'GET') return send(res, 200, activity.bin());

  /*
   * Connecting the owner's Google Calendar, for the invitation an accepted
   * meeting sends. The browser goes to Google from the first address and
   * comes back to the second, which has to be listed for the app at Google.
   */
  if (pathname === '/api/google/calendar/connect' && req.method === 'GET') {
    const host = String(req.headers.host ?? '');
    if (meet.state() === 'unset' || !/^[\w.-]+(:\d+)?$/.test(host)) return fail(res, 409, 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET have to be set on the server first.');
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    res.writeHead(302, { Location: meet.begin(`${proto}://${host}/api/google/calendar/callback`), 'Cache-Control': 'no-store' }).end();
    return;
  }
  if (pathname === '/api/google/calendar/callback' && req.method === 'GET') {
    const outcome = await meet.finish(new URL(req.url ?? '/', 'http://localhost').searchParams);
    visitors.changed();
    const plain = outcome.note.replace(/[&<>"']/g, (mark) => `&#${mark.charCodeAt(0)};`);
    res
      .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      .end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Google Calendar</title><body style="font: 17px/1.5 system-ui, sans-serif; background: #14161b; color: #e8e6e1; max-width: 32rem; margin: 18vh auto; padding: 0 1.5rem"><p data-ok="${outcome.ok}">${plain}</p><p><a style="color: #9db8ff" href="/">Back to the app</a></p></body></html>`);
    return;
  }
  if (pathname === '/api/google/calendar' && req.method === 'DELETE') {
    await meet.disconnect();
    visitors.changed();
    return send(res, 200, {});
  }

  /* The owner's side of the public door. */
  if (pathname === '/api/visitors') {
    if (req.method === 'GET') return send(res, 200, await visitors.view());
    if (req.method === 'PATCH') {
      visitors.set((await readJson(req)) as Record<string, unknown>);
      return send(res, 200, {});
    }
  }
  /* The demo page's waiting list: an address is taken off it, as the page promises it can be. */
  const [, waiting] = /^\/api\/visitors\/waitlist\/([0-9a-f]{12})$/.exec(pathname) ?? [];
  if (waiting && req.method === 'DELETE') return waitlist.remove(waiting) ? send(res, 200, {}) : fail(res, 404, 'That address is no longer on the list.');
  if (pathname === '/api/visitors/links' && req.method === 'POST') {
    const body = (await readJson(req)) as { label?: unknown };
    const link = visitors.link(typeof body.label === 'string' ? body.label : '');
    return link ? send(res, 201, link) : fail(res, 400, 'A link needs a few words saying who it is for.');
  }
  const visitorLink = /^\/api\/visitors\/links\/([0-9a-f]+)$/.exec(pathname)?.[1];
  if (visitorLink && req.method === 'DELETE') return visitors.unlink(visitorLink) ? send(res, 200, {}) : fail(res, 404, 'No such link.');
  const blockedKey = /^\/api\/visitors\/blocked\/([0-9a-f]+)$/.exec(pathname)?.[1];
  if (blockedKey && req.method === 'DELETE') return visitors.unblock(blockedKey) ? send(res, 200, {}) : fail(res, 404, 'That one is not blocked.');
  const visitorRequest = /^\/api\/visitors\/requests\/([0-9a-f]+)$/.exec(pathname)?.[1];
  if (visitorRequest && req.method === 'DELETE') return visitors.remove(visitorRequest) ? send(res, 200, {}) : fail(res, 404, 'That request is no longer there.');
  if (visitorRequest && req.method === 'POST') {
    const body = (await readJson(req)) as { do?: unknown; time?: unknown };
    if (body.do === 'accept' || body.do === 'decline') {
      const outcome = body.do === 'accept' ? await visitors.accept(visitorRequest, Number(body.time)) : visitors.decline(visitorRequest);
      return outcome.ok ? send(res, 200, { note: outcome.note }) : fail(res, 409, outcome.note);
    }
    if (body.do === 'invite') {
      const outcome = await visitors.invite(visitorRequest);
      return outcome.ok ? send(res, 200, { note: outcome.note }) : fail(res, 409, outcome.note);
    }
    if (body.do === 'seen') return visitors.seen(visitorRequest) ? send(res, 200, {}) : fail(res, 404, 'That message is no longer waiting.');
    if (body.do === 'block') return visitors.block(visitorRequest) ? send(res, 200, {}) : fail(res, 404, 'That request is no longer there.');
    return fail(res, 400, 'Accept, decline, invite, seen or block.');
  }
  if (pathname === '/api/activity/undo' && req.method === 'POST') {
    const body = (await readJson(req)) as { ids?: unknown };
    const ids = (Array.isArray(body.ids) ? body.ids : []).filter((id): id is string => typeof id === 'string').slice(0, 50);
    if (ids.length === 0) return fail(res, 400, 'Say which changes to undo.');
    await Promise.all([store.ready, memory.ready, topics.ready, health.ready, habits.ready, thoughts.ready]);
    return send(res, 200, await activity.undo(ids));
  }
  if (pathname === '/api/wake' || pathname.startsWith('/api/wake/')) return handleWake(req, res, pathname);

  if (pathname.startsWith('/api/health')) {
    await health.ready;
    try {
      if (pathname === '/api/health' && req.method === 'GET') return send(res, 200, health.get());
      if (pathname === '/api/health/entries' && req.method === 'POST') return send(res, 201, health.log((await readJson(req)) as Record<string, unknown>));
      if (pathname === '/api/health/profile' && req.method === 'PUT') return send(res, 200, health.setProfile((await readJson(req)) as Record<string, unknown>));
      const entry = /^\/api\/health\/entries\/([\w-]+)$/.exec(pathname)?.[1];
      if (entry && req.method === 'DELETE') return health.remove(entry) ? send(res, 200, {}) : fail(res, 404, 'No such entry.');
    } catch (error) {
      if (error instanceof HealthError) return fail(res, 400, error.message);
      throw error;
    }
  }

  if (pathname.startsWith('/api/guitar')) {
    await guitar.ready;
    try {
      if (pathname === '/api/guitar' && req.method === 'GET') return send(res, 200, guitar.get());
      if (pathname === '/api/guitar/sessions' && req.method === 'POST') return send(res, 201, guitar.add((await readJson(req)) as Record<string, unknown>));
      if (pathname === '/api/guitar/aim' && req.method === 'PUT') return send(res, 200, guitar.setAim(((await readJson(req)) as { minutes?: unknown }).minutes));
      const [, id] = /^\/api\/guitar\/sessions\/([\w-]+)$/.exec(pathname) ?? [];
      if (id && req.method === 'DELETE') return guitar.remove(id) ? send(res, 200, {}) : fail(res, 404, 'No such session.');
    } catch (error) {
      if (error instanceof GuitarError) return fail(res, 400, error.message);
      throw error;
    }
    return fail(res, 404, 'Not found.');
  }

  if (pathname === '/api/control/answer' && req.method === 'POST') {
    const body = (await readJson(req)) as Record<string, unknown>;
    return hands.answer(body.token, body) ? send(res, 200, {}) : fail(res, 404, 'Nobody is waiting for that answer.');
  }

  if (pathname.startsWith('/api/language')) {
    try {
      if (pathname === '/api/language' && req.method === 'GET') return send(res, 200, language.get());
      if (pathname === '/api/language/recall' && req.method === 'POST') return send(res, 200, language.recall((await readJson(req)) as Record<string, unknown>));
      if (pathname === '/api/language/sessions' && req.method === 'POST') return send(res, 201, language.add((await readJson(req)) as Record<string, unknown>));
      if (pathname === '/api/language/settings' && req.method === 'PUT') return send(res, 200, language.set((await readJson(req)) as Record<string, unknown>));
    } catch (error) {
      if (error instanceof LanguageError) return fail(res, 400, error.message);
      throw error;
    }
  }

  if (pathname.startsWith('/api/habits')) {
    await habits.ready;
    try {
      if (pathname === '/api/habits' && req.method === 'GET') return send(res, 200, habits.shown());
      if (pathname === '/api/habits' && req.method === 'POST') return send(res, 201, habits.add((await readJson(req)) as Record<string, unknown>));
      const [, id, day] = /^\/api\/habits\/([\w-]+)(?:\/days\/(\d{4}-\d{2}-\d{2}))?$/.exec(pathname) ?? [];
      if (id && day && req.method === 'PUT') {
        habits.mark(id, { day, done: ((await readJson(req)) as { done?: unknown }).done }, 'screen');
        return send(res, 200, {});
      }
      if (id && !day && req.method === 'PUT') return send(res, 200, habits.change(id, (await readJson(req)) as Record<string, unknown>));
      if (id && !day && req.method === 'DELETE') return habits.remove(id) ? send(res, 200, {}) : fail(res, 404, 'No such habit.');
    } catch (error) {
      if (error instanceof HabitError) return fail(res, error.message.startsWith('No habit has the id') ? 404 : 400, error.message);
      throw error;
    }
  }

  if (pathname.startsWith('/api/thoughts')) {
    await thoughts.ready;
    try {
      if (pathname === '/api/thoughts' && req.method === 'GET') return send(res, 200, thoughts.list());
      if (pathname === '/api/thoughts' && req.method === 'POST') return send(res, 201, thoughts.add((await readJson(req)) as Record<string, unknown>));
      const [, id, tasks, task] = /^\/api\/thoughts\/([\w-]+)(?:(\/tasks)(?:\/([\w-]+))?)?$/.exec(pathname) ?? [];
      if (id && !tasks && req.method === 'PATCH') return send(res, 200, thoughts.change(id, (await readJson(req)) as Record<string, unknown>, 'screen'));
      if (id && !tasks && req.method === 'DELETE') return thoughts.remove(id) ? send(res, 200, {}) : fail(res, 404, 'No such idea.');
      if (id && tasks && !task && req.method === 'POST') return send(res, 201, thoughts.plan(id, await readJson(req), 'screen').thought);
      if (id && tasks && task && req.method === 'DELETE') return send(res, 200, thoughts.unplan(id, task, 'screen'));
    } catch (error) {
      if (error instanceof ThoughtError) return fail(res, error.message.startsWith('No idea on the To consider board') ? 404 : 400, error.message);
      throw error;
    }
    return fail(res, 404, 'Not found.');
  }

  /* The Balances screen: the accounts and the month, worked out by the expense tracker's own code. */
  if (pathname === '/api/balances' && req.method === 'GET') {
    try {
      return send(res, 200, { sheet: await balanceSheet() });
    } catch (error) {
      /* Not set up, or the tracker could not be reached: the screen says which, in words. */
      if (!(error instanceof LedgerError)) console.error('[balances]', error);
      return send(res, 200, { unavailable: error instanceof LedgerError ? error.message : 'The expense tracker could not be read just now.' });
    }
  }
  if (pathname === '/api/usage' && req.method === 'GET') {
    const days = Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('days'));
    return send(res, 200, usageSummary(days >= 1 && days <= 365 ? days : 14));
  }
  if (pathname === '/api/model') {
    const models = () => ({
      use: modelChoice(),
      main: { id: mainModel(), ...(priceOf(mainModel()) ?? { input: null, output: null }) },
      cheaper: { id: cheaperModel(), ...(priceOf(cheaperModel()) ?? { input: null, output: null }) },
    });
    if (req.method === 'GET') return send(res, 200, models());
    if (req.method === 'PUT') {
      const body = (await readJson(req)) as { use?: unknown };
      if (body.use !== 'main' && body.use !== 'cheaper') return fail(res, 400, 'Say which model to use: "main" or "cheaper".');
      chooseModel(body.use);
      return send(res, 200, models());
    }
  }
  /* Export my data: everything kept, as one zip file to download. */
  if (pathname === '/api/export' && req.method === 'GET') {
    try {
      const { name, bytes } = exportData();
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': bytes.length, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return void res.end(bytes);
    } catch (error) {
      if (!(error instanceof ExportError)) console.error('[export]', error);
      return fail(res, 500, error instanceof ExportError ? error.message : 'The export could not be made just now.');
    }
  }
  /* The Settings screen: the look, kept here so that every device wears the same one. */
  if (pathname === '/api/settings') {
    const shown = (): SettingsShown => ({ ...settings(), today: spentToday(), over: overLimit(), jobSearchSetUp: jobSearchSetUp(), keyPointsOff: !keyPointsOn(), tied: Object.fromEntries(SWITCHABLE.map((entry) => [entry.id, ties.with(entry.id)] as const).filter(([, things]) => things.length > 0)) });
    if (req.method === 'GET') return send(res, 200, shown());
    if (req.method === 'PUT') {
      const changed = changeSettings(await readJson(req));
      return changed.ok ? send(res, 200, shown()) : fail(res, 400, changed.problem);
    }
  }
  /* The Settings screen: which model each kind of work uses, and every model that can be picked. */
  if (pathname === '/api/models') {
    if (req.method === 'GET') return send(res, 200, await modelSettings());
    if (req.method === 'PUT') {
      const body = (await readJson(req)) as { feature?: unknown; model?: unknown };
      if (!isFeature(body.feature)) return fail(res, 400, 'Say which kind of work the model is for.');
      if (body.model !== null && (typeof body.model !== 'string' || !(await canPick(body.model)))) return fail(res, 400, 'That model is not one that can be picked.');
      chooseFor(body.feature, body.model);
      return send(res, 200, await modelSettings());
    }
  }
  if (pathname === '/api/voice' && req.method === 'GET') return send(res, 200, { hosted: hostedVoice(), speed: voiceSpeed(), micKey: micKey() });
  if (pathname === '/api/speak' && req.method === 'POST') return handleSpeak(req, res, await readJson(req));

  if (pathname === '/api/weather' && req.method === 'GET') {
    try {
      return send(res, 200, await weatherFor());
    } catch (error) {
      return send(res, 503, { error: error instanceof Error ? error.message : 'Weather unavailable' });
    }
  }

  if (pathname === '/api/calendar' && req.method === 'GET') {
    const connected = calendarConnected();
    return send(res, 200, { connected, events: connected ? await upcoming(2) : [] });
  }

  if (pathname === '/api/history' && req.method === 'GET') {
    const before = new URL(req.url ?? '/', 'http://localhost').searchParams.get('before');
    return send(res, 200, await history(before && !Number.isNaN(Date.parse(before)) ? before : undefined));
  }

  /* What was pinned from finished conversations, for the History screen. */
  if (pathname === '/api/keypoints' && req.method === 'GET') return send(res, 200, keyPoints());

  if (pathname === '/api/topics') {
    if (req.method === 'GET') {
      await topics.ready;
      return send(res, 200, topics.list());
    }
    if (req.method === 'POST') {
      const body = (await readJson(req)) as Record<string, unknown>;
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const results = (Array.isArray(body.results) ? body.results : [])
        .filter((page): page is { title: string; url: string } => typeof page?.title === 'string' && /^https?:\/\//.test(page?.url))
        .map(({ title, url }) => ({ title, url }));
      if (!title || results.length === 0) return fail(res, 400, 'A topic needs a title and at least one page.');
      return send(res, 201, topics.add({ title, note: typeof body.note === 'string' ? body.note.trim() : '', results }));
    }
  }
  const topicId = /^\/api\/topics\/([\w-]+)$/.exec(pathname)?.[1];
  if (topicId && req.method === 'PATCH') {
    const body = (await readJson(req)) as { done?: unknown };
    const topic = topics.setDone(topicId, body.done === true);
    return topic ? send(res, 200, topic) : fail(res, 404, 'No such topic.');
  }
  if (topicId && req.method === 'DELETE') {
    return topics.remove(topicId) ? send(res, 200, {}) : fail(res, 404, 'No such topic.');
  }

  const id = /^\/api\/items\/([\w-]+)$/.exec(pathname)?.[1];
  if (id && req.method === 'PATCH') {
    const body = (await readJson(req)) as Record<string, unknown>;
    /* One dose of a medication taken several times a day: ticked, unticked, or noted as spoken of. */
    if (isClock(body.dose)) {
      const item = typeof body.done === 'boolean' ? store.tick(id, body.dose, body.done, 'screen') : body.announced === true ? store.announced(id, body.dose, 'screen') : null;
      return item ? send(res, 200, item) : fail(res, 404, 'No such dose.');
    }
    /* The times of a medication's doses: one is its time, two or more make it a medication with doses. A time it already had keeps its tick. */
    if (Array.isArray(body.doses)) {
      const current = store.list().find((item) => item.id === id);
      if (!current) return fail(res, 404, 'No such item.');
      const times = clockTimes(body.doses);
      if (current.kind !== 'medication' || times.length === 0) return fail(res, 400, 'Give the times of the doses of a medication.');
      const next = withDoseTimes(current, times);
      const item = store.update(id, next.doses ? { doses: next.doses } : { doses: undefined, time: next.time, doneOn: next.doneOn, announcedOn: next.announcedOn }, 'screen');
      return item ? send(res, 200, item) : fail(res, 404, 'No such item.');
    }
    const patch: ItemPatch = {};
    /* null clears a field; a missing key leaves it alone. */
    for (const key of ['text', 'time', 'date', 'doneOn', 'announcedOn'] as const) {
      if (typeof body[key] === 'string') patch[key] = body[key];
      else if (body[key] === null && key !== 'text') patch[key] = undefined;
    }
    if (typeof body.important === 'boolean') patch.important = body.important;
    /* When it stops by itself: { on, after }, either or both, or null for never. The count of times done so far is the server's own and is kept. */
    if (body.ends === null) patch.ends = undefined;
    else if (body.ends !== undefined) {
      const current = store.list().find((item) => item.id === id);
      if (!current) return fail(res, 404, 'No such item.');
      const problem = endProblem(current, body.ends);
      if (problem) return fail(res, 400, problem);
      patch.ends = ending({ ...(body.ends as object), done: current.ends?.done });
    }
    /* From the cards an item is switched between repeating every day and not at all. */
    if (body.repeat === 'daily') Object.assign(patch, { repeat: 'daily', weekday: undefined, date: undefined });
    else if (body.repeat === null) Object.assign(patch, { repeat: undefined, weekday: undefined });
    const item = store.update(id, patch, 'screen');
    return item ? send(res, 200, item) : fail(res, 404, 'No such item.');
  }
  if (id && req.method === 'DELETE') {
    return store.remove(id, 'screen') ? send(res, 200, {}) : fail(res, 404, 'No such item.');
  }

  fail(res, 404, 'No such route.');
}

function events(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  const stop = store.onChange((change) => res.write(`data: ${JSON.stringify(change)}\n\n`));
  const stopTopics = topics.onChange(() => res.write('event: topics\ndata: {}\n\n'));
  const stopMemory = memory.onChange(() => res.write('event: memories\ndata: {}\n\n'));
  const stopDocuments = documents.onChange(() => res.write('event: documents\ndata: {}\n\n'));
  const stopPhotos = photos.onChange(() => res.write('event: photos\ndata: {}\n\n'));
  const stopThoughts = thoughts.onChange(() => res.write('event: thoughts\ndata: {}\n\n'));
  const jobsChanged = () => res.write('event: jobs\ndata: {}\n\n');
  const stopJobs = [applications.onChange(jobsChanged), jobSearch.onChange(jobsChanged)];
  const stopHealth = health.onChange(() => res.write('event: health\ndata: {}\n\n'));
  const stopHabits = habits.onChange(() => res.write('event: habits\ndata: {}\n\n'));
  const stopFeatures = onFeaturesChange(() => res.write('event: features\ndata: {}\n\n'));
  const stopHours = onHoursChange(() => res.write('event: hours\ndata: {}\n\n'));
  const stopGuitar = guitar.onChange(() => res.write('event: guitar\ndata: {}\n\n'));
  const stopLanguage = language.onChange(() => res.write('event: language\ndata: {}\n\n'));
  const stopVisitors = visitors.onChange(() => res.write('event: visitors\ndata: {}\n\n'));
  const stopWaitlist = waitlist.onChange(() => res.write('event: visitors\ndata: {}\n\n'));
  const stopCalendar = onCalendarChange(() => res.write('event: calendar\ndata: {}\n\n'));
  const stopActivity = activity.onChange((news) => res.write(`event: activity\ndata: ${JSON.stringify(news)}\n\n`));
  const heartbeat = setInterval(() => res.write(': still here\n\n'), 25_000);
  req.on('close', () => {
    stop();
    stopTopics();
    stopMemory();
    stopDocuments();
    stopPhotos();
    stopThoughts();
    stopJobs.forEach((stop) => stop());
    stopActivity();
    stopHealth();
    stopHabits();
    stopFeatures();
    stopHours();
    stopGuitar();
    stopLanguage();
    stopVisitors();
    stopWaitlist();
    stopCalendar();
    clearInterval(heartbeat);
  });
}
