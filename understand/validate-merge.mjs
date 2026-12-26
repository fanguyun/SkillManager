import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { resolveUaDir } from '../../packages/core/dist/persistence/data-directory.js';
import { refreshAnalysisRuntime } from '../../scripts/lib/analysis-runtime.mjs';
import { validateIncrementalBatches } from './analysis-resume.mjs';
import { readJson } from './full-analysis-contract.mjs';
import { validateFullAnalysisRun } from './validate-full-analysis.mjs';

const [root, mode] = process.argv.slice(2);
if (!root || !['full', 'incremental'].includes(mode) || process.argv.length !== 4) {
  throw new Error('Usage: node validate-merge.mjs <projectRoot> <full|incremental>');
}
const intermediate = join(resolveUaDir(root), 'intermediate');
let expectedPhase = 'batches';
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  if (request?.phase !== expectedPhase || expectedPhase === null) {
    throw new Error(`Expected merge validation phase ${expectedPhase}, received ${request?.phase}`);
  }
  const planPath = join(intermediate, 'incremental-plan.json');
  const plan = existsSync(planPath) ? readJson(planPath) : {};
  const currentMode = ['PARTIAL_UPDATE', 'ARCHITECTURE_UPDATE'].includes(plan.action) ? 'incremental' : 'full';
  if (currentMode !== mode) throw new Error('Analysis mode changed during merge');
  if (request.phase === 'graph') refreshAnalysisRuntime();
  let message = '';
  if (mode === 'full') {
    const analysis = validateFullAnalysisRun(root, request.phase === 'graph' ? join(intermediate, 'assembled-graph.json') : undefined);
    message = `Analysis coverage validated (${analysis.status}): ${analysis.completedFiles.length}/${analysis.expectedFiles.length} files`;
  } else if (request.phase === 'batches') {
    const progress = validateIncrementalBatches(root);
    if (progress) message = `Validated ${progress.completedBatches.length} incremental batch checkpoints`;
  } else {
    validateIncrementalBatches(root);
    const { validateIncrementalSymbols, formatSymbolReport } = await import('./validate-incremental-symbols.mjs');
    const report = await validateIncrementalSymbols(root);
    process.stderr.write(`${formatSymbolReport(report)}\n`);
    if (!report.ok) throw new Error('Unresolved incremental symbol loss; baseline not advanced');
  }
  process.stdout.write(`${JSON.stringify({ phase: request.phase, message })}\n`);
  expectedPhase = request.phase === 'batches' ? 'graph' : null;
}
if (expectedPhase !== null) throw new Error('Merge validation ended before graph verification');
