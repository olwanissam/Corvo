import type { Actor } from '../src/core/items.ts';
import { activity } from './activity.ts';
import { LedgerError, importStatement } from './ledger.ts';

/**
 * Import a bank statement into the expense tracker and put what came of it
 * into words. `by` is the channel it arrived on, for the activity log. Never throws: a failure comes back as the reply, with the
 * underlying problem beside it for the record.
 */
export async function importAndDescribe(name: string, bytes: ArrayBuffer, by: Actor): Promise<{ reply: string; problem?: string }> {
  try {
    const result = await importStatement(name, bytes);
    const rows = (count: number) => `${count} transaction${count === 1 ? '' : 's'}`;
    activity.note({ area: 'statement', by, text: `Imported the ${result.bank} statement for ${result.period} into ${result.account}: ${rows(result.added)} added${result.duplicates ? `, ${result.duplicates} already there` : ''}` });
    const reply = [
      `Imported the ${result.bank} statement for ${result.period} into ${result.account}${result.createdAccount ? ', an account I created for it' : ''}.`,
      `Added ${rows(result.added)}${result.duplicates ? `, skipped ${result.duplicates} already there` : ''}.`,
      result.added > 0 && `Categorised ${result.categorized} of them${result.categorized < result.added ? "; the rest I wasn't sure about" : ''}.`,
      result.closingBalance && `Closing balance: ${result.closingBalance}.`,
      result.possibleTransfers > 0 &&
        `${result.possibleTransfers} of them look like transfers between your own accounts. Link them on the Import or Transactions page of the expense tracker so they don't count as spending.`,
      result.warnings.length > 0 && `The statement raised ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'}:\n${result.warnings.slice(0, 5).join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n');
    return { reply };
  } catch (error) {
    if (!(error instanceof LedgerError)) console.error('[statement]', error);
    const problem = error instanceof Error ? error.message : String(error);
    return { reply: error instanceof LedgerError ? problem : 'Something went wrong while importing that file, and nothing was added.', problem };
  }
}
