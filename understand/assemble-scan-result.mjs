import { readFileSync, writeFileSync } from 'node:fs';
import { assembleScanResult } from './scan-result-contract.mjs';

const [inventoryPath, importsPath, narrativePath, outputPath] = process.argv.slice(2);
if (!inventoryPath || !importsPath || !narrativePath || !outputPath || process.argv.length !== 6) {
  throw new Error('Usage: node assemble-scan-result.mjs <inventory.json> <import-output.json> <narrative.json> <scan-result.json>');
}
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const result = assembleScanResult(read(inventoryPath), read(importsPath), read(narrativePath));
writeFileSync(outputPath, JSON.stringify(result, null, 2));
process.stdout.write(`Scan contract validated: ${result.files.length} files\n`);
