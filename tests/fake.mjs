/* Stands in for the Anthropic API and keeps every request body. Nothing leaves the machine: every other address fails. */
export const requests = [];
/** Replies to the main conversation, used in order; each is a function of the request body. */
export const script = [];
export const state = { writer: null, report: null, batch: null, fail: null };

const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const start = (model) => ({ type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage } });
const end = (stop_reason) => [{ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 50 } }, { type: 'message_stop' }];
const say = (model, text) => sse([start(model), { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 }, ...end('end_turn')]);
const call = (model, name, input) => sse([start(model), { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name, input: {} } }, { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }, { type: 'content_block_stop', index: 0 }, ...end('tool_use')]);
export const text = (words) => (body) => say(body.model, words);
export const tool = (name, input) => (body) => call(body.model, name, input);
export const refuse = (message) => () => json({ type: 'error', error: { type: 'invalid_request_error', message } }, 400);

/**
 * What the real API refuses in a conversation: a tool result with no call for it in the message before, and a call left without its result.
 * Turns from the same side that follow one another count as one, as they do there.
 */
export function misshapen(messages) {
  const turns = [];
  for (const message of messages) {
    const content = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;
    if (turns.at(-1)?.role === message.role) turns.at(-1).content.push(...content);
    else turns.push({ role: message.role, content: [...content] });
  }
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].role !== 'user') continue;
    const calls = i > 0 ? turns[i - 1].content.filter((b) => b.type === 'tool_use').map((b) => b.id) : [];
    const results = turns[i].content.map((b, at) => [b, at]).filter(([b]) => b.type === 'tool_result');
    for (const [b, at] of results) if (!calls.includes(b.tool_use_id)) return `messages.${i}.content.${at}: unexpected \`tool_use_id\` found in \`tool_result\` blocks: ${b.tool_use_id}. Each \`tool_result\` block must have a corresponding \`tool_use\` block in the previous message.`;
    const missing = calls.find((id) => !results.some(([b]) => b.tool_use_id === id));
    if (missing) return `messages.${i}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after: ${missing}.`;
  }
  const last = turns.at(-1);
  if (last?.role === 'assistant' && last.content.some((b) => b.type === 'tool_use')) return `messages.${turns.length - 1}: \`tool_use\` ids were found without \`tool_result\` blocks immediately after.`;
  return null;
}

const systemOf = (body) => (typeof body.system === 'string' ? body.system : (body.system?.[0]?.text ?? ''));

globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith('https://api.anthropic.com/')) throw new TypeError(`no network in this test: ${new URL(url).host}`);
  const path = new URL(url).pathname;
  const method = init.method ?? 'GET';
  if (path === '/v1/messages/batches' && method.toUpperCase() === 'POST') {
    const body = JSON.parse(init.body);
    requests.push({ kind: 'batch', body });
    state.batch = { id: 'msgbatch_fake', params: body.requests[0].params, ended: false, cancelled: false };
    return json({ id: 'msgbatch_fake', type: 'message_batch', processing_status: 'in_progress', results_url: null });
  }
  if (path === '/v1/messages/batches/msgbatch_fake/cancel') {
    state.batch.cancelled = true;
    return json({ id: 'msgbatch_fake', type: 'message_batch', processing_status: 'canceling', results_url: null });
  }
  if (path === '/v1/messages/batches/msgbatch_fake') {
    return json({ id: 'msgbatch_fake', type: 'message_batch', processing_status: state.batch.ended ? 'ended' : 'in_progress', results_url: state.batch.ended ? 'https://api.anthropic.com/v1/messages/batches/msgbatch_fake/results' : null });
  }
  if (path === '/v1/messages/batches/msgbatch_fake/results') {
    const line = { custom_id: 'review', result: state.batch.result };
    return new Response(`${JSON.stringify(line)}\n`, { headers: { 'Content-Type': 'application/x-jsonl' } });
  }
  /* The list of models: what a suite put in state.models, or an error, as from a key that may not list them. */
  if (path === '/v1/models') {
    requests.push({ kind: 'models' });
    if (!state.models) return json({ type: 'error', error: { type: 'permission_error', message: 'models cannot be listed' } }, 403);
    return json({ data: state.models, has_more: false, first_id: state.models[0]?.id ?? null, last_id: state.models.at(-1)?.id ?? null });
  }
  const body = JSON.parse(init.body);
  const system = systemOf(body);
  const kind = system.startsWith('You search the web for a personal assistant') ? 'websearch' : system.startsWith('You pick the key points') ? 'points' : system.includes('you may speak first') ? 'opener' : system.startsWith('You write job applications') ? 'writer' : system.startsWith('You find job openings') ? 'search' : system.startsWith('You are ') && body.tools?.length > 5 ? 'chat' : 'review';
  requests.push({ kind, body, beta: new Headers(init.headers).get('anthropic-beta') });
  if (state.fail) return json({ type: 'error', error: { type: 'invalid_request_error', message: state.fail } }, 400);
  const wrong = kind === 'chat' ? misshapen(body.messages) : null;
  if (wrong) {
    state.misshapen = (state.misshapen ?? 0) + 1;
    return json({ type: 'error', error: { type: 'invalid_request_error', message: wrong } }, 400);
  }
  if (kind === 'websearch') {
    /* A search that ran inside the request: the query, the pages it brought back, and what the model made of them. */
    const found = state.search ?? { query: 'something', pages: [], report: 'Nothing was found.' };
    return sse([
      start(body.model),
      { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_fake', name: 'web_search', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query: found.query }) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_fake', content: found.pages.map((page) => ({ type: 'web_search_result', title: page.title, url: page.url, encrypted_content: 'x', page_age: null })) } },
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: found.report } },
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 80, server_tool_use: { web_search_requests: 1 } } },
      { type: 'message_stop' },
    ]);
  }
  if (kind === 'points') return say(body.model, JSON.stringify(typeof state.points === 'function' ? state.points(body) : (state.points ?? { points: [] })));
  if (kind === 'opener') return say(body.model, state.opener ?? 'NOTHING');
  if (kind === 'writer') return say(body.model, JSON.stringify(state.writer));
  if (kind === 'search') return call(body.model, 'report_jobs', state.report);
  if (kind === 'review') return say(body.model, JSON.stringify({ operations: [{ action: 'add', id: '', kind: 'journal', text: 'Reviewed directly.' }] }));
  const next = script.shift() ?? text('Pretend reply.');
  return next(body);
};
