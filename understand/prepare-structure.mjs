import { availableParallelism } from 'node:os';
import { existsSync, readFileSync, writeFileSync, renameSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { resolveUaDir } from '../../packages/core/dist/persistence/data-directory.js';
import { archiveBatchArtifacts, assertAnalysisInputs, readBatchProgress } from './analysis-resume.mjs';

function dispatch(worker, input) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.off('message', success);
      worker.off('error', failure);
      worker.off('exit', exited);
    };
    const success = (value) => { cleanup(); resolve(value); };
    const failure = (error) => { cleanup(); reject(error); };
    const exited = (code) => failure(new Error(`Structure worker exited before completing its batch: ${code}`));
    worker.once('message', success);
    worker.once('error', failure);
    worker.once('exit', exited);
    worker.postMessage(input);
  });
}

export async function prepareStructure(root, { concurrency = Math.min(4, availableParallelism()) } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 32) throw new Error('concurrency must be an integer from 1 to 32');
  const projectRoot = resolve(root);
  const intermediate = join(resolveUaDir(projectRoot), 'intermediate');
  const run = JSON.parse(readFileSync(join(intermediate, 'analysis-run.json'), 'utf8'));
  const manifestBytes = readFileSync(join(intermediate, run.manifestFile ?? 'batches.json'));
  const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (run.manifestDigest !== manifestDigest || typeof run.runId !== 'string') throw new Error('Batch manifest changed; rerun compute-batches');
  assertAnalysisInputs(projectRoot, run);
  const progress = run.inputIdentity ? readBatchProgress(intermediate, run, manifest)
    : { completedBatches: [], pendingBatches: manifest.batches };
  if (run.inputIdentity) archiveBatchArtifacts(intermediate, { pendingBatchIds: new Set(progress.pendingBatches.map(batch => batch.batchIndex)) });
  const pending = [...progress.pendingBatches].sort((first, second) =>
    second.files.reduce((sum, file) => sum + file.sizeLines, 0) - first.files.reduce((sum, file) => sum + file.sizeLines, 0) || first.batchIndex - second.batchIndex);
  const workers = [];
  const schedule = [];
  const jobs = [];
  const recordSchedule = (batch, output, document) => {
    schedule.push({ batchIndex: batch.batchIndex, structurePath: `structure-${batch.batchIndex}.json`,
      inputBytes: Buffer.byteLength(document) + Buffer.byteLength(JSON.stringify(batch.neighborMap ?? {}))
        + Buffer.byteLength(JSON.stringify(batch.semanticContext ?? {})),
      analysisStatus: output.analysisStatus, filesAnalyzed: output.filesAnalyzed });
  };
  const writeStructure = (batch, output) => {
    const filename = `structure-${batch.batchIndex}.json`;
    const document = JSON.stringify({ ...output, batchIndex: batch.batchIndex, runId: run.runId, manifestDigest });
    const temporary = join(intermediate, `${filename}.pending-${process.pid}`);
    writeFileSync(temporary, document);
    renameSync(temporary, join(intermediate, filename));
    recordSchedule(batch, output, document);
  };
  for (const batch of pending) {
    const filename = join(intermediate, `structure-${batch.batchIndex}.json`);
    const cached = existsSync(filename) ? JSON.parse(readFileSync(filename, 'utf8')) : null;
    if (run.inputIdentity && cached?.runId === run.runId && cached.manifestDigest === manifestDigest) {
      recordSchedule(batch, cached, JSON.stringify(cached));
    } else jobs.push(batch);
  }
  if (concurrency === 1) {
    const { extractStructure } = await import('./extract-structure.mjs');
    for (const batch of jobs) {
      const output = await extractStructure({ projectRoot, batchFiles: batch.files, batchImportData: batch.batchImportData });
      writeStructure(batch, output);
    }
  } else {
    let next = 0;
    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
        const worker = new Worker(new URL('../../scripts/lib/structure-worker.mjs', import.meta.url));
        workers.push(worker);
        while (next < jobs.length) {
          const batch = jobs[next++];
          const output = await dispatch(worker, { projectRoot, batchFiles: batch.files, batchImportData: batch.batchImportData });
          writeStructure(batch, output);
        }
      }));
    } finally {
      await Promise.all(workers.map(worker => worker.terminate()));
    }
  }
  schedule.sort((first, second) => second.inputBytes - first.inputBytes || first.batchIndex - second.batchIndex);
  const result = { runId: run.runId, manifestDigest, completedBatches: progress.completedBatches, batches: schedule };
  const temporary = join(intermediate, `analysis-schedule.json.pending-${process.pid}`);
  writeFileSync(temporary, JSON.stringify(result, null, 2));
  renameSync(temporary, join(intermediate, 'analysis-schedule.json'));
  return { ...result, workerCount: workers.length };
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const [root, concurrencyValue] = process.argv.slice(2);
  if (!root || process.argv.length > 4) throw new Error('Usage: node prepare-structure.mjs <projectRoot> [concurrency]');
  const result = await prepareStructure(root, concurrencyValue === undefined ? {} : { concurrency: Number(concurrencyValue) });
  console.log(`Prepared ${result.batches.length} pending batches with ${result.workerCount} reusable structure workers; retained ${result.completedBatches.length} completed batches`);
}
