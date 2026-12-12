import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, cloud, cloudConfigured, missingCloudSettings, type Cloud } from './cloud.ts';

/**
 * A small list that lives in memory and in a local file and, when the cloud
 * is configured, in a Supabase table, which is then the copy that counts.
 * Each change is sent to the cloud in the background; if that fails (no
 * network, say) a marker file is left so the local copy is pushed up, rather
 * than overwritten, the next time the cloud is reachable.
 */
export function synced<T extends { id: string }, Row extends { id: string }>(options: {
  /** File name under data/, and the label used in the log. */
  name: string;
  table: string;
  toRow: (entry: T) => Row;
  fromRow: (row: Row) => T;
}) {
  const { name, table, toRow, fromRow } = options;
  const file = fileURLToPath(new URL(`../data/${name}.json`, import.meta.url));
  const unsent = `${file}.unsent`;

  let list: T[] = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8')) as T[];
  } catch {
    /* No file yet. */
  }

  const saveLocal = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2));
    renameSync(`${file}.tmp`, file);
  };

  /** Make the cloud table match the local list exactly. */
  async function push(db: Cloud) {
    const snapshot = list;
    if (snapshot.length > 0) check(await db.from(table).upsert(snapshot.map(toRow), { onConflict: 'user_id,id' }));
    const gone = db.from(table).delete();
    check(await (snapshot.length > 0 ? gone.not('id', 'in', `(${snapshot.map((entry) => entry.id).join(',')})`) : gone.neq('id', '')));
    rmSync(unsent, { force: true });
  }

  /** Cloud writes run one after another, in the order the changes were made. */
  let sending: Promise<void> = Promise.resolve();

  function send() {
    if (!cloudConfigured()) return;
    writeFileSync(unsent, '');
    sending = sending.then(async () => {
      try {
        const db = await cloud();
        if (db) await push(db);
      } catch (error) {
        console.error(`[${name}] not saved to the cloud yet:`, error instanceof Error ? error.message : error);
      }
    });
  }

  async function start() {
    if (!cloudConfigured()) {
      return console.log(`[${name}] kept in a local file; Supabase still needs ${missingCloudSettings().join(', ')}`);
    }
    try {
      const db = (await cloud())!;
      const rows = check(await db.from(table).select('*').order('created_at')) as Row[];
      /* Local changes that never reached the cloud, or a first run with entries already on this machine. */
      if (existsSync(unsent) || (rows.length === 0 && list.length > 0)) {
        await push(db);
        return console.log(`[${name}] sent ${list.length} local entries to the cloud`);
      }
      list = rows.map(fromRow);
      saveLocal();
      console.log(`[${name}] loaded ${list.length} from the cloud`);
    } catch (error) {
      console.error(`[${name}] using the local copy; the cloud is unavailable:`, error instanceof Error ? error.message : error);
    }
  }

  return {
    /** Resolves once the list has been loaded from wherever it lives. */
    ready: start(),
    get: () => list,
    set(next: T[]) {
      list = next;
      saveLocal();
      send();
    },
  };
}
