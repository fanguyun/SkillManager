import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, validateFullAnalysis } from './full-analysis-contract.mjs';
import { assertAnalysisInputs, readAnalysisRun } from './analysis-resume.mjs';

const [root, graphPath] = process.argv.slice(2);
if (!root || process.argv.length > 4) throw new Error('Usage: node validate-full-analysis.mjs <projectRoot> [assembledGraph]');
assertAnalysisInputs(root, readAnalysisRun(root).run);
const { analysis, intermediate } = validateFullAnalysis(root, graphPath ? readJson(graphPath) : undefined);
const manifestPath = join(intermediate, 'analysis-failures.json');
const temporary = `${manifestPath}.pending-${process.pid}`;
writeFileSync(temporary, JSON.stringify({ runId: analysis.runId,
  failedFiles: [...new Set(analysis.failures.flatMap(failure => failure.filePath ? [failure.filePath] : []))],
  completedFiles: analysis.completedFiles, failures: analysis.failures }, null, 2));
renameSync(temporary, manifestPath);
process.stdout.write(`Analysis coverage validated (${analysis.status}): ${analysis.completedFiles.length}/${analysis.expectedFiles.length} files\n`);
