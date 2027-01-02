/**
 * One contender in the lease race: two copies of this script run against one SQLite file and each
 * tries to take the same lease inside a transaction. The write lock serialises them, and the loser
 * sees the row the winner committed — the parent asserts exactly one `won` and one `lost`.
 *
 * Run as `tsx lease-child.ts <file> <owner>`; prints `won` or `lost` on stdout.
 */
import { sqliteStorage } from '../../sqlite.js';
import { StorageError } from '../../contract.js';

const file = process.argv[2];
const owner = process.argv[3] ?? 'owner';
if (file === undefined) throw new Error('usage: lease-child.ts <file> <owner>');

const storage = await sqliteStorage({ file });
const session = await storage.open({ tenant: 'tenant', app: 'app', namespace: 'ns' });
const encoder = new TextEncoder();

try {
  const outcome = await session.tx!(async (tx) => {
    if ((await tx.kv.get('lease')) !== undefined) return 'lost';
    try {
      await tx.kv.put('lease', encoder.encode(owner), { ifVersion: '' });
      return 'won';
    } catch (error) {
      if (error instanceof StorageError && error.code === 'MG_STORAGE_CONFLICT') return 'lost';
      throw error;
    }
  });
  process.stdout.write(`${outcome}\n`);
} finally {
  await session.close();
  await storage.close?.();
}
