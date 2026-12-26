import { completeIncrementalBatch } from './analysis-resume.mjs';
import { readJson } from './full-analysis-contract.mjs';

const [root, index, count, failurePath] = process.argv.slice(2);
if (!root || !index || count === undefined || process.argv.length > 6) {
  throw new Error('Usage: node complete-incremental-batch.mjs <projectRoot> <batchIndex> <partCount> [failures.json]');
}
const parts = completeIncrementalBatch(root, Number(index), Number(count), failurePath ? readJson(failurePath) : []);
process.stdout.write(`Checkpointed incremental batch ${index}: ${parts.length} part(s)\n`);
