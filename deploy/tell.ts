/**
 * Say one thing to the owner on Telegram, from outside the app: the deploy
 * uses it when an update could not go in. It does nothing, quietly, when no
 * bot is set up or nobody has linked a chat to it.
 *
 *   node --env-file-if-exists=.env deploy/tell.ts "what to say"
 */
import { readFileSync } from 'node:fs';

const token = process.env.TELEGRAM_BOT_TOKEN;
let chat = Number(process.env.TELEGRAM_CHAT_ID) || undefined;
if (!chat) {
  try {
    chat = (JSON.parse(readFileSync(new URL('../data/telegram.json', import.meta.url), 'utf8')) as { owner?: number }).owner;
  } catch {
    /* No chat has been linked. */
  }
}
const text = process.argv.slice(2).join(' ').trim();
if (token && chat && text) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) console.error(`[tell] Telegram answered ${response.status}`);
  } catch (error) {
    console.error('[tell]', error instanceof Error ? error.message : error);
  }
}
