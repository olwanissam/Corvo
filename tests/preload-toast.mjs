/* The pretend model for the toast checks: "remember <n> <words>" saves n facts to memory in one reply, each of which is a change made out of sight. */
import { script, text, tool } from './fake.mjs';

const NUMBERS = { one: 1, two: 2, four: 4 };
const reply = (body) => {
  const turns = body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text'));
  const said = turns.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).at(-1).replace(/^\[[^\]]*\]\s*/, '');
  const since = body.messages.slice(body.messages.lastIndexOf(turns.at(-1)));
  const made = since.filter((m) => m.role === 'assistant').flatMap((m) => m.content).filter((b) => b.type === 'tool_use').length;
  const asked = /^remember (one|two|four) (.+)$/.exec(said);
  if (asked && made < NUMBERS[asked[1]]) return tool('remember', { kind: 'about', text: `The user ${asked[2]}, fact ${made + 1}.` })(body);
  return text(asked ? 'Noted.' : 'Okay.')(body);
};
for (let i = 0; i < 200; i++) script.push(reply);
