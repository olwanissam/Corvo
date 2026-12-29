import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { ask } from '../core/brain';
import { copyText } from '../core/clipboard';
import { documents, sizeOf } from '../core/documents';
import type { Paper } from '../core/items';
import { session } from '../core/session';
import { usePresence } from './motion';
import { shownAt, useHours } from '../core/clockface';

const when = (value: string) => `${new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${shownAt(value)}`;
const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const count = (text: string) => {
  const { characters, words } = sizeOf(text);
  return `${characters.toLocaleString('en-GB')} characters · ${words.toLocaleString('en-GB')} words`;
};
/** A name a file can have on any system. */
const fileName = (title: string) => `${title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Document'}.txt`;

function download(paper: Paper) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([paper.text], { type: 'text/plain;charset=utf-8' }));
  link.download = fileName(paper.title);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** The id a document being written has before it is kept. */
const NEW = 'new';

/** What the assistant has written out for the user and what the user writes there themselves, to read, correct, copy and download; and the résumé on file, to read. */
export function Documents() {
  useHours();
  const open = useSyncExternalStore(session.subscribe, () => session.getState().documents);
  const picked = useSyncExternalStore(session.subscribe, () => session.getState().document);
  const { shown, leaving } = usePresence(open);
  const list = useSyncExternalStore(documents.subscribe, documents.getAll);
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  /* The correction being typed, or the new document being written, while one is. */
  const [draft, setDraft] = useState<{ id: string; title: string; text: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  const chosen = list.find((paper) => paper.id === picked);
  /* With none picked, the latest is the one on the page; on a narrow screen the list is shown first instead. */
  const paper = chosen ?? list[0];
  const writing = draft?.id === NEW;
  const editing = draft !== null && (writing || draft.id === paper?.id);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      /* A correction under way is what Escape leaves; the screen stays. */
      if (draft) setDraft(null);
      else session.showDocuments(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, draft]);
  useEffect(() => {
    if (!open) setDraft(null);
  }, [open]);

  if (!shown) return null;

  const copy = async (words: string) => {
    setCopied((await copyText(words)) ? 'yes' : 'no');
    setTimeout(() => setCopied(''), 2000);
  };
  const read = (id: string | null) => {
    setDraft(null);
    setProblem('');
    session.readDocument(id);
  };
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    if (draft.id === NEW) {
      const made = await documents.create({ title: draft.title, text: draft.text });
      setSaving(false);
      if ('problem' in made) return setProblem(made.problem);
      setProblem('');
      setDraft(null);
      return session.readDocument(made.id);
    }
    const wrong = await documents.save(draft.id, { title: draft.title, text: draft.text });
    setSaving(false);
    setProblem(wrong ?? '');
    if (!wrong) setDraft(null);
  };
  const begin = () => {
    setProblem('');
    setDraft({ id: NEW, title: '', text: '' });
  };
  /* Hand the document to the assistant in words, as if the user had asked. */
  const show = (shown: Paper) => {
    session.showDocuments(false);
    void ask(shown.kept ? 'Have a look at my résumé on file and tell me what you think of it.' : `Have a look at my document "${shown.title}" and tell me what you think of it.`);
  };

  return (
    <div className="history documents" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Documents" onClick={() => session.showDocuments(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Documents</h2>
          <span className="spacer" />
          <button className="new" data-control="new-document" disabled={writing} title={`Write a document yourself. ${ASSISTANT_NAME} can read it when you ask him to.`} onClick={begin}>
            New document
          </button>
          <button aria-label="Close documents" title="Close" onClick={() => session.showDocuments(false)}>
            ×
          </button>
        </header>

        {list.length === 0 && !writing ? (
          <div className="history-body">
            <p className="hint">
              Nothing written yet. Ask {ASSISTANT_NAME} for a letter, a statement, a plan or anything else you will send somewhere, or press New document and write one yourself. Either way it is kept here to read, correct and copy.
            </p>
          </div>
        ) : (
          <div className="documents-body" data-reading={chosen || writing ? true : undefined} data-alone={list.length === 0 || undefined}>
            <nav aria-label="All documents">
              <ul>
                {list.map((entry) => (
                  <li key={entry.id} data-id={entry.id} data-current={(!writing && entry.id === paper?.id) || undefined}>
                    <button onClick={() => read(entry.id)} aria-label={`Read ${entry.title}`}>
                      <b>{entry.title}</b>
                      <small>{entry.kept ? `On file for job applications · ${day(entry.updatedAt)}` : `${day(entry.updatedAt)} · ${sizeOf(entry.text).characters.toLocaleString('en-GB')} characters`}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            {(paper || writing) && (
              <article data-about={writing ? NEW : paper!.id}>
                <button className="back" onClick={() => read(null)}>
                  ‹ All documents
                </button>
                {editing ? (
                  <>
                    <input className="title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} aria-label="Title" placeholder={writing ? 'Title' : undefined} autoFocus={writing} maxLength={120} />
                    <textarea
                      className="sheet"
                      value={draft.text}
                      onChange={(event) => setDraft({ ...draft, text: event.target.value })}
                      aria-label="Text of the document"
                      placeholder={writing ? `Write it here. Once it is saved, ${ASSISTANT_NAME} can read it when you ask him to look at it.` : undefined}
                      spellCheck
                    />
                    <div className="tools">
                      <small>{count(draft.text.trim())}</small>
                      <span className="spacer" />
                      {problem && <small className="problem">{problem}</small>}
                      <button onClick={() => setDraft(null)}>Cancel</button>
                      <button className="main" disabled={saving || !draft.text.trim() || !draft.title.trim()} onClick={() => void save()}>
                        {saving ? 'Saving' : 'Save'}
                      </button>
                    </div>
                  </>
                ) : paper ? (
                  <>
                    <div className="title">{paper.title}</div>
                    <small className="meta">
                      {paper.kept ? `Your résumé on file${paper.from ? `, from ${paper.from}` : ''} · ` : ''}
                      Changed {when(paper.updatedAt)} · {count(paper.text)}
                    </small>
                    <div className="tools">
                      <button className="main" onClick={() => void copy(paper.text)}>
                        {copied === 'yes' ? 'Copied' : copied === 'no' ? "Couldn't copy" : 'Copy text'}
                      </button>
                      <button onClick={() => download(paper)} title="Save it as a plain text file">
                        Download
                      </button>
                      {!paper.kept && (
                        <button
                          onClick={() => {
                            setProblem('');
                            setDraft({ id: paper.id, title: paper.title, text: paper.text });
                          }}
                        >
                          Edit
                        </button>
                      )}
                      <button data-control="show-document" title={`${ASSISTANT_NAME} reads it and says what he thinks. He changes it only if you ask.`} onClick={() => show(paper)}>
                        Ask {ASSISTANT_NAME}
                      </button>
                      <span className="spacer" />
                      {paper.kept ? (
                        <small>Replace it on the Jobs screen, or send {ASSISTANT_NAME} a new one.</small>
                      ) : (
                        <button className="quiet" title="Remove it. It can be brought back from the Activity screen." onClick={() => documents.remove(paper.id)}>
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="sheet">{paper.text}</div>
                  </>
                ) : null}
              </article>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
