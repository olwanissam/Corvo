import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { copyText } from '../core/clipboard';
import { VISITOR_KEEP_DAYS, VISITOR_STAGES, visitorStage, type VisitorFeedback, type VisitorRequest, type VisitorStage } from '../core/items';
import { session } from '../core/session';
import { PERSONALITIES, VISITOR_STRENGTHS, visitorSample } from '../core/settings';
import { visitors } from '../core/visitors';
import { usePresence } from './motion';
import { shownAt, useHours } from '../core/clockface';

const day = (at: string) => `${new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${shownAt(at)}`;
const money = (dollars: number) => `$${dollars.toFixed(2)}`;

/** Where a request has got to, as it is named on the screen. */
const STAGE: Record<VisitorStage, string> = { waiting: 'Waiting', upcoming: 'Upcoming', now: 'On now', held: 'Held', read: 'Read', declined: 'Declined', lapsed: 'Lapsed' };
const DECIDED: Record<VisitorRequest['status'], string> = { new: '', seen: 'read', accepted: 'accepted', declined: 'declined', lapsed: 'lapsed' };
const AFTER: Record<VisitorFeedback['after'], string> = { message: 'after leaving a message', meeting: 'after asking for a meeting', form: 'after using the form', nothing: 'before leaving anything' };

/** A request's days in order: when it was left, what was done with it, and when the meeting is. */
function trail(request: VisitorRequest): string {
  const steps = [`left ${day(request.at)}`];
  if (request.decidedAt && DECIDED[request.status]) steps.push(`${DECIDED[request.status]} ${day(request.decidedAt)}`);
  if (request.status === 'accepted' && request.when) steps.push(`meeting ${day(request.when)}`);
  return steps.join(' → ');
}

/**
 * The owner's side of the public door: what visitors have left, each to
 * accept, decline or read; the links that open the door; what visitors are
 * told about the owner; and the switch that closes it.
 */
export function Visitors() {
  useHours();
  const open = useSyncExternalStore(session.subscribe, () => session.getState().visitors);
  const { shown, leaving } = usePresence(open);
  const { view, note } = useSyncExternalStore(visitors.subscribe, visitors.getState);
  const [failed, setFailed] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [label, setLabel] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const [brief, setBrief] = useState<string | null>(null);
  const [front, setFront] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [stage, setStage] = useState<VisitorStage | 'all'>('all');
  /* The stages follow the clock, so the screen looks at it again each minute. */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const ticking = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(ticking);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    setTrouble('');
    setOwner(null);
    setBrief(null);
    void visitors.open().then((loaded) => setFailed(!loaded));
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showVisitors(false);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      visitors.close();
    };
  }, [open]);

  if (!shown) return null;

  const run = (doing: Promise<string>) => void doing.then(setTrouble);
  const told = { owner: owner ?? view?.owner ?? '', brief: brief ?? view?.brief ?? '', front: front ?? view?.front ?? '' };
  const changed = view !== null && (told.owner !== view.owner || told.brief !== view.brief || told.front !== view.front);
  const staged = (view?.requests ?? []).map((request) => ({ request, at: visitorStage(request, now) }));
  const count = (which: VisitorStage) => staged.filter((entry) => entry.at === which).length;
  /* A stage with nothing left in it is not left chosen. */
  const showing = stage !== 'all' && count(stage) === 0 ? 'all' : stage;
  const listed = staged.filter((entry) => showing === 'all' || entry.at === showing);
  const rated = (view?.tally.good ?? 0) + (view?.tally.bad ?? 0);

  return (
    <div className="history activity visitors" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Visitors" onClick={() => session.showVisitors(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Visitors</h2>
          <span className="spacer" />
          <button aria-label="Close the Visitors screen" title="Close" onClick={() => session.showVisitors(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {failed && <p className="hint">I couldn't load the visitors. Try again in a moment.</p>}
          {!failed && view === null && <p className="hint">Loading…</p>}
          {trouble && <p className="trouble">{trouble}</p>}
          {note && !trouble && <p className="came">{note}</p>}

          {view && (
            <>
              <section className="door-state" data-paused={view.paused} data-running={view.running}>
                <p>
                  {!view.running ? 'The public door is not running, so no link opens anything.' : !view.owner.trim() ? 'The door stays shut until you write your name below, so that visitors can be told whose assistant this is.' : view.paused ? 'The door is closed: no link opens anything until you open it again.' : 'The door is open to anyone with one of your links.'}
                  <small>
                    Today: {money(view.today.spent)} of {money(view.cap)} · {view.today.visits} visit{view.today.visits === 1 ? '' : 's'} · {view.today.requests} request{view.today.requests === 1 ? '' : 's'}
                  </small>
                </p>
                <button data-control="door-switch" onClick={() => run(visitors.set({ paused: !view.paused }))}>
                  {view.paused ? 'Open the door' : 'Close the door'}
                </button>
              </section>

              <h3>Tracker</h3>
              <p className="lead">
                Each request moves on by itself. A meeting you accept is upcoming until its time and held after it; one you do not answer lapses when none of its times is left; and anything still waiting after a day is brought up once on Telegram.
              </p>
              {view.requests.length > 0 && (
                <div className="stages" role="group" aria-label="Requests by where they have got to">
                  <button data-stage="all" aria-pressed={showing === 'all'} onClick={() => setStage('all')}>
                    All <b>{view.requests.length}</b>
                  </button>
                  {VISITOR_STAGES.filter((which) => count(which) > 0).map((which) => (
                    <button key={which} data-stage={which} aria-pressed={showing === which} onClick={() => setStage(which)}>
                      {STAGE[which]} <b>{count(which)}</b>
                    </button>
                  ))}
                </div>
              )}
              {view.tally.links.length > 0 && (
                <table className="tally">
                  <caption>The last {view.tally.days} days, by link</caption>
                  <thead>
                    <tr>
                      <th scope="col">Link</th>
                      <th scope="col">Visits</th>
                      <th scope="col">Requests</th>
                      <th scope="col">Accepted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.tally.links.map((link) => (
                      <tr key={link.label}>
                        <th scope="row">{link.label}</th>
                        <td>{link.visits}</td>
                        <td>{link.requests}</td>
                        <td>{link.accepted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <h3>Requests</h3>
              {view.requests.length === 0 && (
                <p className="hint">
                  Nothing yet. What a visitor leaves shows here and is sent to you on Telegram. {ASSISTANT_NAME} never reads it, and it is deleted {VISITOR_KEEP_DAYS} days after it is dealt with.
                </p>
              )}
              {listed.map(({ request, at }) => (
                <div className="change request" key={request.id} data-id={request.id} data-status={request.status} data-stage={at} data-kind={request.kind}>
                  <small>
                    <i>{request.kind === 'meeting' ? 'Meeting request' : request.form ? 'Message, on the form' : 'Message'}</i> · {day(request.at)} · by the link “{request.link}” · <span>{STAGE[at].toLowerCase()}</span>
                  </small>
                  <p dir="auto">
                    <b>{request.name}</b> · <a href={request.contact.includes('@') ? `mailto:${request.contact}` : `tel:${request.contact}`}>{request.contact}</a>
                  </p>
                  <p dir="auto">{request.words}</p>
                  {request.kind === 'meeting' && request.status === 'accepted' && request.when && (
                    <p className="when" data-follow={request.follow ?? 'none'}>
                      Accepted for {day(request.when)}.{' '}
                      {request.follow === 'invited' ? (
                        <>
                          An invitation went to them
                          {request.meet && (
                            <>
                              , with{' '}
                              <a href={request.meet} target="_blank" rel="noreferrer">
                                the meeting's link
                              </a>
                            </>
                          )}
                          .
                        </>
                      ) : request.follow === 'reminder' ? (
                        <>
                          A reminder to call them is set.
                          {request.booked && (
                            <>
                              {' '}
                              It is on your calendar
                              {request.meet && (
                                <>
                                  , with{' '}
                                  <a href={request.meet} target="_blank" rel="noreferrer">
                                    a link to send them
                                  </a>
                                </>
                              )}
                              .
                            </>
                          )}
                        </>
                      ) : (
                        'Nothing was sent to them.'
                      )}
                    </p>
                  )}
                  <div className="actions">
                    {request.kind === 'meeting' &&
                      request.status === 'new' &&
                      (request.times ?? []).map((time, index) => (
                        <button key={time} data-control={`accept-${request.id}-${index}`} disabled={Date.parse(time) < Date.now()} onClick={() => run(visitors.accept(request.id, index))}>
                          Accept {day(time)}
                        </button>
                      ))}
                    {request.kind === 'meeting' && request.status === 'new' && (
                      <button className="plain" data-control={`decline-${request.id}`} onClick={() => run(visitors.decline(request.id))}>
                        Decline
                      </button>
                    )}
                    {request.kind === 'meeting' && request.status === 'accepted' && (request.contact.includes('@') ? !request.follow : !request.booked) && view.calendar === 'connected' && request.when && Date.parse(request.when) > Date.now() && (
                      <button data-control={`invite-${request.id}`} onClick={() => run(visitors.invite(request.id))}>
                        {request.contact.includes('@') ? 'Send the invitation' : 'Put it on my calendar'}
                      </button>
                    )}
                    {request.kind === 'message' && request.status === 'new' && (
                      <button data-control={`read-${request.id}`} onClick={() => run(visitors.seen(request.id))}>
                        Mark as read
                      </button>
                    )}
                    <button className="plain" data-control={`delete-${request.id}`} onClick={() => run(visitors.remove(request.id))}>
                      Delete
                    </button>
                    <button className="plain" data-control={`block-${request.id}`} title="Turn this sender away from now on" onClick={() => run(visitors.block(request.id))}>
                      Block sender
                    </button>
                  </div>
                  {request.kind === 'meeting' && request.zone && <small>Times are on your clock. Their zone: {request.zone}.</small>}
                  {request.status !== 'new' && <small className="trail">{trail(request)}</small>}
                </div>
              ))}

              <h3>What visitors said of the page</h3>
              <p className={rated === 0 ? 'hint' : 'lead'}>
                {rated === 0
                  ? `Nothing yet. Once a visitor has left a request, the page asks whether it was easy to use. What they answer shows here without a name, and ${ASSISTANT_NAME} never reads it.`
                  : `${view.tally.good} of ${rated} found the page easy to use in the last ${view.tally.days} days.`}
              </p>
              {view.feedback.map((feedback) => (
                <div className="change feedback" key={feedback.id} data-rating={feedback.rating}>
                  <small>
                    <i>{feedback.rating === 'good' ? 'Easy' : 'Not easy'}</i> · {day(feedback.at)} · by the link “{feedback.link}” · {AFTER[feedback.after]}
                  </small>
                  {feedback.words && <p dir="auto">{feedback.words}</p>}
                </div>
              ))}

              <h3>The demo page's waiting list</h3>
              <p className="lead" data-waitlist-lead>
                {view.waitlist.entries.length === 0
                  ? `Nobody yet. People who leave an email address on the demo page show here, and you get a message on Telegram. They were promised one message when ${ASSISTANT_NAME} opens to others and nothing else, and ${ASSISTANT_NAME} never reads the list.`
                  : `${view.waitlist.entries.length} ${view.waitlist.entries.length === 1 ? 'person is' : 'people are'} waiting to hear when ${ASSISTANT_NAME} opens to others. They were promised that one message and nothing else, and ${ASSISTANT_NAME} never reads the list.`}
              </p>
              <p className="lead" data-waitlist-today>
                {view.waitlist.address ? (
                  <>
                    The demo is at{' '}
                    <a href={view.waitlist.address} target="_blank" rel="noreferrer">
                      {view.waitlist.address.replace(/^https?:\/\//, '')}
                    </a>
                    .{' '}
                  </>
                ) : null}
                Today it answered {view.waitlist.today.answers} {view.waitlist.today.answers === 1 ? 'question' : 'questions'} for ${view.waitlist.today.spent.toFixed(2)} of ${view.waitlist.cap.toFixed(2)}, and {view.waitlist.today.joins}{' '}
                {view.waitlist.today.joins === 1 ? 'address was' : 'addresses were'} left.
              </p>
              {view.waitlist.entries.length > 0 && (
                <div className="change link">
                  <div className="actions">
                  <button
                    data-control="copy-waitlist"
                    onClick={() => {
                      void copyText(view.waitlist.entries.map((entry) => entry.email).join(', ')).then((done) => {
                        if (!done) return;
                        setCopied('waitlist');
                        setTimeout(() => setCopied((now) => (now === 'waitlist' ? null : now)), 2000);
                      });
                    }}
                  >
                    {copied === 'waitlist' ? 'Copied' : 'Copy the addresses'}
                  </button>
                  </div>
                </div>
              )}
              {view.waitlist.entries.map((entry) => (
                <div className="change link" key={entry.id} data-waiting={entry.id}>
                  <p>
                    <b>{entry.email}</b> <small>joined {day(entry.at)}</small>
                  </p>
                  {entry.note && <p dir="auto">“{entry.note}”</p>}
                  <div className="actions">
                    <button className="plain" data-control={`delete-waiting-${entry.id}`} onClick={() => run(visitors.unlist(entry.id))}>
                      Remove
                    </button>
                  </div>
                </div>
              ))}

              <h3>When you accept a meeting</h3>
              <p className="lead">
                If they gave an email address, the meeting goes on your Google Calendar with a Google Meet link, and Google sends them the invitation. If they gave a phone number, a reminder to call them is set for that time, and the meeting goes on your calendar too, with a Google Meet link for you to send them.
              </p>
              <div className="change calendar" data-calendar={view.calendar}>
                <p>
                  {view.calendar === 'connected'
                    ? `Google Calendar is connected${view.calendarAccount ? `, as ${view.calendarAccount}` : ''}. ${ASSISTANT_NAME} also uses it to add, move and remove events on your calendar when you ask.`
                    : view.calendar === 'lapsed'
                      ? 'Google no longer accepts the connection to your calendar, so no invitations go out. Connect it again.'
                      : view.calendar === 'ready'
                        ? 'Google Calendar is not connected yet, so no invitations go out.'
                        : 'Invitations need GOOGLE_CLIENT_SECRET set on the server, beside the settings for signing in with Google.'}
                </p>
                <div className="actions">
                  {(view.calendar === 'ready' || view.calendar === 'lapsed') && (
                    <button data-control="connect-calendar" onClick={() => window.location.assign('/api/google/calendar/connect')}>
                      Connect Google Calendar
                    </button>
                  )}
                  {view.calendar === 'connected' && (
                    <button className="plain" data-control="disconnect-calendar" onClick={() => run(visitors.disconnectCalendar())}>
                      Disconnect
                    </button>
                  )}
                </div>
              </div>

              <h3>Links</h3>
              <p className="lead">Each link opens the door for whoever has it. Make one per person or place, so that one can be taken back without the others.</p>
              {view.links.map((link) => (
                <div className="change link" key={link.id} data-id={link.id}>
                  <p>
                    <b>{link.label}</b> <small>made {day(link.madeAt)}</small>
                  </p>
                  <div className="actions">
                    <button
                      data-control={`copy-link-${link.id}`}
                      onClick={() =>
                        void copyText(visitors.addressOf(link)).then((done) => {
                          setCopied(done ? link.id : null);
                          if (!done) setTrouble(`I could not copy it. The address is ${visitors.addressOf(link)}`);
                        })
                      }
                    >
                      {copied === link.id ? 'Copied' : 'Copy the link'}
                    </button>
                    <button className="plain" data-control={`take-back-${link.id}`} onClick={() => run(visitors.unlink(link.id))}>
                      Take it back
                    </button>
                  </div>
                </div>
              ))}
              <form
                className="row"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!label.trim()) return;
                  run(visitors.link(label.trim()));
                  setLabel('');
                }}
              >
                <input aria-label="Who or what the new link is for" placeholder="Who is it for? (only you see this)" maxLength={60} value={label} onChange={(event) => setLabel(event.target.value)} />
                <button data-control="make-link" disabled={!label.trim()}>
                  Make a link
                </button>
              </form>

              <h3>What visitors are told about you</h3>
              <p className="lead">This is all the public assistant knows about you. It sees nothing else of yours.</p>
              <form
                className="told"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(visitors.set(told));
                  setOwner(null);
                  setBrief(null);
                  setFront(null);
                }}
              >
                <label>
                  Your name, as visitors see it
                  <input maxLength={60} value={told.owner} onChange={(event) => setOwner(event.target.value)} />
                </label>
                <label>
                  A line or two about you
                  <textarea rows={3} maxLength={600} value={told.brief} onChange={(event) => setBrief(event.target.value)} />
                </label>
                <label>
                  A line for the front page, which anyone can read, link or no link. Leave it empty to say nothing of yourself there.
                  <input data-front maxLength={200} value={told.front} onChange={(event) => setFront(event.target.value)} />
                </label>
                <button data-control="save-brief" disabled={!changed}>
                  Save
                </button>
              </form>

              <h3>How the assistant talks to visitors</h3>
              <p className="lead">
                Its manner on the public page, and how much of it shows. It changes how things are said and nothing else: what it can do and what it promises stay the same, and what it passes on to you stays in plain words. A visitor
                already in a conversation keeps the manner it began with.
              </p>
              <div className="manners" role="group" aria-label="Manner with visitors">
                {PERSONALITIES.map((entry) => (
                  <button key={entry.id} data-control={`visitor-manner-${entry.id}`} aria-pressed={view.manner === entry.id} onClick={() => view.manner !== entry.id && run(visitors.set({ manner: entry.id }))}>
                    <strong>{entry.name}</strong>
                    <small>{entry.id === 'classic' ? 'Friendly and to the point. The assistant as visitors have met it so far.' : entry.hint}</small>
                  </button>
                ))}
              </div>
              <label className="strength">
                <span>
                  {view.manner === 'classic' ? 'From formal to warm' : 'How much of it shows'}: <b>{view.strength} of 5</b>, {VISITOR_STRENGTHS[view.strength - 1][view.manner === 'classic' ? 'classic' : 'name'].toLowerCase()}
                </span>
                <input type="range" min={1} max={5} step={1} data-control="visitor-strength" aria-label="How much of the manner shows, from 1 to 5" value={view.strength} onChange={(event) => run(visitors.set({ strength: Number(event.target.value) }))} />
                <span className="ends" aria-hidden="true">
                  <i>{VISITOR_STRENGTHS[0][view.manner === 'classic' ? 'classic' : 'name']}</i>
                  <i>{VISITOR_STRENGTHS[4][view.manner === 'classic' ? 'classic' : 'name']}</i>
                </span>
              </label>
              <p className="sample" data-sample>
                For example: <q>{visitorSample(view.manner, view.strength, view.owner)}</q>
              </p>

              {view.blocked.length > 0 && (
                <>
                  <h3>Blocked</h3>
                  {view.blocked.map((entry) => (
                    <div className="change link" key={entry.key}>
                      <p>
                        {entry.label} <small>since {day(entry.at)}</small>
                      </p>
                      <div className="actions">
                        <button className="plain" onClick={() => run(visitors.unblock(entry.key))}>
                          Unblock
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
