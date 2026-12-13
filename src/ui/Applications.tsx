import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { APPLICATION_STATUSES, type Application, type ApplicationStatus, type Resume } from '../core/items';
import { session } from '../core/session';

const STATUS_NAMES: Record<ApplicationStatus, string> = {
  drafted: 'Not sent yet',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

const day = (value: string) => new Date(value.length === 10 ? `${value}T12:00` : value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const json = (method: string, body: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** The job hunt: the résumé on file and every application, with what was written for each. */
export function Applications() {
  const { jobs: open, fresh } = useSyncExternalStore(session.subscribe, session.getState);
  const [list, setList] = useState<Application[] | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');

  const load = () =>
    fetch('/api/applications')
      .then((response) => response.json())
      .then((body: { resume: Resume | null; applications: Application[] }) => {
        setResume(body.resume);
        setList([...body.applications].reverse());
      })
      .catch(console.error);

  useEffect(() => {
    if (!open) return;
    setDraft(null);
    setNotice('');
    void load();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showJobs(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const change = async (id: string, patch: { status?: ApplicationStatus; followUpOn?: string | null }) => {
    await fetch(`/api/applications/${id}`, json('PATCH', patch));
    void load();
  };
  const remove = async (application: Application) => {
    if (!window.confirm(`Delete the application for ${application.role} at ${application.company}?`)) return;
    await fetch(`/api/applications/${application.id}`, { method: 'DELETE' });
    void load();
  };
  const copy = async (application: Application) => {
    await navigator.clipboard.writeText(application.note);
    setCopied(application.id);
    setTimeout(() => setCopied(''), 1500);
  };
  const saveResume = async () => {
    const response = await fetch('/api/resume', json('PUT', { text: draft }));
    if (!response.ok) return setNotice(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That could not be saved.');
    setDraft(null);
    setNotice('Saved.');
    void load();
  };

  return (
    <div className="history jobs" role="dialog" aria-modal="true" aria-label="Job applications" onClick={() => session.showJobs(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Job applications</h2>
          <span className="spacer" />
          <button aria-label="Close job applications" title="Close" onClick={() => session.showJobs(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          <section>
            <h3>Your résumé</h3>
            {draft === null ? (
              <div className="resume-line">
                <span>
                  {resume
                    ? `On file${resume.name ? `, from ${resume.name}` : ''}: ${resume.text.split(/\s+/).length} words, last changed ${day(resume.updatedAt)}.`
                    : `Not on file yet. Send it to ${ASSISTANT_NAME} on Telegram as a PDF or Word file, or paste it here.`}{' '}
                  {notice}
                </span>
                <button onClick={() => (setNotice(''), setDraft(resume?.text ?? ''))}>{resume ? 'View or edit' : 'Paste it'}</button>
              </div>
            ) : (
              <div className="resume-edit">
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Your résumé" placeholder="Paste your résumé here" autoFocus />
                <div>
                  <span>{notice}</span>
                  <button onClick={() => setDraft(null)}>Cancel</button>
                  <button className="primary" disabled={draft.trim().length < 200} onClick={() => void saveResume()}>
                    Save
                  </button>
                </div>
              </div>
            )}
          </section>

          <section>
            <h3>Applications</h3>
            {list === null && <p className="hint">Loading…</p>}
            {list?.length === 0 && (
              <p className="hint">
                None yet. Paste a job posting to {ASSISTANT_NAME} and ask him to prepare your application: he tailors your résumé, writes a short note to go with it and
                logs it here.
              </p>
            )}
            {list?.map((application) => (
              <details key={application.id} open={application.id === fresh}>
                <summary>
                  <strong>
                    {application.role} at {application.company}
                  </strong>
                  <span>
                    {STATUS_NAMES[application.status]}
                    {application.appliedOn ? ` · sent ${day(application.appliedOn)}` : ` · prepared ${day(application.savedAt)}`}
                    {application.followUpOn && (application.status === 'applied' || application.status === 'interview') ? ` · follow up ${day(application.followUpOn)}` : ''}
                  </span>
                </summary>
                <div className="job">
                  <div className="job-row">
                    <label>
                      Status
                      <select value={application.status} onChange={(event) => void change(application.id, { status: event.target.value as ApplicationStatus })}>
                        {APPLICATION_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {STATUS_NAMES[status]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Follow up on
                      <input type="date" value={application.followUpOn ?? ''} onChange={(event) => void change(application.id, { followUpOn: event.target.value || null })} />
                    </label>
                    <span className="spacer" />
                    <button className="quiet" onClick={() => void remove(application)}>
                      Delete
                    </button>
                  </div>

                  {application.resume && (
                    <a className="download" href={`/api/applications/${application.id}/resume`} download>
                      Download the tailored résumé (Word)
                    </a>
                  )}

                  {application.note && (
                    <div className="note">
                      <div className="job-row">
                        <b>Note to send with it</b>
                        <span className="spacer" />
                        <button onClick={() => void copy(application)}>{copied === application.id ? 'Copied' : 'Copy'}</button>
                      </div>
                      <div className="words">{application.note}</div>
                    </div>
                  )}

                  {application.resume && (
                    <details className="inner">
                      <summary>Read the tailored résumé</summary>
                      <div className="words">{application.resume}</div>
                    </details>
                  )}
                  {application.posting && (
                    <details className="inner">
                      <summary>The posting</summary>
                      <div className="words">{application.posting}</div>
                    </details>
                  )}
                  {application.url && (
                    <a href={application.url} target="_blank" rel="noreferrer">
                      Open the posting
                    </a>
                  )}
                </div>
              </details>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
