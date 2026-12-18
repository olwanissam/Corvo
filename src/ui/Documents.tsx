import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { copyText } from '../core/clipboard';
import { documents, sizeOf } from '../core/documents';
import type { Paper } from '../core/items';
import { session } from '../core/session';
import { usePresence } from './motion';

const when = (value: string) => new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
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

/** What the assistant has written out for the user, to read, correct, copy and download; and the résumé on file, to read. */
export function Documents() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().documents);
  const picked = useSyncExternalStore(session.subscribe, () => session.getState().document);
  const { shown, leaving } = usePresence(open);
  const list = useSyncExternalStore(documents.subscribe, documents.getAll);
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  /* The correction being typed, while one is. */
  const [draft, setDraft] = useState<{ id: string; title: string; text: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  const chosen = list.find((paper) => paper.id === picked);
  /* With none picked, the latest is the one on the page; on a narrow screen the list is shown first instead. */
  const paper = chosen ?? list[0];
  const editing = draft !== null && draft.id === paper?.id;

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
    const wrong = await documents.save(draft.id, { title: draft.title, text: draft.text });
    setSaving(false);
    setProblem(wrong ?? '');
    if (!wrong) setDraft(null);
  };

  return (
    <div className="history documents" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Documents" onClick={() => session.showDocuments(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Documents</h2>
          <span className="spacer" />
          <button aria-label="Close documents" title="Close" onClick={() => session.showDocuments(false)}>
            ×
          </button>
        </header>

        {list.length === 0 ? (
          <div className="history-body">
            <p className="hint">
              Nothing written yet. Ask {ASSISTANT_NAME} for a letter, a statement, a plan or anything else you will send somewhere, and it is kept here to read, correct and copy.
            </p>
          </div>
        ) : (
          <div className="documents-body" data-reading={chosen ? true : undefined}>
            <nav aria-label="All documents">
              <ul>
                {list.map((entry) => (
                  <li key={entry.id} data-id={entry.id} data-current={entry.id === paper?.id || undefined}>
                    <button onClick={() => read(entry.id)} aria-label={`Read ${entry.title}`}>
                      <b>{entry.title}</b>
                      <small>{entry.kept ? `On file for job applications · ${day(entry.updatedAt)}` : `${day(entry.updatedAt)} · ${sizeOf(entry.text).characters.toLocaleString('en-GB')} characters`}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            {paper && (
              <article data-about={paper.id}>
                <button className="back" onClick={() => read(null)}>
                  ‹ All documents
                </button>
                {editing ? (
                  <>
                    <input className="title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} aria-label="Title" maxLength={120} />
                    <textarea className="sheet" value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} aria-label="Text of the document" spellCheck />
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
                ) : (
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
                )}
              </article>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
