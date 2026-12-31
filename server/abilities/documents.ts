import { MAX_DOCUMENT, RESUME_ID, documents, sizeInWords } from '../documents.ts';
import type { Paper } from '../../src/core/items.ts';
import { clip } from '../activity.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, problem, text } from './kit.ts';

export const documentIds = () => {
  const all = documents.list();
  return all.length === 0 ? 'There are no documents yet.' : `The documents: ${all.map((paper) => `${paper.id} (${JSON.stringify(clip(paper.title, 60))})`).join(', ')}.`;
};

/** Write a document out, or put a new version in the place of one, and put it in front of the user. */
async function writeDocument(args: Record<string, unknown>, turn: Turn): Promise<Outcome> {
  await documents.ready;
  const id = text(args.id);
  const title = text(args.title);
  const words = typeof args.text === 'string' ? args.text.trim() : '';
  if (words.length > MAX_DOCUMENT) return problem(`That is ${words.length.toLocaleString('en-US')} characters. A document holds ${MAX_DOCUMENT.toLocaleString('en-US')} at most: write it in parts, as documents of their own. Nothing was saved.`);
  let paper: Paper | null;
  if (id) {
    if (!documents.get(id)) return problem(`No document has the id ${JSON.stringify(id)}. ${documentIds()} Leave id out to write a new one.`);
    if (!title && !words) return problem('Give the new text, a new title, or both. Nothing was changed.');
    paper = documents.change(id, { ...(title && { title }), ...(words && { text: words }) });
  } else {
    if (!title) return problem('A new document needs a title that says what it is and for whom. Nothing was saved.');
    if (!words) return problem('A new document needs its text. Nothing was saved.');
    paper = documents.write(title, words);
  }
  if (!paper) return problem('That document is no longer there. Nothing was saved.');
  /* It is there to be read, so it is put in front of them: on the page it opens, and elsewhere the channel hands it over. */
  turn.control?.({ open: 'documents', id: paper.id, asked: false });
  turn.handed?.(paper);
  const reach = turn.control
    ? 'It has opened on their screen, on the Documents screen; had they been busy on another screen, they were given a notice with a Show button instead.'
    : 'It is being sent to them on Telegram after your reply, and it is on the Documents screen of the app.';
  /* The page works out what is different from the version before, and lights it. */
  const lit = id && words && turn.control ? ' The paragraphs you changed or added are lit on the page for a few seconds when it is shown, and a place where you took one out is marked, so say in a few words what you changed and not where to look for it.' : '';
  return { content: `${id ? (words ? 'Replaced with the new version' : 'Renamed') : 'Written'}: [${paper.id}] ${JSON.stringify(paper.title)}, ${sizeInWords(paper.text)}. ${reach}${lit} Do not repeat its text in your reply.` };
}

const tools: Tool[] = [
  {
    name: 'write_document',
    description:
      "Write something out in full for the user and keep it on the Documents screen, where they read it, correct it, copy it and download it: a letter, a motivation or cover letter that is not for a job application, an essay, a statement, a plan, a long message to send, anything they will paste or send somewhere or that is longer than a few spoken sentences. This is the only way anything you write is kept: there are no other files, downloads or exports of yours, so never say you saved, exported or drafted a text unless this call made it. Give a title that says what it is and for whom, and the whole text as plain text: paragraphs separated by a blank line, no Markdown, no placeholders in brackets unless a fact is truly missing, and then say which in your reply. With id, it replaces that document with a new version, for which you give the whole new text (the earlier one can be brought back with Undo); do that when they ask for changes, and write a second document only when they want both kept. The result gives the real length in characters and words: when a limit was asked for and the text is outside it, write it again before you answer. The document opens on their screen by itself, and on Telegram it is sent to them, so do not read it out or repeat it: say in a sentence or two what it covers, its real length when a limit matters, and anything you could not confirm.",
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The document to replace with a new version. Leave out to write a new one.' },
        title: { type: 'string', description: 'What it is and for whom, such as "Motivation letter, Example University MSc in Data Science". Needed for a new document; with id, only to rename it.' },
        text: { type: 'string', description: 'The whole text. Needed for a new document; with id, the whole new version, or leave out to only rename.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_document',
    description:
      'Read one of the documents on the Documents screen in full, by its id from the current state. Call it before changing a document, quoting from it or answering about what it says, unless you wrote that very text earlier in this conversation and the state does not show it changed since: the user corrects documents on the screen themselves, and writes their own there too. Asked to look at one, read it and say what you think of it; do not rewrite it unless they ask you to.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
  {
    name: 'remove_document',
    description: 'Remove a document from the Documents screen, when the user asks for it to be deleted. It can be brought back with Undo.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  if (name === 'write_document') return writeDocument(args, turn);

  if (name === 'get_document' || name === 'remove_document') {
    await documents.ready;
    const id = text(args.id) ?? '';
    const paper = documents.get(id);
    if (!paper) {
      if (id === RESUME_ID) return problem(name === 'get_document' ? 'The résumé is read with get_resume.' : 'The résumé on file is not removed here: it is replaced with save_resume.');
      return problem(`No document has the id ${JSON.stringify(id)}. ${documentIds()}`);
    }
    if (name === 'remove_document') {
      documents.remove(id);
      return { content: `Removed the document ${JSON.stringify(paper.title)}. It can be brought back with Undo, on the notice or on the Activity screen.` };
    }
    return { content: `${JSON.stringify(paper.title)}, ${sizeInWords(paper.text)}, last changed ${paper.updatedAt.slice(0, 16).replace('T', ' ')} UTC.\n\n${paper.text}` };
  }

  return undefined;
}

async function documentsRows(): Promise<Row[]> {
  await documents.ready;
  return documents.all().map((paper) => ({
    id: paper.id,
    name: paper.kept ? 'their résumé on file' : `the document ${JSON.stringify(clip(paper.title, 80))}`,
    about: `${paper.kept ? 'Their résumé on file' : clip(paper.title, 120)}: ${sizeInWords(paper.text)}, last changed ${paper.updatedAt.slice(0, 10)}. It begins: ${clip(paper.text.replace(/\s+/g, ' '), 160)}`,
  }));
}

/** Letters and other things written out for the user to keep. */
export const documentsAbility: Ability = {
  id: 'documents',
  tools,
  run,
  reads: ['get_document'],
  instructions: [
    `You can write things out in full and keep them. When the user asks for a letter, a statement, an essay, a plan, a long message, or anything else they will paste or send somewhere, write it with write_document. It is kept on the Documents screen, where they read it, correct it, copy it and download it; it opens in front of them as it is written, and on Telegram it is sent to them. A job application is the exception: that goes through prepare_application. Write the real thing, from what you know of them, what they told you and their résumé, which you read first when their background matters. Never invent a fact about them, a name, a date or a figure: when something the text cannot stand without is missing, ask for it before writing, and otherwise write around it and say what you left out. Do not read a document out or paste it into your reply: say in a sentence or two what it covers. When they ask for changes, replace the document with the new version by its id, and when its line in your state shows it changed since you wrote it, they corrected it on the screen, so read it with get_document first and keep their corrections. When a length was asked for, go by the count the tool gives back, never by your own estimate. The user writes documents there too, with New document, and may ask you to look at one: read it with get_document and say what you think of it, what works and what you would change, in a few plain sentences. It is theirs: rewrite it with write_document only when they ask you to, and then say that the earlier version can be brought back.`,
  ],
  state: () => ({ documents: documents.describe() }),
  rows: { documents: documentsRows },
};
