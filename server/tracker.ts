import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * The expense tracker's own code, loaded from its folder next to this
 * project, so statements are parsed and balances are computed by exactly the
 * same logic as in that app. Only its pure modules are used: the parsers and
 * a few helpers. Set EXPENSE_TRACKER_DIR if the app lives somewhere else.
 */

const ROOT = pathToFileURL(
  `${resolve(process.env.EXPENSE_TRACKER_DIR ?? fileURLToPath(new URL('../../expense-tracker', import.meta.url)))}/`,
).href;

export type Currency = string;

export interface ParsedTransaction {
  date: string;
  postedDate?: string;
  description: string;
  rawDescription: string;
  amount: number;
  currency: Currency;
  balanceAfter?: number;
  originalAmount?: number;
  originalCurrency?: string;
  reference?: string;
  externalId: string;
  kind: string;
  counterparty?: string;
  merchant?: string;
}

export interface ParsedStatement {
  source: 'nsave' | 'bop';
  accountCurrency: Currency;
  accountIdentifier?: string;
  periodStart?: string;
  periodEnd?: string;
  openingBalance?: number;
  closingBalance?: number;
  transactions: ParsedTransaction[];
  warnings: string[];
}

export interface Account {
  id: string;
  name: string;
  source: 'nsave' | 'bop' | 'vodafone' | 'cash' | 'other';
  currency: string;
  account_identifier: string | null;
  manual_balance: number | null;
  manual_balance_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  is_transfer: boolean;
}

export interface Rule {
  id: string;
  pattern: string;
  match_type: 'contains' | 'regex';
  category_id: string;
  priority: number;
  created_at: string;
}

export interface RateRow {
  date: string;
  base: string;
  quote: string;
  rate: number;
  source: 'manual' | 'derived' | 'api';
  created_at: string;
}

export interface Tracker {
  /** The parser that recognises a file as a statement, or null when none does. */
  detectParser(fileName: string, bytes: ArrayBuffer): Promise<object | null>;
  parseStatement(fileName: string, bytes: ArrayBuffer): Promise<ParsedStatement>;
  sha256Hex(input: ArrayBuffer): Promise<string>;
  compileRules(rules: Rule[]): { compiled: unknown[] };
  categorize(tx: { description: string; merchant?: string | null }, compiled: unknown[]): string | null;
  computeBalance(
    account: Account,
    txs: { account_id: string; date: string; amount: number; balance_after: number | null; created_at: string }[],
  ): { balance: number; asOf: string | null; method: string };
  pickRates(rows: RateRow[]): Record<string, { quote: string; rate: number; source: RateRow['source']; date: string }>;
  suggestTransfers<T extends { id: string; account_id: string; date: string; amount: number; transfer_id: string | null }>(
    rows: T[],
    pool: T[],
  ): { from: T; to: T }[];
}

let loading: Promise<Tracker> | undefined;

/** Loads the expense tracker's modules the first time they are needed. */
export function tracker(): Promise<Tracker> {
  return (loading ??= load().catch((error) => {
    loading = undefined;
    throw new Error(`Could not load the expense tracker's code: ${error instanceof Error ? error.message : error}`);
  }));
}

async function load(): Promise<Tracker> {
  /* That app is written for a bundler and imports "./file" without ".ts"; Node needs the extension. */
  registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.startsWith(ROOT) && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) {
        try {
          return next(`${specifier}.ts`, context);
        } catch {
          return next(`${specifier}/index.ts`, context);
        }
      }
      return next(specifier, context);
    },
  });
  const from = (path: string) => import(new URL(path, ROOT).href);
  const [parsers, hash, rules, balances, money, transfers] = await Promise.all([
    from('src/parsers/index.ts'),
    from('src/parsers/hash.ts'),
    from('src/lib/categorize.ts'),
    from('src/lib/balances.ts'),
    from('src/lib/money.ts'),
    from('src/lib/transfers.ts'),
  ]);
  return {
    detectParser: parsers.detectParser,
    parseStatement: parsers.parseStatement,
    sha256Hex: hash.sha256Hex,
    compileRules: rules.compileRules,
    categorize: rules.categorize,
    computeBalance: balances.computeBalance,
    pickRates: money.pickRates,
    suggestTransfers: transfers.suggestTransfers,
  };
}
