import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { assistant } from '../core/assistant';
import { ask } from '../core/brain';
import { canListen, listen, type Heard } from '../voice/listener';
import { speaker } from '../voice/speaker';

export function Composer() {
  const [text, setText] = useState('');
  const [live, setLive] = useState(false);
  const voiceOn = useSyncExternalStore(speaker.subscribe, speaker.isEnabled);
  const stopMic = useRef<(() => void) | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopMic.current?.();
    };
  }, []);

  const stopListening = () => {
    if (assistant.getState().mood === 'listening') assistant.setMood('idle');
  };

  const onHeard = async (heard: Heard) => {
    stopMic.current = null;
    if (!mounted.current) return;
    setLive(false);
    setText('');

    if ('text' in heard) {
      /* A spoken turn keeps the conversation open: listen again after answering. */
      const answered = await ask(heard.text);
      if (answered && mounted.current && !stopMic.current) startListening(true);
      return;
    }
    stopListening();
    if (heard.problem === 'blocked') {
      void assistant.say("I can't hear you. Microphone access is blocked for this page.");
    } else if (heard.problem === 'error') {
      void assistant.say("I couldn't reach the speech recognition service.");
    }
  };

  const startListening = (followUp = false) => {
    if (!followUp) assistant.hush();
    assistant.setMood('listening');
    setLive(true);
    setText('');
    stopMic.current = listen({ onInterim: setText, onEnd: (heard) => void onHeard(heard) });
  };

  const onChange = (value: string) => {
    setText(value);
    if (value.trim()) {
      const { mood } = assistant.getState();
      if (mood === 'idle' || mood === 'sleepy') assistant.setMood('listening');
    } else {
      stopListening();
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (live) return void stopMic.current?.();
    const input = text.trim();
    if (!input) return;
    setText('');
    void ask(input);
  };

  return (
    <form className="composer" onSubmit={onSubmit}>
      {speaker.supported && (
        <button
          type="button"
          className="quiet"
          aria-pressed={voiceOn}
          aria-label={voiceOn ? `Mute ${ASSISTANT_NAME}'s voice` : `Unmute ${ASSISTANT_NAME}'s voice`}
          title={voiceOn ? 'Voice on' : 'Voice off'}
          onClick={() => speaker.setEnabled(!voiceOn)}
        >
          <Icon>
            <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5H4z" />
            {voiceOn ? <path d="M15.5 8.5a5 5 0 010 7M18 6a8.5 8.5 0 010 12" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
          </Icon>
        </button>
      )}
      <input
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => !live && stopListening()}
        readOnly={live}
        placeholder={live ? 'Listening…' : `Say something to ${ASSISTANT_NAME}`}
        aria-label={`Message ${ASSISTANT_NAME}`}
        autoComplete="off"
        enterKeyHint="send"
      />
      {canListen && (
        <button
          type="button"
          className="mic"
          data-live={live}
          aria-pressed={live}
          aria-label={live ? 'Stop listening' : `Talk to ${ASSISTANT_NAME}`}
          title={live ? 'Stop listening' : 'Talk'}
          onClick={() => (live ? stopMic.current?.() : startListening())}
        >
          <Icon>
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" />
          </Icon>
        </button>
      )}
      <button type="submit" disabled={live || !text.trim()} aria-label="Send">
        <Icon>
          <path d="M12 19V5M5 12l7-7 7 7" />
        </Icon>
      </button>
    </form>
  );
}

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
