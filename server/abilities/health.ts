import { MUSCLES } from '../../src/core/items.ts';
import { store } from '../store.ts';
import { clip } from '../activity.ts';
import { HealthError, health } from '../health.ts';
import { entryWords, gymWeek, vitality } from '../../src/core/vitality.ts';
import { PARTS } from '../../src/core/sections.ts';
import { type Outcome, type Row, type Ability, type Tool, problem, text } from './kit.ts';

/** Log what the user said about their body, all of it in one go. */
function logHealth(args: Record<string, unknown>): Outcome {
  const workout = args.workout as Record<string, unknown> | undefined | null;
  const cardio = args.cardio as Record<string, unknown> | undefined | null;
  if (!workout && !cardio && args.weight_kg == null) return problem('Give at least one of workout, cardio or weight_kg.');
  const day = text(args.date);
  const logged = [
    workout && health.log({ kind: 'workout', day, muscles: workout.muscles, note: workout.note }),
    cardio && health.log({ kind: 'cardio', day, minutes: cardio.minutes, speed: cardio.speed_kmh, note: cardio.note }),
    args.weight_kg != null && health.log({ kind: 'weight', day, kg: args.weight_kg }),
  ].filter((entry) => typeof entry === 'object' && entry !== null);
  const now = health.get();
  const week = gymWeek(now);
  const score = vitality(now, store.list().filter((item) => item.kind === 'medication')).score;
  return {
    content: `Logged ${logged.map((entry) => `[${entry.id}] ${entry.day}: ${entryWords(entry)}`).join('; ')}. This week: ${week.done} of ${week.target} training days.${score === null ? '' : ` Vitality ${score} of 100.`} It is on the Health screen.`,
  };
}

const tools: Tool[] = [
  {
    name: 'log_health',
    description:
      "Log what the user says about their training, cardio or weight on the Health screen: 'chest and triceps today, ran 10 minutes', 'I weighed 74.5 this morning', 'went to the gym yesterday'. Call it whenever they mention one, including in passing, with everything they said in one call. For a workout give the muscle groups trained: 'legs' is quads, hamstrings, glutes and calves; 'arms' is biceps, triceps and forearms; 'back' is lats, traps and lower back; 'core' is abs and obliques; an empty list when they only said they trained. A second workout on the same day adds to the first. A day's cardio is added up too, so log a run and a walk as two calls, each with its own minutes; a walk never counts against a run. Taking a medication is not logged here: tick it off with update_item.",
    input_schema: {
      type: 'object',
      properties: {
        workout: {
          type: 'object',
          properties: { muscles: { type: 'array', items: { type: 'string', enum: [...MUSCLES] } }, note: { type: 'string', description: 'Only what the muscle list cannot say, in a few words; usually left out.' } },
          required: ['muscles'],
          additionalProperties: false,
        },
        cardio: {
          type: 'object',
          properties: {
            minutes: { type: 'number' },
            speed_kmh: { type: 'number', description: 'Only when they said a speed.' },
            note: { type: 'string', description: 'What it was when not a run on a treadmill, in a word or two: "walk to the gym", "cycling", "swimming".' },
          },
          required: ['minutes'],
          additionalProperties: false,
        },
        weight_kg: { type: 'number' },
        date: { type: 'string', description: 'YYYY-MM-DD when it was not today; otherwise leave it out.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_health_profile',
    description:
      "Change the profile at the top of the Health screen when the user tells you their height, a goal weight, how many days a week they aim to train or do cardio, or a health condition. Give only what changes. conditions replaces the whole list, so include the ones already there (get_health lists them) unless the user wants one gone.",
    input_schema: {
      type: 'object',
      properties: {
        height_cm: { type: ['number', 'null'] },
        goal_weight_kg: { type: ['number', 'null'], description: 'null clears it.' },
        training_days_a_week: { type: 'integer' },
        cardio_days_a_week: { type: 'integer' },
        conditions: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_health',
    description:
      "Everything on the Health screen as text: the profile, weight with its trend and BMI, this week's training against the target, cardio from the first session to the latest, each medication's two weeks, the vitality score with what it is made of, and the latest entries with their ids. Call it before answering a question about the user's health, fitness or progress that the line in the current state does not answer.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'remove_health_entry',
    description: 'Take a workout, a cardio session or a weight out of the health log, when it was logged by mistake or the user corrects it (then log the right one). The id is in the result of log_health or get_health.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
  },
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
  if (name === 'log_health' || name === 'set_health_profile' || name === 'get_health' || name === 'remove_health_entry') {
    await health.ready;
    try {
      if (name === 'log_health') return logHealth(args);
      if (name === 'get_health') return { content: health.detail() };
      if (name === 'remove_health_entry') {
        const removed = health.remove(text(args.id) ?? '');
        return removed ? { content: `Removed: ${removed.day}, ${entryWords(removed)}.` } : problem(`No health entry has the id ${JSON.stringify(args.id)}. get_health lists the latest with their ids.`);
      }
      const profile = health.setProfile({ heightCm: args.height_cm, goalKg: args.goal_weight_kg, gymTarget: args.training_days_a_week, cardioTarget: args.cardio_days_a_week, conditions: args.conditions });
      return { content: `The profile is now: ${JSON.stringify(profile)}.` };
    } catch (error) {
      if (error instanceof HealthError) return problem(error.message);
      throw error;
    }
  }

  return undefined;
}

async function healthRows(): Promise<Row[]> {
  await health.ready;
  const words = health.parts();
  return PARTS.health.map((part) => ({ id: part.id, name: `the part called ${part.name}`, about: clip(words[part.id], 500) }));
}

/** The health log: training, cardio, weight, and how the week stands. */
export const healthAbility: Ability = {
  id: 'health',
  tools,
  run,
  state: () => ({ health: health.describe() }),
  rows: { health: healthRows },
};
