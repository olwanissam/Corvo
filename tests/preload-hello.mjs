/* The pretend model for the public door. Nothing leaves the machine: every other address fails. Each request body is appended to HELLO_SEEN. */
import { appendFileSync } from 'node:fs';

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const message = (model, content, stop_reason) => json({ id: 'msg_fake', type: 'message', role: 'assistant', model, content, stop_reason, stop_sequence: null, usage: { input_tokens: 2000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
const text = (model, words) => message(model, [{ type: 'text', text: words }], 'end_turn');
const tool = (model, name, input) => message(model, [{ type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2, 10), name, input }], 'tool_use');

const began = new Map();
globalThis.fetch = async (url, init) => {
  const address = String(url?.url ?? url);
  if (!address.startsWith('https://api.anthropic.com/v1/messages')) throw new Error('blocked in tests: ' + address);
  const body = JSON.parse(init.body);
  const headers = init.headers instanceof Headers ? init.headers : new Headers(init.headers);
  appendFileSync(process.env.HELLO_SEEN, JSON.stringify({ key: headers.get('x-api-key') ?? (/^Bearer (door-key|main-key)$/.exec(headers.get('authorization') ?? '')?.[1] ?? 'something-else'), body }) + '\n');
  /* As the real model does: earlier turns are taken back only under the instructions they were written under. */
  const opening = JSON.stringify(body.messages[0]);
  const rules = JSON.stringify(body.system);
  if (body.messages.length > 1 && began.has(opening) && began.get(opening) !== rules) return json({ type: 'error', error: { type: 'invalid_request_error', message: 'The `system` prompt differs from the one this block was created with.' } }, 400);
  if (!began.has(opening)) began.set(opening, rules);
  const given = body.messages.at(-1).content;
  /* The door heads each message with a line of its own, the time; what the visitor wrote follows it. */
  const last = typeof given === 'string' ? given.replace(/^\[[^\]]*\]\n/, '') : given;
  if (Array.isArray(last)) {
    const result = last.find((block) => block.type === 'tool_result');
    return text(body.model, (result.is_error ? 'Refused: ' : 'Done: ') + result.content);
  }
  if (last === 'boom') return json({ type: 'error', error: { type: 'api_error', message: 'down' } }, 500);
  if (last === 'refuse') return message(body.model, [], 'refusal');
  if (last === 'wordless') return message(body.model, [], 'end_turn');
  const [what, ...rest] = last.split(' ');
  const parts = rest.join(' ').split('|');
  if (what === 'msg') return tool(body.model, 'leave_message', { name: parts[0], contact: parts[1], summary: parts[2], language: 'en' });
  if (what === 'meet') return tool(body.model, 'request_meeting', { name: parts[0], email: parts[1], contact: parts[1], reason: parts[2], timezone: parts[3], times: (parts[4] ?? '').split(',').filter(Boolean) });
  if (what === 'other') return tool(body.model, 'read_file', { path: '/etc/passwd' });
  return text(body.model, 'You said: ' + last);
};
