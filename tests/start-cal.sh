#!/bin/bash
# Start a fresh copy of the scratch app (named by the first argument, with a new and empty data folder) with the pretend model of the hand checks on port 5199. Deletes nothing.
set -e
V="${TEST_WORK:?the folder the tests work in, set by tests/run.mjs}"
cd "$V/$1"
PORT=5199 SEEN_LOG="$V/seen-$1.json" LOCAL_VOICE=off ANTHROPIC_API_KEY=test-not-a-key ELEVENLABS_API_KEY= TELEGRAM_BOT_TOKEN= VITE_SUPABASE_URL= SUPABASE_URL= CALENDAR_ICS_URLS=http://127.0.0.1:9861/cal.ics ACCESS_PASSWORD= WAKE_WORD_MODEL= WAKE_WORD_PHRASE= \
  nohup node --import "$V/preload-hands.mjs" server/index.ts > "$V/server-$1.log" 2>&1 &
echo $! > "$V/server-$1.pid"
echo "started $(cat "$V/server-$1.pid")"
