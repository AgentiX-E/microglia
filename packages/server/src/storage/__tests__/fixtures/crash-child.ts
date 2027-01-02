/**
 * A writer that dies in the middle of a transaction. It commits one key, opens a transaction with
 * two more, prints `ready`, and then holds the transaction open until the parent kills it with
 * SIGKILL — there is no `close()`, no `ROLLBACK`, nothing but the journal on disk for the next
 * process to recover from.
 *
 * Run as `tsx crash-child.ts <file>`.
 */
import { sqliteStorage } from '../../sqlite.js';

const file = process.argv[2];
if (file === undefined) throw new Error('usage: crash-child.ts <file>');

const storage = await sqliteStorage({ file });
const session = await storage.open({ tenant: 'tenant', app: 'app', namespace: 'ns' });
const encoder = new TextEncoder();

await session.kv.put('committed', encoder.encode('kept'));
// Keeps the event loop alive while the transaction stays open, so the parent's SIGKILL lands
// inside the transaction rather than after an early, clean exit.
const keepAlive = setInterval(() => undefined, 1000);
await session.tx!(async (tx) => {
  await tx.kv.put('torn/a', encoder.encode('a'));
  await tx.kv.put('torn/b', encoder.encode('b'));
  process.stdout.write('ready\n');
  await new Promise(() => undefined);
});
clearInterval(keepAlive);
