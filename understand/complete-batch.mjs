import { existsSync, realpathSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFullManifest, readBatchOutput, readJson } from './full-analysis-contract.mjs';

export function completeBatch(root, index, count, failurePath) {
  const { intermediate, manifest } = readFullManifest(root);
  const batchIndex = Number(index);
  const batch = manifest.batches.find(item => item.batchIndex === batchIndex);
  if (!batch) throw new Error(`Unknown batch index: ${index}`);
  const partCount = Number(count);
  const failures = failurePath ? readJson(failurePath) : [];
  const parts = readBatchOutput(intermediate, batch, partCount, failures);
  const target = join(intermediate, `batch-${batchIndex}.complete.json`);
  const temporary = `${target}.pending-${process.pid}`;
  const receipt = { runId: manifest.runId, batchIndex, partCount, parts, failures };
  writeFileSync(temporary, JSON.stringify(receipt, null, 2));
  renameSync(temporary, target);
  return receipt;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [root, index, count, failurePath] = process.argv.slice(2);
  if (!root || !index || count === undefined || process.argv.length > 6) throw new Error('Usage: node complete-batch.mjs <projectRoot> <batchIndex> <partCount> [failures.json]');
  const { batchIndex, parts, failures } = completeBatch(root, index, count, failurePath);
  process.stdout.write(`Recorded batch ${batchIndex}: ${parts.length} part(s), ${failures.length} failure(s)\n`);
}
