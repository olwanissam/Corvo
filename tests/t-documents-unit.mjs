/* Documents: what the assistant writes out is kept, counted, shown and handed over, and the résumé stays where it was. A pretend model and a pretend Telegram; nothing leaves the machine. */
import { readFileSync } from 'node:fs';
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;

/* The pretend Telegram sits in front of the pretend model: its own addresses are answered here, the rest go on. */
const model = globalThis.fetch;
const calls = [];
const queue = [];
let updateId = 100;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith('https://api.telegram.org/bottest-token/')) return model(input, init);
  const method = url.split('/').at(-1);
  const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { headers: { 'Content-Type': 'application/json' } });
  if (method === 'getMe') return ok({ username: 'pretend_bot' });
  if (method === 'getUpdates') {
    for (let i = 0; i < 10 && queue.length === 0; i++) {
      if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      await wait(30);
    }
    return ok(queue.splice(0));
  }
  if (init.body instanceof FormData) {
    const file = init.body.get('document');
    calls.push({ method, file: { name: file.name, type: file.type, text: await file.text() } });
    return ok(true);
  }
  calls.push({ method, params: JSON.parse(init.body ?? '{}') });
  return ok(method === 'sendMessage' ? { message_id: calls.length } : true);
};
const sent = () => calls.filter((c) => c.method === 'sendMessage').map((c) => c.params.text);
const until = async (test) => { for (let i = 0; i < 200 && !test(); i++) await wait(30); return test(); };

const { documents, RESUME_ID, MAX_DOCUMENT, sizeOf } = await import(APP + '/server/documents.ts');
const { resume, applications } = await import(APP + '/server/applications.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { activity } = await import(APP + '/server/activity.ts');
const { think } = await import(APP + '/server/mind.ts');
const SYSTEM_PROMPT = (await import(APP + '/server/persona.ts')).instructions();
const { SCREENS, TOURED } = await import(APP + '/src/core/items.ts');
const telegram = await import(APP + '/server/telegram.ts');
await Promise.all([documents.ready, applications.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(detail).replace(/\n/g, ' / ').slice(0, 520) + ']' : ''));
};
const log = () => readFileSync(APP + '/data/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const LETTER = 'Dear Admissions Committee,\n\nI am applying to the MSc in Data Science at Example University.\n\nYours faithfully,\nA. Person';

console.log('== the tools he is given');
const names = TOOLS.map((t) => t.name);
check('he can write, read and remove a document', ['write_document', 'get_document', 'remove_document'].every((n) => names.includes(n)));
const describes = TOOLS.find((t) => t.name === 'write_document').description;
check('and is told it is the only way a text of his is kept', /only way anything you write is kept/.test(describes) && /never say you saved, exported or drafted a text unless this call made it/.test(describes));
check('the Documents screen is one he can open and take the user through', SCREENS.includes('documents') && TOURED.includes('documents') && /documents \(what you have written for them/.test(JSON.stringify(TOOLS.find((t) => t.name === 'show_screen'))));

console.log('\n== writing one, at the screen');
const shown = [];
const handed = [];
const turn = { origin: 'assistant', heard: 'write me a letter', pages: [], control: (change) => shown.push(change), handed: (paper) => handed.push(paper.id) };
let out = await activity.during('assistant', () => runTool('write_document', { title: '  Motivation letter,   Example University ', text: '\n\n' + LETTER.replace(/\n/g, '\r\n') + '  \n\n' }, turn));
const first = documents.list()[0];
check('it is kept, with its title tidied and its text as written', documents.list().length === 1 && first.title === 'Motivation letter, Example University' && first.text === LETTER, JSON.stringify(first));
check('he is told its real length, not left to guess', out.content.includes(`[${first.id}]`) && out.content.includes(`${LETTER.length} characters with spaces, ${LETTER.split(/\s+/).length} words`) && sizeOf(LETTER).characters === LETTER.length, out.content);
check('and that it has opened in front of them, so he need not repeat it', /It has opened on their screen, on the Documents screen/.test(out.content) && /Do not repeat its text/.test(out.content));
check('the page is asked to open it for reading, giving way to a user busy elsewhere', shown.length === 1 && shown[0].open === 'documents' && shown[0].id === first.id && shown[0].asked === false, JSON.stringify(shown));
let entry = log().at(-1);
check('the change is on record with where it is, by him, and can be undone', entry.by === 'assistant' && entry.area === 'document' && entry.text === 'Wrote the document "Motivation letter, Example University"' && entry.where.screen === 'documents' && entry.where.id === first.id && entry.undo?.how === 'document-written', JSON.stringify(entry));

console.log('\n== what he is refused');
out = await runTool('write_document', { text: 'No title.' }, turn);
check('a new one without a title', out.is_error === true && /needs a title/.test(out.content));
out = await runTool('write_document', { title: 'No text' }, turn);
check('a new one without its text', out.is_error === true && /needs its text/.test(out.content));
out = await runTool('write_document', { id: 'nope00', text: 'x' }, turn);
check('a new version of one that is not there, with the ones that are', out.is_error === true && out.content.includes(first.id) && /Leave id out to write a new one/.test(out.content), out.content);
out = await runTool('write_document', { title: 'Too long', text: 'a'.repeat(MAX_DOCUMENT + 1) }, turn);
check('one too long to keep', out.is_error === true && /at most/.test(out.content) && documents.list().length === 1);
check('and none of that opened anything', shown.length === 1);

console.log('\n== a new version, a new name, reading, removing');
out = await activity.during('assistant', () => runTool('write_document', { id: first.id, text: LETTER + '\n\nP.S. I can start in September.' }, turn));
check('with its id the text is replaced, not written a second time', documents.list().length === 1 && documents.get(first.id).text.endsWith('September.') && /^Replaced with the new version/.test(out.content) && shown.length === 2, out.content);
check('he is told that what he changed is lit on the page, and to say what he changed, not where to look', /The paragraphs you changed or added are lit on the page for a few seconds when it is shown, and a place where you took one out is marked/.test(out.content) && /Do not repeat its text in your reply\.$/.test(out.content), out.content);
entry = log().at(-1);
check('the earlier text is kept for Undo', entry.text === 'Rewrote the document "Motivation letter, Example University"' && entry.undo?.before?.text === LETTER);
await activity.undo([entry.id]);
check('and Undo brings it back', documents.get(first.id).text === LETTER, documents.get(first.id).text.slice(-40));
out = await runTool('write_document', { id: first.id, title: 'Motivation letter for Example University' }, turn);
check('a new name alone is not said to light anything', !/are lit on the page/.test(out.content), out.content);
check('a title alone renames it', /^Renamed/.test(out.content) && documents.get(first.id).title === 'Motivation letter for Example University' && documents.get(first.id).text === LETTER);
out = await runTool('get_document', { id: first.id }, turn);
check('he can read one in full', out.content.endsWith(LETTER) && out.content.includes('"Motivation letter for Example University"') && /characters with spaces/.test(out.content));
const second = documents.write('A plan for the week', 'Monday: rest.');
check('the latest changed comes first', documents.list().map((p) => p.id).join() === [second.id, first.id].join());
out = await activity.during('assistant', () => runTool('remove_document', { id: second.id }, turn));
check('one is removed when asked, and can be brought back', /Removed the document "A plan for the week"/.test(out.content) && documents.get(second.id) === null && log().at(-1).undo?.how === 'document-removed');
await activity.undo([log().at(-1).id]);
check('which Undo does', documents.get(second.id)?.text === 'Monday: rest.');
documents.remove(second.id);

console.log('\n== the résumé on file is one of them, and is left alone');
resume.set('A. Person\nSoftware engineer\n' + 'Built things. '.repeat(30), 'cv.pdf');
check('the job hunt still keeps and reads it', resume.get().text.startsWith('A. Person') && resume.get().name === 'cv.pdf');
check('it is not among what he wrote', documents.list().length === 1 && documents.get(RESUME_ID) === null);
const all = documents.all();
check('but the screen lists it, last, as the résumé', all.length === 2 && all[1].id === RESUME_ID && all[1].title === 'Résumé' && all[1].kept === 'resume' && all[1].from === 'cv.pdf', JSON.stringify(all[1]).slice(0, 160));
out = await runTool('get_document', { id: RESUME_ID }, turn);
check('he reads it with its own tool', out.is_error === true && /get_resume/.test(out.content));
out = await runTool('remove_document', { id: RESUME_ID }, turn);
check('and cannot remove it as a document', out.is_error === true && resume.get() !== null);
check('nor can the screen change it', documents.change(RESUME_ID, { text: 'x' }) === null && documents.remove(RESUME_ID) === null);

console.log('\n== showing one');
shown.length = 0;
out = await runTool('show_screen', { screen: 'documents', id: first.id, asked: true }, turn);
check('asked to see it, he opens it for reading', shown[0].open === 'documents' && shown[0].id === first.id && shown[0].asked === true && /The Documents screen is open, with the document "Motivation letter for Example University" open for reading\./.test(out.content), out.content);
out = await runTool('show_screen', { screen: 'documents', id: 'resume', asked: true }, turn);
check('the résumé too', shown[1].id === 'resume' && /their résumé on file open for reading/.test(out.content), out.content);
out = await runTool('show_screen', { screen: 'documents', id: 'nope00', asked: true }, turn);
check('one that is not there is refused, with the ones that are', out.is_error === true && out.content.includes(first.id) && shown.length === 2);
out = await runTool('show_screen', { screen: 'documents', tour: 'all', asked: true }, turn);
check('and he can take them through the list', shown[2]?.open === 'documents' && shown[2].tour.join() === [first.id, 'resume'].join() && /Motivation letter for Example University/.test(out.content), JSON.stringify(shown[2]) + ' ' + out.content.slice(0, 200));

console.log('\n== what the conversation is shown');
const said = (body) => body.messages.filter((m) => m.role === 'user').flatMap((m) => m.content.filter((b) => b.type === 'text').map((b) => b.text));
const chats = () => requests.filter((r) => r.kind === 'chat');
script.push(text('Noted.'));
await think('hello', 'assistant', () => {}, { screen: true });
let opening = said(chats().at(-1).body).join('\n');
check('a line for each document, without its text', opening.includes(`- [${first.id}] "Motivation letter for Example University": ${LETTER.length} characters with spaces`) && !opening.includes('Dear Admissions Committee') && /read it with get_document before you change it/.test(opening), opening.slice(opening.indexOf('Documents you'), opening.indexOf('Documents you') + 300));
const events = [];
script.push(tool('write_document', { title: 'A note to the landlord', text: 'Dear landlord,\n\nThe heating is broken.' }), text('It is on your screen: a short note about the heating.'));
let reply = '';
await think('write a note to my landlord about the heating', 'assistant', (d) => (reply += d), { screen: true, onEvent: (event) => events.push(event) });
const note = documents.list()[0];
check('written in a reply, it opens on the page that asked', note.title === 'A note to the landlord' && events.some((e) => e.type === 'control' && e.open === 'documents' && e.id === note.id && e.asked === false), JSON.stringify(events).slice(0, 300));
script.push(text('Yes.'));
await think('thanks', 'assistant', () => {}, { screen: true });
check('what he wrote himself is not shown to him again', !said(chats().at(-1).body).at(-1).includes('Documents you have written') && said(chats().at(-1).body).filter((t) => t.includes('A note to the landlord')).length === 0, said(chats().at(-1).body).at(-1).slice(0, 200));
documents.change(note.id, { text: 'Dear landlord,\n\nThe heating has been broken since Monday.' });
check('a correction on the screen is on record as the user\'s own', log().at(-1).by === 'screen' && log().at(-1).text === 'Rewrote the document "A note to the landlord"');
script.push(text('I see you changed it.'));
await think('I fixed the note', 'assistant', () => {}, { screen: true });
const last = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
check('and after it he is shown the line again, with its new length', last.includes(`[${note.id}] "A note to the landlord": ${'Dear landlord,\n\nThe heating has been broken since Monday.'.length} characters`), last.slice(0, 400));

console.log('\n== what changed between two versions');
const { changedIn } = await import(APP + '/src/core/changes.ts');
const P = (...paragraphs) => paragraphs.join('\n\n');
const lit = (before, after) => { const found = changedIn(before, after); return found ? { changed: [...found.changed].join(), gaps: [...found.gaps].join(), whole: found.parts.join('') === after, paragraphs: found.parts.filter((_, i) => i % 2 === 0) } : null; };
let d = lit(P('One.', 'Two.', 'Three.'), P('One.', 'Two.', 'Three.'));
check('the same text has nothing changed in it', d === null);
d = lit(P('One.', 'Two.', 'Three.'), P('One.', 'Two, reworded.', 'Three.'));
check('a paragraph that was reworded is the one that is lit', d.changed === '1' && d.gaps === '' && d.paragraphs[1] === 'Two, reworded.', JSON.stringify(d));
check('the pieces put together again are the text to the letter', d.whole);
d = lit(P('One.', 'Two.', 'Three.'), P('One.', 'Two.', 'New here.', 'Three.'));
check('a paragraph put in between two others is lit, and those around it are not', d.changed === '2' && d.gaps === '', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.'), P('One.', 'Two.', 'Three.', 'Four.', 'Five.'));
check('paragraphs added at the end are lit', d.changed === '3,4' && d.gaps === '', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.'), P('Zero.', 'One.', 'Two.', 'Three.'));
check('and one added at the start', d.changed === '0' && d.gaps === '', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.'), P('One.', 'Three.'));
check('a paragraph taken out leaves a mark before the one that followed it, and nothing lit', d.changed === '' && d.gaps === '1', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.'), P('One.', 'Two.'));
check('the last one taken out is marked at the end', d.changed === '' && d.gaps === '2', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.'), P('Two.', 'Three.'));
check('and the first at the start', d.changed === '' && d.gaps === '0', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.', 'Four.'), P('One.', 'Two and three as one.', 'Four.'));
check('two paragraphs made into one are a change, lit, with no mark of removal beside it', d.changed === '1' && d.gaps === '', JSON.stringify(d));
d = lit(P('One.', 'Two.', 'Three.', 'Four.', 'Five.'), P('One.', 'Two, reworded.', 'Three.', 'Five.', 'Six.'));
check('a rewording, a removal and an addition in one version are each found', d.changed === '1,4' && d.gaps === '3', JSON.stringify(d));
d = lit('One.\n\nTwo is on\none line or two.\n\nThree.', 'One.\n\n\nTwo is on one\nline or two.\n \nThree.');
check('lines broken elsewhere and more room between paragraphs are no change', d === null, JSON.stringify(d));
d = lit(P('One.', 'Two.'), 'All of it written afresh.');
check('a text written afresh is lit whole', d.changed === '0' && d.gaps === '', JSON.stringify(d));
d = lit(P('Same.', 'Same.', 'Same.'), P('Same.', 'Same.'));
check('of paragraphs that say the same, one fewer is one removal', d.changed === '' && d.gaps.split(',').length === 1, JSON.stringify(d));
const many = (count) => Array.from({ length: count }, (_, i) => 'Paragraph ' + i + '.');
let began = Date.now();
d = lit(P(...many(500)), P(...many(500).map((p, i) => (i % 2 ? p : p + ' Changed.'))));
check('a long text changed in every other paragraph has exactly those lit, at once', d.changed.split(',').length === 250 && Date.now() - began < 1500, d.changed.split(',').length + ' in ' + (Date.now() - began) + ' ms');
began = Date.now();
d = lit(P(...many(2000)), P(...many(2000).map((p, i) => (i % 2 ? p : p + ' Changed.'))));
check('past what is worth comparing pair by pair, the stretch that changed is lit whole and the answer still comes at once', d.changed.split(',').length === 1999 && Date.now() - began < 1500, d.changed.split(',').length + ' in ' + (Date.now() - began) + ' ms');

console.log('\n== on Telegram');
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
const stopBot = telegram.startTelegram();
const hear = (words) => queue.push({ update_id: ++updateId, message: { message_id: updateId, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: words } });
script.push(tool('write_document', { title: 'Thank-you note', text: 'Dear Sam,\n\nThank you for the book.' }), text('Written: a short thank-you to Sam.'));
hear('write a thank-you note to Sam');
await until(() => sent().some((t) => t.startsWith('Thank-you note')));
const thanks = documents.list().find((p) => p.title === 'Thank-you note');
check('he is told it is being sent, as there is no screen to open', /It is being sent to them on Telegram after your reply/.test(JSON.stringify(chats().at(-1).body.messages.at(-1).content)), JSON.stringify(chats().at(-1).body.messages.at(-1).content).slice(0, 300));
check('the reply comes first, then the document as a message of its own', sent().at(-2) === 'Written: a short thank-you to Sam.' && sent().at(-1) === 'Thank-you note\n\nDear Sam,\n\nThank you for the book.' && Boolean(thanks), JSON.stringify(sent().slice(-2)));
const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}. ` + 'It goes on for a while. '.repeat(4)).join('\n\n');
script.push(tool('write_document', { title: 'Essay: on waiting / patience?', text: long }), text('Written: the essay.'));
hear('write the essay');
await until(() => calls.some((c) => c.method === 'sendDocument'));
const file = calls.find((c) => c.method === 'sendDocument')?.file;
check('one too long for a message is sent as a text file, named after it', file?.name === 'Essay on waiting patience.txt' && file.type.startsWith('text/plain') && file.text === documents.list()[0].text && file.text.length > 3800 && file.text.startsWith('Paragraph 1.') && file.text.includes('Paragraph 60.'), JSON.stringify(file ?? null).slice(0, 160));
stopBot();

console.log('\n== his instructions');
check('say when to write a document, and not to read it out', /write it with write_document/.test(SYSTEM_PROMPT) && /Do not read a document out or paste it into your reply/.test(SYSTEM_PROMPT) && /go by the count the tool gives back/.test(SYSTEM_PROMPT));
check('and never to claim a text, a file or a save that no tool call made', /Never say that you saved, wrote, drafted, exported, sent, logged, set or changed anything unless a tool call in this same turn did it/.test(SYSTEM_PROMPT) && /You have no files, folders, downloads or email of your own/.test(SYSTEM_PROMPT) && /A text you describe but did not write with a tool does not exist/.test(SYSTEM_PROMPT));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS  (' + requests.length + ' requests captured, none left the machine)');
process.exit(0);
