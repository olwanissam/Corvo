/**
 * Speech input through the browser's speech recognition (Chrome, Edge and
 * Safari have it; Firefox does not). One call hears one utterance.
 */

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export type Heard = { text: string } | { problem: 'silence' | 'blocked' | 'error' };

const scope = window as unknown as Record<string, (new () => Recognition) | undefined>;
const Engine = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;

export const canListen = Engine !== undefined;

/**
 * Start listening. `onInterim` gets the words as they are recognised and
 * `onEnd` gets the outcome, exactly once. Returns a function that stops
 * listening early and keeps what was heard so far.
 */
export function listen(handlers: { onInterim(text: string): void; onEnd(heard: Heard): void }) {
  if (!Engine) {
    handlers.onEnd({ problem: 'error' });
    return () => {};
  }

  const recognition = new Engine();
  recognition.lang = navigator.language || 'en-US';
  recognition.interimResults = true;
  recognition.continuous = false;

  let text = '';
  let problem: 'silence' | 'blocked' | 'error' = 'silence';

  recognition.onresult = (event) => {
    text = Array.from(event.results, (result) => result[0].transcript).join(' ').trim();
    handlers.onInterim(text);
  };
  recognition.onerror = ({ error }) => {
    if (error === 'not-allowed' || error === 'service-not-allowed') problem = 'blocked';
    else if (error !== 'no-speech' && error !== 'aborted') problem = 'error';
  };
  recognition.onend = () => handlers.onEnd(text ? { text } : { problem });

  try {
    recognition.start();
  } catch {
    handlers.onEnd({ problem: 'error' });
  }
  return () => recognition.stop();
}
