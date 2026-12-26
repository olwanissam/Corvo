import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { assistant } from '../core/assistant';
import { thread } from '../core/thread';
import { usePresence } from './motion';

/** How near the foot of the conversation counts as reading the latest, in pixels. */
const NEAR = 80;

/**
 * Text chat: the conversation as a column of messages above the message
 * box, typed and read, with nothing spoken. It takes the place of the
 * subtitles and of the last exchange shown there.
 */
export function Chat() {
  const on = useSyncExternalStore(thread.subscribe, thread.isOn);
  const lines = useSyncExternalStore(thread.subscribe, thread.getLines);
  const { mood, working } = useSyncExternalStore(assistant.subscribe, assistant.getState);
  const { shown, leaving } = usePresence(on);
  const log = useRef<HTMLOListElement>(null);
  /* Whether the reader was at the latest line before this change: only then does a new one pull the view down. */
  const following = useRef(true);

  useEffect(() => {
    if (on) thread.opened();
  }, [on]);

  const last = lines.at(-1);
  /* An answer is on its way and has no words yet. */
  const waiting = (mood === 'thinking' || working !== null) && !last?.live;

  useLayoutEffect(() => {
    const element = log.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [lines, waiting, working, shown]);

  if (!shown) return null;

  const firstNew = lines.findIndex((line) => !line.earlier);

  return (
    <section className="chat" aria-label="Text chat" data-leaving={leaving || undefined}>
      <header>
        <h2>Text chat</h2>
        <small>Typed and read. {ASSISTANT_NAME} stays silent.</small>
        <button type="button" data-control="chat-off" title={`Leave the text chat and go back to talking with ${ASSISTANT_NAME}`} onClick={() => thread.set(false)}>
          Back to voice
        </button>
      </header>
      <ol
        ref={log}
        role="log"
        aria-live="polite"
        aria-label={`Conversation with ${ASSISTANT_NAME}`}
        tabIndex={0}
        onScroll={(event) => {
          const element = event.currentTarget;
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR;
        }}
      >
        {lines.length === 0 && !waiting && (
          <li className="hint">
            Type below and {ASSISTANT_NAME} answers here in writing. Everything he can do by voice he can do from here.
          </li>
        )}
        {lines.map((line, index) => (
          <li key={line.id} data-who={line.who} data-earlier={line.earlier || undefined} data-first-new={(index === firstNew && index > 0) || undefined}>
            <p dir="auto">{line.text}</p>
          </li>
        ))}
        {waiting && (
          <li data-who="them" className="typing" role="status" aria-label={working ?? `${ASSISTANT_NAME} is writing`}>
            {working ? (
              <p>{working}</p>
            ) : (
              <p aria-hidden="true">
                <i />
                <i />
                <i />
              </p>
            )}
          </li>
        )}
      </ol>
    </section>
  );
}
