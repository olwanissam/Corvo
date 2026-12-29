import { BriefingError, briefing } from '../briefing.ts';
import { type Outcome, type Ability, type Tool, problem } from './kit.ts';

const tools: Tool[] = [
  {
    name: 'set_briefing',
    description:
      "The morning briefing is one Telegram message a day with the day's weather, calendar, medications, reminders, tasks and how the week's habits stand; the current state says whether it is on and when it is sent. Call this to move its time ('send my morning message at seven'), to stop or start it, or to send today's right now when the user asks to see it. Give only what changes. It is made without you, so it costs nothing; don't write a briefing of your own in its place unless the user asks you for a summary in the conversation.",
    input_schema: {
      type: 'object',
      properties: {
        on: { type: 'boolean', description: 'Whether it is sent each morning.' },
        time: { type: 'string', description: "When it is sent, HH:MM on the 24-hour clock, by the user's own clock." },
        send_now: { type: 'boolean', description: "True to send today's briefing to Telegram at once, whatever the time." },
      },
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
  if (name === 'set_briefing') {
    try {
      const now = briefing.set({ on: args.on, time: args.time });
      const stands = now.on ? `The morning briefing is on, sent at ${now.time} each day.` : 'The morning briefing is off.';
      if (args.send_now !== true) return { content: stands };
      const sent = await briefing.send();
      return { content: `${sent ? "Today's briefing has been sent to Telegram." : "Today's briefing could not be sent: Telegram is not connected, or the user has not written to the bot yet."} ${stands}` };
    } catch (error) {
      if (error instanceof BriefingError) return problem(error.message);
      throw error;
    }
  }

  return undefined;
}

/** The morning message on Telegram. */
export const briefingAbility: Ability = {
  id: 'briefing',
  tools,
  run,
  state: () => ({ briefing: briefing.describe() }),
};
