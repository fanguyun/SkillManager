import { validateIncrementalBatches } from './analysis-resume.mjs';

const [root] = process.argv.slice(2);
if (!root || process.argv.length !== 3) throw new Error('Usage: node validate-incremental-batches.mjs <projectRoot>');
const progress = validateIncrementalBatches(root);
if (progress) process.stdout.write(`Validated ${progress.completedBatches.length} incremental batch checkpoints\n`);
