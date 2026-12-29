import { clip } from '../activity.ts';
import { guitar } from '../guitar.ts';
import { PARTS } from '../../src/core/sections.ts';
import { type Outcome, type Row, type Ability, type Tool } from './kit.ts';

const tools: Tool[] = [
  {
    name: 'get_guitar',
    description:
      "The guitar practice log as text: minutes today against the aim, the days practised, one-minute chord changes for each pair of chords from the first try to the best, how the strums sat against the click each time (rushing or dragging, and by how much), and the chords checked string by string. Call it when the user asks how their guitar is going or what to work on, and the line in the current state does not answer it. The practice itself happens on the Guitar screen, which listens through the microphone: open it with show_screen when they want to tune or practise.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

async function run(name: string): Promise<Outcome | undefined> {
  if (name === 'get_guitar') {
    await guitar.ready;
    return { content: guitar.detail() };
  }

  return undefined;
}

async function guitarRows(): Promise<Row[]> {
  await guitar.ready;
  const words = guitar.parts();
  return PARTS.guitar.map((part) => ({ id: part.id, name: `the part called ${part.name}`, about: clip(words[part.id], 500) }));
}

/** What the guitar coach has measured of the user's practice. */
export const guitarAbility: Ability = {
  id: 'guitar',
  tools,
  run,
  state: () => ({ guitar: guitar.describe() }),
  rows: { guitar: guitarRows },
};
