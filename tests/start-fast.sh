#!/bin/bash
# Start the fresh copy "fast2" (its data folder is new and empty) with the faster-reply pretend model on port 5199. Deletes nothing.
set -e
V="${TEST_WORK:?the folder the tests work in, set by tests/run.mjs}"
cd "$V/fast5"
PORT=5199 SEEN_LOG="$V/seen-fast.json" LOCAL_VOICE=off ANTHROPIC_API_KEY=test-not-a-key ELEVENLABS_API_KEY= TELEGRAM_BOT_TOKEN= VITE_SUPABASE_URL= SUPABASE_URL= CALENDAR_ICS_URLS= ACCESS_PASSWORD= WAKE_WORD_MODEL= WAKE_WORD_PHRASE= \
  nohup node --import "$V/preload-fast.mjs" server/index.ts > "$V/server-fast.log" 2>&1 &
echo $! > "$V/server-fast.pid"
echo "started $(cat "$V/server-fast.pid")"
