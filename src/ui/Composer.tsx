import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { assistant } from '../core/assistant';
import { isHotkey, isKeyOf } from '../core/hotkey';
import { ask } from '../core/brain';
import { shrink } from '../core/photos';
import { session } from '../core/session';
import { thread } from '../core/thread';
import { thoughts } from '../core/thoughts';
import { conversation } from '../voice/conversation';
import { canListen } from '../voice/listener';
import { micKey } from '../voice/micKey';
import { wake } from '../voice/wake';
import { voiceSettings } from '../voice/settings';
import { speaker } from '../voice/speaker';

/** The largest file the server takes. */
const MAX_FILE_BYTES = 20_000_000;
/** The kinds of file the assistant can read, for the file picker. */
const READABLE = '.pdf,.docx,.txt,.md,.csv,.xlsx,.xls,application/pdf,text/plain,image/*';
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
  const voiceOn = useSyncExternalStore(speaker.subscribe, speaker.isEnabled);
  /* Text chat: typed and read. The buttons for his voice and for the microphone stand aside while it is on. */
  const chatting = useSyncExternalStore(thread.subscribe, thread.isOn);
  const mode = useSyncExternalStore(session.subscribe, () => session.getState().mode);
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches);
  /* A spoken conversation: whether the user is being heard now, the words so far, and whether speaking would stop the reply. */
  const { live, interim, armed } = useSyncExternalStore(conversation.subscribe, conversation.getState);
  const { talk } = useSyncExternalStore(voiceSettings.subscribe, voiceSettings.get);
  const hold = talk === 'hold';
  /* The wake word: whether saying the phrase would start a conversation right now. */
  const waking = useSyncExternalStore(wake.subscribe, wake.getState);
  const wakeable = waking.status === 'listening' && !live && !armed;
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => () => conversation.end(), []);

  /*
   * The key on the keyboard for the microphone (MIC_KEY on the server) does
   * what the microphone button does, from anywhere on the page: one press to
   * start and one to send, or held down for as long as the user talks,
   * whichever way of talking is chosen.
   */
  const shortcut = useSyncExternalStore(micKey.subscribe, micKey.get);
  useEffect(() => {
    if (!canListen || !shortcut) return;
    let held = false;
    /* A key that types is left to a box being written in, and Space to a button it would press. */
    const taken = (target: EventTarget | null) =>
      shortcut.types && target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || (shortcut.code === 'Space' && target.tagName === 'BUTTON'));
    const down = (event: globalThis.KeyboardEvent) => {
      if (!isHotkey(shortcut, event) || taken(event.target)) return;
      event.preventDefault();
      if (event.repeat) return;
      /* He is to hear what is said next, so a text chat gives way to the voice. */
      if (thread.isOn()) thread.set(false);
      if (voiceSettings.get().talk === 'hold') {
        held = true;
        conversation.press();
      } else if (conversation.getState().live) conversation.stop();
      else conversation.start();
    };
    const letGo = () => {
      if (!held) return;
      held = false;
      conversation.release();
    };
    /* Let go of the key itself, whatever was held with it, or the window left with it still down. */
    const up = (event: globalThis.KeyboardEvent) => isKeyOf(shortcut, event) && letGo();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', letGo);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', letGo);
      letGo();
    };
  }, [shortcut]);

  /* Whatever sits above the message box (the conversation) keeps clear of it as it grows. */
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const element = form.current;
    if (!element) return;
    const watch = new ResizeObserver(() => document.documentElement.style.setProperty('--composer-height', `${element.offsetHeight}px`));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  /* While the user speaks, the box shows the words as they are recognised. */
  const shown = live ? interim : text;

  /* The box grows with what is typed, pasted or said, so a job posting can be looked over before it is sent. */
  useLayoutEffect(() => {
    const area = box.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, MAX_HEIGHT)}px`;
    /* Spoken words run on; keep the newest in view. */
    if (live) area.scrollTop = area.scrollHeight;
  }, [shown, live]);

  const attach = async (chosen: File | null | undefined) => {
    if (!chosen) return;
    /* A picture, such as a photo of a receipt, is made small here, as one for the gallery is: the original never leaves the device. */
    if (chosen.type.startsWith('image/')) {
      const made = await shrink(chosen).catch(() => null);
      if (!made) return void assistant.say('That picture could not be read.');
      const name = `${chosen.name.replace(/\.[^.]*$/, '') || 'picture'}.${made.image.type === 'image/webp' ? 'webp' : 'jpg'}`;
      setFile(new File([made.image], name, { type: made.image.type }));
      return void box.current?.focus();
    }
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
      void attach(event.dataTransfer?.files[0]);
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
    /* Sending while being heard sends what has been heard. */
    if (live) return conversation.stop();
    const input = text.trim();
    if (!input && !file) return;
    setText('');
    setFile(null);
    /* Typing takes over from a spoken conversation. */
    conversation.end();
    void ask(input, file ?? undefined);
  };

  /* Enter sends; Shift and Enter starts a new line. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  const discussing = mode === 'discuss';
  const aboutId = useSyncExternalStore(session.subscribe, () => session.getState().about);
  const ideas = useSyncExternalStore(thoughts.subscribe, thoughts.getAll);
  const about = ideas.find((thought) => thought.id === aboutId) ?? null;

  /* Hold to talk: listening lasts as long as the press, by finger, mouse or key. */
  const holdToTalk = {
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      /* The press stays this button's even if the finger slides off it. */
      event.currentTarget.setPointerCapture(event.pointerId);
      conversation.press();
    },
    onPointerUp: () => conversation.release(),
    onPointerCancel: () => conversation.release(),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      if (!event.repeat) conversation.press();
    },
    onKeyUp: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === ' ' || event.key === 'Enter') conversation.release();
    },
    onBlur: () => conversation.release(),
    /* A long press on a touch screen would otherwise bring up a menu. */
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  };

  const micLabel = hold
    ? live
      ? 'Let go to send'
      : `Hold to talk to ${ASSISTANT_NAME}`
    : live
      ? 'Stop listening'
      : armed
        ? `Listening for you: speak to stop ${ASSISTANT_NAME}`
        : wakeable
          ? `Talk to ${ASSISTANT_NAME}, or say "${waking.phrase}"`
          : `Talk to ${ASSISTANT_NAME}`;

  return (
    <form ref={form} className="composer" data-mode={mode} data-chat={chatting || undefined} data-drop={dropping} onSubmit={onSubmit}>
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
        <button
          type="button"
          className="chat-switch"
          data-control="text-chat"
          aria-pressed={chatting}
          aria-label={chatting ? `Leave the text chat and go back to talking with ${ASSISTANT_NAME}` : `Text chat: type to ${ASSISTANT_NAME} and read the replies, with nothing spoken`}
          title={chatting ? 'Text chat is on. Press to go back to voice.' : 'Text chat: type and read, nothing spoken'}
          onClick={() => {
            thread.set(!chatting);
            /* Switched on to type, so the box is ready to be typed into. */
            if (!chatting) box.current?.focus();
          }}
        >
          <Icon>
            <path d="M5 5.5h14a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 01-1.5 1.5h-6.5L8 20v-3.5H5A1.5 1.5 0 013.5 15V7A1.5 1.5 0 015 5.5z" />
            <path d="M8 9.5h8M8 12.5h5" />
          </Icon>
        </button>
        {speaker.supported && !chatting && (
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
        <button type="button" className="attach" aria-label="Attach a file" title="Attach a PDF, Word or text file, a bank statement, or a picture such as a receipt" onClick={() => picker.current?.click()}>
          <Icon>
            <path d="M20 11.5l-8 8a5 5 0 01-7-7l8.5-8.5a3.5 3.5 0 015 5L10 17.5a2 2 0 01-3-3l7.5-7.5" />
          </Icon>
        </button>
        <textarea
          ref={box}
          rows={1}
          value={shown}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const pasted = event.clipboardData.files[0];
            if (!pasted) return;
            event.preventDefault();
            void attach(pasted);
          }}
          onBlur={() => !live && stopListening()}
          readOnly={live}
          placeholder={
            live
              ? hold
                ? 'Listening… let go to send'
                : 'Listening…'
              : chatting && !discussing
                ? `Type to ${ASSISTANT_NAME}`
                : discussing
                  ? narrow
                    ? 'Think it over'
                    : about
                      ? `Discussing “${about.title.length > 30 ? `${about.title.slice(0, 29)}…` : about.title}”`
                      : `Think something through with ${ASSISTANT_NAME}`
                  : narrow
                    ? `Message ${ASSISTANT_NAME}`
                    : `Say something to ${ASSISTANT_NAME}`
          }
          aria-label={about ? `Message ${ASSISTANT_NAME}, discussing the idea ${about.title}` : discussing ? `Message ${ASSISTANT_NAME}, in discussion mode` : `Message ${ASSISTANT_NAME}`}
          autoComplete="off"
          enterKeyHint="send"
        />
        {canListen && !chatting && (
          <button
            type="button"
            className="mic"
            data-live={live}
            data-armed={armed}
            data-hold={hold}
            data-wake={wakeable}
            aria-pressed={live}
            aria-label={micLabel}
            aria-keyshortcuts={shortcut?.label.replace('Ctrl', 'Control').replace('Cmd', 'Meta')}
            title={shortcut ? `${micLabel} (${shortcut.label})` : micLabel}
            {...(hold ? holdToTalk : { onClick: () => (live ? conversation.stop() : conversation.start()) })}
          >
            <Icon>
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" />
            </Icon>
          </button>
        )}
        <button type="submit" disabled={live ? false : !text.trim() && !file} aria-label="Send">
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
          void attach(event.target.files?.[0]);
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
