import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync,
  realpathSync, renameSync, writeFileSync,
} from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveUaDir } from '../../packages/core/dist/persistence/data-directory.js';
import { AnalysisRuntime } from '../../scripts/lib/analysis-runtime.mjs';
import { fileDigest, readBatchOutput, readJson, verifySourceSnapshot } from './full-analysis-contract.mjs';

const skillDir = dirname(fileURLToPath(import.meta.url));

export function stableDigest(value) {
  const serialize = input => {
    if (Array.isArray(input)) return input.map(serialize);
    if (input && typeof input === 'object') {
      return Object.fromEntries(Object.keys(input).sort().map(key => [key, serialize(input[key])]));
    }
    return input;
  };
  return createHash('sha256').update(JSON.stringify(serialize(value))).digest('hex');
}

export function writeCheckpointJson(target, value) {
  const temporary = `${target}.pending-${randomUUID()}`;
  const descriptor = openSync(temporary, 'wx');
  try {
    writeFileSync(descriptor, `${JSON.stringify(value, null, 2)}\n`);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  renameSync(temporary, target);
  if (process.platform !== 'win32') {
    const directory = openSync(dirname(target), 'r');
    try {
      fsyncSync(directory);
    } finally {
      closeSync(directory);
    }
  }
}

export function readAnalysisConfiguration(filename) {
  const configuration = filename ? readJson(filename) : {};
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
    throw new Error('Analysis configuration must be a JSON object');
  }
  return configuration;
}

function currentCommit(projectRoot) {
  const ceilings = new Set((process.env.GIT_CEILING_DIRECTORIES ?? '').split(delimiter).filter(Boolean).map(directory => resolve(directory)));
  for (let directory = projectRoot; ; directory = dirname(directory)) {
    if (directory !== projectRoot && ceilings.has(directory)) return null;
    if (existsSync(join(directory, '.git'))) {
      return execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' }).trim();
    }
    if (dirname(directory) === directory) return null;
  }
}

function implementationIdentity() {
  const files = [];
  const collect = (directory, recursive) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = join(directory, entry.name);
      if (entry.isDirectory() && recursive) collect(filename, true);
      else if (entry.isFile() && /\.(?:mjs|js|json|md|py)$/.test(entry.name)) files.push(filename);
    }
  };
  collect(skillDir, false);
  collect(join(skillDir, 'languages'), true);
  collect(join(skillDir, 'frameworks'), true);
  collect(resolve(skillDir, '../../scripts/lib'), false);
  collect(resolve(skillDir, '../../agents'), false);
  collect(resolve(skillDir, '../../hooks'), false);
  collect(resolve(skillDir, '../../packages/core/dist'), true);
  for (const filename of [resolve(skillDir, '../../package.json'), resolve(skillDir, '../../../pnpm-lock.yaml')]) {
    if (existsSync(filename)) files.push(filename);
  }
  return stableDigest(files.sort().map(filename => [filename, fileDigest(filename)]));
}

function controlIdentity(projectRoot, scan) {
  const directories = new Set([projectRoot, resolveUaDir(projectRoot)]);
  for (const file of scan.files) {
    for (let directory = dirname(join(projectRoot, file.path)); directory !== projectRoot; directory = dirname(directory)) {
      if (directories.has(directory)) break;
      directories.add(directory);
    }
  }
  return stableDigest([...directories].sort().flatMap(directory =>
    ['.gitignore', '.understandignore'].map(name => {
      const filename = join(directory, name);
      return [filename, existsSync(filename) ? fileDigest(filename) : null];
    }),
  ));
}

export function captureAnalysisIdentity(projectRoot, scan, configuration = {}, context = {}, { verify = true, readOnly = false } = {}) {
  if (typeof scan.contentDigest !== 'string' || !Array.isArray(scan.excludePatterns) || scan.excludeAnalysisData !== true) return null;
  const root = realpathSync(projectRoot);
  const headCommit = currentCommit(root);
  if (verify) verifySourceSnapshot(root, scan, headCommit, { readOnly });
  const runtime = new AnalysisRuntime(root);
  const parserRevisions = [...new Set(scan.files.map(file => runtime.revision(file)))].sort();
  return stableDigest({ version: 1, projectRoot: root, headCommit, scan, configuration, context,
    parserRevisions, controls: controlIdentity(root, scan), implementation: implementationIdentity() });
}

export function readAnalysisRun(projectRoot) {
  const intermediate = join(resolveUaDir(projectRoot), 'intermediate');
  const run = readJson(join(intermediate, 'analysis-run.json'));
  const manifestFile = run.manifestFile ?? 'batches.json';
  if (basename(manifestFile) !== manifestFile || !manifestFile.endsWith('.json')) throw new Error('Invalid analysis manifest filename');
  if (run.manifestDigest !== fileDigest(join(intermediate, manifestFile))) throw new Error('Batch manifest changed after run preparation');
  if (run.projectRoot && run.projectRoot !== realpathSync(projectRoot)) throw new Error('Analysis run belongs to another project');
  const manifest = readJson(join(intermediate, manifestFile));
  return { intermediate, run, manifest };
}

export function assertAnalysisInputs(projectRoot, run, options = {}) {
  if (!run.inputIdentity) return;
  const scan = readJson(join(resolveUaDir(projectRoot), 'intermediate', 'scan-result.json'));
  const defaultConfiguration = join(resolveUaDir(projectRoot), 'intermediate', 'analysis-config.json');
  const configurationFile = run.context?.configurationFile
    ?? (existsSync(defaultConfiguration) ? defaultConfiguration : null);
  const configuration = configurationFile ? readAnalysisConfiguration(configurationFile) : run.configuration;
  const current = captureAnalysisIdentity(projectRoot, scan, configuration, run.context, options);
  if (current !== run.inputIdentity) throw new Error('Analysis inputs changed; prepare a new analysis run before resuming');
}

export function readAnalysisStatus(projectRoot) {
  const uaDir = resolveUaDir(projectRoot);
  const runPath = join(uaDir, 'intermediate', 'analysis-run.json');
  if (!existsSync(runPath)) return { status: 'absent', mode: null, runId: null, pending: [], completed: [] };
  const { intermediate, run, manifest } = readAnalysisRun(projectRoot);
  const mode = run.context?.incrementalRunId ? 'incremental' : 'full';
  const graphPath = join(uaDir, 'knowledge-graph.json');
  const publicationRunId = run.context?.incrementalRunId ?? run.runId;
  if (existsSync(graphPath) && readJson(graphPath).analysis?.runId === publicationRunId) {
    return { status: 'published', mode, runId: run.runId, pending: [], completed: [] };
  }
  if (!run.inputIdentity) throw new Error('Active analysis run has no resumable input identity; prepare a new run');
  assertAnalysisInputs(projectRoot, run, { readOnly: true });
  const progress = readBatchProgress(intermediate, run, manifest);
  return { status: 'active', mode, runId: run.runId,
    pending: progress.pendingBatches.map(batch => batch.batchIndex),
    completed: progress.completedBatches.map(batch => batch.batchIndex) };
}

export function readBatchProgress(intermediate, run, manifest) {
  const completedBatches = [];
  const pendingBatches = [];
  const batchIds = new Set(manifest.batches.map(batch => batch.batchIndex));
  for (const part of run.retainedParts ?? []) {
    if (basename(part.name) !== part.name || fileDigest(join(intermediate, part.name)) !== part.sha256) {
      throw new Error('Retained incremental contribution changed after checkpoint');
    }
  }
  for (const name of readdirSync(intermediate)) {
    const match = /^batch-(\d+)(?:-part-\d+|\.complete)?\.json$/.exec(name);
    if (match && !batchIds.has(Number(match[1])) && !(run.retainedParts ?? []).some(part => part.name === name)) {
      throw new Error(`Unexpected batch output while resuming: ${name}`);
    }
  }
  for (const batch of manifest.batches) {
    const receiptPath = join(intermediate, `batch-${batch.batchIndex}.complete.json`);
    if (!existsSync(receiptPath)) {
      pendingBatches.push(batch);
      continue;
    }
    const receipt = readJson(receiptPath);
    if (receipt.runId !== run.runId || receipt.batchIndex !== batch.batchIndex
      || (receipt.manifestDigest !== undefined && receipt.manifestDigest !== run.manifestDigest)) {
      throw new Error(`batch ${batch.batchIndex}: completion receipt belongs to another run`);
    }
    const parts = readBatchOutput(intermediate, batch, receipt.partCount, receipt.failures);
    if (JSON.stringify(parts) !== JSON.stringify(receipt.parts)) throw new Error(`batch ${batch.batchIndex}: output changed after completion`);
    completedBatches.push({ batchIndex: batch.batchIndex, parts, failures: receipt.failures ?? [] });
  }
  return { completedBatches, pendingBatches };
}

export function archiveBatchArtifacts(intermediate, { full = false, pendingBatchIds = null } = {}) {
  const selected = readdirSync(intermediate).filter(name => {
    if (pendingBatchIds) {
      const match = /^batch-(\d+)(?:-part-\d+|\.complete)?\.json$/.exec(name);
      return match && pendingBatchIds.has(Number(match[1]));
    }
    if (name === 'batch-existing.json') return full;
    return /^batch-.*\.json$/.test(name)
      || /^(?:structure|semantic)-\d+\.json$/.test(name)
      || ['assembled-graph.json', 'layers.json', 'tour.json', 'tour.normalized.json', 'code-lessons.json',
        'code-lessons.normalized.json', 'phase-failures.json', 'analysis-failures.json', 'analysis-schedule.json',
        'review-validation.json', 'incremental-edge-candidates.json', 'incremental-symbol-report.json'].includes(name)
      || (full && (name.startsWith('incremental-') || name === 'fingerprint-patch.json'));
  });
  if (selected.length === 0) return;
  const archive = join(dirname(intermediate), `.trash-analysis-${randomUUID()}`);
  mkdirSync(archive);
  for (const name of selected) renameSync(join(intermediate, name), join(archive, name));
}

export function validateIncrementalBatches(projectRoot) {
  const intermediate = join(resolveUaDir(projectRoot), 'intermediate');
  const plan = readJson(join(intermediate, 'incremental-plan.json'));
  if (!plan.batchRunId) return null;
  const { run, manifest } = readAnalysisRun(projectRoot);
  if (run.runId !== plan.batchRunId || run.context?.incrementalRunId !== plan.runId) {
    throw new Error('Batch run does not match the incremental plan');
  }
  assertAnalysisInputs(projectRoot, run);
  const progress = readBatchProgress(intermediate, run, manifest);
  if (progress.pendingBatches.length) {
    throw new Error(`Incremental batches are incomplete: ${progress.pendingBatches.map(batch => batch.batchIndex).join(', ')}`);
  }
  const failuresPath = join(intermediate, 'incremental-failures.json');
  const recorded = existsSync(failuresPath) ? readJson(failuresPath) : { runId: plan.runId, failures: [] };
  if (recorded.runId !== plan.runId || !Array.isArray(recorded.failures)) throw new Error('Incremental failures belong to another run');
  const assigned = new Set(manifest.batches.flatMap(batch => batch.files.map(file => file.path)));
  const failures = [...recorded.failures.filter(failure => !assigned.has(failure.filePath)),
    ...progress.completedBatches.flatMap(batch => batch.failures)];
  writeCheckpointJson(failuresPath, { runId: plan.runId, failures });
  return progress;
}

export function completeIncrementalBatch(projectRoot, batchIndex, partCount, failures = []) {
  const { intermediate, run, manifest } = readAnalysisRun(projectRoot);
  const plan = readJson(join(intermediate, 'incremental-plan.json'));
  if (run.runId !== plan.batchRunId || run.context?.incrementalRunId !== plan.runId) {
    throw new Error('Batch run does not match the incremental plan');
  }
  const batch = manifest.batches.find(candidate => candidate.batchIndex === batchIndex);
  if (!batch) throw new Error(`Unknown batch index: ${batchIndex}`);
  const extraction = readJson(join(intermediate, `structure-${batchIndex}.json`));
  if (extraction.runId !== run.runId || extraction.manifestDigest !== run.manifestDigest) {
    throw new Error('Prepared structure belongs to another analysis run');
  }
  for (const file of batch.files) {
    if (extraction.sourceHashes?.[file.path] !== fileDigest(join(projectRoot, file.path))) {
      throw new Error(`Source changed after extraction: ${file.path}`);
    }
  }
  const parts = readBatchOutput(intermediate, batch, partCount, failures);
  for (const part of parts) {
    const descriptor = openSync(join(intermediate, part.name), 'r+');
    try {
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
  }
  writeCheckpointJson(join(intermediate, `batch-${batchIndex}.complete.json`), {
    runId: run.runId, manifestDigest: run.manifestDigest, batchIndex, partCount, parts, failures,
  });
  return parts;
}
