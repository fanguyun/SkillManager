import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFingerprintStore } from '../../packages/core/dist/fingerprint.js';
import { createFingerprintRegistry } from '../../scripts/lib/fingerprint-runtime.mjs';
import { commitAnalysisPublication, recoverAnalysisPublication, stageAnalysisPublication } from '../../packages/core/dist/persistence/publication.js';
import { resolveUaDir } from '../../packages/core/dist/persistence/data-directory.js';
import { validateGraph } from '../../packages/core/dist/schema.js';
import { readJson, validateFullAnalysis, verifySourceSnapshot } from './full-analysis-contract.mjs';
import { assertAnalysisInputs, readAnalysisRun } from './analysis-resume.mjs';

export async function finalizeFull(projectRoot) {
  const root = realpathSync(projectRoot);
  const uaDir = resolveUaDir(root);
  recoverAnalysisPublication(uaDir);
  const intermediate = join(uaDir, 'intermediate');
  assertAnalysisInputs(root, readAnalysisRun(root).run);
  const candidate = readJson(join(intermediate, 'assembled-graph.json'));
  const { scan, analysis } = validateFullAnalysis(root, candidate);
  const files = analysis.completedFiles;
  if (files.length === 0) throw new Error('No files completed analysis; previous graph remains published');
  candidate.analysis = analysis;
  if (analysis.failures.some(failure => failure.stage === 'architecture')) candidate.layers = [];
  if (analysis.failures.some(failure => failure.stage === 'tour')) candidate.tour = [];
  const validation = validateGraph(candidate);
  if (!validation.success || validation.issues.length > 0) {
    throw new Error(`Graph validation failed: ${validation.fatal ?? validation.issues.map(issue => issue.message).join('; ')}`);
  }
  const graph = validation.data;
  const commit = graph.project.gitCommitHash;
  verifySourceSnapshot(root, scan, commit);

  const { registry, structuralFingerprintLanguages } = await createFingerprintRegistry(files);
  const fingerprints = buildFingerprintStore(root, files, registry, commit, {
    structuralFingerprintLanguages,
  });
  if (Object.keys(fingerprints.files).length !== files.length) throw new Error('Fingerprint inventory is incomplete');
  verifySourceSnapshot(root, scan, commit);
  const analyzedAt = new Date().toISOString();
  graph.project.analyzedAt = analyzedAt;
  stageAnalysisPublication(uaDir, {
    'knowledge-graph.json': graph,
    'fingerprints.json': fingerprints,
    'meta.json': { lastAnalyzedAt: analyzedAt, gitCommitHash: commit, version: '1.0.0', analyzedFiles: files.length },
  });
  commitAnalysisPublication(uaDir);
  return { status: analysis.status, analyzedFiles: files.length, totalFiles: analysis.expectedFiles.length };
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [argument] = process.argv.slice(2);
  if (!argument || process.argv.length !== 3) throw new Error('Usage: node finalize-full.mjs <projectRoot>');
  const result = await finalizeFull(argument);
  process.stdout.write(`Analysis finalized (${result.status}): ${result.analyzedFiles}/${result.totalFiles} files\n`);
}
