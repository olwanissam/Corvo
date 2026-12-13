import { useEffect, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { session } from '../core/session';
import { ears } from '../voice/ears';
import { canListen } from '../voice/listener';
import { MAX_DELAY_MS, PAUSES, voiceSettings } from '../voice/settings';
import { wake } from '../voice/wake';
import { usePresence } from './motion';

/** How the user talks to the assistant and hears it: hands free or hold to talk, how long a pause ends a message, and so on. */
export function VoiceSettings() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().voice);
  const { shown, leaving } = usePresence(open);
  const settings = useSyncExternalStore(voiceSettings.subscribe, voiceSettings.get);
  const waking = useSyncExternalStore(wake.subscribe, wake.getState);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showVoice(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const handsFree = settings.talk === 'tap';

  return (
    <div className="history voice" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Voice" onClick={() => session.showVoice(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Voice</h2>
          <span className="spacer" />
          <button aria-label="Close voice settings" title="Close" onClick={() => session.showVoice(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {!canListen && <p className="hint">This browser has no speech recognition, so talking is not available here. Chrome, Edge and Safari have it.</p>}

          <fieldset>
            <legend>Talking</legend>
            <label>
              <input type="radio" name="talk" checked={handsFree} onChange={() => voiceSettings.set({ talk: 'tap' })} />
              <span>
                <b>Hands free</b>
                <small>Press the microphone once and talk. {ASSISTANT_NAME} answers, then listens again, until you say nothing.</small>
              </span>
            </label>
            <label>
              <input type="radio" name="talk" checked={!handsFree} onChange={() => voiceSettings.set({ talk: 'hold' })} />
              <span>
                <b>Hold to talk</b>
                <small>He listens only while you hold the microphone button, or Space with the button in focus, and your message is sent when you let go.</small>
              </span>
            </label>
          </fieldset>

          <fieldset disabled={!handsFree}>
            <legend>How long a pause ends your message</legend>
            <div className="choices">
              {PAUSES.map((pause) => (
                <label key={pause.ms} title={pause.hint}>
                  <input type="radio" name="pause" checked={settings.pause === pause.ms} onChange={() => voiceSettings.set({ pause: pause.ms })} />
                  <span>{pause.name}</span>
                </label>
              ))}
            </div>
            <small>
              {handsFree
                ? `He waits ${PAUSES.find((pause) => pause.ms === settings.pause)?.hint ?? 'a moment'} after your last word, and longer when you stop on a word such as "and" or "because".`
                : 'Hold to talk sends when you let go, so no pause is needed.'}
            </small>
          </fieldset>

          <fieldset disabled={!handsFree || !ears.available}>
            <legend>Speaking over him</legend>
            <label>
              <input type="checkbox" checked={settings.interrupt && ears.available} onChange={(event) => voiceSettings.set({ interrupt: event.target.checked })} />
              <span>
                <b>Stop talking when I speak</b>
                <small>
                  {ears.available
                    ? 'The microphone stays open while he answers. The moment your voice is heard he stops, and what you say becomes your next message. The detection runs in this browser. Works best with headphones; switch it off if he stops himself through the speakers.'
                    : 'Not available here. It needs a computer rather than a phone, and a page opened over HTTPS or on this machine.'}
                </small>
              </span>
            </label>
          </fieldset>

          <fieldset disabled={!wake.available}>
            <legend>Wake word</legend>
            <label>
              <input type="checkbox" checked={settings.wake && wake.available} onChange={(event) => voiceSettings.set({ wake: event.target.checked })} />
              <span>
                <b>Start listening when I say {waking.phrase ? `"${waking.phrase}"` : 'the wake word'}</b>
                <small>
                  {wake.available
                    ? `While this page is open the microphone listens for the phrase. On hearing it, ${ASSISTANT_NAME} unmutes, closes whatever screen is open and listens. The listening runs in this browser: nothing is sent anywhere until the phrase is heard.`
                    : 'Not available here. It needs a computer rather than a phone, and a page opened over HTTPS or on this machine.'}
                </small>
                {settings.wake && wake.available && (
                  <small className="status" data-status={waking.status}>
                    {waking.status === 'listening' && `Listening for "${waking.phrase}".`}
                    {waking.status === 'starting' && 'Getting ready…'}
                    {waking.status === 'waiting' && 'Click anywhere on the page once and it will start listening.'}
                    {waking.status === 'blocked' && (
                      <>
                        The microphone is blocked for this page. Allow it in the browser, then{' '}
                        <button type="button" onClick={() => wake.retry()}>
                          try again
                        </button>
                        .
                      </>
                    )}
                    {waking.status === 'failed' && (
                      <>
                        The wake word could not be loaded.{' '}
                        <button type="button" onClick={() => wake.retry()}>
                          Try again
                        </button>
                      </>
                    )}
                  </small>
                )}
              </span>
            </label>
          </fieldset>

          <fieldset>
            <legend>Subtitle timing</legend>
            <label className="slider">
              <input
                type="range"
                min={0}
                max={MAX_DELAY_MS}
                step={50}
                value={settings.delay}
                aria-label="Show the subtitles later by"
                onChange={(event) => voiceSettings.set({ delay: Number(event.target.value) })}
              />
              <output>{settings.delay === 0 ? 'No delay' : `${(settings.delay / 1000).toFixed(2)} s later`}</output>
            </label>
            <small>If the words appear before you hear them, as can happen with Bluetooth headphones, hold them back until they match.</small>
          </fieldset>
        </div>
      </div>
    </div>
  );
}
