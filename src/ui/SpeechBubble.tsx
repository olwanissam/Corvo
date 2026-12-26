import { useSyncExternalStore } from 'react';
import { assistant } from '../core/assistant';
import { thread } from '../core/thread';
import { speaker } from '../voice/speaker';

/**
 * The conversation on screen, just above the message box: what the user
 * last said, and what the assistant says back. While he speaks, the phrase
 * being said shows as a subtitle; when he has finished, the whole reply
 * stays to be reread until the next message or until it is cleared. While
 * something slow is under way, a line says what.
 */
export function SpeechBubble() {
  const { caption, heard, said, speech, working } = useSyncExternalStore(assistant.subscribe, assistant.getState);
  const voiceOn = useSyncExternalStore(speaker.subscribe, speaker.isEnabled);
  /* A browser plays no sound on a page nobody has touched yet. */
  const unheard = useSyncExternalStore(speaker.subscribe, speaker.isUnheard);
  /* With the voice off there is nothing to keep time with, so the words appear as they are written. */
  const whole = !voiceOn && speech ? speech : caption === null ? said : null;
  /* In text chat the conversation is the column of messages, and this stands aside. */
  const chatting = useSyncExternalStore(thread.subscribe, thread.isOn);
  if (chatting) return null;
  return (
    <div className="exchange">
      {heard && (
        <p className="heard" dir="auto" title={heard}>
          <span>
            <span>{heard}</span>
          </span>
        </p>
      )}
      {working && !whole && caption === null && (
        <p className="working" role="status">
          {working}
        </p>
      )}
      {unheard && (
        <p className="working unheard" role="status">
          Tap or click anywhere so you can hear me.
        </p>
      )}
      <div className="bubble" data-open={caption !== null && !whole} hidden={Boolean(whole)} aria-live="polite">
        {whole ? null : caption}
      </div>
      {whole && (
        <div className="said">
          <p dir="auto">{whole}</p>
          <button aria-label="Clear the last exchange" title="Clear" onClick={assistant.dismiss}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
