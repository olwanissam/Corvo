import { describeWeather } from '../weather.ts';
import { moveHome, weatherFor, WeatherError } from '../weather.ts';
import { activity } from '../activity.ts';
import { type Outcome, type Ability, type Tool, problem } from './kit.ts';

const tools: Tool[] = [
  {
    name: 'get_weather',
    description:
      "Current weather and a seven-day forecast. The current state already has today's and tomorrow's weather where the user is, so call this for another place (leave `place` out for the user's own) or for days beyond tomorrow.",
    input_schema: {
      type: 'object',
      properties: { place: { type: 'string', description: "A city, optionally with its country: 'Athens' or 'Alexandria, Egypt'." } },
      additionalProperties: false,
    },
  },
  {
    name: 'set_weather_location',
    description:
      "Change where the user is, for the weather shown on screen and given to you on every message. Call it when the user says they have moved or are staying somewhere else for a while ('I'm in Alexandria this week', 'I'm back in Cairo'), not when they merely ask about another place.",
    input_schema: {
      type: 'object',
      properties: { place: { type: 'string', description: "A city, optionally with its country." } },
      required: ['place'],
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
  if (name === 'get_weather' || name === 'set_weather_location') {
    try {
      if (name === 'set_weather_location') {
        if (typeof args.place !== 'string' || !args.place.trim()) return problem('Name a place.');
        const place = await moveHome(args.place);
        activity.note({ where: { screen: 'today', id: 'today-date' }, area: 'setting', text: `Set the weather to follow ${place.name}` });
        return { content: `The weather now follows ${place.name}. ${JSON.stringify(await weatherFor())}` };
      }
      return { content: JSON.stringify(await weatherFor(typeof args.place === 'string' && args.place.trim() ? args.place : undefined)) };
    } catch (error) {
      if (error instanceof WeatherError) return problem(error.message);
      throw error;
    }
  }

  return undefined;
}

/** The forecast, and where it is for. */
export const weatherAbility: Ability = {
  id: 'weather',
  tools,
  run,
  reads: ['get_weather'],
  instructions: [
    `You know the weather where the user is from the current state, and can look up any other place or the week ahead. Bring it up when it matters to what they're planning, such as going out, travel or exercise outdoors, and when they ask; don't recite it otherwise. Say temperatures as whole degrees Celsius.`,
  ],
  state: async () => ({ weather: await describeWeather() }),
};
