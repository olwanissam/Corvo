import { useSyncExternalStore } from 'react';
import { ACTS } from '../character/acts';
import { ASSISTANT_NAME } from '../config';
import { assistant } from '../core/assistant';
import { session } from '../core/session';
import { ears } from '../voice/ears';
import { canListen } from '../voice/listener';
import { micKey } from '../voice/micKey';
import { MAX_DELAY_MS, PAUSES, voiceSettings } from '../voice/settings';
import { speaker } from '../voice/speaker';
import { wake } from '../voice/wake';

/**
 * How the user talks to the assistant and hears it: hands free or hold to
 * talk, how long a pause ends a message, and so on. Shown as the Voice part
 * of the Settings screen; these are kept by each device for itself.
 */
export function VoicePanel() {
  const settings = useSyncExternalStore(voiceSettings.subscribe, voiceSettings.get);
  const waking = useSyncExternalStore(wake.subscribe, wake.getState);
  const shortcut = useSyncExternalStore(micKey.subscribe, micKey.get);
  const handsFree = settings.talk === 'tap';

  return (
    <>
      {!canListen && <p className="hint">This browser has no speech recognition, so talking is not available here. Chrome, Edge and Safari have it.</p>}

      <fieldset>
        <legend>Talking</legend>
        <label>
          <input type="radio" name="talk" checked={handsFree} onChange={() => voiceSettings.set({ talk: 'tap' })} />
          <span>
            <b>Hands free</b>
            <small>
              Press the microphone once{shortcut && `, or ${shortcut.label} on the keyboard,`} and talk. {ASSISTANT_NAME} answers, then listens again, until you say nothing.
            </small>
          </span>
        </label>
        <label>
          <input type="radio" name="talk" checked={!handsFree} onChange={() => voiceSettings.set({ talk: 'hold' })} />
          <span>
            <b>Hold to talk</b>
            <small>
              He listens only while you hold the microphone button{shortcut ? `, or ${shortcut.label} on the keyboard,` : ', or Space with the button in focus,'} and your message is sent when you let go.
            </small>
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
            ? `He waits ${PAUSES.find((pause) => pause.ms === settings.pause)?.hint ?? 'a moment'} after your last word, and longer when you stop on a word such as "and" or "because", or are still setting something up ("suppose that…"). If he still comes in too early, pick a longer pause.`
            : 'Hold to talk sends when you let go, so no pause is needed.'}
        </small>
      </fieldset>

      {ears.offered ? (
        <fieldset disabled={!handsFree} data-setting="over-phone">
          <legend>Speaking over him</legend>
          <label>
            {/* On a phone it is off until asked for, and asking for it switches the one setting it rests on back on. */}
            <input type="checkbox" checked={settings.overPhone && settings.interrupt} onChange={(event) => voiceSettings.set(event.target.checked ? { overPhone: true, interrupt: true } : { overPhone: false })} />
            <span>
              <b>Stop talking when I speak (an experiment on a phone)</b>
              <small>
                While he answers, the microphone listens for your voice. When it hears you he pauses and then listens, so your first word or two may be missed: keep talking, or say it again. If nothing was said after all, he
                carries on where he stopped. The phone shows its microphone as in use and may play him more quietly. If he keeps pausing by himself, he is hearing his own voice: use headphones, or switch this off. Tapping the
                microphone stops him either way.
              </small>
            </span>
          </label>
        </fieldset>
      ) : (
        <fieldset disabled={!handsFree || !ears.available}>
          <legend>Speaking over him</legend>
          <label>
            <input type="checkbox" checked={settings.interrupt && ears.available} onChange={(event) => voiceSettings.set({ interrupt: event.target.checked })} />
            <span>
              <b>Stop talking when I speak</b>
              <small>
                {ears.available
                  ? 'The microphone stays open while he answers. The moment your voice is heard he stops, and what you say becomes your next message. The detection runs in this browser. Works best with headphones; switch it off if he stops himself through the speakers.'
                  : 'Not available here. It needs a page opened over HTTPS or on this machine.'}
              </small>
            </span>
          </label>
        </fieldset>
      )}

      <fieldset>
        <legend>While he thinks</legend>
        <label>
          <input type="checkbox" checked={settings.fill} onChange={(event) => voiceSettings.set({ fill: event.target.checked })} />
          <span>
            <b>Fill the wait with a sound</b>
            <small>
              When an answer takes more than a second or so, {ASSISTANT_NAME} says a short "hmm" or "let me see" instead of leaving a silence, and a word that he is still on it when it takes much longer. Quick answers get
              none. It needs his voice to be on.
            </small>
          </span>
        </label>
      </fieldset>

      <fieldset>
        <legend>Speaking first</legend>
        <label>
          <input type="checkbox" checked={settings.first} onChange={(event) => voiceSettings.set({ first: event.target.checked })} />
          <span>
            <b>Say something when I come back</b>
            <small>
              When you return to this page after a few hours away, {ASSISTANT_NAME} may open with a line of his own: how something you planned went, or what is still open today. Twice a day at most, never at night, and often he
              finds nothing worth saying. Each line costs a fraction of a cent.
            </small>
          </span>
        </label>
      </fieldset>

      <fieldset>
        <legend>On standby</legend>
        <label>
          <input type="checkbox" checked={settings.standby} onChange={(event) => voiceSettings.set({ standby: event.target.checked })} />
          <span>
            <b>Pass the time</b>
            <small>
              While {ASSISTANT_NAME} is waiting he does something now and then, a different thing each time, and puts it away the moment you speak or write to him. It costs nothing. With your system set to reduce motion he
              stays still.
            </small>
          </span>
        </label>
        <small>See one now:</small>
        <div className="acts">
          {ACTS.map((act) => (
            <button
              type="button"
              key={act.id}
              data-control={`standby-${act.id}`}
              onClick={() => {
                session.showVoice(false);
                assistant.perform(act.id);
              }}
            >
              {act.name}
            </button>
          ))}
        </div>
      </fieldset>

      {speaker.canBeLoud && (
        <fieldset>
          <legend>Silent switch</legend>
          <label>
            <input type="checkbox" checked={settings.loud} onChange={(event) => voiceSettings.set({ loud: event.target.checked })} />
            <span>
              <b>Speak even when the phone is on silent</b>
              <small>
                An iPhone on silent also silences {ASSISTANT_NAME}'s voice. With this on, his voice is played the way music and video are, which the switch leaves alone. It is an experiment: switch it off again if he
                hears you less well with it.
              </small>
            </span>
          </label>
        </fieldset>
      )}

      <fieldset disabled={!wake.available}>
        <legend>Wake word</legend>
        <label>
          <input type="checkbox" checked={settings.wake && wake.available} onChange={(event) => voiceSettings.set({ wake: event.target.checked })} />
          <span>
            <b>Start listening when I say {waking.phrase ? `"${waking.phrase}"` : 'the wake word'}</b>
            <small>
              {wake.available
                ? `While this page is open the microphone listens for the phrase. On hearing it, ${ASSISTANT_NAME} unmutes, closes whatever screen is open and listens. The listening runs in this browser: nothing is sent anywhere until the phrase is heard.`
                : 'Not available here. It needs a page opened over HTTPS or on this machine.'}
            </small>
            {wake.available && wake.phone && (
              <small>
                On a phone this is an experiment. It works only while this page is open and in front, the phone shows its microphone as in use, and the phone may play its sound more quietly while it listens. Switch it off
                if it gets in the way.
              </small>
            )}
            {settings.wake && wake.available && (
              <small className="status" data-status={waking.status}>
                {waking.status === 'listening' && `Listening for "${waking.phrase}".`}
                {waking.status === 'starting' && 'Getting ready…'}
                {waking.status === 'waiting' && 'Click or tap anywhere on the page once and it will start listening.'}
                {waking.status === 'resting' && 'Waiting until we have finished talking.'}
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
    </>
  );
}
