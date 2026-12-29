import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, type FormEvent } from 'react';
import type { Photo } from '../core/items';
import { MAX_CAPTION, photos } from '../core/photos';
import { session } from '../core/session';
import { usePresence } from './motion';
import { shownAt, useHours } from '../core/clockface';

const monthOf = (value: string) => new Date(value).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const dayOf = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const moment = (value: string) =>
  `${new Date(value).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} at ${shownAt(value)}`;
const firstLine = (caption: string) => caption.split('\n')[0];

/** The photos by month, in the order they come: the newest first. */
function byMonth(list: Photo[]) {
  const months: { name: string; photos: Photo[] }[] = [];
  for (const photo of list) {
    const name = monthOf(photo.postedAt);
    if (months.at(-1)?.name === name) months.at(-1)!.photos.push(photo);
    else months.push({ name, photos: [photo] });
  }
  return months;
}

/** The user's photos, each with what they wrote about it and the day it was posted. */
export function Gallery() {
  useHours();
  const open = useSyncExternalStore(session.subscribe, () => session.getState().gallery);
  /* The photo the assistant asked for, to open at. */
  const asked = useSyncExternalStore(session.subscribe, () => session.getState().photo);
  const { shown, leaving } = usePresence(open);
  const list = useSyncExternalStore(photos.subscribe, photos.getAll);
  /* The photo picked to post, while it is being written about. */
  const [draft, setDraft] = useState<{ file: File; url: string; caption: string } | null>(null);
  const [posting, setPosting] = useState(false);
  const [problem, setProblem] = useState('');
  /* The photo opened large, and the correction to its words while one is being typed. */
  const [viewing, setViewing] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sure, setSure] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const at = list.findIndex((photo) => photo.id === viewing);
  const photo = at >= 0 ? list[at] : null;
  const look = (id: string | null) => {
    setViewing(id);
    setEdit(null);
    setSure(false);
    setProblem('');
  };
  const drop = () => {
    if (draft) URL.revokeObjectURL(draft.url);
    setDraft(null);
    setProblem('');
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLTextAreaElement;
      if (event.key === 'Escape') {
        /* Escape leaves the nearest thing first: a correction, a photo being posted, a photo opened large, and then the screen. */
        if (edit !== null) setEdit(null);
        else if (draft && !posting) drop();
        else if (viewing) look(null);
        else if (!posting) session.showGallery(false);
      } else if (photo && !typing && edit === null && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        const next = list[at + (event.key === 'ArrowRight' ? 1 : -1)];
        if (next) look(next.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    if (open) return;
    setViewing(null);
    setEdit(null);
    setSure(false);
  }, [open]);
  /* Opened at one photo: it is shown large, once the list has it. */
  useEffect(() => {
    if (!open || !asked || !list.some((entry) => entry.id === asked)) return;
    look(asked);
    session.photoShown();
  }, [open, asked, list]);
  /* The photo that was open has been removed, here or elsewhere. */
  useEffect(() => {
    if (viewing && !photo) setViewing(null);
  }, [viewing, photo]);

  if (!shown) return null;

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    /* So that picking the same file again is still a change. */
    event.target.value = '';
    if (!file) return;
    if (draft) URL.revokeObjectURL(draft.url);
    setDraft({ file, url: URL.createObjectURL(file), caption: draft?.caption ?? '' });
    setViewing(null);
    setProblem('');
  };
  const post = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || posting) return;
    setPosting(true);
    setProblem('');
    const wrong = await photos.post(draft.file, draft.caption);
    setPosting(false);
    if (wrong) return setProblem(wrong);
    URL.revokeObjectURL(draft.url);
    setDraft(null);
  };
  const save = async () => {
    if (!photo || edit === null) return;
    setSaving(true);
    const wrong = await photos.save(photo.id, edit);
    setSaving(false);
    setProblem(wrong ?? '');
    if (!wrong) setEdit(null);
  };
  const remove = () => {
    if (!photo) return;
    /* On to its neighbour, so that clearing out several is one press each. */
    const next = list[at + 1] ?? list[at - 1];
    photos.remove(photo.id);
    look(next?.id ?? null);
  };

  return (
    <div className="history gallery" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Gallery" onClick={() => !posting && session.showGallery(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Gallery</h2>
          {list.length > 0 && <small>{list.length === 1 ? '1 photo' : `${list.length} photos`}</small>}
          <span className="spacer" />
          <input ref={picker} type="file" accept="image/*" hidden onChange={pick} aria-label="Choose a photo" />
          <button className="add" data-control="gallery-add" disabled={posting} title="Pick a photo to post. It is made smaller before it is sent, and dated now." onClick={() => picker.current?.click()}>
            Add a photo
          </button>
          <button aria-label="Close the gallery" title="Close" onClick={() => !posting && session.showGallery(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {draft && (
            <form className="compose" onSubmit={post} aria-label="Post a photo">
              <img src={draft.url} alt="The photo you picked" />
              <div>
                <textarea
                  value={draft.caption}
                  onChange={(event) => setDraft({ ...draft, caption: event.target.value })}
                  placeholder="A caption, or a few lines about it"
                  aria-label="What to say about it"
                  maxLength={MAX_CAPTION}
                  rows={4}
                  autoFocus
                  disabled={posting}
                />
                <div className="tools">
                  <button type="submit" className="main" disabled={posting}>
                    {posting ? 'Posting…' : 'Post'}
                  </button>
                  <button type="button" disabled={posting} onClick={drop}>
                    Cancel
                  </button>
                  <small>It is dated today, and kept as a smaller copy.</small>
                </div>
                {problem && (
                  <p className="problem" role="alert">
                    {problem}
                  </p>
                )}
              </div>
            </form>
          )}

          {photo ? (
            <article className="photo" data-id={photo.id} aria-label={`Photo posted ${moment(photo.postedAt)}`}>
              <div className="tools">
                <button className="back" onClick={() => look(null)}>
                  ← All photos
                </button>
                <span className="spacer" />
                <button aria-label="Newer photo" title="Newer" disabled={at === 0} onClick={() => look(list[at - 1].id)}>
                  ‹
                </button>
                <button aria-label="Older photo" title="Older" disabled={at === list.length - 1} onClick={() => look(list[at + 1].id)}>
                  ›
                </button>
              </div>
              <img key={photo.id} src={`/api/photos/${photo.id}/image`} width={photo.width} height={photo.height} alt={firstLine(photo.caption) || `Photo posted ${dayOf(photo.postedAt)}`} />
              <time dateTime={photo.postedAt}>{moment(photo.postedAt)}</time>
              {edit !== null ? (
                <textarea value={edit} onChange={(event) => setEdit(event.target.value)} aria-label="What to say about it" placeholder="A caption, or a few lines about it" maxLength={MAX_CAPTION} rows={5} autoFocus disabled={saving} />
              ) : (
                photo.caption && <p className="words">{photo.caption}</p>
              )}
              <div className="tools">
                {edit !== null ? (
                  <>
                    <button className="main" disabled={saving} onClick={save}>
                      {saving ? 'Saving…' : 'Save'}
                    </button>
                    <button disabled={saving} onClick={() => setEdit(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button onClick={() => setEdit(photo.caption)}>{photo.caption ? 'Edit the words' : 'Write about it'}</button>
                )}
                {problem && !draft && (
                  <small className="problem" role="alert">
                    {problem}
                  </small>
                )}
                <span className="spacer" />
                {sure ? (
                  <>
                    <small>Gone for good, the picture and the words.</small>
                    <button className="danger" onClick={remove}>
                      Yes, delete it
                    </button>
                    <button onClick={() => setSure(false)}>Keep it</button>
                  </>
                ) : (
                  <button className="quiet" onClick={() => setSure(true)}>
                    Delete
                  </button>
                )}
              </div>
            </article>
          ) : list.length === 0 ? (
            !draft && <p className="hint">No photos yet. Press “Add a photo”, pick one and say a line about it, or write the day up. Each is dated when you post it, and the newest come first.</p>
          ) : (
            byMonth(list).map((month) => (
              <section key={month.name} aria-label={month.name}>
                <h3>{month.name}</h3>
                <ul className="tiles">
                  {month.photos.map((entry) => (
                    <li key={entry.id} data-id={entry.id}>
                      <button onClick={() => look(entry.id)} aria-label={`Photo posted ${dayOf(entry.postedAt)}${entry.caption ? `: ${firstLine(entry.caption)}` : ''}`}>
                        <img src={`/api/photos/${entry.id}/thumb`} alt="" loading="lazy" />
                        <time dateTime={entry.postedAt}>{dayOf(entry.postedAt)}</time>
                        {entry.caption && <span>{entry.caption}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
