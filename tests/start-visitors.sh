#!/bin/bash
# Start a fresh copy of the scratch app (named by the first argument) on port 5199, told that the public door is on port 5293. Deletes nothing.
set -e
V="${TEST_WORK:?the folder the tests work in, set by tests/run.mjs}"
cd "$V/$1"
PORT=5199 HELLO_PORT=5293 HELLO_URL=http://localhost:5293 SEEN_LOG="$V/seen-$1.json" LOCAL_VOICE=off ANTHROPIC_API_KEY=test-not-a-key ELEVENLABS_API_KEY= TELEGRAM_BOT_TOKEN= VITE_SUPABASE_URL= SUPABASE_URL= CALENDAR_ICS_URLS= ACCESS_PASSWORD= WAKE_WORD_MODEL= WAKE_WORD_PHRASE= \
  nohup node --import "$V/preload-visitors.mjs" server/index.ts > "$V/server-$1.log" 2>&1 &
echo $! > "$V/server-$1.pid"
echo "started $(cat "$V/server-$1.pid")"
