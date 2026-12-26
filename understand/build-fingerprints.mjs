#!/usr/bin/env node
/**
 * build-fingerprints.mjs
 *
 * Builds the structural-fingerprint baseline used by auto-update's
 * incremental change detection. Runs once per /understand full rebuild
 * (Phase 7 step 2.5), generating fingerprints.json in the project's data dir
 * (`.ua/`, or legacy `.understand-anything/` — resolved by core's
 * saveFingerprints via resolveUaDir).
 *
 * Replaces the LLM-written fingerprint script that previously sat in
 * SKILL.md as a code example — that example had the wrong signature
 * for buildFingerprintStore() and never successfully produced a baseline,
 * which silently broke auto-update for every install (see issue #152).
 *
 * Usage:
 *   node build-fingerprints.mjs <input.json>
 *
 * Input JSON:
 *   { projectRoot: string, filePaths: string[], gitCommitHash: string }
 *
 * `sourceFilePaths` remains accepted as a backwards-compatible alias. Full
 * baselines should pass every analyzed path; unsupported formats receive a
 * conservative content-only fingerprint from buildFingerprintStore().
 *
 * Writes: <projectRoot>/.ua/fingerprints.json (or legacy
 *   <projectRoot>/.understand-anything/fingerprints.json when that dir exists)
 * Exit code: 0 on success (including 0 files analyzed); non-zero on error.
 */

import { readFileSync } from 'node:fs';
import { buildFingerprintStore } from '../../packages/core/dist/fingerprint.js';
import { saveFingerprints } from '../../packages/core/dist/persistence/index.js';
import { createFingerprintRegistry } from '../../scripts/lib/fingerprint-runtime.mjs';

async function main() {
  const [, , inputPath] = process.argv;
  if (!inputPath) {
    process.stderr.write('Usage: node build-fingerprints.mjs <input.json>\n');
    process.exit(1);
  }

  const input = JSON.parse(
    readFileSync(inputPath, 'utf-8'),
  );
  const { projectRoot, gitCommitHash } = input;
  const filePaths = input.filePaths ?? input.sourceFilePaths;

  if (!projectRoot || !Array.isArray(filePaths) || typeof gitCommitHash !== 'string') {
    throw new Error(
      'Invalid input: requires { projectRoot: string, filePaths: string[], gitCommitHash: string }',
    );
  }

  const { registry, structuralFingerprintLanguages } = await createFingerprintRegistry(filePaths);
  const store = buildFingerprintStore(projectRoot, filePaths, registry, gitCommitHash, {
    structuralFingerprintLanguages,
  });
  saveFingerprints(projectRoot, store);

  const fileCount = Object.keys(store.files).length;
  process.stdout.write(`Fingerprints baseline: ${fileCount} files\n`);
}

await main();
