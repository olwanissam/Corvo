import Anthropic from '@anthropic-ai/sdk';
import type { Finding } from '../src/core/items.ts';
import { fallback } from './models.ts';
import { spent } from './usage.ts';

/**
 * A web search handed over to another model. When web searches have a model
 * of their own (see the Settings screen), the conversation is given a plain
 * tool in place of the search that runs inside its own request. Calling it
 * comes here: the chosen model searches, reads what it finds and reports
 * back, and the conversation carries on from that report. It lets the
 * everyday talk run on a cheap model while the reading of sources, where
 * accuracy matters, is done by a stronger one.
 */

const INSTRUCTIONS = `You search the web for a personal assistant, which will tell its user what you found in its own words. You are not talking to the user.

Search, read the results and report:
- The answer first, in a sentence or two.
- Then the facts that support it, with names, dates, figures and prices exactly as the pages give them. After each, say which site it comes from.
- If the pages disagree, or what was found is old or uncertain, say so plainly. If nothing useful was found, say that instead of guessing.

Plain text, no headings or lists markup, at most 250 words. Report only what the pages say: add nothing from memory without saying that it is from memory.`;

/** The longest a handed-over search is left to resume itself when the API pauses it. */
const MOST_RESUMES = 3;

let client: Anthropic | undefined;

export interface HandedSearch {
  /** What the searching model reported, with the pages it found listed after it. */
  report: string;
  results: Finding[];
}

/** Have `model` search the web for `query`. `asked` is what the user said, so that it knows what the search is for. */
export async function handedSearch(model: string, query: string, asked: string, signal?: AbortSignal): Promise<HandedSearch> {
  client ??= new Anthropic();
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [
    { role: 'user', content: `${asked.trim() ? `What the user asked the assistant: ${JSON.stringify(asked.trim().slice(0, 600))}\n\n` : ''}Search for: ${query}` },
  ];
  const results: Finding[] = [];
  const words: string[] = [];
  for (let step = 0; step <= MOST_RESUMES; step++) {
    const message = await client.beta.messages
      .stream(
        {
          model,
          max_tokens: 6000,
          output_config: { effort: 'medium' },
          ...fallback(model),
          system: INSTRUCTIONS,
          tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }],
          messages,
        },
        { signal },
      )
      .finalMessage();
    spent('search', message);
    for (const block of message.content) {
      if (block.type === 'text') words.push(block.text);
      if (block.type !== 'web_search_tool_result' || !Array.isArray(block.content)) continue;
      for (const page of block.content) if (!results.some((known) => known.url === page.url)) results.push({ title: page.title, url: page.url });
    }
    /* A long search can pause the turn; asking again with what came back resumes it. */
    if (message.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: message.content });
  }
  const said = words.join('').replace(/\n{3,}/g, '\n\n').trim();
  const pages = results.slice(0, 8).map((page) => `- ${page.title}: ${page.url}`).join('\n');
  return { report: `${said || 'The search came back with nothing to report.'}${pages ? `\n\nPages found:\n${pages}` : ''}`, results };
}
