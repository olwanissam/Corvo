import { useSyncExternalStore } from 'react';
import { assistant } from '../core/assistant';

/** Subtitles: the phrase the assistant is saying right now. */
export function SpeechBubble() {
  const caption = useSyncExternalStore(assistant.subscribe, () => assistant.getState().caption);
  return (
    <div className="bubble" data-open={caption !== null} aria-live="polite">
      {caption}
    </div>
  );
}
