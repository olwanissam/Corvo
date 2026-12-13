import { randomBytes } from 'node:crypto';
import { dayKey, describeApplications, wasSent, type Application, type ApplicationStatus, type Origin, type Resume } from '../src/core/items.ts';
import { store } from './store.ts';
import { synced } from './synced.ts';
import { activity } from './activity.ts';

/**
 * The job hunt: the résumé the user keeps on file, and each job they apply
 * for with the posting, the résumé tailored to it and the note to send with
 * it. A job the morning search turns up is logged here too, as `found`,
 * until the user has it prepared or says it is not for them. An application that has been sent carries a day to follow up, which
 * is kept as an ordinary reminder on the board so it is seen and spoken
 * like any other.
 */

interface Row {
  id: string;
  company: string;
  role: string;
  url: string | null;
  posting: string;
  resume: string;
  note: string;
  status: string;
  applied_on: string | null;
  follow_up_on: string | null;
  reminder_id: string | null;
  created_at: string;
  updated_at: string;
}

const list = synced<Application, Row>({
  name: 'applications',
  table: 'companion_applications',
  toRow: (application) => ({
    id: application.id,
    company: application.company,
    role: application.role,
    url: application.url ?? null,
    posting: application.posting,
    resume: application.resume,
    note: application.note,
    status: application.status,
    applied_on: application.appliedOn ?? null,
    follow_up_on: application.followUpOn ?? null,
    reminder_id: application.reminderId ?? null,
    created_at: application.savedAt,
    updated_at: application.updatedAt,
  }),
  fromRow: (row) => ({
    id: row.id,
    company: row.company,
    role: row.role,
    ...(row.url && { url: row.url }),
    posting: row.posting,
    resume: row.resume,
    note: row.note,
    status: row.status as ApplicationStatus,
    savedAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.applied_on && { appliedOn: row.applied_on }),
    ...(row.follow_up_on && { followUpOn: row.follow_up_on }),
    ...(row.reminder_id && { reminderId: row.reminder_id }),
  }),
});

/** Longer texts the assistant keeps whole. So far there is one, the résumé. */
interface Paper {
  id: string;
  name: string;
  text: string;
  savedAt: string;
  updatedAt: string;
}

const papers = synced<Paper, { id: string; name: string; text: string; created_at: string; updated_at: string }>({
  name: 'documents',
  table: 'companion_documents',
  toRow: (paper) => ({ id: paper.id, name: paper.name, text: paper.text, created_at: paper.savedAt, updated_at: paper.updatedAt }),
  fromRow: (row) => ({ id: row.id, name: row.name, text: row.text, savedAt: row.created_at, updatedAt: row.updated_at }),
});

export const resume = {
  ready: papers.ready,

  get(): Resume | null {
    const kept = papers.get().find((paper) => paper.id === 'resume');
    return kept ? { ...(kept.name && { name: kept.name }), text: kept.text, updatedAt: kept.updatedAt } : null;
  },

  set(text: string, name = ''): Resume {
    const now = new Date().toISOString();
    const others = papers.get().filter((paper) => paper.id !== 'resume');
    const before = papers.get().find((paper) => paper.id === 'resume');
    papers.set([...others, { id: 'resume', name, text, savedAt: before?.savedAt ?? now, updatedAt: now }]);
    activity.note({ area: 'job', text: `${before ? 'Replaced' : 'Saved'} your résumé on file${name ? `, from ${name}` : ''}` });
    return resume.get()!;
  },
};

/** How long after applying to chase it up, unless told otherwise. */
const FOLLOW_UP_DAYS = 7;
const FOLLOW_UP_TIME = '10:00';

function daysFrom(day: string, days: number) {
  const date = new Date(`${day}T12:00`);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

/** Whether an application at this stage is still worth chasing. */
const awaitsAnswer = (status: ApplicationStatus) => status === 'applied' || status === 'interview';

/** Make the reminder on the board match the application's follow-up day. Returns the reminder's id, if one stands. */
function remind(before: Application | undefined, after: Application, origin: Origin): string | undefined {
  const wanted = awaitsAnswer(after.status) ? after.followUpOn : undefined;
  const text = `Follow up with ${after.company} about the ${after.role} role`;
  const current = before?.reminderId ? store.list().find((item) => item.id === before.reminderId) : undefined;
  const today = dayKey();
  /* An item without a date belongs to today, whenever today is. */
  const date = wanted && wanted > today ? wanted : undefined;

  if (!wanted) {
    if (current && !current.doneOn) store.remove(current.id, origin);
    return undefined;
  }
  if (current && !current.doneOn) {
    if (before?.followUpOn !== wanted || current.text !== text) store.update(current.id, { text, date }, origin);
    return current.id;
  }
  /* The same day as before, and its reminder is ticked off or gone: the user has dealt with it. */
  if (before?.followUpOn === wanted && before.reminderId) return before.reminderId;
  return store.add({ kind: 'reminder', text, time: FOLLOW_UP_TIME, date }, origin).id;
}

export type ApplicationPatch = Partial<Pick<Application, 'company' | 'role' | 'url' | 'posting' | 'resume' | 'note' | 'status' | 'appliedOn' | 'followUpOn'>>;

/** How an application reads in the activity log. */
const job = (application: Application) => `${application.role} at ${application.company}`;

const listeners = new Set<() => void>();
function save(next: Application[]) {
  list.set(next);
  listeners.forEach((listener) => listener());
}

export const applications = {
  ready: Promise.all([list.ready, papers.ready, store.ready]).then(() => {}),
  list: () => list.get(),
  get: (id: string) => list.get().find((application) => application.id === id) ?? null,

  add(input: Pick<Application, 'company' | 'role' | 'posting' | 'resume' | 'note' | 'status'> & { url?: string; appliedOn?: string; followUpOn?: string }, origin: Origin): Application {
    const now = new Date().toISOString();
    const application: Application = { id: randomBytes(3).toString('hex'), savedAt: now, updatedAt: now, ...input };
    if (wasSent(application.status)) {
      application.appliedOn ??= dayKey();
      if (awaitsAnswer(application.status)) application.followUpOn ??= daysFrom(application.appliedOn, FOLLOW_UP_DAYS);
    }
    application.reminderId = remind(undefined, application, origin);
    save([...list.get(), application]);
    activity.note({
      area: 'job',
      by: origin,
      text: application.status === 'found' ? `Found a job: ${job(application)}` : application.status === 'drafted' ? `Prepared an application for ${job(application)}` : `Logged ${job(application)} as ${application.status}`,
    });
    return application;
  },

  /** Apply a patch; a key set to undefined clears that field. Returns null when the id is unknown. */
  update(id: string, patch: ApplicationPatch, origin: Origin): Application | null {
    const before = applications.get(id);
    if (!before) return null;
    const after: Application = { ...before, ...patch, updatedAt: new Date().toISOString() };
    /* Writing a résumé or a note for a job the search found is what makes it an application. */
    if (before.status === 'found' && !('status' in patch) && (patch.resume || patch.note)) after.status = 'drafted';
    /* Sending it starts the clock on a follow-up, unless a day was given. */
    if (!wasSent(before.status) && wasSent(after.status)) {
      after.appliedOn ??= dayKey();
      if (awaitsAnswer(after.status) && !('followUpOn' in patch)) after.followUpOn = daysFrom(after.appliedOn, FOLLOW_UP_DAYS);
    }
    after.reminderId = remind(before, after, origin);
    save(list.get().map((application) => (application.id === id ? after : application)));
    const said = [
      before.status !== after.status && `Marked ${job(after)} as ${after.status}`,
      (('resume' in patch && patch.resume !== before.resume) || ('note' in patch && patch.note !== before.note)) &&
        `${before.resume || before.note ? 'Rewrote' : 'Wrote'} ${[patch.resume !== undefined && patch.resume !== before.resume && 'the résumé', patch.note !== undefined && patch.note !== before.note && 'the note'].filter(Boolean).join(' and ')} for ${job(after)}`,
      before.followUpOn !== after.followUpOn && before.status === after.status && (after.followUpOn ? `Set the follow-up for ${job(after)} to ${after.followUpOn}` : `Dropped the follow-up for ${job(after)}`),
    ].filter(Boolean);
    activity.note({ area: 'job', by: origin, text: said.length > 0 ? said.join('; ') : `Updated the application for ${job(after)}` });
    return after;
  },

  remove(id: string, origin: Origin): Application | null {
    const before = applications.get(id);
    if (!before) return null;
    remind(before, { ...before, followUpOn: undefined }, origin);
    save(list.get().filter((application) => application.id !== id));
    activity.note({ area: 'job', by: origin, text: `Removed ${before.status === 'found' ? 'the found job' : 'the application for'} ${job(before)}` });
    return before;
  },

  /** For the language model: what is open, and whether a résumé is on file. */
  describe: () => describeApplications(list.get(), resume.get()),

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
