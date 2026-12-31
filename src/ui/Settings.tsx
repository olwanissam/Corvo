import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { SIZES, THEMES, look, type Theme } from '../core/look';
import { FEATURES, type Feature, type ModelSettings, type PickableModel } from '../core/models';
import { session } from '../core/session';
import { SWITCHABLE } from '../core/abilities';
import { features } from '../core/features';
import { clockface } from '../core/clockface';
import { HOURS, inHours } from '../core/hours';
import { BACKGROUND, LIMIT_LEAST, LIMIT_MOST, OVER_LIMIT, PERSONALITIES, type Settings as Kept, type SettingsShown } from '../core/settings';
import { usePresence } from './motion';
import { VoicePanel } from './VoiceSettings';

const dollars = (amount: number) => (Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`);
const rate = (model: PickableModel | undefined) => (!model || model.input === null || model.output === null ? 'price not listed' : `${dollars(model.input)} in, ${dollars(model.output)} out per million tokens`);

const money = (amount: number) => `$${amount.toFixed(2)}`;

/** The app's settings: the look, which model does each kind of work, what a day may cost, quiet hours and the work done in the background. */
export function Settings() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().settings);
  /** Opened for the voice settings, which are a part of this screen: it then starts there. */
  const atVoice = useSyncExternalStore(session.subscribe, () => session.getState().voice);
  const voicePart = useRef<HTMLElement>(null);
  const { shown, leaving } = usePresence(open);

  useEffect(() => {
    if (open && atVoice) voicePart.current?.scrollIntoView({ block: 'start' });
  }, [open, atVoice, shown]);
  const theme = useSyncExternalStore(look.subscribe, look.theme);
  const size = useSyncExternalStore(look.subscribe, look.size);
  const [kept, setKept] = useState<SettingsShown | null>(null);
  /** The limit as it is being typed, until it is left or Enter is pressed. */
  const [limit, setLimit] = useState('');
  /** The quiet hours as they are being set; they are kept once both times are there. */
  const [quiet, setQuiet] = useState({ from: '23:00', to: '08:00' });
  const [models, setModels] = useState<ModelSettings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The kind of work whose choice is on its way to the server. */
  const [saving, setSaving] = useState<Feature | null>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setProblem(null);
    /* The theme may have been changed on another device since this page was opened. */
    void look.refresh();
    fetch('/api/settings')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((answer: SettingsShown) => current && took(answer))
      .catch(() => current && setProblem('The settings could not be read just now.'));
    fetch('/api/models')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((answer: ModelSettings) => current && setModels(answer))
      .catch(() => current && setProblem('The settings could not be read just now.'));
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showSettings(false);
    window.addEventListener('keydown', onKey);
    return () => {
      current = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  /** Give a kind of work a model of its own, or with null have it follow its rule again. The server keeps the choice. */
  const pick = (feature: Feature, model: string | null) => {
    if (saving) return;
    setSaving(feature);
    setProblem(null);
    fetch('/api/models', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feature, model }) })
      .then(async (response) => {
        if (response.ok) return setModels((await response.json()) as ModelSettings);
        const answer = (await response.json().catch(() => null)) as { error?: string } | null;
        setProblem(answer?.error ?? 'That could not be saved. Try again in a moment.');
      })
      .catch(() => setProblem('That could not be saved. Try again in a moment.'))
      .finally(() => setSaving(null));
  };

  /** What the server answered: shown as it is, with the fields that are typed into set from it. */
  const took = (answer: SettingsShown) => {
    setKept(answer);
    features.take(answer.features);
    clockface.take(answer.hours);
    setLimit(answer.spendLimit === null ? '' : String(answer.spendLimit));
    if (answer.quiet) setQuiet(answer.quiet);
  };

  /** Change some of the settings the server keeps. What it answers is what is shown, so a refusal leaves the screen as it was. */
  const change = (next: Partial<Omit<Kept, 'background' | 'features'>> & { background?: Partial<Kept['background']>; features?: Partial<Kept['features']> }) => {
    setProblem(null);
    fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) })
      .then(async (response) => {
        if (response.ok) return took((await response.json()) as SettingsShown);
        const answer = (await response.json().catch(() => null)) as { error?: string } | null;
        setProblem(answer?.error ?? 'That could not be saved. Try again in a moment.');
        if (kept) took(kept);
      })
      .catch(() => setProblem('That could not be saved. Try again in a moment.'));
  };

  /** Keep the limit that was typed: nothing means no limit. */
  const keepLimit = () => {
    const typed = limit.trim().replace(/^\$/, '').replace(',', '.');
    const amount = typed === '' ? null : Number(typed);
    if (amount === (kept?.spendLimit ?? null)) return;
    if (amount !== null && !(amount >= LIMIT_LEAST && amount <= LIMIT_MOST)) {
      setProblem(`The daily limit is an amount between $${LIMIT_LEAST} and $${LIMIT_MOST}. Leave it empty for no limit.`);
      return setLimit(kept?.spendLimit == null ? '' : String(kept.spendLimit));
    }
    change({ spendLimit: amount });
  };

  /** Wear a theme. It shows at once; if the server could not be told, it holds on this device only. */
  const wear = (next: Theme) => {
    if (next === theme) return;
    setProblem(null);
    void look.pick(next).then((keptIt) => keptIt || setProblem('The theme is on here, but it could not be saved, so other devices will not follow yet.'));
  };

  if (!shown) return null;

  const named = (id: string) => models?.models.find((model) => model.id === id);
  const nameOf = (id: string) => named(id)?.name ?? id;
  /** What a kind of work does when it is left alone, as the first choice in its list. */
  const rule = (follows: (typeof FEATURES)[number]['follows'], otherwise: string) =>
    follows === 'conversation' ? 'The model of the conversation' : follows === 'cheaper' ? `The cheaper model (${nameOf(otherwise)})` : `Follow the switch (${nameOf(otherwise)})`;

  return (
    <div className="history settings" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Settings" onClick={() => session.showSettings(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Settings</h2>
          <span className="spacer" />
          <button aria-label="Close settings" title="Close" onClick={() => session.showSettings(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {problem && (
            <p className="hint trouble" role="alert">
              {problem}
            </p>
          )}
          <section className="look" aria-labelledby="settings-look-title" data-id="settings-look" data-region="">
            <h3 id="settings-look-title">Look</h3>
            <p className="hint">Three looks for the same app. The one you pick is worn on every device you use.</p>
            <div className="themes" role="group" aria-label="Theme">
              {THEMES.map((entry) => (
                <button key={entry.id} data-theme-choice={entry.id} aria-pressed={theme === entry.id} aria-label={`${entry.name} theme`} onClick={() => wear(entry.id)}>
                  {/* A small piece of the theme itself: its night, its light, its accent and its words. */}
                  <span className="swatch" data-theme={entry.id} aria-hidden="true">
                    <b>Aa</b>
                    <i />
                    <i />
                    <i />
                  </span>
                  <strong>{entry.name}</strong>
                  <small>{entry.hint}</small>
                </button>
              ))}
            </div>
            <div className="row" data-setting="text">
              <span className="what">
                <strong>Text size</strong>
                <small>How large the words are, on this device only.</small>
              </span>
              <span className="segments" role="group" aria-label="Text size">
                {SIZES.map((entry) => (
                  <button key={entry.id} data-size={entry.id} aria-pressed={size === entry.id} onClick={() => look.resize(entry.id)}>
                    {entry.name}
                  </button>
                ))}
              </span>
            </div>
            <div className="row" data-setting="hours">
              <span className="what">
                <strong>Clock</strong>
                <small>
                  How times are written, such as {HOURS.map((entry) => entry.sample).join(' or ')}: on every screen, in reminders and the briefing on Telegram, and in what {ASSISTANT_NAME} says. Picking the other starts a new conversation.
                </small>
              </span>
              <span className="segments" role="group" aria-label="Clock">
                {HOURS.map((entry) => (
                  <button key={entry.id} data-control={`clock-${entry.id}`} aria-pressed={kept?.hours === entry.id} disabled={!kept} onClick={() => change({ hours: entry.id })}>
                    {entry.name}
                  </button>
                ))}
              </span>
            </div>
          </section>

          <section className="personality" aria-labelledby="settings-personality-title" data-id="settings-personality" data-region="">
            <h3 id="settings-personality-title">Personality</h3>
            <p className="hint">
              How {ASSISTANT_NAME} talks to you, here and on Telegram. It changes his manner and nothing else: what he writes down for you stays in plain words, and he drops it when a matter is serious. Picking another starts a new
              conversation.
            </p>
            <div className="manners" role="group" aria-label="Personality">
              {PERSONALITIES.map((entry) => (
                <button key={entry.id} data-personality={entry.id} aria-pressed={kept?.personality === entry.id} disabled={!kept} onClick={() => kept && kept.personality !== entry.id && change({ personality: entry.id })}>
                  <strong>{entry.name}</strong>
                  <small>{entry.hint}</small>
                  <q>{entry.sample}</q>
                </button>
              ))}
            </div>
          </section>

          <section className="voice" ref={voicePart} aria-labelledby="settings-voice-title" data-id="settings-voice" data-region="">
            <h3 id="settings-voice-title">Voice</h3>
            <p className="hint">How you talk to {ASSISTANT_NAME} and hear him. These are kept by each device for itself.</p>
            <VoicePanel />
          </section>

          <section className="models" aria-labelledby="settings-models-title" data-id="settings-models" data-region="">
            <h3 id="settings-models-title">Models</h3>
            <p className="hint">
              Each kind of work can have a model of its own, so that accuracy is paid for where it matters and not everywhere. One left alone follows its rule; the switch is on the Usage screen. A change to everyday chat, discussion mode or web
              searches starts a new conversation with {ASSISTANT_NAME}.
            </p>
            {!models && !problem && <p className="hint">Reading the models…</p>}
            {models && (
              <ul>
                {FEATURES.map((feature) => {
                  const mine = models.features.find((entry) => entry.id === feature.id)!;
                  const inUse = mine.chosen ?? (feature.follows === 'conversation' ? null : mine.otherwise);
                  return (
                    <li key={feature.id} data-feature={feature.id} data-own={mine.chosen !== null || undefined}>
                      <label htmlFor={`settings-model-${feature.id}`}>
                        <strong>{feature.name}</strong>
                        <small>{feature.hint}</small>
                      </label>
                      <span className="pick">
                        <select id={`settings-model-${feature.id}`} value={mine.chosen ?? ''} disabled={saving !== null} onChange={(event) => pick(feature.id, event.target.value || null)}>
                          <option value="">{rule(feature.follows, mine.otherwise)}</option>
                          {models.models.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.name}
                            </option>
                          ))}
                        </select>
                        <small>{inUse ? rate(named(inUse)) : 'No request of its own'}</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {models && !models.live && <p className="hint">The full list of models could not be fetched just now, so only the ones the app knows by heart are offered.</p>}
            {models && <p className="hint">Models that cannot take the requests {ASSISTANT_NAME} makes are left out of the lists.</p>}
          </section>

          {kept && (
            <>
              <section className="spending" aria-labelledby="settings-spending-title" data-id="settings-spending" data-region="">
                <h3 id="settings-spending-title">Spending</h3>
                <p className="hint">
                  What a day of {ASSISTANT_NAME} may cost. The amounts are his own estimate, the ones the Usage screen shows. Today so far: <b data-over={kept.over || undefined}>{money(kept.today)}</b>
                  {kept.over ? ', which is past the limit.' : '.'}
                </p>
                <div className="row" data-setting="limit">
                  <label className="what" htmlFor="settings-limit">
                    <strong>Daily limit</strong>
                    <small>In dollars. Leave it empty for no limit.</small>
                  </label>
                  <span className="amount">
                    <span aria-hidden="true">$</span>
                    <input
                      id="settings-limit"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="No limit"
                      value={limit}
                      onChange={(event) => setLimit(event.target.value)}
                      onBlur={keepLimit}
                      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                    />
                  </span>
                </div>
                <div className="row" data-setting="over">
                  <label className="what" htmlFor="settings-over">
                    <strong>Past the limit</strong>
                    <small>You are told once, the first time a day goes over.</small>
                  </label>
                  <select id="settings-over" value={kept.overLimit} disabled={kept.spendLimit === null} onChange={(event) => change({ overLimit: event.target.value as Kept['overLimit'] })}>
                    {OVER_LIMIT.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </div>
              </section>

              <section className="quiet" aria-labelledby="settings-quiet-title" data-id="settings-quiet" data-region="">
                <h3 id="settings-quiet-title">Reminders and quiet hours</h3>
                <p className="hint">Between the two quiet times no reminder is sent on Telegram and {ASSISTANT_NAME} does not speak first. A reminder that came due in them is sent when they end.</p>
                <div className="row" data-setting="quiet">
                  <span className="what">
                    <strong>Keep quiet</strong>
                    <small>{kept.quiet ? `From ${inHours(kept.quiet.from, kept.hours)} to ${inHours(kept.quiet.to, kept.hours)}, on your clock.` : 'Off: reminders are sent at their time.'}</small>
                  </span>
                  <button role="switch" aria-checked={kept.quiet !== null} aria-label="Quiet hours" onClick={() => change({ quiet: kept.quiet ? null : quiet })}>
                    <i aria-hidden="true" />
                  </button>
                </div>
                <div className="row" data-setting="quiet-times" data-off={kept.quiet === null || undefined}>
                  <span className="what">
                    <strong>From and to</strong>
                    <small>From later than to means through the night.</small>
                  </span>
                  <span className="times">
                    {(['from', 'to'] as const).map((end) => (
                      <input
                        key={end}
                        type="time"
                        aria-label={end === 'from' ? 'Quiet from' : 'Quiet to'}
                        value={quiet[end]}
                        onChange={(event) => {
                          const next = { ...quiet, [end]: event.target.value };
                          setQuiet(next);
                          /* Kept as soon as both are whole and differ, when quiet hours are on. */
                          if (kept.quiet && /^\d\d:\d\d$/.test(next.from) && /^\d\d:\d\d$/.test(next.to) && next.from !== next.to) change({ quiet: next });
                        }}
                      />
                    ))}
                  </span>
                </div>
                <div className="row" data-setting="day-at">
                  <span className="what">
                    <strong>Things for the day</strong>
                    <small>A task or reminder set for a day, with no time of its own, is sent on Telegram at this time that day.</small>
                  </span>
                  <span className="times">
                    <input type="time" aria-label="When things for the day are sent" value={kept.dayAt} onChange={(event) => /^\d\d:\d\d$/.test(event.target.value) && change({ dayAt: event.target.value })} />
                  </span>
                </div>
              </section>

              <section className="background features" aria-labelledby="settings-features-title" data-id="settings-features" data-region="">
                <h3 id="settings-features-title">Features</h3>
                <p className="hint">
                  What {ASSISTANT_NAME} is made of. A feature switched off is put away whole: its screen, its card, what he can do with it, and the reminders, tasks and habits that belong to it. Nothing is deleted, and switching it on brings
                  everything back as it was.
                </p>
                {SWITCHABLE.map((feature) => {
                  const on = kept.features[feature.id];
                  const tied = kept.tied[feature.id] ?? [];
                  const things = tied.map((thing) => `the ${thing.kind} “${thing.text}”`).join(', ');
                  return (
                    <div className="row" key={feature.id} data-setting={`feature-${feature.id}`}>
                      <span className="what">
                        <strong>{feature.name}</strong>
                        <small>
                          {feature.hint}
                          {tied.length > 0 && <em className="tied"> {on ? `Belongs to it, and would be put away with it: ${things}.` : `Put away with it: ${things}.`}</em>}
                        </small>
                      </span>
                      <button role="switch" data-control={`feature-${feature.id}`} aria-checked={on} aria-label={feature.name} onClick={() => change({ features: { [feature.id]: !on } })}>
                        <i aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </section>

              <section className="background" aria-labelledby="settings-background-title" data-id="settings-background" data-region="">
                <h3 id="settings-background-title">Background work</h3>
                <p className="hint">What {ASSISTANT_NAME} does by himself. Switched off, it is not done until you switch it on again; asking him for it yourself still works.</p>
                {BACKGROUND.map((work) => {
                  const note = work.id === 'jobSearch' && !kept.jobSearchSetUp ? ' None is set up yet: ask him to search for jobs each morning.' : work.id === 'keyPoints' && kept.keyPointsOff ? ' Switched off for the whole server in .env.' : '';
                  return (
                    <div className="row" key={work.id} data-setting={work.id}>
                      <span className="what">
                        <strong>{work.name}</strong>
                        <small>
                          {work.hint}
                          {note}
                        </small>
                      </span>
                      <button role="switch" aria-checked={kept.background[work.id]} aria-label={work.name} onClick={() => change({ background: { [work.id]: !kept.background[work.id] } })}>
                        <i aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </section>
            </>
          )}

          <section className="data" aria-labelledby="settings-data-title" data-id="settings-data" data-region="">
            <h3 id="settings-data-title">Your data</h3>
            <p className="hint">
              Everything {ASSISTANT_NAME} keeps, in one zip file: your tasks, reminders and medications, what he remembers, every conversation, documents, photos, the logs and these settings. The sign-in key and the connection to Google are left out; your
              finances are kept by the expense tracker.
            </p>
            <div className="row" data-setting="export">
              <span className="what">
                <strong>Export my data</strong>
                <small>Downloads a copy to this device. Nothing is removed from {ASSISTANT_NAME}.</small>
              </span>
              <a className="download" href="/api/export" download>
                Download
              </a>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
