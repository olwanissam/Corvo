import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { copyText } from '../core/clipboard';
import { VISITOR_KEEP_DAYS, type VisitorRequest } from '../core/items';
import { session } from '../core/session';
import { visitors } from '../core/visitors';
import { usePresence } from './motion';

const day = (at: string) => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const money = (dollars: number) => `$${dollars.toFixed(2)}`;

const STATUS: Record<VisitorRequest['status'], string> = { new: 'waiting', seen: 'read', accepted: 'accepted', declined: 'declined' };

/**
 * The owner's side of the public door: what visitors have left, each to
 * accept, decline or read; the links that open the door; what visitors are
 * told about the owner; and the switch that closes it.
 */
export function Visitors() {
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

              <h3>Requests</h3>
              {view.requests.length === 0 && (
                <p className="hint">
                  Nothing yet. What a visitor leaves shows here and is sent to you on Telegram. {ASSISTANT_NAME} never reads it, and it is deleted {VISITOR_KEEP_DAYS} days after it is dealt with.
                </p>
              )}
              {view.requests.map((request) => (
                <div className="change request" key={request.id} data-id={request.id} data-status={request.status} data-kind={request.kind}>
                  <small>
                    <i>{request.kind === 'meeting' ? 'Meeting request' : request.form ? 'Message, on the form' : 'Message'}</i> · {day(request.at)} · by the link “{request.link}” · <span>{STATUS[request.status]}</span>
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
                </div>
              ))}

              <h3>When you accept a meeting</h3>
              <p className="hint">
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
              <p className="hint">Each link opens the door for whoever has it. Make one per person or place, so that one can be taken back without the others.</p>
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
              <p className="hint">This is all the public assistant knows about you. It sees nothing else of yours.</p>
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
