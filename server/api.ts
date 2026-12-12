import type { IncomingMessage, ServerResponse } from 'node:http';
import { KINDS, isClock, type Kind } from '../src/core/items.ts';
import { calendarConnected, upcoming } from './calendar.ts';
import { weatherFor } from './weather.ts';
import { handleSpeak, hostedVoice, voiceSpeed } from './speech.ts';
import { handleChat } from './chat.ts';
import { fail, readJson, send } from './http.ts';
import { store, type ItemPatch } from './store.ts';
import { topics } from './topics.ts';
import { history } from './transcript.ts';
import { memory } from './memory.ts';
import { reflect, startReflection } from './reflect.ts';
import { MEMORY_KINDS, type MemoryKind } from '../src/core/items.ts';
import { adoptZone, restoreZone } from './zone.ts';

restoreZone();
startReflection();

/**
 * Every /api route. Returns false when the request is not for the API, so
 * the caller can go on to serve the page.
 *
 *   POST   /api/chat        talk to the assistant
 *   GET    /api/items       everything it keeps track of
 *   POST   /api/items       add an item from a card
 *   PATCH  /api/items/:id   change one
 *   DELETE /api/items/:id   remove one
 *   GET    /api/topics      things saved to dig into later
 *   POST   /api/topics      save one: { title, note, results }
 *   PATCH  /api/topics/:id  { done } marks it read or unread
 *   DELETE /api/topics/:id  remove one
 *   GET    /api/memories    what the assistant remembers about the user
 *   POST   /api/memories    { kind, text } add one
 *   DELETE /api/memories/:id forget one
 *   POST   /api/reflect     review recent conversations and tidy the memory now
 *   GET    /api/calendar    today's and tomorrow's calendar events
 *   GET    /api/voice       whether a hosted voice is configured
 *   POST   /api/speak       { text } as MP3 audio in the hosted voice
 *   GET    /api/weather     the weather where the user is
 *   GET    /api/history     past exchanges, newest first; ?before=<ISO time> for older ones
 *   POST   /api/zone        { zone } the user's time zone, as their browser reports it
 *   GET    /api/events      server-sent events: one message per change
 */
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
  if (pathname === '/api/events' && req.method === 'GET') return events(req, res);

  if (pathname === '/api/items') {
    if (req.method === 'GET') {
      await store.ready;
      return send(res, 200, store.list());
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
          repeat: body.kind !== 'medication' && body.repeat === 'daily' ? 'daily' : undefined,
          important: body.important === true ? true : undefined,
        },
        'screen',
      );
      return send(res, 201, item);
    }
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
  if (pathname.startsWith('/api/memories/') && req.method === 'DELETE') {
    await memory.ready;
    return memory.remove(pathname.slice('/api/memories/'.length)) ? send(res, 200, {}) : fail(res, 404, 'No such memory.');
  }

  if (pathname === '/api/reflect' && req.method === 'POST') return send(res, 200, await reflect());

  if (pathname === '/api/voice' && req.method === 'GET') return send(res, 200, { hosted: hostedVoice(), speed: voiceSpeed() });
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
    const patch: ItemPatch = {};
    /* null clears a field; a missing key leaves it alone. */
    for (const key of ['text', 'time', 'date', 'doneOn', 'announcedOn'] as const) {
      if (typeof body[key] === 'string') patch[key] = body[key];
      else if (body[key] === null && key !== 'text') patch[key] = undefined;
    }
    if (typeof body.important === 'boolean') patch.important = body.important;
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
  const heartbeat = setInterval(() => res.write(': still here\n\n'), 25_000);
  req.on('close', () => {
    stop();
    stopTopics();
    clearInterval(heartbeat);
  });
}
