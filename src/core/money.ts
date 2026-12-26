/**
 * What the Balances screen is given by the server: the accounts kept in the
 * expense tracker with what each holds, and this month beside the last. The
 * figures are worked out by the tracker's own code, so the two always agree.
 */
export interface BalanceSheet {
  accounts: {
    name: string;
    currency: string;
    balance: number;
    /** The day of the statement line or the entry the balance comes from, when there is one. */
    asOf: string | null;
    /** In US dollars, or null when there is no exchange rate for the currency. */
    inUsd: number | null;
  }[];
  /** Everything added up, in US dollars, leaving out accounts with no exchange rate. */
  netWorth: number;
  month: { key: string; income: number; spent: number; byCategory: { category: string; spent: number }[] };
  previous: { key: string; income: number; spent: number };
  /** Where each exchange rate came from, by currency. */
  ratesFrom: Record<string, string>;
  /** Currencies of accounts that have no exchange rate, so they are missing from the total. */
  unpriced: string[];
}

/** What /api/balances answers: the sheet, or why there is none. */
export type Balances = { sheet: BalanceSheet } | { unavailable: string };

/** An amount in its currency: "$1,234.50", "EGP 1,234.50". */
export function amount(value: number, currency: string): string {
  const figure = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = value < 0 ? '−' : '';
  return currency === 'USD' ? `${sign}$${figure}` : `${sign}${currency} ${figure}`;
}

/** "2026-12" as "December 2026". */
export const monthName = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
