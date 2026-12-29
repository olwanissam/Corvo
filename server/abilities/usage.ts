import { PARTS, usageDayId } from '../../src/core/sections.ts';
import { priceOf, usageReport, usageSummary, spentToday } from '../usage.ts';
import { cheaperModel, chosenModels, mainModel, modelChoice } from '../models.ts';
import { FEATURES } from '../../src/core/models.ts';
import { settings } from '../settings.ts';
import { cheaperForNow, overLimit } from '../limit.ts';
import { type Turn, type Outcome, type Row, type Ability, type Tool, money } from './kit.ts';

/** Which of the two models is thinking, and what each is charged at. */
export function modelsInWords(discussing = false) {
  const use = modelChoice();
  const dollars = (amount: number) => (Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`);
  const rate = (model: string) => {
    const price = priceOf(model);
    return price ? `${dollars(price.input)} in and ${dollars(price.output)} out per million tokens` : 'at a price that is not listed here';
  };
  const [mine, other] = use === 'main' ? [mainModel(), cheaperModel()] : [cheaperModel(), mainModel()];
  /* Past the day's spending limit, when the user chose so, everything is on the cheaper model whatever else is picked. */
  if (cheaperForNow()) {
    const limit = settings().spendLimit!;
    return `You are thinking with ${cheaperModel()} (${rate(cheaperModel())}), the cheaper model, because today's spending ($${spentToday().toFixed(2)}) has passed the daily limit of $${limit.toFixed(2)} set on the Settings screen. Until tomorrow everything runs on it. The main model is ${mainModel()} (${rate(mainModel())}).`;
  }
  /* On top of the switch, a kind of work can have a model of its own. */
  const own = chosenModels();
  const kind = discussing ? 'discussion' : 'chat';
  const named = FEATURES.filter((feature) => own[feature.id]).map((feature) => `${feature.name}: ${own[feature.id]} (${rate(own[feature.id]!)})`);
  const picked = named.length
    ? ` On the Settings screen these kinds of work have been given a model of their own: ${named.join('; ')}. The rest follow the switch, except speaking first and the key points in History, which use the cheaper model.`
    : ' On the Settings screen any kind of work (everyday chat, discussion mode, web searches, the morning job search, job applications, the nightly review, speaking first, the key points in History) can be given a model of its own; none has one now.';
  const thinking = own[kind]
    ? `You are thinking with ${own[kind]} (${rate(own[kind]!)}), the model picked for ${discussing ? 'discussion mode' : 'everyday chat'} on the Settings screen. The switch on the Usage screen is on the ${use} one of the two models, ${mine} (${rate(mine)}); the other, the ${use === 'main' ? 'cheaper' : 'main'} one, is ${other} (${rate(other)}).`
    : `You are thinking with ${mine} (${rate(mine)}), the ${use} one of the two models. The other, the ${use === 'main' ? 'cheaper' : 'main'} one, is ${other} (${rate(other)}). The user picks between them on the Usage screen, and a change starts a new conversation.`;
  const limit = settings().spendLimit;
  const limited = limit === null ? '' : ` The daily spending limit set on the Settings screen is $${limit.toFixed(2)}; $${spentToday().toFixed(2)} has been spent today${overLimit() ? ', which is past it' : ''}.`;
  return thinking + picked + limited;
}

const tools: Tool[] = [
  {
    name: 'get_usage',
    description:
      "What you have cost the user, as text: the estimated dollars today, yesterday, over the last 7 days, this month and the last 30 days; what that went on (everyday conversation, discussion mode, job applications, the nightly review, the morning job search), with the requests, tokens and web searches of each; how it splits between writing to the cache, reading from it, other input and the replies; day by day; and which of the two models you are thinking with now, with the price of each. Call it when the user asks what you cost, how much they have spent or used, where the tokens or the money went, or which model you are running on, and before advising them on how to spend less. These are estimates from list prices: the actual bill and the credit left on their account are in the Anthropic Console, which you cannot see, so say that when they ask what is left. Say a few sums the way a person would, not the whole list, and open the Usage screen with show_screen when they want the table. Switching models is theirs to do on that screen.",
    input_schema: {
      type: 'object',
      properties: { days: { type: 'integer', description: 'How many days back the breakdown goes, from 1 to 90. 30 when left out.' } },
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  if (name === 'get_usage') return { content: `${modelsInWords(turn.discussion?.mode === true)}\n\n${usageReport(typeof args.days === 'number' ? args.days : 30)}` };

  return undefined;
}

async function usageRows(): Promise<Row[]> {
  const spent = usageSummary(30);
  if (spent.length === 0) return [];
  const days = [...new Set(spent.map((row) => row.day))];
  const sum = (count: number) => spent.filter((row) => days.slice(0, count).includes(row.day)).reduce((total, row) => total + row.cost, 0);
  return [
    { id: PARTS.usage[0].id, name: 'the totals', about: `Totals. ${money(sum(1))} on ${days[0]}, the latest day with any; ${money(spent.reduce((total, row) => total + row.cost, 0))} over the last 30 days, on ${days.length} of them.` },
    ...days.map((day) => {
      const mine = spent.filter((row) => row.day === day);
      return { id: usageDayId(day), name: `the costs of ${day}`, about: `${day}: ${money(mine.reduce((total, row) => total + row.cost, 0))} in all. ${mine.map((row) => `${row.purpose}: ${row.requests} ${row.requests === 1 ? 'request' : 'requests'}, ${money(row.cost)}, ${Math.round(row.cached * 100)}% of what was sent read from the cache`).join('; ')}.` };
    }),
  ];
}

/** What the model has cost, and which model is thinking. */
export const usageAbility: Ability = {
  id: 'usage',
  tools,
  run,
  rows: { usage: usageRows },
};
