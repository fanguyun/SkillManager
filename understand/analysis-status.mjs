import { readAnalysisStatus } from './analysis-resume.mjs';

const [root] = process.argv.slice(2);
if (!root || process.argv.length !== 3) throw new Error('Usage: node analysis-status.mjs <projectRoot>');
process.env.GIT_OPTIONAL_LOCKS = '0';
process.stdout.write(`${JSON.stringify(readAnalysisStatus(root))}\n`);
