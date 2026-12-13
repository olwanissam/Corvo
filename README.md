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
- **Today board**: date and weather, calendar, medication, tasks and reminders, each of which can be switched on or off. Tasks and reminders can repeat daily or weekly, and removing one can be undone for a few seconds.
- **Morning briefing** and spoken reminders when something comes due or a calendar event is about to start.
- **Discussion mode** for thinking things through, with web search and a list of saved topics to dig into later.
- **Finances**: reads an expense-tracker database, records spending you mention, and imports bank statements sent as a file.
- **Files**: attach one to a message on the screen (the paperclip, a drop anywhere on the page, or a paste) or send it on Telegram. A bank statement is imported; any other PDF, Word or text file is read and answered like a message.
- **Telegram**: text, voice notes (transcribed locally with Whisper) and files.
- **Usage**: what every request to the model cost, by day and purpose, on a screen of its own and from `npm run usage`.
- **Job applications**: keeps your résumé on file. Paste a job posting, or send it as a file, and it writes a résumé tailored to that job (delivered as a Word file) and a short note to send with it, logs the application, and sets a reminder to follow up once you say you have sent it. A Jobs screen lists every application with its status, résumé and note.
- **A job search every morning**: say what you are looking for and each morning it searches the web, reads the postings, weighs them against your résumé and sends the best few on Telegram with why each fits and what is missing. "Prepare the second one" has the résumé tailored and the note written. Off until you set it up.
- **Long-term memory**: lasting facts about you (goals, commitments, routines, people, preferences) that it saves as you talk, reviews every night, and shows on a Memory screen where you can delete anything.
- **History**: every conversation, grouped into sessions and searchable.
- **Ideas**: the abilities it notices it lacks, listed on their own screen as things worth building next. You can add your own, copy one to hand to a coding assistant, and remove it when it is built.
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
    Tools["tools.ts: 26 tools"]
    Lists["Items, topics, memory, transcript"]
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
| Thinking | `mind.ts`, `persona.ts`, `tools.ts`, `chat.ts` | The conversation with Claude, the fixed instructions, the tools it can call, and the endpoints that stream its reply to a message or to a message with a file. |
| Memory | `memory.ts`, `reflect.ts`, `transcript.ts` | Long-term facts, the nightly review that tends them, and the permanent record of everything said. |
| Storage | `synced.ts`, `cloud.ts`, `store.ts`, `topics.ts` | Lists kept locally and in Supabase, and the two lists built on that: tracked items and saved topics. |
| Job hunt | `applications.ts`, `writer.ts`, `docx.ts`, `jobsearch.ts` | The résumé on file, the applications with what was written for each, the writer that tailors a résumé and note in a request of its own, the Word file a résumé is delivered as, and the morning search that finds jobs to apply for. |
| Cost | `models.ts`, `usage.ts` | Which model does what, and a log of what every request cost. |
| Channels | `telegram.ts`, `transcribe.ts`, `files.ts` | The Telegram bot, voice-note transcription, and reading the words out of PDF and Word files. |
| World | `calendar.ts`, `weather.ts`, `zone.ts` | Calendar feeds, weather, and the user's time zone. |
| Money | `ledger.ts`, `tracker.ts`, `statements.ts` | Reading and writing the expense tracker's database, using that app's own parsing code, and putting the result of a statement import into words. |
| Voice | `speech.ts` | Turns a sentence into audio with ElevenLabs or Piper. |

### The mind

Every channel calls one function, `think` in `mind.ts`. It keeps a single running conversation with Claude and runs the tool loop by hand: the model replies, the server runs whatever tools it asked for, the results go back, and this repeats for up to eight rounds while the text streams out as it is written. A conversation keeps one model and one level of thought for its whole life: everyday talk runs on the cheaper model at low effort so replies come quickly, and discussion mode runs on the stronger one at medium. Switching between the two starts a new conversation, and so does an hour without a message.

The instructions in `persona.ts` never change. Everything that does change (tracked items, the calendar, the weather, saved topics, job applications, the long-term memory) is attached to the user's turn, each part only when it has changed since the conversation last saw it, and the latest release notes are attached to the first turn of each conversation. That keeps the instructions cached, and it is also required: see [Choices worth knowing](#choices-worth-knowing).

The tools cover tracked items, memory, past conversations, weather, the calendar, saved topics, money, files, the résumé, job applications and the morning job search, plus Anthropic's web search, which runs on their side.

### How a message travels

1. You type, or speak and the browser's speech recognition turns it into text, shown in the message box as it is heard. The page decides when you have finished: after a pause of the length set on the Voice screen, or when the button is let go in hold-to-talk. A Telegram voice note is transcribed on the server by Whisper instead.
2. The page sends it to `POST /api/chat`, which calls `think`. A message with a file attached goes to `POST /api/file` as a form instead; the server reads the words out of the file and carries on the same way.
3. The current state is attached and Claude is called. If it uses a tool that changes something, the server announces the change on `GET /api/events` (server-sent events), the cards update, and the character glances at the card that changed.
4. The reply streams back as one JSON object per line: text, notices that a web search has started or returned, and a line to show while a slow tool runs.
5. The page cuts the text into sentences and asks `POST /api/speak` for the audio of each, one at a time and ahead of need, so the next sentence is ready before the current one ends. The clips play one after another from a queue. The speaker reports the moment each sentence starts sounding and how long it lasts, and the subtitles show that sentence a phrase at a time across that span.
6. In a hands-free conversation the microphone stays open meanwhile. If the voice detector hears the user, the voice stops, the queue is emptied and the request is cancelled, which stops the server writing the rest. The next message tells the model how far it had got.
7. The exchange is appended to the transcript.

### Storage

Storage is local first. Each list (items, topics, memories) lives in memory, in a JSON file under `data/`, and in a Supabase table when Supabase is configured. The cloud copy is then the one that counts. Changes are sent up in the background; if that fails, a marker file is left so the local copy is pushed up later instead of being overwritten.

The server signs in to Supabase as the user, so row-level security applies to everything it reads and writes. The transcript is an append-only file, one exchange per line, with a matching table. With no Supabase at all, everything still works from the `data/` folder.

### Memory

There are three layers:

- **The conversation** itself, held in the server process, up to 120 messages.
- **Long-term memory**: short sentences grouped by kind (goals, projects, commitments, routines, people, preferences, a daily journal). Claude writes them with the `remember`, `update_memory` and `forget` tools. The whole list is handed to it at the start of a conversation and again whenever it has changed. One kind, `feature`, holds abilities worth building; those are shown on the Ideas screen instead of the Memory screen.
- **The transcript**: everything ever said, which Claude can search with a tool. The last eight exchanges are also shown to a conversation that starts fresh, so a restart does not lose the thread.

Every night after 03:00 local time, `reflect.ts` reads the conversations since its last review and asks Claude for a list of additions, updates and removals, returned as structured output and applied to the memory. There are no embeddings and no vector database: the list is small enough to hand over whole.

### The page

| Folder | What is there |
| --- | --- |
| `src/core/` | `assistant.ts` holds the character's observable state: mood, reaction, subtitle, the last exchange, where it is looking. Everything drives the character through it and the character only reads from it. The rest are browser mirrors of server data, the board of cards, and `brain.ts`, which talks to `/api/chat` and `/api/file`. |
| `src/character/` | The character, an SVG drawn in code. One animation loop eases between expressions defined as plain numbers, blinks, breathes, follows the pointer and looks at cards. |
| `src/modules/` | Capabilities as small modules with a start and a stop: the morning briefing, due reminders, glancing at changes, and dozing off when nobody is around. New ones are added to a list in `App.tsx`. |
| `src/ui/` | The cards and the toolbar with its menu, the message box, web results, the history, memory, job application, ideas, usage, voice and release note screens, and the subtitles. |
| `src/voice/` | `speaker.ts` fetches each sentence's audio ahead of time, plays the clips from a queue and keeps time for the subtitles. `listener.ts` wraps the browser's speech recognition and decides when a message has ended. `ears.ts` keeps a microphone open with echo cancellation and runs the voice activity detector on it. `conversation.ts` decides whose turn it is: listening, answering, being spoken over. `settings.ts` holds the choices made on the Voice screen. |

### What it costs, and what keeps that down

Every request to the model is logged to `data/usage.jsonl` with its token counts and an estimated cost. `npm run usage` prints the last two weeks by day and purpose, `/api/usage` returns the same as JSON, and the Usage screen in the menu shows the last thirty days. The design choices below all come from one fact: the model is sent the whole conversation every time, and what it has seen within the last hour is re-read from a cache at a twentieth of the price.

- **An hour of cache.** The instructions and tool definitions (about 18,000 tokens, measured) and the conversation are cached for an hour, not the default five minutes, because the gaps between a person's messages are usually longer than five minutes.
- **A fresh start after an hour.** Once the cache has lapsed, carrying a long conversation forward means paying for all of it again, so the conversation starts over from a recap, the memory and the state.
- **State only on change.** A part of the state is sent again only when it differs from what the conversation last saw. The memory is not sent again after the assistant's own edits, which it already knows about.
- **Bulky work elsewhere.** A résumé, a posting and the tailored résumé written from them would otherwise ride along in the conversation and be paid for with every later message. `writer.ts` does that work in one request of its own and hands back two sentences. A long file is shown 24,000 characters at a time, with a tool to read on or to search it for a phrase.
- **Nothing changes mid-conversation.** Changing the model or the effort level makes the whole conversation uncached once, so both are fixed when a conversation starts.
- **Two models.** `MODEL_EVERYDAY` (Sonnet 5.5 by default) answers everyday messages; `MODEL_CAREFUL` (Opus 5.5) handles discussion mode, writing, the nightly review and the job search.
- **The nightly review is a batch.** Nobody waits for it, so it is sent through the batch interface at half price and collected at a later check.

### The morning job search

`jobsearch.ts` checks every ten minutes whether today's search is due, the same way the nightly review does. When it is, it makes one request to Claude with Anthropic's web search and web fetch tools and a `report_jobs` tool of its own. The model is given the brief, the résumé and the jobs already shown; it searches, opens each posting it means to report, and ends by calling `report_jobs` with at most five, within six searches and eight pages read. The server drops anything it has shown before (by company and role, and by address), logs the rest as applications with the status `found`, and sends one message on Telegram.

Because a find is an application like any other, nothing new was needed for the next step: the finds are listed in the state Claude sees with every message, numbered in the order they were sent, so "prepare the second one" resolves to an id and goes through `update_application`. Writing a résumé or a note for a find turns it into a draft. Finds nobody acts on are cleared after fourteen days, and a job is not suggested again for ninety.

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
- **The server follows the user's time zone.** It may run on a machine set to UTC, so the page reports the browser's zone and the server adopts it. "Today" then means the same on both sides.
- **Long texts are passed by reference.** Saving a résumé or logging a posting would otherwise mean the model typing out again what the user just sent. The tools instead accept "the file just sent" or "this message" and the server copies the words itself, which is faster and cannot alter them.
- **A tailored résumé is plain text until it is delivered.** Claude writes it in a handful of line conventions (`#`, `##`, `###`, `-`), and `docx.ts` turns that into a one-column Word file. The user's original layout is not kept: only the words of a résumé are read.
- **The expense tracker's code is loaded, not copied.** `tracker.ts` imports that app's statement parsers and balance logic from its folder, so both apps always agree.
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

Still on the list from the first message: email, a diet tracker and a fitness tracker.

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

With Bluetooth headphones, an open microphone on the headset itself makes most headsets switch to their call mode, which sounds worse. Using the computer's own microphone as the input avoids that.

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
