import { clip } from '../activity.ts';
import { LanguageError, language } from '../language.ts';
import { levelName } from '../../src/core/language.ts';
import { PARTS } from '../../src/core/sections.ts';
import { type Outcome, type Row, type Ability, type Tool, type Turn, problem } from './kit.ts';

const tools: Tool[] = [
  {
    name: 'get_language',
    description:
      "The language coach's record as text: the words known, being learned and not yet met, what is due today, the words missed most often, what was corrected in past conversations, and the latest sessions. Call it when the user asks how their language learning is going or what to work on, or before a conversation in the language, to bring in the words they are learning and the mistakes they keep making.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'practise_language',
    description:
      'Begin or end a spoken conversation in the language the user is learning. Call it with start true when they ask to practise speaking it, and with start false as soon as they want to go back to their own language or the practice is over. It makes the microphone on their screen listen for the language being learned, which it otherwise cannot make out; while it is on, their own language is heard badly, so end it promptly when the practice ends. When ending, give what the conversation came to: about how many minutes it lasted, each mistake worth remembering with how it is better said, and up to a few new words they met and should keep. Those words join their reviews on the Language screen. Outside a practice, answer in their own language as always and do not turn an ordinary request into a lesson; the word reviews and the listening run on the Language screen by themselves and need nothing from you.',
    input_schema: {
      type: 'object',
      properties: {
        start: { type: 'boolean' },
        minutes: { type: 'number', description: 'With start false: about how long the practice lasted.' },
        corrections: {
          type: 'array',
          description: 'With start false: the mistakes worth remembering, a few at most.',
          items: { type: 'object', properties: { said: { type: 'string', description: 'What they said, as they said it.' }, better: { type: 'string', description: 'How it is better said, in the language.' }, why: { type: 'string', description: 'A few words of English on why.' } }, required: ['said', 'better'], additionalProperties: false },
        },
        words: {
          type: 'array',
          description: 'With start false: new words or short phrases they met and should keep. Also usable by itself, any time they ask to add words to their reviews.',
          items: { type: 'object', properties: { word: { type: 'string', description: 'In the language, a noun with its article.' }, english: { type: 'string' } }, required: ['word', 'english'], additionalProperties: false },
        },
      },
      required: ['start'],
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  if (name === 'get_language') return { content: language.detail() };

  if (name === 'practise_language') {
    const course = language.course();
    try {
      if (args.start === true) {
        turn.control?.({ hear: course.voice });
        return {
          content:
            `${turn.control ? `The microphone on their screen now listens for ${course.name}.` : `This came from somewhere with no screen, so no microphone was changed; carry on in writing.`} ` +
            `Talk with them in ${course.name} at the ${levelName(language.get().level).toLowerCase()} level: short sentences, everyday words, one question at a time. When they make a mistake, say the right form once, briefly, and carry on; give a word of English only when they are stuck. ` +
            `When they want to stop, or ask for English, call practise_language again with start false and what it came to.\n${language.detail()}`,
        };
      }
      turn.control?.({ hear: null });
      const came = language.talked(args);
      return {
        content:
          `${turn.control ? 'The microphone listens for their own language again. ' : ''}` +
          `Kept: ${came.session ? 'the practice in the log' : 'no time was given, so nothing in the log'}, ${came.corrections} ${came.corrections === 1 ? 'correction' : 'corrections'}` +
          `${came.added.length ? `, and ${came.added.map((word) => word.there).join(', ')} added to their words to review` : ''}. Answer in their own language from here on.`,
      };
    } catch (error) {
      if (error instanceof LanguageError) return problem(error.message);
      throw error;
    }
  }

  return undefined;
}

async function languageRows(): Promise<Row[]> {
  const words = language.parts();
  return PARTS.language.map((part) => ({ id: part.id, name: `the part called ${part.name}`, about: clip(words[part.id], 500) }));
}

/** The language coach: word reviews and listening on its screen, and conversation with corrections here. */
export const languageAbility: Ability = {
  id: 'language',
  tools,
  run,
  reads: ['get_language'],
  state: () => ({ language: language.describe() }),
  rows: { language: languageRows },
};
