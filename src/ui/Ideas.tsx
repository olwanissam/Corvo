import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { copyText } from '../core/clipboard';
import { ideas } from '../core/ideas';
import { session } from '../core/session';
import { Fold, useLingering, usePresence } from './motion';

const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** What the assistant thinks is worth building for it next, and anything the user adds to that list. */
export function Ideas() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().ideas);
  const { shown, leaving } = usePresence(open);
  const list = useSyncExternalStore(ideas.subscribe, ideas.getAll);
  const rows = useLingering(list, (idea) => idea.id);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showIdeas(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    await ideas.add(text.trim());
    setText('');
  };
  /* `copied` is the id of the idea just copied, or that id after a `!` when the browser would not copy it. */
  const copy = async (id: string, words: string) => {
    setCopied((await copyText(words)) ? id : `!${id}`);
    setTimeout(() => setCopied(''), 2000);
  };

  return (
    <div className="history ideas" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label={`${ASSISTANT_NAME}'s ideas`} onClick={() => session.showIdeas(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>{ASSISTANT_NAME}'s ideas</h2>
          <span className="spacer" />
          <button aria-label="Close ideas" title="Close" onClick={() => session.showIdeas(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          <p className="lead">
            Abilities {ASSISTANT_NAME} has noticed he lacks while helping you, worth building for him next. Copy one to hand to your coding assistant, and remove it once
            it is built or if you don't want it. Your own ideas live on the To consider board.
          </p>
          {list.length === 0 && <p className="hint">Nothing waiting. {ASSISTANT_NAME} adds an idea here when he runs into something he can't do for you yet.</p>}
          <ul>
            {rows.map(({ item: idea, entering, leaving: going }) => (
              <Fold key={idea.id} entering={entering} leaving={going} data-id={idea.id}>
                <p>{idea.text}</p>
                <div>
                  <small>Noted {day(idea.savedAt)}</small>
                  <span className="spacer" />
                  <button onClick={() => void copy(idea.id, idea.text)}>{copied === idea.id ? 'Copied' : copied === `!${idea.id}` ? "Couldn't copy" : 'Copy'}</button>
                  <button className="quiet" title="Take it off the list: it is built, or not wanted" onClick={() => ideas.remove(idea.id)}>
                    Remove
                  </button>
                </div>
              </Fold>
            ))}
          </ul>
        </div>

        <form className="memory-add" onSubmit={add}>
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder={`Add something to build for ${ASSISTANT_NAME}`} aria-label={`Something to build for ${ASSISTANT_NAME}`} maxLength={600} />
          <button type="submit" disabled={!text.trim()}>
            Add
          </button>
        </form>
      </div>
    </div>
  );
}
