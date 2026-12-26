import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { RELEASES, type ChangeKind } from '../core/releases';
import { releaseId } from '../core/sections';
import { session } from '../core/session';
import { usePresence } from './motion';

const KIND_NAMES: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' };

const day = (value: string) => new Date(`${value}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** The release notes: what changed with each feature added or bug fixed, newest first. */
export function Releases() {
  const { news: open, unseen } = useSyncExternalStore(session.subscribe, session.getState);
  const { shown, leaving } = usePresence(open);
  /* How many were new when the screen was opened; opening it is what marks them as seen. */
  const [fresh, setFresh] = useState(0);

  useEffect(() => {
    if (!open) return;
    setFresh(unseen);
    session.sawNews();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showNews(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  return (
    <div className="history news" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="What's new" onClick={() => session.showNews(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>What's new in {ASSISTANT_NAME}</h2>
          <span className="spacer" />
          <button aria-label="Close what's new" title="Close" onClick={() => session.showNews(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {RELEASES.map((release, index) => (
            <section key={`${release.date} ${release.title}`} data-fresh={index < fresh || undefined} data-id={releaseId(release)} aria-labelledby={`${releaseId(release)}-name`}>
              <h3>
                {day(release.date)}
                {index < fresh && <span>new</span>}
              </h3>
              <h4 id={`${releaseId(release)}-name`}>{release.title}</h4>
              <ul>
                {release.changes.map((change) => (
                  <li key={change.text}>
                    <b data-kind={change.kind}>{KIND_NAMES[change.kind]}</b>
                    <span>{change.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
