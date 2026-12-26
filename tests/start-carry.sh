#!/bin/bash
# Start a brand-new copy of the scratch app (new empty data folder) with the pretend model of the transcript checks on port 5199. Deletes nothing.
set -e
V="${TEST_WORK:?the folder the tests work in, set by tests/run.mjs}"
N="carry-$(date +%s%N)"
bash "$V/mkcopy.sh" "$N"
echo "$N" > "$V/carry.current"
cd "$V/$N"
PORT=5199 SEEN_LOG="$V/seen-$N.json" LOCAL_VOICE=off ANTHROPIC_API_KEY=test-not-a-key ELEVENLABS_API_KEY= TELEGRAM_BOT_TOKEN= VITE_SUPABASE_URL= SUPABASE_URL= CALENDAR_ICS_URLS= ACCESS_PASSWORD= WAKE_WORD_MODEL= WAKE_WORD_PHRASE= \
  nohup node --import "$V/preload-carry.mjs" server/index.ts > "$V/server-carry.log" 2>&1 &
echo $! > "$V/server-carry.pid"
echo "started $(cat "$V/server-carry.pid")"
