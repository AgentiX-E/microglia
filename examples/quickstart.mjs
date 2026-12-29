/**
 * The smallest end-to-end loop, runnable from a checkout:
 *
 *   pnpm build && pnpm example
 *
 * Two traces teach one clarification, distillation turns it into a rule, and the third recall
 * returns the rendered pack that a host would put in its prompt. Nothing calls a model.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMicroglia } from '@agentix-e/microglia';
import { EmbeddedMemory } from '@agentix-e/microglia/memory';
import { JsonlJournal } from '@agentix-e/microglia/memory/node';

const out = (line) => process.stdout.write(`${line}\n`);

const dir = await mkdtemp(join(tmpdir(), 'microglia-quickstart-'));
const store = await EmbeddedMemory.open(new JsonlJournal({ dir }));
const mg = await openMicroglia({ app: 'quickstart', namespace: 'acme', store });

try {
  for (const taskId of ['trace-1', 'trace-2']) {
    const task = mg.openTask({ taskId, taskType: 'ticket.classify' });
    const run = task.begin({ attempt: 1, input: { question: 'What counts as active?' } });
    await run.complete({ answer: 'Every ticket.' });
    await run.clarify('what is active?', 'a ticket opened in the last 90 days');
    await task.complete({ status: 'accepted' });
    const report = await mg.distill();
    out(`${taskId}: distilled ${report.created} new rule(s), merged ${report.merged} claim(s)`);
  }

  const pack = await mg.recall({
    task: 'ticket.classify',
    text: 'what is active?',
    scope: {},
  });
  out(`recalled ${pack.ids.length} rule(s), ${pack.tokens} estimated token(s):`);
  out(pack.rendered);
} finally {
  await mg.close();
  await rm(dir, { recursive: true, force: true });
}
