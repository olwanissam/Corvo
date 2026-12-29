import { useEffect, useState, useSyncExternalStore } from 'react';
import { ask } from '../core/brain';
import { jobs } from '../core/jobs';
import { ASSISTANT_NAME } from '../config';
import { copyText } from '../core/clipboard';
import { APPLICATION_STATUSES, FRESH_DAYS, daysSince, isFind, postedOn, postedWords, type Application, type ApplicationStatus, type Resume } from '../core/items';
import { session } from '../core/session';
import { usePresence } from './motion';
import { useHours } from '../core/clockface';
import { clockText } from '../core/hours';

const STATUS_NAMES: Record<ApplicationStatus, string> = {
  found: 'Found for you',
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
  const hours = useHours();
  const { jobs: open, fresh } = useSyncExternalStore(session.subscribe, session.getState);
  const { shown, leaving } = usePresence(open);
  const [list, setList] = useState<Application[] | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');
  const search = useSyncExternalStore(jobs.subscribe, jobs.getState);
  /* The search settings while they are being edited. */
  const [plan, setPlan] = useState<{ brief: string; hour: number; on: boolean; weekdays: boolean } | null>(null);
  const [searchNotice, setSearchNotice] = useState('');

  const load = () =>
    fetch('/api/applications')
      .then((response) => response.json())
      .then((body: { resume: Resume | null; applications: Application[] }) => {
        setResume(body.resume);
        setList([...body.applications].reverse());
      })
      .catch(console.error);

  /* What the search found shows up while the screen is open. */
  useEffect(() => {
    if (open) void load();
  }, [open, search.waiting, search.running]);

  useEffect(() => {
    if (!open) return;
    setDraft(null);
    setNotice('');
    setPlan(null);
    setSearchNotice('');
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showJobs(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const change = async (id: string, patch: { status?: ApplicationStatus; followUpOn?: string | null }) => {
    await fetch(`/api/applications/${id}`, json('PATCH', patch));
    void load();
  };
  const remove = async (application: Application) => {
    if (!window.confirm(`Delete the application for ${application.role} at ${application.company}?`)) return;
    await fetch(`/api/applications/${application.id}`, { method: 'DELETE' });
    void load();
  };
  /* `copied` is the id of the application whose note was just copied, or that id after a `!` when the browser would not copy it. */
  const copy = async (application: Application) => {
    setCopied((await copyText(application.note)) ? application.id : `!${application.id}`);
    setTimeout(() => setCopied(''), 2000);
  };
  const savePlan = async () => {
    if (!plan) return;
    await jobs.set({ brief: plan.brief, hour: plan.hour, weekdays: plan.weekdays, on: plan.on && plan.brief.trim() !== '' });
    setPlan(null);
  };
  const searchNow = async () => setSearchNotice(await jobs.searchNow());
  /* Hand the job to the assistant in words, as if the user had asked. */
  const prepare = (application: Application) => {
    session.showJobs(false);
    void ask(`Prepare my application for the ${application.role} role at ${application.company}, one of the jobs you found.`);
  };
  const finds = list?.filter(isFind) ?? [];
  const logged = list?.filter((application) => !isFind(application)) ?? null;
  const clock = (hour: number) => clockText(hour, 0, hours);
  const lastRun = !search.last
    ? ''
    : search.last.problem
      ? ` The last search, on ${day(search.last.at)}, failed.`
      : ` Last ran ${day(search.last.at)}: ${search.last.found === 0 ? 'nothing new' : `${search.last.found} found`}.`;

  const saveResume = async () => {
    const response = await fetch('/api/resume', json('PUT', { text: draft }));
    if (!response.ok) return setNotice(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That could not be saved.');
    setDraft(null);
    setNotice('Saved.');
    void load();
  };

  return (
    <div className="history jobs" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Job applications" onClick={() => session.showJobs(false)}>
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
                    : `Not on file yet. Attach it to a message to ${ASSISTANT_NAME} as a PDF or Word file, here or on Telegram, or paste it.`}{' '}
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
            <h3>Morning search</h3>
            {plan === null ? (
              <div className="resume-line">
                <span>
                  {search.running
                    ? 'Searching now. This takes a few minutes; what it finds will appear below.'
                    : !search.brief
                      ? `Off. Say what you are looking for and ${ASSISTANT_NAME} searches every morning, weighs what he finds against your résumé and sends you the best few.`
                      : `${search.on ? `On, ${search.weekdays ? 'Monday to Friday' : 'every day'} at ${clock(search.hour)}.` : 'Off.'}${lastRun}`}{' '}
                  {searchNotice}
                </span>
                {search.brief && (
                  <button disabled={search.running} onClick={() => void searchNow()}>
                    Search now
                  </button>
                )}
                <button onClick={() => (setSearchNotice(''), setPlan({ brief: search.brief, hour: search.hour, weekdays: search.weekdays, on: search.brief ? search.on : true }))}>{search.brief ? 'Change' : 'Set up'}</button>
              </div>
            ) : (
              <div className="resume-edit search-edit">
                <textarea
                  value={plan.brief}
                  onChange={(event) => setPlan({ ...plan, brief: event.target.value })}
                  aria-label="What to look for"
                  placeholder="What to look for: the kinds of role, seniority, remote or where, who must be allowed to apply, the kind of employer, anything that rules a job out."
                  autoFocus
                />
                <div>
                  <label>
                    <input type="checkbox" checked={plan.on} onChange={(event) => setPlan({ ...plan, on: event.target.checked })} /> Every morning at
                  </label>
                  <select value={plan.hour} onChange={(event) => setPlan({ ...plan, hour: Number(event.target.value) })} aria-label="Hour to search at">
                    {Array.from({ length: 22 }, (_, hour) => (
                      <option key={hour} value={hour}>
                        {clock(hour)}
                      </option>
                    ))}
                  </select>
                  <label>
                    <input type="checkbox" checked={plan.weekdays} onChange={(event) => setPlan({ ...plan, weekdays: event.target.checked })} /> Skip weekends
                  </label>
                  <span />
                  <button onClick={() => setPlan(null)}>Cancel</button>
                  <button className="primary" onClick={() => void savePlan()}>
                    Save
                  </button>
                </div>
              </div>
            )}
          </section>

          {finds.length > 0 && (
            <section>
              <h3>Found for you</h3>
              {finds.map((application) => {
                const posted = postedOn(application);
                /* A posting that was fresh when it was found goes stale while it waits here. */
                const old = posted !== null && daysSince(posted) > FRESH_DAYS;
                return (
                  <details key={application.id} data-id={application.id} className="find">
                    <summary>
                      <strong>
                        {application.role} at {application.company}
                      </strong>
                      <span className="posted" data-old={old || undefined}>
                        {postedWords(posted)}
                        {old && ', may have closed'}
                      </span>
                      <span>Found {day(application.savedAt)}</span>
                    </summary>
                    <div className="job">
                      <div className="job-row">
                        <button className="primary" onClick={() => prepare(application)}>
                          Prepare the application
                        </button>
                        {application.url && (
                          <a href={application.url} target="_blank" rel="noreferrer">
                            Open the posting
                          </a>
                        )}
                        <span className="spacer" />
                        <button className="quiet" data-risky="" onClick={() => void fetch(`/api/applications/${application.id}`, { method: 'DELETE' }).then(load)}>
                          Not for me
                        </button>
                      </div>
                      <div className="words">{application.posting}</div>
                    </div>
                  </details>
                );
              })}
            </section>
          )}

          <section>
            <h3>Applications</h3>
            {logged === null && <p className="hint">Loading…</p>}
            {logged?.length === 0 && (
              <p className="hint">
                None yet. Paste a job posting to {ASSISTANT_NAME} and ask him to prepare your application: he tailors your résumé, writes a short note to go with it and
                logs it here.
              </p>
            )}
            {logged?.map((application) => (
              <details key={application.id} data-id={application.id} open={application.id === fresh}>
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
                        {APPLICATION_STATUSES.filter((status) => status !== 'found').map((status) => (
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
                        <button onClick={() => void copy(application)}>{copied === application.id ? 'Copied' : copied === `!${application.id}` ? "Couldn't copy" : 'Copy'}</button>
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
