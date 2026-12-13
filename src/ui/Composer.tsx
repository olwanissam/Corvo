import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { assistant } from '../core/assistant';
import { ask } from '../core/brain';
import { session } from '../core/session';
import { canListen, listen, type Heard } from '../voice/listener';
import { speaker } from '../voice/speaker';

/** The largest file the server takes. */
const MAX_FILE_BYTES = 20_000_000;
/** The kinds of file the assistant can read, for the file picker. */
const READABLE = '.pdf,.docx,.txt,.md,.csv,.xlsx,.xls,application/pdf,text/plain';
/** How tall the message box grows before it scrolls, in pixels: about six lines. */
const MAX_HEIGHT = 140;
/** A screen too narrow for the full prompt in the message box, which would be cut off mid-word. */
const NARROW = '(max-width: 30rem)';
const watchNarrow = (notify: () => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

export function Composer() {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dropping, setDropping] = useState(false);
  const [live, setLive] = useState(false);
  const voiceOn = useSyncExternalStore(speaker.subscribe, speaker.isEnabled);
  const mode = useSyncExternalStore(session.subscribe, () => session.getState().mode);
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches);
  const stopMic = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopMic.current?.();
    };
  }, []);

  /* Whatever sits above the message box (the conversation) keeps clear of it as it grows. */
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const element = form.current;
    if (!element) return;
    const watch = new ResizeObserver(() => document.documentElement.style.setProperty('--composer-height', `${element.offsetHeight}px`));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  /* The box grows with what is typed or pasted, so a job posting can be looked over before it is sent. */
  useLayoutEffect(() => {
    const area = box.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const attach = (chosen: File | null | undefined) => {
    if (!chosen) return;
    if (chosen.size > MAX_FILE_BYTES) return void assistant.say('That file is too big for me. Twenty megabytes is the most I can take.');
    setFile(chosen);
    box.current?.focus();
  };

  /* A file can be dropped anywhere on the page. */
  useEffect(() => {
    let depth = 0;
    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;
    const onEnter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth++;
      setDropping(true);
    };
    const onOver = (event: DragEvent) => carriesFiles(event) && event.preventDefault();
    const onLeave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDropping(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDropping(false);
      attach(event.dataTransfer?.files[0]);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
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
    if (!input && !file) return;
    setText('');
    setFile(null);
    void ask(input, file ?? undefined);
  };

  /* Enter sends; Shift and Enter starts a new line. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  const discussing = mode === 'discuss';

  return (
    <form ref={form} className="composer" data-mode={mode} data-drop={dropping} onSubmit={onSubmit}>
      {(file || dropping) && (
        <div className="attached">
          {file ? (
            <>
              <span title={file.name}>{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} title="Remove the file" onClick={() => setFile(null)}>
                ×
              </button>
            </>
          ) : (
            <span>Drop the file to attach it</span>
          )}
        </div>
      )}
      <div className="row">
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
        <button type="button" className="attach" aria-label="Attach a file" title="Attach a PDF, Word or text file, or a bank statement" onClick={() => picker.current?.click()}>
          <Icon>
            <path d="M20 11.5l-8 8a5 5 0 01-7-7l8.5-8.5a3.5 3.5 0 015 5L10 17.5a2 2 0 01-3-3l7.5-7.5" />
          </Icon>
        </button>
        <textarea
          ref={box}
          rows={1}
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const pasted = event.clipboardData.files[0];
            if (!pasted) return;
            event.preventDefault();
            attach(pasted);
          }}
          onBlur={() => !live && stopListening()}
          readOnly={live}
          placeholder={
            live ? 'Listening…' : discussing ? (narrow ? 'Think it through' : `Think something through with ${ASSISTANT_NAME}`) : narrow ? `Message ${ASSISTANT_NAME}` : `Say something to ${ASSISTANT_NAME}`
          }
          aria-label={discussing ? `Message ${ASSISTANT_NAME}, in discussion mode` : `Message ${ASSISTANT_NAME}`}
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
        <button type="submit" disabled={live || (!text.trim() && !file)} aria-label="Send">
          <Icon>
            <path d="M12 19V5M5 12l7-7 7 7" />
          </Icon>
        </button>
      </div>
      <input
        ref={picker}
        type="file"
        accept={READABLE}
        hidden
        onChange={(event) => {
          attach(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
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
