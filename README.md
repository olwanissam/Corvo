# Corvo

A personal assistant that lives on a full screen as an animated character. You talk to it by voice or text, on the screen or through Telegram, and it keeps track of your day.

## What it does

- **Conversation** with Claude, spoken aloud with subtitles timed to the voice.
- **Today board**: date and weather, calendar, medication, tasks and reminders, each of which can be switched on or off. Tasks and reminders can repeat daily or weekly.
- **Morning briefing** and spoken reminders when something comes due or a calendar event is about to start.
- **Discussion mode** for thinking things through, with web search and a list of saved topics to dig into later.
- **Finances**: reads an expense-tracker database, records spending you mention, and imports bank statements sent over Telegram.
- **Telegram**: text, voice notes (transcribed locally with Whisper) and documents.
- **Long-term memory**: lasting facts about you (goals, commitments, routines, people, preferences) that it saves as you talk, reviews every night, and shows on a Memory screen where you can delete anything.
- **History**: every conversation, grouped into sessions and searchable.

## Requirements

- Node.js 22.18 or newer
- An Anthropic API key
- Optional: a Supabase project (cloud storage and finances), a Telegram bot token, the `whisper` command line tool, Python 3 for the local voice

## Setup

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

`VOICE_SPEED` sets how fast it talks with any of the three: `1` is normal, `1.1` a little faster.
3. The browser's own voice.

### Calendar and weather

- `CALENDAR_ICS_URLS` takes the private iCal address of one or more calendars (read-only).
- Weather comes from Open-Meteo and needs no key. `WEATHER_HOME` sets the default place.

## Running without the dev server

```sh
npm run build
npm start
```

## Keeping it on, and private

The app needs a machine that stays on, such as a small server: it holds open connections, runs a nightly review and a local voice, and keeps files, so serverless hosts like Vercel do not fit. `deploy/corvo.service` is a systemd unit that starts it at boot and restarts it if it stops; the steps are at the top of that file.

Set `ACCESS_PASSWORD` before reaching it from another device. Every page and API call then needs a signed-in browser. Without a password, only a browser on the same machine is let in. Put it behind HTTPS (a reverse proxy, or `tailscale serve`) so the password and the microphone work safely.

## Layout

| Path | What is there |
| --- | --- |
| `src/` | The browser app: character, cards, subtitles, voice |
| `server/` | The API, the Claude tool loop, Telegram, calendar, weather, speech, storage |
| `supabase/migrations/` | Database tables |
