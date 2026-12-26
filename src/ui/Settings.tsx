import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { FEATURES, type Feature, type ModelSettings, type PickableModel } from '../core/models';
import { PARTS } from '../core/sections';
import { session } from '../core/session';
import { usePresence } from './motion';

const dollars = (amount: number) => (Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`);
const rate = (model: PickableModel | undefined) => (!model || model.input === null || model.output === null ? 'price not listed' : `${dollars(model.input)} in, ${dollars(model.output)} out per million tokens`);

/** The app's settings. For now: which model does each kind of work. */
export function Settings() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().settings);
  const { shown, leaving } = usePresence(open);
  const [models, setModels] = useState<ModelSettings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The kind of work whose choice is on its way to the server. */
  const [saving, setSaving] = useState<Feature | null>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setProblem(null);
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
          <section className="models" aria-labelledby="settings-models-title" data-id={PARTS.settings[0].id} data-region="">
            <h3 id="settings-models-title">Models</h3>
            <p className="hint">
              Each kind of work can have a model of its own, so that accuracy is paid for where it matters and not everywhere. One left alone follows its rule; the switch is on the Usage screen. A change to everyday chat, discussion mode or web
              searches starts a new conversation with {ASSISTANT_NAME}.
            </p>
            {problem && (
              <p className="hint trouble" role="alert">
                {problem}
              </p>
            )}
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
        </div>
      </div>
    </div>
  );
}
