import { isDay } from '../../src/core/items.ts';
import { addEntry, balanceSheet, categorizeOpen, createAccount, overview, removeEntry, transactions } from '../ledger.ts';
import { amount, monthName } from '../../src/core/money.ts';
import { activity, clip } from '../activity.ts';
import { PARTS } from '../../src/core/sections.ts';
import { type Outcome, type Row, type Ability, type Tool, problem, text } from './kit.ts';

/* Taking back money the assistant recorded deletes that one record. */
activity.undoable('money-recorded', ({ id }) => removeEntry(String(id)));

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const tools: Tool[] = [
  {
    name: 'get_finances',
    description:
      "Look at the user's money as recorded in their expense tracker: the balance of each account, net worth, income and spending for one month and the month before it, and that month's spending by category. Call it whenever the user asks how much they have, what they spent or earned, or where their money went. Amounts come back in US dollars with the exchange rates alongside, so convert when the user thinks in another currency.",
    input_schema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'The month to report as YYYY-MM. Leave out for the current month.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'find_transactions',
    description:
      "List individual transactions from the user's expense tracker, newest first. Use it to answer questions about specific spending, such as what they paid a merchant or what they bought last week, and to find the id of an entry you recorded when the user wants it removed. Leave out the filters you don't need.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Words to look for in the description, merchant, other party or notes.' },
        month: { type: 'string', description: 'YYYY-MM to limit the search to one month.' },
        category: { type: 'string', description: "A category name, or 'Uncategorized'." },
        limit: { type: 'integer', description: 'How many to return, at most 50. 15 when left out.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'record_money',
    description:
      "Record money the user spent or received in their expense tracker. Call it when the user tells you about a payment or income, such as 'I spent 200 pounds on groceries' or 'I got paid 500 dollars', including when they mention it in passing. It writes to cash and wallet accounts only; accounts filled from bank statements are refused, because the statement will bring the same payment in later. If the result says to ask the user something, ask it and call again with the answer.",
    input_schema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['expense', 'income'] },
        amount: { type: 'number', description: 'The amount as a positive number.' },
        currency: {
          type: 'string',
          description: "Three-letter code of the currency the user named, such as EGP, USD or ILS. In Egypt 'pounds' means EGP. Leave out when they named none, which uses the account's currency.",
        },
        description: { type: 'string', description: "What it was for, short, such as 'Groceries at Carrefour'." },
        account: { type: 'string', description: 'The account name when the user named one; otherwise leave it out.' },
        category: { type: 'string', description: 'A category name when it is obvious or the user gave one, otherwise leave it out to let the saved rules decide.' },
        date: { type: 'string', description: 'YYYY-MM-DD when it was not today; otherwise leave it out.' },
      },
      required: ['direction', 'amount', 'description'],
      additionalProperties: false,
    },
  },
  {
    name: 'categorize_transactions',
    description:
      "Sort the user's uncategorised transactions into their spending categories. An AI categoriser reads each one and files it where it is confident, leaving the rest blank, and never changes a category that is already set. Call it when the user asks to categorise or tidy their transactions, or when a finance answer would be poor because most spending is uncategorised and the user wants the breakdown. Afterwards call get_finances again for the new breakdown.",
    input_schema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM to limit it to one month. Leave out for every uncategorised transaction.' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'create_money_account',
    description:
      "Create an account in the user's expense tracker for money that has no bank statement: cash in hand, a mobile wallet such as Vodafone Cash, or similar. Unlike recording, this needs the user's say-so first: call it only after they have agreed and told you the currency, and ask how much is in it right now so the balance starts out right.",
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "What to call it, such as 'Cash' or 'Vodafone Cash'." },
        type: { type: 'string', enum: ['cash', 'vodafone', 'other'], description: "'vodafone' for a Vodafone Cash wallet." },
        currency: { type: 'string', description: 'Three-letter code, such as EGP.' },
        balance: { type: 'number', description: 'How much is in it today. Leave out if the user does not know.' },
      },
      required: ['name', 'type', 'currency'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_money_record',
    description:
      'Delete a transaction you recorded earlier with record_money, identified by its id, for example when the user says you got it wrong. Transactions that came from bank statements or that the user entered in the app cannot be deleted this way.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

async function run(name: string, args: Record<string, unknown>): Promise<Outcome | undefined> {
  if (name === 'get_finances') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM, or null.');
    return { content: JSON.stringify(await overview(text(args.month))) };
  }

  if (name === 'find_transactions') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM, or null.');
    const found = await transactions({
      text: text(args.text),
      month: text(args.month),
      category: text(args.category),
      limit: typeof args.limit === 'number' ? args.limit : undefined,
    });
    return { content: found.length ? JSON.stringify(found) : 'No transactions match.' };
  }

  if (name === 'record_money') {
    const description = text(args.description);
    if (args.direction !== 'expense' && args.direction !== 'income') return problem("direction must be 'expense' or 'income'.");
    if (typeof args.amount !== 'number' || !Number.isFinite(args.amount) || args.amount <= 0) return problem('amount must be a positive number.');
    if (!description) return problem('description must say what the money was for.');
    if (args.currency != null && !/^[A-Za-z]{3}$/.test(String(args.currency))) return problem('currency must be a three-letter code, or null.');
    if (args.date != null && !isDay(args.date)) return problem('date must be YYYY-MM-DD, or null.');
    const recorded = await addEntry({
      direction: args.direction,
      amount: args.amount,
      currency: text(args.currency),
      description,
      account: text(args.account),
      category: text(args.category),
      date: text(args.date),
    });
    activity.note({
      area: 'money',
      text: `Recorded ${args.direction === 'expense' ? 'an expense' : 'income'} of ${Math.abs(recorded.amount)} ${recorded.currency} in ${recorded.account}: "${clip(description, 80)}"`,
      undo: { how: 'money-recorded', id: recorded.id },
    });
    return { content: JSON.stringify(recorded) };
  }

  if (name === 'categorize_transactions') {
    if (args.month != null && !MONTH.test(String(args.month))) return problem('month must be YYYY-MM.');
    const sorted = await categorizeOpen(text(args.month));
    if (sorted.categorized > 0) activity.note({ area: 'money', text: `Gave ${sorted.categorized} transaction${sorted.categorized === 1 ? '' : 's'} a category` });
    return { content: JSON.stringify(sorted) };
  }

  if (name === 'create_money_account') {
    const label = text(args.name);
    if (!label) return problem('name must not be empty.');
    if (args.type !== 'cash' && args.type !== 'vodafone' && args.type !== 'other') return problem("type must be 'cash', 'vodafone' or 'other'.");
    if (!/^[A-Za-z]{3}$/.test(String(args.currency))) return problem('currency must be a three-letter code.');
    if (args.balance != null && (typeof args.balance !== 'number' || !Number.isFinite(args.balance))) return problem('balance must be a number.');
    const created = await createAccount({ name: label, type: args.type, currency: String(args.currency), balance: args.balance ?? undefined });
    activity.note({ area: 'money', text: `Created the money account ${created.account} (${created.currency})` });
    return { content: JSON.stringify(created) };
  }

  if (name === 'remove_money_record') {
    const removed = await removeEntry(String(args.id));
    activity.note({ area: 'money', text: `Deleted the money record "${clip(removed.description, 80)}" (${removed.amount} ${removed.currency})` });
    return { content: `Deleted ${JSON.stringify(removed)}.` };
  }

  return undefined;
}

async function balancesRows(): Promise<Row[]> {
  /* The two parts are always there to point at; what is said of each needs the expense tracker. */
  const sheet = await balanceSheet().catch(() => null);
  const none = 'The expense tracker could not be read just now, so there are no figures to give.';
  return [
    {
      id: PARTS.balances[0].id,
      name: 'the accounts',
      about: sheet ? clip(`Accounts. ${amount(sheet.netWorth, 'USD')} all together. ${sheet.accounts.map((account) => `${account.name}: ${amount(account.balance, account.currency)}`).join('; ')}.`, 500) : none,
    },
    {
      id: PARTS.balances[1].id,
      name: 'this month',
      about: sheet
        ? clip(`${monthName(sheet.month.key)}. ${amount(sheet.month.income, 'USD')} came in and ${amount(sheet.month.spent, 'USD')} was spent${sheet.month.byCategory.length ? `, most of it on ${sheet.month.byCategory.slice(0, 3).map((row) => `${row.category} (${amount(row.spent, 'USD')})`).join(', ')}` : ''}. The month before: ${amount(sheet.previous.income, 'USD')} in, ${amount(sheet.previous.spent, 'USD')} spent.`, 500)
        : none,
    },
  ];
}

/** The user's money: balances, transactions, what is recorded by hand or from a receipt. */
export const financesAbility: Ability = {
  id: 'finances',
  tools,
  run,
  reads: ['get_finances', 'find_transactions'],
  working: (name) => (name === 'categorize_transactions' ? 'Sorting your transactions…' : name === 'get_finances' || name === 'find_transactions' ? 'Looking at your finances…' : null),
  instructions: [
    `The user's finances live in their expense tracker, which you reach through tools: you can look up balances, spending, income and individual transactions, and you can record money they tell you they spent or received. Record those the same way you record tasks, without asking first, and say the amount, the account and the category back so a mishearing gets caught. Whatever you record or import is categorised automatically, and you can sort older uncategorised transactions on request. Entries go into cash and wallet accounts; card and bank accounts fill themselves from statements, which the user can send you as a file. The user is in Egypt and thinks in Egyptian pounds, dollars and shekels, so say amounts in the currency they used or asked about, rounded the way a person would say them. Never state a figure you did not get from a tool in this conversation.`,
    `The user can send you a receipt to record: a photo on Telegram with the word receipt under it or marked as one with a button, which reaches you as a message starting "[receipt photo]", or a picture or file attached on the screen or sent as a file with words asking for it to be recorded. Read from it the total that was paid, the currency, the shop or whoever was paid, and the date, and record it with record_money as one expense: the total, not each line; a description that names the shop and, in a word or two, what was bought; the date printed on it when that is not today. Then say back the amount, the shop, the date and the account in one sentence, so that a misreading is caught at once. Record only what you can read. When the total or the currency cannot be made out, or it is unclear which of two figures was paid, ask about that one thing instead of guessing, and record nothing until it is answered. A currency that is not printed is the one of the country the receipt is plainly from, and otherwise the user's usual one. When what was sent turns out not to be a receipt, say what it is and record nothing. A picture that came with no word about recording it is not recorded: say what it shows and ask. The same receipt sent twice is recorded once: when it is one you have already recorded in this conversation, say so instead.`,
  ],
  rows: { balances: balancesRows },
};
