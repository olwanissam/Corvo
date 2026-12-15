# Corvo

A personal assistant that lives on a full screen as an animated character. You talk to it by voice or text, on the screen or through Telegram, and it keeps track of your day.

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [How it came to be](#how-it-came-to-be)
- [Setup](#setup)
- [Keeping it on, and private](#keeping-it-on-and-private)

## What it does

- **Conversation** with Claude, spoken aloud with subtitles timed to the voice. What you said and the whole reply stay on screen afterwards, and slow work such as writing a résumé says what it is doing meanwhile.
- **Talking by voice**, hands free or by holding a button. Your words show as you say them, a pause of about two seconds ends your message, and speaking while it answers stops it mid-sentence.
- **Working the screen for you**: ask it to open or close any screen, or to show you a particular task, memory, idea, saved topic or application, and it goes there and lights the thing up. Ask to be walked through a list (ideas, memories, applications, the activity log, saved topics) and it scrolls to each item in turn, lights it and says a sentence about it, in step with its voice; "slower", "faster", "pause", "go back", "next" and "stop" work while it does, spoken or from a small bar. "Scroll down" and "to the top" move the open list. It can mute itself, stop or start listening, and switch the wake word, when asked.
- **Pressing things for you**: beyond opening screens it can work any control on one, by voice: start and stop the guitar drills, pick their chords and tempo, change a setting, fill in a field. Every button, switch, picker and field on every screen has a name it can use, taken from the page itself, and it can be asked what is on the screen and how it is set. A control that removes, sends or undoes something waits for your yes.
- **A wake word**: with the page open, saying "Hey Jarvis" unmutes it, clears the screen in front of it and starts it listening, without a click. The listening for the phrase runs in the browser.
- **Today board**: date and weather, calendar, medication, tasks and reminders, each of which can be switched on or off. Tasks and reminders can repeat daily or weekly, and removing one can be undone for a few seconds. Tasks are read under headings by day (Overdue, Today, Tomorrow, This week, Later, No date), the important ones first within a day, or A to Z at a press.
- **Morning briefing** and spoken reminders when something comes due or a calendar event is about to start.
- **Discussion mode** for thinking things through, with web search and a list of saved topics to dig into later.
- **Finances**: reads an expense-tracker database, records spending you mention, and imports bank statements sent as a file.
- **Files**: attach one to a message on the screen (the paperclip, a drop anywhere on the page, or a paste) or send it on Telegram. A bank statement is imported; any other PDF, Word or text file is read and answered like a message.
- **Telegram**: text, voice notes (transcribed locally with Whisper) and files. A medication or reminder with a time is sent there at that time, with a Done button that ticks it off, so it reaches your phone when the app is closed.
- **Usage**: what every request to the model cost, by day and purpose, on a screen of its own and from `npm run usage`. The same screen has the switch between the main model and a cheaper one. He can read the same figures himself, so "what have you cost me this week?" gets an answer by voice or on Telegram.
- **Job applications**: keeps your résumé on file. Paste a job posting, or send it as a file, and it writes a résumé tailored to that job (delivered as a Word file) and a short note to send with it, logs the application, and sets a reminder to follow up once you say you have sent it. A Jobs screen lists every application with its status, résumé and note.
- **A job search every morning**: say what you are looking for and each morning it searches the web, reads the postings, weighs them against your résumé and sends the best few on Telegram with why each fits, what is missing and how old the posting is. Postings more than a week old, or closed, are left out. "Prepare the second one" has the résumé tailored and the note written. Off until you set it up.
- **Long-term memory**: lasting facts about you (goals, commitments, routines, people, preferences) that it saves as you talk, reviews every night, and shows on a Memory screen where you can delete anything.
- **History**: every conversation, grouped into sessions and searchable.
- **Activity**: a record of every change to your lists, memories, money and job applications, with who made it (the assistant, you on a card, Telegram, the job search or the nightly review) and an Undo for most of them. A notice appears in the corner only for changes made out of sight, one per reply, for five to ten seconds; when several pile up, Skip all clears them together.
- **Health**: a screen with one vitality score out of 100 and what it is made of, a profile (height, weight with its trend and BMI, conditions), each daily medication's last two weeks, training days this week against a target, cardio added up by the day and measured against the first, and a body map that lights the muscles trained lately. You log by talking ("chest and triceps today, ran 10 minutes"), on the screen or on Telegram.
- **Guitar**: a practice coach that listens through the microphone, all of it worked out in the browser with no model and no recording. A tuner; a chord check that says, string by string, whether a held chord rings, is muffled or is the wrong note; a minute of chord changes, counted; a metronome to play along with, the next chord called out, that shows whether each strum was ahead of the click or behind it; and a freestyle mode that only names what is played. Each drill's few numbers are kept, so progress shows over the weeks, and five minutes in a day marks the guitar habit.
- **Habits**: a ring for each habit, always in the toolbar, filled to its strength and lit once the habit is done today. Pressing one opens the Habits screen: its level (new, forming, steady, strong), this week against its target, and a calendar of the last ten weeks. Strength leans on the recent weeks and is not a streak, so a missed day dips it and does not reset it. A habit is done when you tell it ("I practised guitar"), when you tick the reminder it is tied to, or, for the gym and cardio, when a workout or a run is logged.
- **To consider**: a board for ideas of your own. One starts as a seed, a single line typed in or said in passing ("I have been thinking I could…"), and grows a page: what it is, why it matters, open questions, decisions. Pressing Discuss, or asking to talk one through, turns on discussion mode with that idea loaded and its page beside the character, who writes to it as you talk. The same happens by itself when a discussion turns out to be about an idea: one you mention for the first time is noted and loaded, one already on the board is loaded when he reads it, and the talk carries on. What he looks up on the web for the idea in discussion and saves to dig into is tied to it, and listed on its page under Reading. An idea moves from seed to exploring to shaped, then becomes a project with tasks grouped into the phases of its plan, or is dropped on purpose with the reason kept. A project's tasks are ordinary tasks on the Today board, and ticking one there fills the plan. Ideas that bear on each other can be tied together, and the Map view draws the board as dots joined by lines, each coloured by its stage and ringed by how much of its plan is done. An idea left untouched for three weeks is brought up once, no more than one a week, to be grown or let go.
- **Corvo's ideas**: the abilities it notices it lacks, listed on their own screen as things worth building next. You can add your own, copy one to hand to a coding assistant, and remove it when it is built.
- **What's new**: release notes for every feature added and bug fixed, with a mark on the button when there is one you have not seen.

## Architecture

Corvo is one Node process and one browser page. The server owns everything worth keeping and does all the thinking. The page gives it a face and a voice. Telegram is a second way in to the same server.

```mermaid
flowchart LR
  subgraph Browser["Browser page (src/)"]
    Face["Character, cards, subtitles"]
    Ears["Microphone and speaker"]
  end

  Telegram["Telegram chat"]

  subgraph Server["Node server (server/)"]
    Api["Sign-in and /api routes"]
    Mind["mind.ts: conversation and tool loop"]
    Tools["tools.ts: 28 tools"]
    Lists["Items, topics, memory, transcript"]
    Log["activity.ts: record of changes"]
    Review["reflect.ts: nightly review"]
    Search["jobsearch.ts: morning job search"]
    Speech["speech.ts: voice"]
  end

  Claude[("Claude API")]
  Supabase[("Supabase")]
  Local[("data/ folder")]
  Feeds["Calendar feed, Open-Meteo"]
  Voices["ElevenLabs or local Piper"]

  Face -->|"POST /api/chat"| Api
  Api -->|"reply stream, change events"| Face
  Ears -->|"POST /api/speak"| Api
  Telegram <-->|"long polling"| Mind
  Api --> Mind
  Mind <--> Claude
  Mind --> Tools
  Tools --> Lists
  Tools --> Feeds
  Lists <--> Supabase
  Lists <--> Local
  Lists --> Log
  Log --> Local
  Log -->|"activity events"| Api
  Review --> Claude
  Search --> Claude
  Search --> Lists
  Search -->|"best few"| Telegram
  Review --> Lists
  Api --> Speech
  Speech --> Voices
```

### The stack

| Layer | Choice |
| --- | --- |
| Page | React 19, TypeScript, Vite. No state library, router or CSS framework: small hand-written stores read with `useSyncExternalStore`, and one stylesheet. |
| Server | Node 22 and its built-in HTTP server, no framework. The TypeScript runs as it is (Node strips the types), so server code has no build step. |
| Model | Claude (`claude-opus-5-5`) through the Anthropic SDK, with streaming, tool use, web search and structured output. |
| Storage | JSON files in `data/`, mirrored to Supabase (Postgres with row-level security) when it is configured. |
| Voice | ElevenLabs, or Piper running locally, or the browser's own voice, played through Web Audio. The browser's speech recognition for listening, and the Silero voice activity detector (`@ricky0123/vad-web`, run in the browser by `onnxruntime-web`) to notice the user speaking over a reply. Whisper, run locally, for Telegram voice notes. |

In development the server code is mounted inside Vite's dev server as a plugin, so `npm run dev` is the whole app. In production `server/index.ts` serves the built page and the same API.

### The server

| Part | Files | What it does |
| --- | --- | --- |
| Entry | `index.ts`, `api.ts`, `http.ts`, `auth.ts` | The HTTP server, every `/api` route, and the sign-in that sits in front of all of it. |
| Thinking | `mind.ts`, `persona.ts`, `tools.ts`, `chat.ts`, `hands.ts` | The conversation with Claude, the fixed instructions, the tools it can call, and the endpoints that stream its reply to a message or to a message with a file. `hands.ts` waits for the page to say what came of a control it was asked to work. |
| Memory | `memory.ts`, `reflect.ts`, `transcript.ts` | Long-term facts, the nightly review that tends them, and the permanent record of everything said. |
| Storage | `synced.ts`, `cloud.ts`, `store.ts`, `topics.ts` | Lists kept locally and in Supabase, and the two lists built on that: tracked items and saved topics. |
| To consider | `thoughts.ts` | The user's own ideas: each one's page, stage, plan, ties to other ideas and the saved topics that belong to it. A project's tasks are created on the board through `store.ts`, and the plan follows them from then on: reworded, ticked or removed there, it changes here. |
| Job hunt | `applications.ts`, `writer.ts`, `docx.ts`, `jobsearch.ts` | The résumé on file, the applications with what was written for each, the writer that tailors a résumé and note in a request of its own, the Word file a résumé is delivered as, and the morning search that finds jobs to apply for. |
| Health | `health.ts` | The health profile and the log of workouts, cardio and weights, and which medications were taken on which day, noted each time a medication on the board changes. |
| Guitar | `guitar.ts` | The practice log: what each drill on the Guitar screen measured, and the daily aim. A day that reaches five minutes is passed to the habits, which mark the habit that counts practice. |
| Habits | `habits.ts` | The habits and the days each was done on. A habit tied to a reminder or task is kept in step with its tick, and one that counts workouts or cardio reads its days from the health log. |
| Record | `activity.ts` | The log of every change: who made it, what it was in words, which reply or run it belonged to, and how to undo it. |
| Cost | `models.ts`, `usage.ts` | The two models and which is in use, and a log of what every request cost, which the `get_usage` tool puts into words for him. |
| Channels | `telegram.ts`, `remind.ts`, `transcribe.ts`, `files.ts` | The Telegram bot, the reminders it sends at their time, voice-note transcription, and reading the words out of PDF and Word files. |
| World | `calendar.ts`, `weather.ts`, `zone.ts` | Calendar feeds, weather, and the user's time zone. |
| Money | `ledger.ts`, `tracker.ts`, `statements.ts` | Reading and writing the expense tracker's database, using that app's own parsing code, and putting the result of a statement import into words. |
| Voice | `speech.ts`, `wake.ts` | Turns a sentence into audio with ElevenLabs or Piper, and hands the page the wake word's model files. |

### The mind

Every channel calls one function, `think` in `mind.ts`. It keeps a single running conversation with Claude and runs the tool loop by hand: the model replies, the server runs whatever tools it asked for, the results go back, and this repeats for up to eight rounds while the text streams out as it is written. A conversation keeps one model and one level of thought for its whole life: everyday talk runs at low effort so replies come quickly, and discussion mode at medium. Switching between the two starts a new conversation, and so do picking the other model on the Usage screen and an hour without a message.

The instructions in `persona.ts` never change. Everything that does change (tracked items, the calendar, the weather, saved topics, job applications, the long-term memory) is attached to the user's turn, each part only when it has changed since the conversation last saw it, and the latest release notes are attached to the first turn of each conversation. That keeps the instructions cached, and it is also required: see [Choices worth knowing](#choices-worth-knowing).

The tools cover tracked items, memory, past conversations, weather, the calendar, saved topics, money, files, the résumé, job applications and the morning job search, plus Anthropic's web search, which runs on their side.

### How a message travels

1. You type, or speak and the browser's speech recognition turns it into text, shown in the message box as it is heard. The page decides when you have finished: after a pause of the length set on the Voice screen, or when the button is let go in hold-to-talk. A Telegram voice note is transcribed on the server by Whisper instead.
2. The page sends it to `POST /api/chat`, which calls `think`. A message with a file attached goes to `POST /api/file` as a form instead; the server reads the words out of the file and carries on the same way.
3. The current state is attached and Claude is called. If it uses a tool that changes something, the server announces the change on `GET /api/events` (server-sent events), the cards update, and the character glances at the card that changed. The change is also written to the activity log, and the page shows a notice for it if it happened somewhere the user is not looking.
4. The reply streams back as one JSON object per line: text, notices that a web search has started or returned, a line to show while a slow tool runs, and any change the assistant wants made on the page itself, such as a screen to open.
5. The page cuts the text into sentences and asks `POST /api/speak` for the audio of each, one at a time and ahead of need, so the next sentence is ready before the current one ends. The clips play one after another from a queue. The speaker reports the moment each sentence starts sounding and how long it lasts, and the subtitles show that sentence a phrase at a time across that span.
6. In a hands-free conversation the microphone stays open meanwhile. If the voice detector hears the user, the voice stops, the queue is emptied and the request is cancelled, which stops the server writing the rest. The next message holds only the words just said; the server adds a note for the model saying what it was answering, how much of the reply was heard, and what it had already done for it.
7. The exchange is appended to the transcript.

### Storage

Storage is local first. Each list (items, topics, memories, the ideas of the To consider board) lives in memory, in a JSON file under `data/`, and in a Supabase table when Supabase is configured. The cloud copy is then the one that counts. Changes are sent up in the background; if that fails, a marker file is left so the local copy is pushed up later instead of being overwritten.

The server signs in to Supabase as the user, so row-level security applies to everything it reads and writes. The transcript is an append-only file, one exchange per line, with a matching table. With no Supabase at all, everything still works from the `data/` folder.

The health log (`data/health.json`), the habits (`data/habits.json`) and the guitar practice log (`data/guitar.json`) are the exception: each is one local file and is not sent to Supabase.

### The record of changes

Every list writes a line to `data/activity.jsonl` when it changes: who made the change, what it was in words ("Ticked off the task \"Buy stamps\""), and, where it can be taken back, what is needed to do that. The writing happens inside the lists themselves, so nothing that changes them can forget to. Who made the change comes from the surrounding call: the conversation loop, the Telegram bot, the job search and the nightly review each run their work inside `activity.during(...)`, and anything outside one of those is the user at a card. Everything changed while answering one message, or during one run of the search, shares a batch id.

`GET /api/activity` returns the log a page at a time, `POST /api/activity/undo` takes entries back, and each new entry is sent to open pages as an `activity` event. The page shows a notice only for what the user could not see happen: anything from Telegram, the job search or the nightly review, and, from the assistant on screen, memories, money and statement imports. A notice gathers one batch and its Undo takes back the whole batch. It stays long enough to read and no longer (`stayFor` in `src/core/activity.ts`): six seconds for one line, a second and a half more for each further line, ten at most, not counting while the pointer is on it or the tab is hidden. With more than one on screen a Skip all button above them dismisses the lot, and takes nothing back. Changes made while no page was open raise no notice later; the Menu shows a count instead.

An undo is itself a change and is logged as one. Statement imports, jobs found, application updates and settings have no undo. The log is kept on this machine only, is not copied to Supabase, and holds the last 3,000 changes.

### Memory

There are three layers:

- **The conversation** itself, held in the server process, up to 120 messages.
- **Long-term memory**: short sentences grouped by kind (goals, projects, commitments, routines, people, preferences, a daily journal). Claude writes them with the `remember`, `update_memory` and `forget` tools. The whole list is handed to it at the start of a conversation and again whenever it has changed. One kind, `feature`, holds abilities worth building; those are shown on the Ideas screen instead of the Memory screen.
- **The transcript**: everything ever said, which Claude can search with a tool. The last eight exchanges are also shown to a conversation that starts fresh, so a restart does not lose the thread.

Every night after 03:00 local time, `reflect.ts` reads the conversations since its last review and asks Claude for a list of additions, updates and removals, returned as structured output and applied to the memory. There are no embeddings and no vector database: the list is small enough to hand over whole.

### The page

| Folder | What is there |
| --- | --- |
| `src/core/` | `assistant.ts` holds the character's observable state: mood, reaction, subtitle, the last exchange, where it is looking. Everything drives the character through it and the character only reads from it. The rest are browser mirrors of server data, the board of cards, `activity.ts`, which holds the record of changes and decides which become notices, `control.ts`, where a reply's requests to change the page are handed to the module that carries them out, `vitality.ts`, the arithmetic of the Health screen, and `strength.ts`, that of the habit rings, both of which the server shares so that the assistant is told the same figures the screen shows, `tour.ts`, which runs a guided tour of a list or of a screen's named parts (the eased scrolling, what is lit, the pace, and the words "slower", "pause" and the rest), `sections.ts`, the names and ids of those parts, which the server reads too, and `brain.ts`, which talks to `/api/chat` and `/api/file`. |
| `src/guitar/` | The guitar coach's hearing, written here with no library. `pitch.ts` finds the note of one string (the McLeod method). `spectrum.ts` turns a stretch of sound into the twelve note names and matches them against chord shapes. `beat.ts` finds the moment each strum begins, hears the metronome's own click come back through the microphone, and works out the tempo. `analyser.ts` feeds a drill with all of that. `drills.ts` holds the five drills as plain classes: none of these files knows of the browser, so the checks run them on made-up sound. `coach.ts` is the rules for what is worth saying aloud during a drill and when it ends, as plain as the drills. `desk.ts` is the one that does know the browser: it opens the microphone, runs the click and the voice, says the coach's remarks, and saves what a drill measured. `src/core/guitar.ts` has the chords and the arithmetic of progress, shared with the server. |
| `src/character/` | The character, an SVG drawn in code. One animation loop eases between expressions defined as plain numbers, blinks, breathes, follows the pointer and looks at cards. |
| `src/modules/` | Capabilities as small modules with a start and a stop: the morning briefing, due reminders, glancing at changes, dozing off when nobody is around, and `control.ts`, which carries out what the assistant asks of the page (open a screen, highlight something, switch its voice or its listening, work a control). `hands.ts` is the part that finds every control on the screen in front, names it and works it. New ones are added to a list in `App.tsx`. |
| `src/ui/` | The cards and the toolbar with its menu, the message box, web results, the history, activity, memory, job application, To consider (`Consider.tsx` for the board and each idea's page, `IdeaMap.tsx` for the map, `Discussing.tsx` for the page shown beside the character during a discussion), Corvo's ideas, health (with `BodyMap.tsx`, the body drawn in plain SVG), habits (`Habits.tsx`, which also draws the rings in the toolbar), guitar (`Guitar.tsx`), usage, voice and release note screens, the notices in the corner, the bar of a tour's controls, and the subtitles. `motion.tsx` holds the three small helpers behind the animations: one keeps a screen drawn for a moment while it closes, one does the same for the rows of a list, and one grows a row in and folds it away at its real height. |
| `src/voice/` | `speaker.ts` fetches each sentence's audio ahead of time, plays the clips from a queue and keeps time for the subtitles. `listener.ts` wraps the browser's speech recognition and decides when a message has ended. `ears.ts` keeps a microphone open with echo cancellation and runs the voice activity detector on it. `conversation.ts` decides whose turn it is: listening, answering, being spoken over. `settings.ts` holds the choices made on the Voice screen. `wake.ts` listens for the wake word: a microphone of its own and three small models run in the browser. |

### What it costs, and what keeps that down

Every request to the model is logged to `data/usage.jsonl` with its token counts and an estimated cost. `npm run usage` prints the last two weeks by day and purpose, `/api/usage` returns the same as JSON, and the Usage screen in the menu shows the last thirty days. His `get_usage` tool reads the same log as text: the totals for today, the week, the month and up to ninety days, what each purpose took, how the cost splits between writing to the cache, reading from it, other input and the replies, and which model is in use. It cannot see the account's bill or the credit left, and says so. The design choices below all come from one fact: the model is sent the whole conversation every time, and what it has seen within the last hour is re-read from a cache at a twentieth of the price.

- **An hour of cache.** The instructions and tool definitions (about 18,000 tokens, measured) and the conversation are cached for an hour, not the default five minutes, because the gaps between a person's messages are usually longer than five minutes.
- **A fresh start after an hour.** Once the cache has lapsed, carrying a long conversation forward means paying for all of it again, so the conversation starts over from a recap, the memory and the state.
- **State only on change.** A part of the state is sent again only when it differs from what the conversation last saw. The memory is not sent again after the assistant's own edits, which it already knows about.
- **Bulky work elsewhere.** A résumé, a posting and the tailored résumé written from them would otherwise ride along in the conversation and be paid for with every later message. `writer.ts` does that work in one request of its own and hands back two sentences. A long file is shown 24,000 characters at a time, with a tool to read on or to search it for a phrase.
- **Nothing changes mid-conversation.** Changing the model or the effort level makes the whole conversation uncached once, so both are fixed when a conversation starts.
- **Two models, and a switch.** `MODEL_MAIN` (Opus 5.5 by default) does everything: conversation, discussion mode, writing, the nightly review and the job search. `MODEL_CHEAPER` (Haiku 5.5 by default, a fortieth of the price for what is sent and written and a twentieth for what is read from the cache) takes over all of it when it is picked on the Usage screen, for when the credit is running low. The choice is kept in `data/model.json`, holds from the next request on, and starts a new conversation, because a conversation cannot change model without being paid for again. Everyday talk ran on Sonnet 5.5 before the switch existed; on Opus 5.5 an everyday message costs about twice as much. How well Haiku 5.5 does the work has not been measured here.
- **Said and done in one request.** A reply after a tool call normally takes a second request, because the words are written once the result is known. Opening a screen has nothing to report, so the model says its line in the same turn as the call and, when the call succeeds, no second request is made. The result waits at the end of the conversation and the user's next message joins it.
- **Health is arithmetic, not a request.** The vitality score, the trends and the body map are worked out from the log by `src/core/vitality.ts`, on the page, at no cost. The model is involved only when the user says something to log: one tool call, like adding a task. What it adds to every request is four tool definitions, read from the cache, and one line of state that is sent again only when it changes.
- **The guitar coach costs nothing to listen.** Pitch, chords and timing are signal processing in the browser, so an hour of practice makes no request to the model. The model learns of it as one line of state, sent again only when a drill is saved, and one tool to read the log. The only thing bought is the voice: a chord's name in play along, a word or two per chord, and the coach's remarks, a sentence at a time and seldom by design. Each sentence is fetched once and kept for the visit, and with Piper as the voice it costs nothing. The remarks themselves are rules, not requests to the model; the model is asked only if the user wants the practice summed up.
- **Habits are arithmetic too.** A ring's strength, its level and whether it is rising or slipping are worked out by `src/core/strength.ts` on the page. The model is involved when the user says they did something (one tool call) or asks how their habits are going. What it adds to every request is three tool definitions, read from the cache, and a line of state for each habit, sent again only when one changes.
- **An idea's page is sent once, and not after his own edits.** The To consider board reaches the model as one line an idea. The whole page of an idea is sent only while it is the one loaded for discussion, and again only when the user changes it on the screen: what the model wrote itself it already knows, so its own edits are not sent back to it. Loading an idea from the board starts a fresh conversation, so the page is not added to a long one. An idea that a discussion under way turns out to be about is the exception: the conversation is kept, since it is the talk about that idea, and the page is added to it once. The map's layout, the stages and the three-week rule are arithmetic in `src/core/consider.ts`, shared by the server and the page.
- **A reminder on the phone is no request.** `remind.ts` looks every twenty seconds for a medication or reminder whose time has come and sends it through the Telegram bot. The words are made from the item, and the Done button is handled by the server, so neither the message nor the tick reaches the model. Answering a reminder in words instead ("took it") is an ordinary message and costs what one costs.
- **A tour is two requests, and its controls are none.** Walking through a list costs one request for the call and one for the telling: a sentence of output for each item, about two cents for twenty at the main model's prices (an estimate from the token counts, not a measured bill). A tour stops at twenty items. "Slower", "faster", "pause", "go back", "next" and "stop" are recognised on the page and never reach the model, and scrolling by a page is one request, like opening a screen.
- **The nightly review is a batch.** Nobody waits for it, so it is sent through the batch interface at half price and collected at a later check.

### The morning job search

`jobsearch.ts` checks every ten minutes whether today's search is due, the same way the nightly review does. When it is, it makes one request to Claude with Anthropic's web search and web fetch tools and a `report_jobs` tool of its own. The model is given the brief, the résumé and the jobs already shown; it searches, opens each posting it means to report, and ends by calling `report_jobs` with at most five, within six searches and eight pages read. The server drops anything it has shown before (by company and role, and by address), logs the rest as applications with the status `found`, and sends one message on Telegram.

Because a find is an application like any other, nothing new was needed for the next step: the finds are listed in the state Claude sees with every message, numbered in the order they were sent, so "prepare the second one" resolves to an id and goes through `update_application`. Writing a résumé or a note for a find turns it into a draft. Finds nobody acts on are cleared after fourteen days, and a job is not suggested again for ninety.

A posting more than seven days old, or one whose page says it has closed, is not worth an application. The model is told to find each posting's date, has to report it (and whether the posting is closed) for every job, and what it reports is checked by the server all the same: the old and the closed are dropped, counted in the message, and remembered so that the next search does not spend a page on them. The date is kept as a line of the posting's text ("Posted: 2026-12-11"), which the Jobs screen, the Telegram list and the state Claude sees all turn into "posted 3 days ago". A posting that gives no date is kept and says so.

The settings (what to look for, the hour, on or off) and the list of jobs already shown are in `data/jobsearch.json`. What is kept for each find is the model's close summary of the posting, not the page itself. A search costs a few web searches and page reads on top of the tokens; the log line `[jobsearch]` gives the counts for each run.

### Release notes

`src/core/releases.ts` is the list behind the What's new screen, newest first. Every change that someone using Corvo would notice gets an entry at the top, in the same commit as the change, written in plain words and marked as new, improved or fixed. The page counts how many there were when you last looked, in the browser's local storage, and marks the button when there are more.

### Outside services

| Service | Used for | Needed |
| --- | --- | --- |
| Anthropic API | All of the thinking, web search and reading web pages, the nightly review, the morning job search | Yes |
| Supabase | Cloud copy of everything, and the expense tracker's data | No |
| Telegram Bot API | A second channel, by long polling | No |
| ElevenLabs | A lifelike voice | No |
| Open-Meteo | Weather and place lookup, no key | No |
| A calendar's private iCal address | Read-only calendar | No |
| Whisper and Piper | Transcription and voice, both on your machine | No |
| openWakeWord's releases on GitHub | The wake word's three model files, downloaded once by the server the first time the wake word is switched on | No |

### Choices worth knowing

- **One long-running process, not serverless.** The server holds open connections, polls Telegram, runs a nightly job, starts a local voice process and writes files. It needs a machine that stays on.
- **The instructions never change during a conversation.** Claude's thinking blocks are only valid under the system prompt they were written with, so changing the prompt partway through makes the next request fail. Anything that changes travels in the user's turns instead, and is only added to.
- **Server TypeScript runs unbuilt.** Node only strips types, so the server avoids syntax that needs compiling, such as enums and parameter properties, and imports files with their `.ts` extension.
- **Settings are read when server code loads.** Under Vite the `.env` values are only in place once the config has run, so the server modules are imported inside the plugin instead of at the top of `vite.config.ts`.
- **Only three tools use strict schemas.** A request may only contain so many nullable parameters across its strict tools, and the full set went over that limit. The three item tools are strict; the rest are plain schemas whose input the server checks itself.
- **The voice is the clock.** Subtitles are timed by the speaker, not by the text arriving, so they stay with the audio whichever voice is in use. A muted voice still paces them at reading speed, though with the voice off the whole reply is shown as it is written instead, and once an answer has been spoken its full text stays above the message box.
- **Clips are played through Web Audio, not audio elements.** One audio context plays every clip against one clock, so a clip starts exactly when the one before ends and nothing starting can cut another off. A looping, inaudible sound keeps the output device open during a conversation, because Bluetooth headphones go to sleep between sounds and swallow the first word when they wake; the first clip also waits half a second for them. Piper gives no word timings, so the subtitles are matched to each clip's start and length, and a slider on the Voice screen holds them back for headphones that play late.
- **The page, not the browser, decides when you have finished speaking.** The speech recogniser is left running and a timer is restarted by every word it reports. When the recogniser stops by itself, which it does after a few seconds of quiet, it is started again and the pieces are joined.
- **Speaking over a reply needs a second microphone.** The recogniser cannot say "a voice has started" quickly enough, so `ears.ts` opens its own microphone, with the browser's echo cancellation so the assistant's voice is not taken for the user's, and runs the Silero detector on it. Nothing it hears leaves the browser. This is offered on computers only, since phones will not share the microphone, and only when the voice is audio the page plays itself, because echo cancellation cannot remove the browser's own synthesiser. The detector's files (about 17 MB, mostly the runtime) are not bundled: they are served from `/vad/` out of `node_modules` in development, copied to `dist/vad` by the build, and fetched the first time a hands-free conversation starts.
- **The wake word is three small models, run on the page.** openWakeWord turns sound into a spectrogram, the spectrogram into speech features, and the last second and a half of features into a score for one phrase. `wake.ts` feeds them 80 milliseconds of sound at a time on the ONNX runtime the voice detector already brought, which takes about a tenth of one processor core on a slow machine. It has a microphone of its own, lets go of the scoring while a conversation is under way, and starts nothing until the score passes one half. Being a page, it cannot pull its own browser window in front of other programs; it can only be heard while the page is open.
- **The assistant moves the screen through its reply.** `show_screen` and `set_sound` do nothing on the server but check the request and write a `control` line into the reply stream, so only the page that sent the message changes, and a message from Telegram, which has no such stream, is told there is no screen to change. The page sends a few facts about itself with each message (voice on, can it listen, is the wake word on), which never enter the conversation: they are only used to word the tool's result, so the assistant can say truthfully how to reach it after it stops listening.
- **A screen the user did not ask for gives way.** The tool says whether the user asked to see the thing. If they did not, and they have pressed a key, clicked or scrolled since sending the message, the page shows a notice with a Show button instead of switching. Highlighting is done on the page by id: every row that can be pointed at carries a `data-id`, and one function finds it, unfolds whatever it sits in, scrolls to it and lights it for a few seconds.
- **The log is written where the data changes.** A tool, a card and a nightly job all end up in the same few functions that add, change and remove things, so that is where the record is made and where each undo is registered. Node's `AsyncLocalStorage` carries who is acting down to them, which saved passing an extra argument through every call.
- **The server follows the user's time zone.** It may run on a machine set to UTC, so the page reports the browser's zone and the server adopts it. "Today" then means the same on both sides.
- **Long texts are passed by reference.** Saving a résumé or logging a posting would otherwise mean the model typing out again what the user just sent. The tools instead accept "the file just sent" or "this message" and the server copies the words itself, which is faster and cannot alter them.
- **A tailored résumé is plain text until it is delivered.** Claude writes it in a handful of line conventions (`#`, `##`, `###`, `-`), and `docx.ts` turns that into a one-column Word file. The user's original layout is not kept: only the words of a résumé are read.
- **The expense tracker's code is loaded, not copied.** `tracker.ts` imports that app's statement parsers and balance logic from its folder, so both apps always agree.
- **He presses what you could press, and is told what happened.** Asked to start the tuner, he had opened the Guitar screen, said "the tuner is open" and could go no further: he could open screens and nothing on them. One tool per button would never have caught up with the screens, so there is one tool, `press_control`, and the names it uses come from the page: `src/modules/hands.ts` walks the screen in front and names every button, switch, picker and field after the part it is in and what it says ("guitar-check/2nd-string-b"), with a fixed id only where the wording changes (a Start that becomes Stop). A new screen needs nothing added. Unlike `show_screen`, the tool waits: the page does the pressing and posts back what came of it, and that answer is the tool's result, so a failure is something he is told and not something he guesses. The instructions also say never to claim a press that no call made.
- **What cannot be taken back takes a yes.** The page itself refuses to press anything whose name says it removes, sends, undoes or resets (or that is marked so) unless the call carries the user's yes. The refusal is the tool's result, so the model has to ask.
- **A drill started by voice starts after the voice.** The Guitar screen's Start buttons open a raw microphone that would hear his own reply as playing. A control marked as listening is therefore pressed only once the reply has been spoken to the end. Getting him back is the other half: his microphone is closed while the guitar listens, so a drill left with nothing to hear for half a minute stops by itself and gives the microphone back.
- **The coach is rules, and the model sums up.** A remark on the playing has to come within a second, cost nothing and be rare enough to be listened to, so `coach.ts` is a handful of rules that each fire on something repeated or something new, then keep quiet about it for a while. They are spoken through the same audio as the click, and what the microphone hears meanwhile is set aside, as it is for the chord names. A remark made when a drill ends is said before the assistant's microphone opens again. What was said is kept with the session, which is all the model needs to sum the practice up when asked.
- **A posting's date is a line of its text.** Storing it as a field of its own meant a new column in the applications table for one optional date. The posting's words are already kept with each find, the user reads them and the résumé writer is given them, so the date went there and is read back out.
- **"This week" is six days from today.** A calendar week would put Monday's task under Later when read on a Thursday and break a week's plan in two. Six days ahead keeps every weekly task under Today, Tomorrow or This week, in the order it comes round.
- **He speaks as the screen opens.** The gap between a screen opening and his voice was the second request to the model, not the speech: the text was already streamed and spoken a sentence at a time. The instructions told the model to write nothing before a tool call, which is right for looking things up and wrong for opening a screen. `show_screen` is now the exception: words first, call in the same turn, and `SPOKEN_WITH` in `mind.ts` ends the reply there unless the call failed. Before something slow he may also say one short line, so a web search does not begin in silence.
- **A project is tasks with a plan around them, not a second task list.** Making an idea a project could have meant a Projects screen with tasks of its own, which would then be two places to look each morning. The tasks are instead ordinary ones on the Today board, and the idea keeps only their ids and which phase each belongs to. `thoughts.ts` listens to the board: a task reworded there is reworded in the plan, one ticked is done, one removed while open leaves the plan, and one finished stays in the plan after the board has let it go, so a plan still shows what was done.
- **The map lays itself out, the same way each time.** Ideas push each other apart and tied ones pull together (a few hundred rounds of the usual spring arithmetic, in `mapLayout`), starting from a fixed spiral with nothing left to chance, so the same ideas and ties always draw the same map and nothing has to be stored about where a dot sits. It is plain SVG with no library.
- **A reminder goes to the phone whether or not the page spoke it.** The page speaks a medication or reminder that comes due while it is open; the server sends the same one to Telegram regardless, because it cannot know whether anyone was in the room. What was sent is kept in `data/reminded.json` by item, day and time, so a reminder goes once, and again only if its time is moved later that day. One that came due while the server was off is sent when it starts if it is under an hour late, worded as late; older than that it is left for the board. The Done button carries the day it was sent for, so a button pressed the next day does not tick today's dose.
- **One idea is raised a week, in conversation only.** An idea untouched for 21 days is named in the state for the model to bring up when the moment suits, at most one every seven days and never while another idea is being discussed. Answering it, adding to it or dropping it all count as touching it. Nothing is sent on Telegram for it.
- **The vitality score shows its working.** It is a weighted mean of four parts: training days against the weekly target (35%), medication doses taken over two weeks (30%), cardio (20%: how regular, and whether the runs go further than on the first day; a day's sessions are added up, and anything under 6 km/h or with no speed said is a walk, which counts as a day of cardio and is never compared with a run) and weight (15%: inside the healthy range for the height or within a kilo of a goal, or else heading there). A part with nothing to go on is left out and the rest share the whole, and in the first weeks the targets are scaled to the days logged so far. Each part is shown with its figure and the sentence that explains it, because a number nobody can check is not worth much. It is a tracker's summary, not a medical judgement.
- **The board forgets yesterday's medication, so the health log remembers it.** An item keeps only the day it was last ticked. `server/health.ts` looks at the board every time a medication changes and writes down which ones count as taken that day, which is all the fourteen-day rows need. It cannot know about days before it started, so each medication is counted from the day it was first seen.
- **Two charts, not one with two scales, and a body drawn by hand.** Minutes and speed are different measures, so each gets a small chart of its own on a shared row of sessions, with the first session as a dashed line to measure against. The body map is about thirty SVG shapes in `BodyMap.tsx`; a library for it would have been a new dependency for one picture.
- **A habit's strength is a weighted average, not a streak.** The scoring follows Loop Habit Tracker: each day moves the strength a little towards that day's worth, and the pull of a day halves about every two weeks for a daily habit and more slowly for one done less often. A day done is worth 1. A day not done is worth nothing when the target is every day; for a target of fewer days it is worth 1 when the seven days ending on it hold as many done as the target asks (a day of rest that was due), and less as they fall short, by a share chosen so that keeping to half the target settles at half the strength. Two things were decided against the plain rolling count first tried: doing the habit must never lower its ring, which a rolling count does to someone coming back after a lapse, and today does not count against a habit until the day is over.
- **The guitar's hearing is written here, not brought in.** The idea named libraries for the tuner and the chord check. The methods are the same ones (the McLeod pitch method, a chroma of the spectrum), but they come to a few hundred lines, so they are in `src/guitar/` with nothing added to the dependencies, and because none of it touches the browser the checks can play it synthesized guitar and count what it hears.
- **A reply that is cut off writes nothing more.** A new message takes the reply still being written back out of the conversation, but that reply may be waiting for something slow, such as the page's answer to a press. When the wait ended it used to add its tool results to a conversation that no longer held the calls, and the model refuses such a conversation, on that message and on every one after it. Now only the turn that is running may add to the conversation (`stillMine` in `server/mind.ts`), a wait for the page ends the moment its reply is cut or the page stops reading it (`server/hands.ts`), and a conversation that is refused for its own shape is let go, so that the next message starts a new one from the record.
- **The chord check waits for a string to ring.** A string heard as muffled or as the wrong note is not passed over: it stays the one asked for, with nine tenths of a second in which nothing is listened for so that the finger can be put right, and it is heard again, three times at most (`CHECK_TRIES` in `src/guitar/drills.ts`). After a string that rang there is half a second of the same, because one pluck heard as two would otherwise be judged as the next string.
- **A strummed chord is judged whole, and a string by itself.** Six strings sounding at once share most of their overtones, and telling from one strum which of them buzzed is not something a microphone and a spectrum do reliably. So a strum is matched against the chord shapes as a whole (right chord or not), and the string-by-string verdict comes from the chord check, where the chord is held and each string picked in turn: what that pluck added to the sound already ringing is what is judged.
- **The metronome listens for itself.** Sound takes time to leave the speaker and come back through the microphone, different on every machine, and a strum can only be called early or late once that is known. The click is a short tone at 5 kHz, above anything a string does, so it is never taken for a strum, and it can be picked out of the microphone's sound: the delay is measured from the clicks themselves. With headphones the click is not heard, the browser's own figure is used, and the screen says the timing is approximate.
- **The guitar gets the microphone raw, and to itself.** The echo cancelling and noise removal that help a voice wear a ringing string away, so the Guitar screen opens the microphone with them off. While it listens, the conversation's microphone is closed: speech recognition would take strumming for words. It opens again on Stop if it was open before.
- **Five minutes is a day of practice.** A day counts once its drills add up to five minutes; the tuner does not count. The habit that counts practice (the one with the guitar picture, picked the first time, or whichever is ticked on the Habits screen) is marked then, without being told.
- **A day at the gym is said once.** The gym and cardio habits keep no days of their own. They read the workouts and the cardio from the health log and take their targets from the Health screen, so the two screens cannot disagree and nothing is logged twice. A habit tied to a reminder is kept in step the same way from the other side: ticking the reminder marks the habit, and marking the habit today ticks the reminder, which is recorded once, as the tick.
- **In a tour the voice leads and the screen follows.** The user asked for the end of each spoken sentence to move the screen on. Timing the scroll by a clock would drift, because nobody knows how long a sentence takes to say until the audio exists. So the model begins what it says about each item with that item's marker (`[[id]]`, given to it in the result of `show_screen` with `tour`). The page strips the markers from the subtitles and the speech, and attaches each to its sentence in the voice queue; when that sentence's turn comes, `speaker.ts` calls the marker first, waits a short gap, and then plays. In the gap `tour.ts` scrolls to the item, with its own `requestAnimationFrame` easing so that the gap and the glide can be lengthened or shortened, and lights it. Pause, back and next act on the voice queue (which keeps the clips it has played, so going back costs nothing), and the screen follows as before. The server removes the markers before the reply goes into the history. If a reply names no items, the tour walks through them on a timer instead.
- **A screen is made of named parts, and the names are written once.** Asked to "scroll through my health and point things out", he could only move the screen down a page, because nothing on it had a name he could use. Each screen is now made of parts a person would name (the cardio charts, the calendar card, last Tuesday's costs), listed in `src/core/sections.ts` with an id that starts with its screen. The page marks each one as a landmark with that name, so a screen reader can list them and jump between them, and the same id is what he points at ("show me the cardio charts") or tours. The fixed names are in the tool's description, which is sent once and cached, so knowing them costs nothing per message. He is not sent the page itself: that would be paid for on every message, and it would let him press buttons by their labels, where his own tools are checked, logged and can be undone.
- **A screen he has just shown is given time to be read.** A hands-free conversation closes the microphone after a few seconds of silence, which is right after an answer and wrong after a screen has been put in front of the user, who is reading it. After a reply that opened a screen, scrolled or ran a tour, a silence leaves the microphone open for 45 seconds. It is bounded because an open microphone can take a voice in the room for a message, and each message is a request.
- **Words for the tour do not interrupt it.** Normally a voice heard while he speaks cuts the reply off and becomes a new message. During a tour he only falls silent and listens: "slower" or "go back" is carried out by the page and he carries on, and anything else is treated as the interruption it would have been. The list of such phrases is short and matches whole utterances only (`tourCommand` in `src/core/tour.ts`), so "stop the reminder about the dentist" is still a message.
- **A spoken message holds only what was just said.** The page used to put the previous message back in front of the new words when the user spoke again before hearing any of the reply, so that the thought went to the model whole. With tools in play the screen changes before a word is spoken, people react to it out loud, and messages chained into one another and were answered twice. Now the page never carries words over. The server already drops the unfinished turn when a newer message arrives, so it is the server that tells the model, in a note beside the new message, what was said just before, how much of the reply was heard, and which changes it had already made and must not make again. When a noise cut the reply off and nobody said anything, the same message is sent again marked as such.
- **Movement is CSS, and one small file.** Things arriving are animated by keyframes in the stylesheet. Things leaving need to stay drawn a moment after React has been told they are gone, and rows need to fold at a height nobody wrote down, which is what `src/ui/motion.tsx` does with the browser's Web Animations API, in about a hundred lines and with no library. Everything runs for a quarter of a second or less, and with "reduce motion" set on the device nothing lingers and nothing moves.
- **Secrets stay on the server.** Keys and calendar addresses are read from `.env` by the server only and never reach the page.

## How it came to be

Corvo was built in conversation with [Claude Code](https://claude.com/claude-code), one request at a time, over a single long day. Nothing was designed up front beyond the first message. Each step below started as a plain-language request, and most were checked in a real browser or against the live services before the next one began.

1. **A face first.** The opening request was for a character that fills the screen and looks at you, built so that intelligence, a database and trackers could be added later. So the first version was only the character, plus the idea of capabilities as modules that plug into it.
2. **A mind and a voice.** Claude was connected for conversation, with the browser's speech recognition and speech synthesis for talking. The character was briefly a robot, then changed back to a person.
3. **Showing what it knows.** A board of cards for medication, tasks and reminders, a spoken morning briefing, and the character turning its eyes to each card as it talks about it.
4. **More ways in.** Items moved from the browser to the server and Claude got tools to change them, so that speaking, typing and a Telegram bot could all feed the same lists. Telegram voice notes are transcribed locally. Recording every exchange was asked for here too, which is why the transcript is complete from the start.
5. **The cloud.** Storage moved to Supabase, sharing a project with an existing expense-tracker app, while staying usable from local files alone.
6. **Money.** Corvo learned to read that expense tracker, record spending said out loud, and import bank statements sent to the bot. Categorising transactions with a model was added to the expense tracker first, as a Supabase Edge Function, and then used from here.
7. **Thinking together.** A discussion mode with web search and a panel of results. When a search turned up links worth reading later, saved topics were added so that they wait as panels and Corvo knows they are waiting.
8. **Looking back.** The history screen, built on the transcript that had been collecting since step 4.
9. **The calendar.** Read-only, through a calendar's private iCal address instead of a full sign-in. Testing it showed that the server's clock was on UTC and the user's was not, which is where time-zone handling came from.
10. **Repeats and weather.** Daily and weekly repeating tasks, then weather for wherever you say you are.
11. **Becoming Corvo.** The assistant was renamed, redrawn as a man and given a man's voice.
12. **Finding a voice.** The browser's voice was not human enough. ElevenLabs was wired in as an option, then a free local voice was asked for. Kokoro came first but took about 6.5 seconds to produce 4 seconds of speech on a two-core server, so Piper replaced it.
13. **Subtitles.** The speech bubble became subtitles along the bottom. They first scrolled the text as it was written, which did not match the voice, so they were rebuilt to follow the audio a phrase at a time. A setting for speaking speed followed.
14. **Memory.** Asked how it could remember things, Corvo itself described a first version: a small set of core facts given to every conversation, tools to save notes and read them back, and a nightly reflection, with no vector database. That is what was built. The first test failed whenever a memory was saved mid-conversation, which is how the rule about never changing the instructions was learned.
15. **Suggesting its own features.** Corvo now notes abilities it lacks that would be worth building, and lists them on the Memory screen.
16. **Always on, and private.** A password sign-in in front of everything and a service file to keep it running, after working out why a serverless host would not fit.
17. **Reading files, and the job hunt.** A résumé sent to the bot was rejected for not being a bank statement, so the bot learned to read the words of any PDF or Word file. Corvo had suggested, as a feature worth building, that it tailor a résumé and a note to a pasted job posting, log the application and remind about following up. That was built from its note.
18. **Ideas and release notes.** The ideas Corvo keeps for what to build next were moved from the Memory screen to a screen of their own, and release notes were added. The notes live in `src/core/releases.ts`, are shown on the What's new screen, and are given to Corvo at the start of a conversation, so he can say what changed and drop an idea from his list once it exists.
19. **A job search every morning.** Another of Corvo's own suggestions, built the day he made it: the server searches for jobs each morning, weighs them against the résumé and sends the best few on Telegram. It reuses the job applications from step 17 by logging each find as an application that has not been prepared yet.
20. **Costing less.** The API credit ran out during testing, which prompted a look at where the tokens went. Eight changes followed, listed under "What it costs, and what keeps that down": a usage log first, then the cache lifetime, shorter conversations, moving résumé writing out of the conversation, a cheaper model for everyday talk, and cheaper scheduled jobs.
21. **A look at the interface.** Screenshots of every screen at phone width showed the row of buttons wrapping across the character's face, and nothing of the conversation staying on screen. The buttons moved to the top on narrow screens, and the last exchange now stays above the message box.
22. **The rest of that list.** The toolbar had seven buttons of three different kinds; it became Today, Discuss and a menu for the screens. Files could only arrive through Telegram, so the page gained a paperclip, drag and drop, and `POST /api/file`, which reuses the Telegram file handling. The message box became a text area that grows. A `working` event tells the page what a slow tool is doing. Removing an item can be undone, which needed a way to put an item back under its old id, because reminders to follow up on an application are tied to it by id. Panels became opaque, and the usage log got a screen.
23. **Talking properly.** Three complaints from one evening of use: the voice lagged the words and lost its first syllables on Bluetooth headphones, the microphone cut in before a sentence was finished, and there was no way to interrupt. The speaker was rebuilt as a Web Audio queue that fetches ahead and keeps the headphones awake, the listener got its own end-of-speech timer and a hold-to-talk mode, and a voice activity detector on an open microphone lets the user speak over a reply. The choices are on a new Voice screen.
24. **Seeing what changed, and not having to click.** Two ideas agreed on the day the voice was rebuilt. Changes made on Telegram or by the nightly jobs appeared on the cards with nothing to say so, so every list now writes to an activity log, with a screen for it and a notice in the corner for what happens out of sight, both with Undo. And a hands-free conversation still began with a click, so a wake word listens for it instead, using openWakeWord's models in the browser. The stock phrase is "Hey Jarvis": a model for "Hey Corvo" has to be trained, which the machine this was built on is too small to do.
25. **A hand on the screen.** The next idea from the board, and the user's own: Corvo saved things to screens the user then had to go and find. Two tools let him open any screen, point at one thing on it, and switch his voice, his listening and the wake word, with the rule the user set when asking for it, that he never moves the screen under someone who is busy on it. Building it turned up why another idea on the board ended in the middle of a sentence: memories were cut at 600 characters without a word. They are now refused with the numbers instead, and an idea gets 1,500.
26. **One message at a time.** An evening of telling Corvo to open and close screens showed messages running into each other: each new one began with the last. The cause was a kindness from step 23, carrying an unanswered message forward when the user spoke again, which no longer suited an assistant that acts before it speaks. The carrying moved to the server as a note for the model. The same request asked for the interface to stop popping, which became a set of short CSS animations and one helper file, and for a standing rule about budget, now in `CLAUDE.md`.
27. **No more waiting for the words.** The user asked for replies to be streamed to the voice a sentence at a time, to close a gap of three to four seconds after a screen opened. Checking first showed that was already how it worked, since step 23. The usage log gave the real cause: the request that writes the words after a tool call, 3.7 seconds at the median. For opening a screen that request is now not made at all.
28. **A guided tour.** The user asked for Corvo to scroll a list as they would, lighting each item and saying a sentence about it, with the speech and the scroll in step and with "slower", "faster", "pause", "go back" and "stop" by voice. The request supposed it could be done on the page alone and through Edge's voice. There is no Edge voice here, and the streaming and the queue it asked for were already there (step 23), but two things were needed beyond the page: the tool had to learn about tours, and the model has to write the sentences, which costs a little. The step in the queue that calls a marker before its sentence is what keeps the two in step.
29. **A Health screen.** The user wrote it up as an idea: a profile, medication adherence, gym and cardio progress, a body map and one vitality score, logged by talking. The parts were all small; the decisions were what the score is made of, where medication history comes from when the board keeps none, and to keep the user's own figures in `data/` and out of the code.
30. **Named parts, and tours everywhere.** The user asked for the tour on every screen and thought better accessibility would help Corvo find his way around. Labels alone would not have: he never sees the page. What both needed was the same thing, a list of each screen's parts with names, so that list was written once and used twice: as landmarks on the page and as the things he can go to or take the user through. Tours now cover Health, What's new, Usage, History and the day's cards. Two things seen in the same conversation were put right with it: a reply with no words after work done now says "Done.", and the microphone waits while a screen is read.
31. **Habit rings.** The user's idea: each thing done regularly as a small icon always on the screen, showing its strength at a glance, with a calendar and a level behind it, and no fragile streak. The gym and cardio were already in the health log, so those two habits read from it; guitar, a language lesson and anything else keep days of their own, marked by talking, by pressing a day, or by ticking the reminder they are tied to. The scoring was changed once during the build, when a check showed that marking a habit done after a week away made its ring go down.
32. **The guitar coach.** The user's idea, for a beginner following a daily fifteen-minute practice: a tuner, a chord checker, a metronome that shows rushing and dragging, a one-minute change counter, and a freestyle mode, all with signal processing in the browser and no AI. Most of the work was in hearing strums reliably. The first detectors failed on a chord left ringing, and the synthesized guitar used to check them turned out to be as much at fault as they were, so both were rebuilt. The browser checks then play that guitar into a made-up room that also returns the metronome's click a little late, as a speaker and a microphone would. They found two faults the sound checks alone had not: a pluck out of dead silence could be missed, and a microphone opened on a string still ringing took its arrival for a pluck. It has not yet been tried on a real guitar.
33. **Four ideas from one morning's practice.** The user tried the Guitar screen by voice and found the gap at once: Corvo opened it, claimed the tuner was running, and could not press Start. Asked for "more control over basically everything", and for comments while playing instead of after. That became one general tool for working any control with the page reporting back, and a rule-made coach that speaks during a drill. Two smaller ideas from the same day went in with them: the morning search had sent a posting that turned out to be expired, so postings now carry their date and the old ones are dropped; and the task list, which held a week's gym split in the order it was typed, is read by day.
34. **A board for the user's own ideas.** The Ideas board had only ever held abilities Corvo lacked. The user asked for a second one for ideas of their own, each growing from a line said in passing into a page kept during discussion, then into a project. Asked along the way that related ideas be joined on a map and a plan's tasks be grouped into stages, which became the Map view and phases. A separate Projects screen was left for later; a project is tasks on the Today board, linked to its idea.
35. **Choosing the model.** The credit ran low again, and the question was whether free or open-source models could stand in. On this machine they could not, and the free services online came with limits and with terms about what they may keep. The usage log showed where the money went: nine tenths of it on discussion mode. So the answer was a switch: Opus 5.5 for everything by default, Haiku 5.5 at thirty to forty times less when the user picks it on the Usage screen.
36. **Reminders on the phone, and notices that get out of the way.** The user asked whether a reminder would reach their phone at its time. It would not: only the open page spoke it. The server already wrote to Telegram for the job search, so reminders now go the same way, with a button to tick them off that costs nothing. The same day's other request was about the notices in the corner: each now stays in proportion to what there is to read, between five and ten seconds, and one button clears them all when they pile up.
37. **Knowing what he costs.** Asked how much he had used, he could not say: the figures were on the Usage screen and in a log he had no way to read, short of walking the user through that screen. He noted the gap himself, on his ideas board. He now has a tool that reads the log as text, which also tells him which model he is thinking with. A look at what else the app holds that he is not told turned up one line in his instructions that had gone stale, saying he could not see fitness data when the Health screen had long kept the training log; it now says what he does and does not have.
38. **A discussion that knows its idea.** The user talked an idea through in discussion mode. He noted it as a seed in the first minute and then only talked: the page stayed empty, what he looked up went to a saved topic with nothing joining it to the idea, and twice he said he had saved something he had not. The record of the conversation showed why. The page of an idea was his to keep only when the user had loaded that idea from the board, and an idea noted in the middle of a talk was never loaded. Now it is: noting an idea, or reading one, in a discussion that has none makes it the idea in discussion, on the screen and in what he is shown, without starting the conversation over. Saved topics can be tied to ideas, and are tied by themselves when they were looked up for the idea in discussion. His instructions also say, for everything and not only the screen, that nothing is to be called saved unless a call in that turn saved it. That conversation ran on the cheaper model, which makes such claims more often; the missing link was there on either.

Still on the list from the first message: email and a diet tracker. Word-by-word highlighting as he speaks was asked for and set aside for now.

## Setup

Requirements:

- Node.js 22.18 or newer
- An Anthropic API key
- Optional: a Supabase project (cloud storage and finances), a Telegram bot token, the `whisper` command line tool, Python 3 for the local voice

```sh
npm install
cp .env.example .env    # then fill in the values you need
npm run dev             # http://localhost:5180
```

Only `ANTHROPIC_API_KEY` is required. Every other setting in `.env.example` is optional and explained there.

With Supabase, run the files in `supabase/migrations/` in order in the SQL editor. Without it, everything is kept in the local `data/` folder.

### Voice

The assistant speaks with the first of these that is available:

1. **ElevenLabs**, when `ELEVENLABS_API_KEY` is set.
2. **Piper**, a free voice that runs on your machine:

   ```sh
   python3 -m venv .voice
   .voice/bin/pip install 'piper-tts[http]'
   .voice/bin/python -m piper.download_voices --data-dir .voice/models en_US-joe-medium ar_JO-kareem-medium
   ```

   `PIPER_VOICE` picks another downloaded voice, for example `en_GB-alan-medium`.
3. The browser's own voice.

`VOICE_SPEED` sets how fast it talks with any of the three: `1` is normal, `1.1` a little faster.

Talking to it needs a browser with speech recognition (Chrome, Edge or Safari) and a page opened over HTTPS or on the machine itself, since browsers give no microphone to plain HTTP. How it listens is set on the Voice screen in the Menu, per browser:

- **Hands free or hold to talk.** Hands free listens after one press and again after each reply. Hold to talk listens only while the microphone button, or Space with the button in focus, is held.
- **How long a pause ends your message**, from one second to three and a half.
- **Stop talking when I speak.** On a computer, with ElevenLabs or Piper as the voice or with the voice muted. Headphones are the safe choice. Through loudspeakers it depends on the browser's echo cancellation; if he stops himself, switch this off.
- **Subtitle timing**, to hold the subtitles back when headphones play late.

- **Wake word.** On a computer. While the page is open, saying the phrase unmutes the assistant, closes whatever screen is open and starts it listening. A small light on the microphone button shows it is listening for the phrase.

With Bluetooth headphones, an open microphone on the headset itself makes most headsets switch to their call mode, which sounds worse. Using the computer's own microphone as the input avoids that. The wake word keeps a microphone open for as long as the page is, so this matters most with it switched on.

#### The wake word's phrase

The phrase is "Hey Jarvis", because that is one of the models the [openWakeWord](https://github.com/dscripka/openWakeWord) project publishes ready-made. The server downloads it and the two models every phrase shares into the `.wake` folder the first time the wake word is switched on, about 3 MB in all. They are licensed for non-commercial use (CC BY-NC-SA 4.0) and are not part of this repository.

For "Hey Corvo", or any other phrase, a model has to be trained. openWakeWord has a notebook that does it from synthetic speech, on a free Google Colab GPU in about an hour: open `notebooks/automatic_model_training.ipynb` from its repository, enter the phrase, run it, and download the `.onnx` file it produces. Then:

```sh
cp hey_corvo.onnx .wake/
```

and in `.env`:

```
WAKE_WORD_MODEL=hey_corvo.onnx
WAKE_WORD_PHRASE=Hey Corvo
```

Restart the server and reload the page.

### Calendar and weather

- `CALENDAR_ICS_URLS` takes the private iCal address of one or more calendars (read-only).
- Weather comes from Open-Meteo and needs no key. `WEATHER_HOME` sets the default place.

### Running without the dev server

```sh
npm run build
npm start
```

## Keeping it on, and private

The app needs a machine that stays on, such as a small server. `deploy/corvo.service` is a systemd unit that starts it at boot and restarts it if it stops; the steps are at the top of that file.

Set `ACCESS_PASSWORD` before reaching it from another device. Every page and API call then needs a signed-in browser. Without a password, only a browser on the same machine is let in. Put it behind HTTPS (a reverse proxy, or `tailscale serve`) so the password and the microphone work safely. A request that arrives through either counts as coming from another device, so it needs the password. The development server (`npm run dev`) answers to `localhost` and to Tailscale's `ts.net` names; any other host name goes in `ALLOWED_HOSTS`. The production server (`npm start`) has no such check.
