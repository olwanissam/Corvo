#!/bin/bash
# Start a fresh copy of the scratch app (named by the first argument) on port 5199, with a pretend Google and the settings for connecting a calendar. Deletes nothing.
set -e
V="${TEST_WORK:?the folder the tests work in, set by tests/run.mjs}"
cd "$V/$1"
PORT=5199 HELLO_PORT=5293 HELLO_URL=http://localhost:5293 GOOGLE_CLIENT_ID=client-1.apps.googleusercontent.com GOOGLE_CLIENT_SECRET=secret-1 GOOGLE_ALLOWED_EMAIL= GOOGLE_LOG=1 TIMEZONE=Africa/Cairo SEEN_LOG="$V/seen-$1.json" LOCAL_VOICE=off ANTHROPIC_API_KEY=test-not-a-key ELEVENLABS_API_KEY= TELEGRAM_BOT_TOKEN= VITE_SUPABASE_URL= SUPABASE_URL= CALENDAR_ICS_URLS= ACCESS_PASSWORD= WAKE_WORD_MODEL= WAKE_WORD_PHRASE= \
  nohup node --import "$V/preload-meet.mjs" server/index.ts > "$V/server-$1.log" 2>&1 &
echo $! > "$V/server-$1.pid"
echo "started $(cat "$V/server-$1.pid")"
