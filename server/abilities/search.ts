import { handedSearch } from '../websearch.ts';
import { type Turn, type Outcome, type Ability, type Tool, problem, text } from './kit.ts';

const tools: Tool[] = [
  /* Runs on Anthropic's servers: the model searches, reads the results and answers in the same request. */
  { type: 'web_search_20260318', name: 'web_search', max_uses: 4 },
];

async function run(name: string, args: Record<string, unknown>, turn: Turn): Promise<Outcome | undefined> {
  const { pages } = turn;

  /* A web search made by the model chosen for searches: it reads the pages and reports, and the page is told as for any search. */
  if (name === 'search_web') {
    const query = text(args.query);
    if (!query) return problem('Say what to search for.');
    if (!turn.searcher) return problem('Web searches are not handed over in this conversation.');
    turn.searching?.();
    const { report, results } = await handedSearch(turn.searcher, query, turn.heard, turn.signal);
    for (const result of results) if (!pages.some((page) => page.url === result.url)) pages.push(result);
    turn.found?.(query, results);
    return { content: report };
  }

  return undefined;
}

/** Looking things up on the web while talking. The search itself runs on Anthropic's side, or is handed to another model (see websearch.ts). */
export const searchAbility: Ability = {
  id: 'search',
  tools,
  run,
  reads: ['web_search', 'search_web'],
  instructions: [
    `You can search the web. Do it whenever the user asks you to look something up, find or fetch something online, or check anything that changes over time, such as news, prices, opening hours or the weather, and when a discussion needs a fact you are not sure of. The pages you find appear in a panel on the user's screen, or as links under your message on Telegram, so never read out web addresses: say what you found in a few plain sentences, name the source when it matters, and point to the panel for the rest. If a search turns up nothing useful, say so rather than filling the gap from memory.`,
  ],
};
