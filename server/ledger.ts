import { randomUUID } from 'node:crypto';
import { dayKey } from '../src/core/items.ts';
import type { BalanceSheet } from '../src/core/money.ts';
import { ASSISTANT_NAME } from '../src/config.ts';
import { check, cloud, missingCloudSettings, type Cloud } from './cloud.ts';
import { freshRates, type RateStore } from './rates.ts';
import { tracker, type Account, type Category, type ParsedStatement, type RateRow, type Rule, type Tracker } from './tracker.ts';

/**
 * The user's money, as recorded by the expense tracker app in the same
 * Supabase project. Reads follow that app's rules (USD as the base currency,
 * transfers between own accounts left out of income and spending), and
 * statements go through that app's own parsers and duplicate checks.
 */

/** Marks transactions this assistant entered, which are the only ones it may delete. */
const OWN = 'companion|';
/** Accounts filled from bank statements; entering rows by hand there would double count. */
const STATEMENT_SOURCES = ['nsave', 'bop'];
const SOURCE_LABEL: Record<string, string> = { nsave: 'nsave', bop: 'Bank of Palestine' };

export class LedgerError extends Error {}

interface Tx {
  id: string;
  account_id: string;
  date: string;
  amount: number;
  currency: string;
  balance_after: number | null;
  created_at: string;
  category_id: string | null;
  transfer_id: string | null;
}

const cents = (value: number) => Math.round(value * 100) / 100;
const monthOf = (day: string) => day.slice(0, 7);

async function open(): Promise<{ db: Cloud; lib: Tracker }> {
  const db = await cloud();
  if (!db) {
    throw new LedgerError(
      `Finances are not connected yet. The companion's .env file still needs: ${missingCloudSettings().join(', ')}.`,
    );
  }
  return { db, lib: await tracker() };
}

/** Every row of a query, 1000 at a time, which is the most Supabase returns at once. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const batch = check(await page(from, from + 999)) as T[];
    rows.push(...batch);
    if (batch.length < 1000) return rows;
  }
}

const accountsOf = async (db: Cloud) => check(await db.from('accounts').select('*').order('created_at')) as Account[];
const categoriesOf = async (db: Cloud) =>
  check(await db.from('categories').select('id, name, is_transfer').order('sort_order')) as Category[];

/** Where a rate came from, in words the model can pass on. */
const RATE_FROM: Record<RateRow['source'], string> = {
  manual: 'entered by hand in the expense tracker',
  api: 'the live rate',
  derived: 'worked out from a bank statement row, so it may be well off',
};

/**
 * Units of each currency per one US dollar, chosen the way the expense
 * tracker chooses them, and where each came from. The day's live rates are
 * fetched first when they are not stored yet; `also` names currencies an
 * answer needs beyond those of the user's accounts.
 */
export async function ratesOf(db: Cloud, lib: Tracker, also: string[] = []) {
  const stored = check(
    await db.from('exchange_rates').select('*').order('date', { ascending: false }).limit(1000),
  ) as RateRow[];
  const store: RateStore = {
    currencies: async () => (await accountsOf(db)).filter((account) => account.is_active).map((account) => account.currency),
    async save(rows) {
      check(await db.from('exchange_rates').upsert(rows, { onConflict: 'user_id,date,quote,source' }));
    },
  };
  const table: Record<string, number> = { USD: 1 };
  const from: Record<string, string> = {};
  for (const chosen of Object.values(lib.pickRates(await freshRates(stored, store, also)))) {
    table[chosen.quote] = chosen.rate;
    from[chosen.quote] = `${RATE_FROM[chosen.source]}, dated ${chosen.date}`;
  }
  return { table, from };
}

interface Sortable {
  description: string;
  merchant?: string | null;
  kind?: string;
  amount: number;
  currency: string;
}

/** Rows that look the same to the model share one answer. */
const lookKey = (tx: Sortable) => [tx.kind ?? '', tx.amount > 0 ? '+' : '-', tx.merchant ?? '', tx.description].join('|');

/**
 * The second layer of categorisation, after the user's rules: the expense
 * tracker's `categorize` function, which asks Claude to pick one of the
 * user's own categories or leave the row blank. Returns lookKey -> category
 * id. Never throws: without it, rows simply stay uncategorised.
 */
async function aiCategories(db: Cloud, txs: Sortable[], categories: Category[]): Promise<Map<string, string>> {
  const picks = new Map<string, string>();
  const offered = categories.filter((category) => !/^uncategori[sz]ed$/i.test(category.name.trim()));
  const unique = [...new Map(txs.map((tx) => [lookKey(tx), tx])).entries()];
  if (offered.length === 0 || unique.length === 0) return picks;
  try {
    /* What the user already categorised, so the model follows their habits. */
    const names = new Map(offered.map((category) => [category.id, category.name]));
    const earlier = check(
      await db
        .from('transactions')
        .select('description, merchant, category_id')
        .not('category_id', 'is', null)
        .order('date', { ascending: false })
        .limit(300),
    ) as { description: string; merchant: string | null; category_id: string }[];
    const examples = [...new Map(earlier.map((row) => [row.merchant || row.description, names.get(row.category_id)])).entries()]
      .filter(([, category]) => category)
      .slice(0, 60)
      .map(([description, category]) => ({ description, category }));

    const ids = new Map(offered.map((category) => [category.name, category.id]));
    for (let at = 0; at < unique.length; at += 80) {
      const { data, error } = await db.functions.invoke('categorize', {
        body: {
          categories: offered.map((category) => category.name),
          examples,
          transactions: unique.slice(at, at + 80).map(([id, tx]) => ({
            id,
            description: tx.description,
            merchant: tx.merchant ?? null,
            kind: tx.kind,
            amount: tx.amount,
            currency: tx.currency,
          })),
        },
      });
      if (error) throw error;
      for (const result of (data as { results: { id: string; category: string | null }[] }).results) {
        const id = result.category ? ids.get(result.category) : undefined;
        if (id) picks.set(result.id, id);
      }
    }
  } catch (error) {
    console.error('[ledger] AI categorisation unavailable:', error instanceof Error ? error.message : error);
  }
  return picks;
}

/** Give the uncategorised transactions of one month (or of all time) a category, where the AI is confident of one. */
export async function categorizeOpen(month?: string) {
  const { db } = await open();
  const categories = await categoriesOf(db);
  const rows = await all<Sortable & { id: string }>((from, to) => {
    let query = db
      .from('transactions')
      .select('id, description, merchant, kind, amount, currency')
      .is('category_id', null)
      .is('transfer_id', null);
    if (month) {
      const [year, index] = month.split('-').map(Number);
      query = query.gte('date', `${month}-01`).lt('date', dayKey(new Date(year, index, 1)));
    }
    return query.order('date').order('id').range(from, to);
  });
  if (rows.length === 0) return { uncategorized: 0, categorized: 0, by_category: {} };

  const picks = await aiCategories(db, rows, categories);
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const id = picks.get(lookKey(row));
    if (id) groups.set(id, [...(groups.get(id) ?? []), row.id]);
  }
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const tally: Record<string, number> = {};
  let categorized = 0;
  for (const [categoryId, ids] of groups) {
    for (let at = 0; at < ids.length; at += 100) {
      check(await db.from('transactions').update({ category_id: categoryId }).in('id', ids.slice(at, at + 100)).is('category_id', null));
    }
    tally[names.get(categoryId) ?? 'Unknown'] = ids.length;
    categorized += ids.length;
  }
  return { uncategorized: rows.length, categorized, left_blank: rows.length - categorized, by_category: tally };
}

/** Balances, net worth, and income and spending by month, all in US dollars. */
export async function overview(month = monthOf(dayKey())) {
  const { db, lib } = await open();
  const [accounts, categories, { table: rates, from: ratesFrom }, txs] = await Promise.all([
    accountsOf(db),
    categoriesOf(db),
    ratesOf(db, lib),
    all<Tx>((from, to) =>
      db
        .from('transactions')
        .select('id, account_id, date, amount, currency, balance_after, created_at, category_id, transfer_id')
        .order('date')
        .order('id')
        .range(from, to),
    ),
  ]);
  const usd = (amount: number, currency: string) => (currency === 'USD' ? amount : amount / (rates[currency] ?? Number.NaN));

  const active = accounts.filter((account) => account.is_active);
  const balances = active.map((account) => {
    const { balance, asOf } = lib.computeBalance(account, txs);
    return { account: account.name, currency: account.currency, balance, as_of: asOf, in_usd: cents(usd(balance, account.currency)) };
  });

  const previous = monthBefore(month);
  const totals = { [month]: { income: 0, spent: 0 }, [previous]: { income: 0, spent: 0 } };
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const byCategory = new Map<string, number>();
  for (const tx of txs) {
    const bucket = totals[monthOf(tx.date)];
    if (!bucket || tx.transfer_id) continue;
    const value = usd(Number(tx.amount), tx.currency);
    if (!Number.isFinite(value)) continue;
    if (value > 0) bucket.income += value;
    else bucket.spent -= value;
    if (value < 0 && monthOf(tx.date) === month) {
      const name = tx.category_id ? names.get(tx.category_id) ?? 'Unknown' : 'Uncategorized';
      byCategory.set(name, (byCategory.get(name) ?? 0) - value);
    }
  }
  const round = (bucket: { income: number; spent: number }) => ({ income: cents(bucket.income), spent: cents(bucket.spent) });

  return {
    all_amounts_in: 'USD unless a currency is given',
    units_per_usd: rates,
    rates_from: ratesFrom,
    currencies_without_a_rate: [...new Set(active.map((account) => account.currency))].filter((currency) => !rates[currency]),
    accounts: balances,
    net_worth: cents(balances.reduce((sum, row) => sum + (Number.isFinite(row.in_usd) ? row.in_usd : 0), 0)),
    [`month_${month}`]: {
      ...round(totals[month]),
      spent_by_category: [...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([category, spent]) => ({ category, spent: cents(spent) })),
    },
    [`month_${previous}`]: round(totals[previous]),
    note: 'Income and spending leave out transfers between the user\'s own accounts.',
  };
}

/** The month before a month: "2026-01" gives "2025-12". */
export const monthBefore = (month: string) => monthOf(dayKey(new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)));

/** The overview of one month, as the model is given it, in the shape the Balances screen shows. */
export function sheetFrom(all: Record<string, unknown>, month: string): BalanceSheet {
  const previous = monthBefore(month);
  const accounts = all.accounts as { account: string; currency: string; balance: number; as_of: string | null; in_usd: number | null }[];
  const now = all[`month_${month}`] as { income: number; spent: number; spent_by_category: { category: string; spent: number }[] };
  const before = all[`month_${previous}`] as { income: number; spent: number };
  return {
    accounts: accounts.map((row) => ({ name: row.account, currency: row.currency, balance: cents(row.balance), asOf: row.as_of ?? null, inUsd: typeof row.in_usd === 'number' && Number.isFinite(row.in_usd) ? row.in_usd : null })),
    netWorth: all.net_worth as number,
    month: { key: month, income: now.income, spent: now.spent, byCategory: now.spent_by_category },
    previous: { key: previous, income: before.income, spent: before.spent },
    ratesFrom: all.rates_from as Record<string, string>,
    unpriced: all.currencies_without_a_rate as string[],
  };
}

/** What the Balances screen shows: every account with what it holds, and this month beside the last. */
export async function balanceSheet(): Promise<BalanceSheet> {
  const month = monthOf(dayKey());
  return sheetFrom((await overview(month)) as Record<string, unknown>, month);
}

export interface Search {
  text?: string;
  month?: string;
  category?: string;
  limit?: number;
}

/** Recorded transactions, newest first. */
export async function transactions({ text, month, category, limit = 15 }: Search) {
  const { db } = await open();
  const [accounts, categories] = await Promise.all([accountsOf(db), categoriesOf(db)]);
  let query = db
    .from('transactions')
    .select('id, account_id, date, description, merchant, amount, currency, original_amount, original_currency, kind, category_id, external_id');
  if (month) {
    const [year, index] = month.split('-').map(Number);
    query = query.gte('date', `${month}-01`).lt('date', dayKey(new Date(year, index, 1)));
  }
  if (category) {
    if (/^uncategori[sz]ed$/i.test(category.trim())) query = query.is('category_id', null);
    else {
      const found = pickCategory(categories, category);
      if (!found) throw new LedgerError(`No category is called "${category}". The categories are: ${categories.map((c) => c.name).join(', ')}.`);
      query = query.eq('category_id', found.id);
    }
  }
  /* Strip the characters that have a meaning in the filter syntax. */
  const safe = text?.replace(/[%,()*\\]/g, ' ').trim();
  if (safe) query = query.or(`description.ilike.*${safe}*,merchant.ilike.*${safe}*,counterparty.ilike.*${safe}*,notes.ilike.*${safe}*`);

  const rows = check(
    await query.order('date', { ascending: false }).order('created_at', { ascending: false }).limit(Math.min(Math.max(limit, 1), 50)),
  ) as Record<string, unknown>[];
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    description: row.merchant || row.description,
    amount: row.amount,
    currency: row.currency,
    ...(row.original_amount != null && { originally: `${row.original_amount} ${row.original_currency ?? ''}`.trim() }),
    account: accountNames.get(row.account_id as string),
    category: row.category_id ? categoryNames.get(row.category_id as string) : null,
    kind: row.kind,
    entered_by_you: String(row.external_id).startsWith(OWN),
  }));
}

function pickCategory(categories: Category[], name: string) {
  const wanted = name.trim().toLowerCase();
  return (
    categories.find((category) => category.name.toLowerCase() === wanted) ??
    categories.find((category) => category.name.toLowerCase().includes(wanted) || wanted.includes(category.name.toLowerCase()))
  );
}

export interface Entry {
  direction: 'expense' | 'income';
  /** Positive, in `currency`. */
  amount: number;
  /** Defaults to the account's currency. */
  currency?: string;
  description: string;
  account?: string;
  category?: string;
  /** YYYY-MM-DD; defaults to today. */
  date?: string;
}

/** Record money spent or received by hand, in an account that is not filled from statements. */
export async function addEntry(entry: Entry) {
  const { db, lib } = await open();
  const [accounts, categories] = await Promise.all([accountsOf(db), categoriesOf(db)]);
  const active = accounts.filter((account) => account.is_active);
  const manual = active.filter((account) => !STATEMENT_SOURCES.includes(account.source));
  const describe = (list: Account[]) => list.map((account) => `${account.name} (${account.currency})`).join(', ') || 'none';
  const currency = entry.currency?.toUpperCase();

  let account: Account | undefined;
  if (entry.account) {
    const wanted = entry.account.trim().toLowerCase();
    account =
      active.find((candidate) => candidate.name.toLowerCase() === wanted) ??
      active.find((candidate) => candidate.name.toLowerCase().includes(wanted) || candidate.source === wanted);
    if (!account) throw new LedgerError(`No account is called "${entry.account}". Accounts that take entries by hand: ${describe(manual)}.`);
    if (STATEMENT_SOURCES.includes(account.source)) {
      throw new LedgerError(
        `${account.name} is filled from bank statements, so an entry made by hand would be counted twice once the statement is imported. Accounts that take entries by hand: ${describe(manual)}.`,
      );
    }
  } else {
    const fitting = currency ? manual.filter((candidate) => candidate.currency === currency) : manual;
    const candidates = fitting.length > 0 ? fitting : manual;
    if (candidates.length !== 1) {
      throw new LedgerError(
        candidates.length === 0
          ? 'There is no cash or wallet account to record this in yet. Ask the user whether you should create one, what to call it, its currency and how much is in it right now, then call create_money_account and record this again.'
          : `Ask the user which account this belongs to: ${describe(candidates)}.`,
      );
    }
    account = candidates[0];
  }

  let amount = Math.abs(entry.amount);
  let original: { original_amount: number; original_currency: string } | undefined;
  if (currency && currency !== account.currency) {
    const { table: rates } = await ratesOf(db, lib, [currency, account.currency]);
    if (!rates[currency] || !rates[account.currency]) {
      throw new LedgerError(`There is no exchange rate to convert ${currency} into ${account.currency}. Ask for the amount in ${account.currency}.`);
    }
    original = { original_amount: amount, original_currency: currency };
    amount = (amount / rates[currency]) * rates[account.currency];
  }
  amount = cents(entry.direction === 'expense' ? -amount : amount);

  let category = entry.category ? pickCategory(categories, entry.category) : undefined;
  if (entry.category && !category) {
    throw new LedgerError(`No category is called "${entry.category}". The categories are: ${categories.map((c) => c.name).join(', ')}.`);
  }
  if (!category) {
    const rules = check(await db.from('category_rules').select('*')) as Rule[];
    const probe = { description: entry.description, kind: entry.direction === 'expense' ? 'purchase' : 'deposit', amount, currency: account.currency };
    const id =
      lib.categorize({ description: entry.description }, lib.compileRules(rules).compiled) ??
      (await aiCategories(db, [probe], categories)).get(lookKey(probe));
    category = categories.find((candidate) => candidate.id === id);
  }

  const row = check(
    await db
      .from('transactions')
      .insert({
        account_id: account.id,
        date: entry.date ?? dayKey(),
        description: entry.description,
        raw_description: entry.description,
        amount,
        currency: account.currency,
        ...original,
        external_id: `${OWN}${randomUUID()}`,
        kind: entry.direction === 'expense' ? 'purchase' : 'deposit',
        category_id: category?.id ?? null,
        notes: `Recorded by ${ASSISTANT_NAME}`,
      })
      .select('id, date')
      .single(),
  ) as { id: string; date: string };

  return {
    id: row.id,
    date: row.date,
    account: account.name,
    amount,
    currency: account.currency,
    ...(original && { converted_from: `${original.original_amount} ${original.original_currency}` }),
    category: category?.name ?? null,
  };
}

/** Create an account whose entries are made by hand: cash, a mobile wallet, or anything else without statements. */
export async function createAccount(input: { name: string; type: 'cash' | 'vodafone' | 'other'; currency: string; balance?: number }) {
  const { db } = await open();
  const existing = (await accountsOf(db)).find((account) => account.name.toLowerCase() === input.name.toLowerCase());
  if (existing) throw new LedgerError(`There is already an account called ${existing.name} (${existing.currency}).`);
  const account = check(
    await db
      .from('accounts')
      .insert({
        name: input.name,
        source: input.type,
        currency: input.currency.toUpperCase(),
        manual_balance: input.balance ?? null,
        manual_balance_at: input.balance === undefined ? null : dayKey(),
      })
      .select()
      .single(),
  ) as Account;
  return { account: account.name, currency: account.currency, starting_balance: account.manual_balance };
}

/** Delete a transaction, but only one this assistant entered itself. */
export async function removeEntry(id: string) {
  const { db } = await open();
  const removed = check(
    await db.from('transactions').delete().eq('id', id).like('external_id', `${OWN}%`).select('description, amount, currency'),
  ) as { description: string; amount: number; currency: string }[];
  if (removed.length === 0) {
    throw new LedgerError('Nothing was deleted. Either that id does not exist, or the transaction came from a statement or the app, and only entries you recorded yourself can be deleted.');
  }
  return removed[0];
}

export interface Imported {
  bank: string;
  account: string;
  createdAccount: boolean;
  period: string;
  added: number;
  /** How many of the added rows got a category, from the rules or the AI. */
  categorized: number;
  duplicates: number;
  closingBalance?: string;
  warnings: string[];
  possibleTransfers: number;
}

/**
 * Whether a file is a bank statement the expense tracker can read, judged by
 * that app's own parsers. False when its code cannot be loaded at all.
 */
export async function isStatement(fileName: string, bytes: ArrayBuffer): Promise<boolean> {
  try {
    return (await (await tracker()).detectParser(fileName, bytes.slice(0))) !== null;
  } catch {
    return false;
  }
}

/**
 * Import a bank statement file the way the expense tracker's Import page
 * does: refuse a file already imported, skip rows already present, apply
 * the category rules and then the AI to what they leave, and store the exchange rates the statement implies.
 */
export async function importStatement(fileName: string, bytes: ArrayBuffer): Promise<Imported> {
  const { db, lib } = await open();
  const hash = await lib.sha256Hex(bytes);
  const prior = check(await db.from('imports').select('file_name, created_at, row_count').eq('file_hash', hash)) as {
    file_name: string;
    created_at: string;
    row_count: number;
  }[];
  if (prior.length > 0) {
    throw new LedgerError(`This exact file was already imported on ${prior[0].created_at.slice(0, 10)} (${prior[0].row_count} rows).`);
  }

  let parsed: ParsedStatement;
  try {
    /* The PDF reader may take the buffer for itself, so hand it a copy. */
    parsed = await lib.parseStatement(fileName, bytes.slice(0));
  } catch (error) {
    throw new LedgerError(
      /unrecognised/i.test(String(error))
        ? "I don't recognise this as a statement. I can read nsave PDFs and Bank of Palestine Excel or PDF statements."
        : `I couldn't read this statement: ${error instanceof Error ? error.message : error}`,
    );
  }

  const accounts = (await accountsOf(db)).filter((account) => account.source === parsed.source);
  let account =
    (parsed.accountIdentifier && accounts.find((candidate) => candidate.account_identifier === parsed.accountIdentifier)) ||
    (accounts.length === 1 ? accounts[0] : undefined);
  let createdAccount = false;
  if (!account && accounts.length > 1) {
    throw new LedgerError(
      `You have ${accounts.length} ${SOURCE_LABEL[parsed.source]} accounts and this statement doesn't say which one it belongs to. Import it from the expense tracker's Import page, where you can choose.`,
    );
  }
  if (!account) {
    account = check(
      await db
        .from('accounts')
        .insert({
          name: `${SOURCE_LABEL[parsed.source]} ${parsed.accountCurrency}`,
          source: parsed.source,
          currency: parsed.accountCurrency,
          account_identifier: parsed.accountIdentifier ?? null,
        })
        .select()
        .single(),
    ) as Account;
    createdAccount = true;
  }

  const ids = [...new Set(parsed.transactions.map((tx) => tx.externalId))];
  const existing = new Set<string>();
  for (let at = 0; at < ids.length; at += 100) {
    const found = check(
      await db.from('transactions').select('external_id').eq('account_id', account.id).in('external_id', ids.slice(at, at + 100)),
    ) as { external_id: string }[];
    for (const row of found) existing.add(row.external_id);
  }

  const rules = check(await db.from('category_rules').select('*')) as Rule[];
  const { compiled } = lib.compileRules(rules);
  const importId = randomUUID();
  const currency3 = (value?: string) => (value && /^[A-Za-z]{3}$/.test(value.trim()) ? value.trim().toUpperCase() : null);
  const fresh = parsed.transactions.filter((tx) => !existing.has(tx.externalId) && (existing.add(tx.externalId), true));
  const byRule = (tx: ParsedStatement['transactions'][number]) =>
    lib.categorize({ description: tx.description, merchant: tx.merchant }, compiled);
  const byAi = await aiCategories(db, fresh.filter((tx) => byRule(tx) === null), await categoriesOf(db));
  const rows = fresh
    .map((tx) => ({
      account_id: account.id,
      import_id: importId,
      date: tx.date,
      posted_date: tx.postedDate ?? null,
      description: tx.description,
      raw_description: tx.rawDescription,
      amount: tx.amount,
      currency: tx.currency,
      balance_after: tx.balanceAfter ?? null,
      original_amount: tx.originalAmount ?? null,
      original_currency: currency3(tx.originalCurrency),
      reference: tx.reference ?? null,
      external_id: tx.externalId,
      kind: tx.kind,
      counterparty: tx.counterparty ?? null,
      merchant: tx.merchant ?? null,
      category_id: byRule(tx) ?? byAi.get(lookKey(tx)) ?? null,
    }));
  const duplicates = parsed.transactions.length - rows.length;

  check(
    await db.from('imports').insert({
      id: importId,
      account_id: account.id,
      source: parsed.source,
      file_name: fileName,
      file_hash: hash,
      period_start: parsed.periodStart ?? null,
      period_end: parsed.periodEnd ?? null,
      opening_balance: parsed.openingBalance ?? null,
      closing_balance: parsed.closingBalance ?? null,
      row_count: rows.length,
      skipped_count: duplicates,
    }),
  );
  type Inserted = { id: string; account_id: string; date: string; amount: number; transfer_id: string | null };
  let inserted: Inserted[] = [];
  if (rows.length > 0) {
    const result = await db.from('transactions').upsert(rows, { onConflict: 'account_id,external_id', ignoreDuplicates: true }).select();
    if (result.error) {
      /* Remove the import record so the same file can be tried again. */
      await db.from('imports').delete().eq('id', importId);
      throw new Error(result.error.message);
    }
    inserted = (result.data ?? []) as Inserted[];
  }

  /* What follows is bookkeeping around rows that are already safely stored. */
  let possibleTransfers = 0;
  try {
    const derived = impliedEgpRates(parsed);
    if (derived.length > 0) {
      check(await db.from('exchange_rates').upsert(derived, { onConflict: 'user_id,date,quote,source' }));
    }
    if (inserted.length > 0) {
      const dates = inserted.map((tx) => tx.date).sort();
      const shift = (day: string, by: number) => dayKey(new Date(Date.parse(`${day}T12:00`) + by * 86_400_000));
      const pool = await all<Inserted>((from, to) =>
        db
          .from('transactions')
          .select('id, account_id, date, amount, transfer_id')
          .is('transfer_id', null)
          .gte('date', shift(dates[0], -3))
          .lte('date', shift(dates.at(-1)!, 3))
          .order('date')
          .order('id')
          .range(from, to),
      );
      possibleTransfers = lib.suggestTransfers(inserted, pool).length;
    }
  } catch (error) {
    console.error('[ledger] after import:', error);
  }

  return {
    bank: SOURCE_LABEL[parsed.source],
    account: account.name,
    createdAccount,
    period: `${parsed.periodStart ?? '?'} to ${parsed.periodEnd ?? '?'}`,
    added: inserted.length,
    categorized: rows.filter((row) => row.category_id).length,
    duplicates,
    closingBalance: parsed.closingBalance === undefined ? undefined : `${parsed.closingBalance.toFixed(2)} ${parsed.accountCurrency}`,
    warnings: parsed.warnings,
    possibleTransfers,
  };
}

/** Pounds per dollar implied by card rows charged in EGP: the median of each day's rows. */
function impliedEgpRates(parsed: ParsedStatement) {
  const byDate = new Map<string, number[]>();
  for (const tx of parsed.transactions) {
    const dollars = Math.abs(tx.amount);
    const pounds = Math.abs(tx.originalAmount ?? 0);
    if (tx.originalCurrency?.trim().toUpperCase() !== 'EGP' || !dollars || !pounds) continue;
    byDate.set(tx.date, [...(byDate.get(tx.date) ?? []), pounds / dollars]);
  }
  return [...byDate.entries()].map(([date, list]) => {
    const sorted = list.sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { date, base: 'USD', quote: 'EGP', rate: Math.round(median * 1e6) / 1e6, source: 'derived' };
  });
}
