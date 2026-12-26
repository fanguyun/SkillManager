import { realpathSync } from 'node:fs';
import { recoverAnalysisPublication } from '../../packages/core/dist/persistence/publication.js';
import { resolveUaDir } from '../../packages/core/dist/persistence/data-directory.js';

if (process.argv.length !== 3) throw new Error('Usage: node recover-publication.mjs <projectRoot>');
if (recoverAnalysisPublication(resolveUaDir(realpathSync(process.argv[2])))) {
  process.stdout.write('Recovered the previous analysis baseline\n');
}
