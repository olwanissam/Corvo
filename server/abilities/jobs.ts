import { APPLICATION_STATUSES, isDay, type Application, type ApplicationStatus, type Origin, isFind, postedOn, postedWords } from '../../src/core/items.ts';
import { applications, resume, type ApplicationPatch } from '../applications.ts';
import { jobSearch, searchJobs } from '../jobsearch.ts';
import { lastFile } from '../files.ts';
import { WriterError, writeApplication } from '../writer.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, problem, text, MAX_TEXT } from './kit.ts';

/** Tells the model how what it wrote reaches the user, so it can say so. */
function delivery(application: Application, written: { resume?: string; note?: string }, origin: Origin) {
  if (!written.resume && !written.note) return '';
  const parts = [written.resume && 'the résumé as a Word file', written.note && 'the note as a message of its own'].filter(Boolean).join(' and ');
  return origin === 'telegram'
    ? ` Right after your reply the user is sent ${parts}.`
    : ` The user can get ${written.resume ? 'the résumé as a Word file' : ''}${written.resume && written.note ? ' and ' : ''}${written.note ? 'the note to copy' : ''} under Jobs on the screen, in the entry for ${application.company}.`;
}

const chase = (application: Application) =>
  application.followUpOn && (application.status === 'applied' || application.status === 'interview')
    ? ` A reminder to follow up is set for ${application.followUpOn}.`
    : '';

const tools: Tool[] = [
  {
    name: 'save_resume',
    description:
      "Keep the user's résumé on file, replacing the one kept before. It is what every job application starts from. Call it when the user sends or pastes their résumé, or asks for a lasting change to it. Leave `text` out to keep the file they last sent exactly as it arrived, which is right whenever the résumé came as a file; give `text` only when it was typed or pasted, or when you are saving an edited version.",
    input_schema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The whole résumé. Leave out to keep the last file sent.' } },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'get_resume',
    description: "Read the résumé the user keeps on file, in full. Call it before tailoring a résumé for a job, and whenever a question is about what their résumé says.",
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  },
  {
    name: 'prepare_application',
    description:
      "Have an application written: a résumé tailored to one job and a short note to send with it. A separate writer does it from the résumé on file and the posting, so you don't read the résumé or write anything yourself, and it takes about half a minute. Use it when the user gives you a job posting, when they ask to prepare a job the morning search found, and when they want a change to a résumé or note written earlier. For a new job give company, role and where the posting is. For a job already logged, including one the search found, give only its id. For a change, give the id and say in `request` what to change. The result tells you what the posting asks for that the résumé does not show, and how the résumé and note reach the user.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The id of a logged application or found job, from the current state. Leave out for a new job.' },
        company: { type: 'string' },
        role: { type: 'string', description: 'The job title as the posting gives it.' },
        url: { type: 'string', description: 'The address of the posting, when the user gave one.' },
        posting_from: {
          type: 'string',
          enum: ['this_message', 'last_file', 'text'],
          description:
            "Where the posting's words are, so you need not retype them: 'this_message' when the user pasted the posting in the message you are answering now, 'last_file' when it is the file they last sent, 'text' when you give it yourself in `posting`.",
        },
        posting: { type: 'string', description: "The posting's words, only with posting_from 'text'." },
        request: {
          type: 'string',
          description: "What the writer should know beyond the résumé and the posting: the change the user asked for, what they want emphasised, or a fact about their experience that they told you and the résumé does not hold. Leave out when there is nothing.",
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'save_application',
    description:
      "Log a job application without having anything written for it: one the user made on their own, or a posting they want kept for later. To have the résumé and note written, use prepare_application instead.",
    input_schema: {
      type: 'object',
      properties: {
        company: { type: 'string' },
        role: { type: 'string', description: 'The job title as the posting gives it.' },
        url: { type: 'string', description: 'The address of the posting, when the user gave one.' },
        posting_from: {
          type: 'string',
          enum: ['this_message', 'last_file', 'text'],
          description: "Where the posting's words are, as in prepare_application. Leave out when there is no posting.",
        },
        posting: { type: 'string', description: "The posting's words, only with posting_from 'text'." },
        status: {
          type: 'string',
          enum: APPLICATION_STATUSES.filter((status) => status !== 'found'),
          description: "'applied' when they say they already sent it; 'drafted', the default, while they have not.",
        },
        applied_on: { type: 'string', description: 'YYYY-MM-DD it was sent, when that was not today.' },
      },
      required: ['company', 'role'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_application',
    description:
      "Change a logged job application, identified by the id shown in square brackets in the current state. Use it when the user says they sent it (status 'applied', which sets a reminder to follow up a week later unless you give another day), when they hear back (status 'interview', 'offer' or 'rejected') or give up on it ('withdrawn'), and when they have followed up (set follow_up_on to the next day worth chasing, or to an empty string for none). Leave out whatever stays as it is. Pass remove: true to delete the application altogether, which is also how to drop a job the search found that the user does not want. Changes to the résumé or the note go through prepare_application.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        status: { type: 'string', enum: [...APPLICATION_STATUSES] },
        applied_on: { type: 'string', description: 'YYYY-MM-DD it was sent, when that was not today.' },
        follow_up_on: { type: 'string', description: 'YYYY-MM-DD to follow up on, or an empty string for no follow-up.' },
        company: { type: 'string' },
        role: { type: 'string' },
        url: { type: 'string' },
        remove: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_job_search',
    description:
      "Set up, change, stop or run the daily job search. Each morning the server searches the web for openings that match a brief, reads the postings, weighs them against the résumé on file, logs the best few as found and sends them to the user on Telegram. Call it when the user asks for jobs to be searched for them regularly, changes what they are looking for or when it should run, or wants it stopped. Give only what changes. Write `brief` as a complete description of the jobs wanted and of the user's hard conditions: the kinds of role, the seniority, remote or where, who must be allowed to apply, the kind of employer, and anything that rules a job out. Draw on what you remember about them, since the searcher sees only the brief and the résumé. Pass run_now: true when they want a search right away; it takes a few minutes and its results arrive by themselves, so tell them that and don't wait for it.",
    input_schema: {
      type: 'object',
      properties: {
        on: { type: 'boolean', description: 'Whether the search runs every morning.' },
        brief: { type: 'string', description: 'What to look for, replacing the brief kept before.' },
        hour: { type: 'integer', description: "The hour of the day to run at, 0 to 21, in the user's time. 8 unless they say otherwise." },
        weekdays_only: { type: 'boolean', description: 'True to skip Saturday and Sunday.' },
        run_now: { type: 'boolean' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'get_applications',
    description:
      "Read the user's job applications. With an id, one application in full: the posting, the résumé written for it and the note, which you need before revising either, drafting a follow-up message or helping them prepare for an interview. Without an id, a line for every application ever logged, including the rejected and withdrawn ones the current state leaves out.",
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: [], additionalProperties: false },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  const { origin } = turn;

  /* Where the words of a posting come from, when the model points at them rather than retyping them. */
  const postingGiven = (): string | Outcome => {
    if (args.posting_from === 'this_message') return turn.heard;
    if (args.posting_from === 'last_file') {
      const file = lastFile.get();
      return file ? file.text : problem("There is no file to take the posting from. Give its words in `posting` with posting_from 'text'.");
    }
    return text(args.posting) ?? '';
  };
  const noSuchApplication = (id: unknown) =>
    problem(`No application has the id ${JSON.stringify(id)}. The ids in use are: ${applications.list().map((application) => application.id).join(', ') || 'none'}.`);

  if (name === 'save_resume') {
    const given = text(args.text);
    const file = given ? null : lastFile.get();
    if (!given && !file) return problem('There is no file to keep: none has arrived since I was last restarted. Ask the user to send the résumé again, or give its text.');
    const words = (given ?? file!.text).slice(0, MAX_TEXT);
    if (words.length < 200) return problem('That is too short to be a résumé. Nothing was saved.');
    const kept = resume.set(words, file?.name);
    return { content: `Kept on file: ${kept.text.split(/\s+/).length} words${file ? `, from ${file.name}` : ''}.` };
  }

  if (name === 'get_resume') {
    const kept = resume.get();
    if (!kept) return problem('No résumé is on file. Ask the user to send it as a PDF or Word file, attached on the screen or on Telegram, or to paste it, then save it with save_resume.');
    return { content: `Last changed ${kept.updatedAt.slice(0, 10)}.\n\n${kept.text}` };
  }

  if (name === 'prepare_application') {
    const kept = resume.get();
    if (!kept) return problem('No résumé is on file, so there is nothing to tailor. Ask the user to send it as a PDF or Word file, attached on the screen or on Telegram, or to paste it, and save it with save_resume first.');
    const before = args.id != null ? applications.get(String(args.id)) : null;
    if (args.id != null && !before) return noSuchApplication(args.id);
    const company = before?.company ?? text(args.company);
    const role = before?.role ?? text(args.role);
    if (!company || !role) return problem('Give the id of a logged job, or the company and the role of a new one.');
    const given = postingGiven();
    if (typeof given !== 'string') return given;
    /* A posting given now replaces the one kept, for a job that was logged without one. */
    const posting = (given || before?.posting || '').slice(0, MAX_TEXT);
    if (!before && !posting) return problem('A new job needs its posting: say where it is with posting_from.');
    const earlier = before && (before.resume || before.note) ? { resume: before.resume, note: before.note } : undefined;
    let written;
    try {
      written = await writeApplication({ resume: kept.text, company, role, posting, earlier, request: text(args.request) });
    } catch (error) {
      if (!(error instanceof WriterError)) console.error('[tools] writing an application', error);
      return problem(`The application could not be written just now (${error instanceof Error ? error.message : 'unknown problem'}). Nothing was changed. Tell the user, and offer to try again.`);
    }
    const parts = { ...(written.resume && { resume: written.resume }), ...(written.note && { note: written.note }) };
    const url = /^https?:\/\//.test(String(args.url)) ? String(args.url) : undefined;
    const saved = before
      ? applications.update(before.id, { ...parts, ...(given && { posting }), ...(url && { url }) }, origin)!
      : applications.add({ company, role, url, posting, resume: written.resume, note: written.note, status: 'drafted' }, origin);
    if (parts.resume || parts.note) turn.wrote?.(saved, { resume: Boolean(parts.resume), note: Boolean(parts.note) });
    const what = [parts.resume && 'the résumé', parts.note && 'the note'].filter(Boolean).join(' and ') || 'nothing';
    return {
      content: `${earlier ? `Rewrote ${what}` : `Wrote ${what}`} for [${saved.id}], ${saved.role} at ${saved.company}; it is ${saved.status === 'drafted' ? 'prepared and not sent yet' : saved.status}. What the posting asks for that the résumé does not show: ${written.gaps}${delivery(saved, parts, origin)}`,
    };
  }

  if (name === 'save_application') {
    const company = text(args.company);
    const role = text(args.role);
    if (!company || !role) return problem('An application needs a company and a role.');
    if (args.status != null && !(APPLICATION_STATUSES as readonly unknown[]).includes(args.status)) return problem(`status must be one of: ${APPLICATION_STATUSES.join(', ')}.`);
    if (args.applied_on != null && !isDay(args.applied_on)) return problem('applied_on must be YYYY-MM-DD.');
    const given = postingGiven();
    if (typeof given !== 'string') return given;
    const saved = applications.add(
      {
        company,
        role,
        url: /^https?:\/\//.test(String(args.url)) ? String(args.url) : undefined,
        posting: given.slice(0, MAX_TEXT),
        resume: '',
        note: '',
        status: (args.status as ApplicationStatus | undefined) ?? 'drafted',
        ...(isDay(args.applied_on) && { appliedOn: args.applied_on }),
      },
      origin,
    );
    return { content: `Logged as [${saved.id}], ${saved.status}. Nothing was written for it.${chase(saved)}` };
  }

  if (name === 'update_application') {
    const id = String(args.id);
    if (args.remove === true) {
      const gone = applications.remove(id, origin);
      return gone ? { content: `Deleted the application for ${gone.role} at ${gone.company}.` } : noSuchApplication(args.id);
    }
    if (args.status != null && !(APPLICATION_STATUSES as readonly unknown[]).includes(args.status)) return problem(`status must be one of: ${APPLICATION_STATUSES.join(', ')}.`);
    if (args.applied_on != null && !isDay(args.applied_on)) return problem('applied_on must be YYYY-MM-DD.');
    if (args.follow_up_on != null && args.follow_up_on !== '' && !isDay(args.follow_up_on)) return problem('follow_up_on must be YYYY-MM-DD, or an empty string.');
    const patch: ApplicationPatch = {};
    if (args.status != null) patch.status = args.status as ApplicationStatus;
    if (isDay(args.applied_on)) patch.appliedOn = args.applied_on;
    if (args.follow_up_on === '') patch.followUpOn = undefined;
    else if (isDay(args.follow_up_on)) patch.followUpOn = args.follow_up_on;
    if (text(args.company)) patch.company = text(args.company);
    if (text(args.role)) patch.role = text(args.role);
    if (/^https?:\/\//.test(String(args.url))) patch.url = String(args.url);
    const saved = applications.update(id, patch, origin);
    if (!saved) return noSuchApplication(args.id);
    return { content: `Updated [${saved.id}]: ${saved.role} at ${saved.company}, ${saved.status}.${chase(saved)}` };
  }

  if (name === 'set_job_search') {
    if (args.hour != null && !(Number.isInteger(args.hour) && (args.hour as number) >= 0 && (args.hour as number) <= 21)) return problem('hour must be a whole number from 0 to 21.');
    const brief = text(args.brief);
    const changes = brief !== undefined || args.on != null || args.hour != null || args.weekdays_only != null;
    /* Giving a brief for the first time is asking for the search, unless told otherwise. */
    const firstBrief = brief !== undefined && !jobSearch.get().brief;
    const now = changes
      ? jobSearch.set({ ...(brief !== undefined && { brief }), ...(args.hour != null && { hour: args.hour as number }), ...(typeof args.weekdays_only === 'boolean' && { weekdays: args.weekdays_only }), ...(typeof args.on === 'boolean' ? { on: args.on } : firstBrief && { on: true }) })
      : jobSearch.get();
    if (!now.brief) return problem('There is no brief yet. Give `brief`: what kinds of job to look for and the conditions that matter.');
    let started = '';
    if (args.run_now === true) {
      searchJobs().catch((error) => console.error('[jobsearch]', error instanceof Error ? error.message : error));
      started = ` A search has been started now. It takes a few minutes; what it finds is logged under Jobs${origin === 'telegram' ? ' and sent here on Telegram by itself' : ' on the screen, and sent on Telegram if that is connected'}.`;
    }
    const kept = resume.get() ? '' : ' No résumé is on file, so jobs cannot be weighed against it yet: ask the user for it.';
    return { content: `${jobSearch.describe()}${started}${kept}` };
  }

  if (name === 'get_applications') {
    if (args.id != null) {
      const found = applications.get(String(args.id));
      if (!found) return noSuchApplication(args.id);
      const { reminderId: _reminder, ...rest } = found;
      return { content: JSON.stringify(rest) };
    }
    const all = applications.list();
    if (all.length === 0) return { content: 'No applications have been logged.' };
    return {
      content: all
        .map((a) => `[${a.id}] ${a.role} at ${a.company}: ${a.status}${a.appliedOn ? `, sent ${a.appliedOn}` : a.status === 'found' ? ` by the search on ${a.savedAt.slice(0, 10)}, ${postedWords(postedOn(a))}` : `, prepared ${a.savedAt.slice(0, 10)}`}${a.followUpOn ? `, follow-up ${a.followUpOn}` : ''}`)
        .join('\n'),
    };
  }

  return undefined;
}

async function jobsRows(): Promise<Row[]> {
  const all = applications.list();
  return [...all.filter(isFind), ...all.filter((entry) => !isFind(entry))].map((entry) => ({ id: entry.id, name: `${entry.role} at ${entry.company}`, about: `${entry.role} at ${entry.company}, ${isFind(entry) ? 'found by the job search, not applied to' : entry.status}` }));
}

/** The job hunt: the résumé on file, applications and what is written for them, and the morning search. */
export const jobsAbility: Ability = {
  id: 'jobs',
  tools,
  run,
  reads: ['get_resume', 'get_applications'],
  working: (name, args) => (name === 'prepare_application' ? (args.request ? 'Rewriting your application…' : 'Writing your résumé and a note to go with it…') : null),
  instructions: [
    `You help the user get jobs. Keep their résumé on file: when they send or paste one, save it and say that you have it. When they give you a job posting, pasted or as a file, they want an application prepared unless they say otherwise, so have it done in one go without asking first, with prepare_application. A separate writer tailors the résumé and writes the note to send with it, from the résumé on file and the posting, and never invents experience the user does not have, so don't read the résumé or draft anything yourself. If no résumé is on file, ask for it instead.`,
    `Once it is prepared, your reply is short: which job, and any requirement the result says they don't meet, so they are not surprised by it. Never recite the résumé or the note. The tool result tells you how they reach the user, so say that in a few words. When the user wants something changed in either, call prepare_application again with the application's id and what to change. When they tell you something about their experience that the résumé lacks, pass it along in the request.`,
    `A prepared application is not sent; the user sends it. When they say they have, mark it applied, which sets a reminder to follow up a week later, and tell them the day. The current state lists the applications still open, so keep the hunt moving the way you do their goals: when a prepared one has sat unsent for days, ask what is holding it up; when a follow-up is due, say so and offer to draft the message; when they hear back, record it. An interview is worth preparing for from the posting you kept.`,
    `A search for jobs can run for the user every morning: the server searches the web for openings that match a brief, reads the postings, weighs them against the résumé, logs the best few as found and sends them on Telegram. Your state says whether it is on, what it looks for, and which jobs it found that are still waiting. Set it up, change it or stop it with set_job_search when the user asks, and tell them in a sentence what you set. When they say to prepare one of the jobs it found, by number, company or just "this one" after the list arrived, the job is already logged: call prepare_application with that job's id. What is kept of its posting is a close summary, not the page itself, so say so if the result mentions that something may be missing. When they say a found job is not for them, remove it.`,
  ],
  state: () => ({ applications: applications.describe(), jobSearch: jobSearch.describe() }),
  rows: { jobs: jobsRows },
};
