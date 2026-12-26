import { posix } from 'node:path';

const categories = new Set(['code', 'config', 'docs', 'infra', 'data', 'script', 'markup']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function assertScanResult(scan) {
  const fail = message => { throw new Error(`Invalid scan-result: ${message}; rerun project-scanner`); };
  if (!isRecord(scan) || !Array.isArray(scan.files)) fail('files must be an array');
  if (scan.totalFiles !== scan.files.length) fail('totalFiles must match the inventory');
  const files = new Map();
  for (const file of scan.files) {
    const path = file?.path;
    if (typeof path !== 'string' || !path || path === '.' || path === '..'
      || posix.isAbsolute(path) || posix.normalize(path) !== path || path.startsWith('../')) {
      fail(`invalid project-relative path ${JSON.stringify(path)}`);
    }
    if (files.has(path)) fail(`duplicate scanned path ${path}`);
    if (!categories.has(file.fileCategory)) fail(`invalid fileCategory for ${path}`);
    files.set(path, file);
  }
  if (!isRecord(scan.importMap)) fail('importMap must be an object');
  for (const [path, targets] of Object.entries(scan.importMap)) {
    if (!files.has(path)) fail(`importMap contains an unscanned path ${path}`);
    if (!Array.isArray(targets)) fail(`importMap[${JSON.stringify(path)}] must be an array`);
    if (files.get(path).fileCategory !== 'code' && targets.length) fail(`non-code file ${path} must have an empty importMap entry`);
    const seen = new Set();
    for (const target of targets) {
      if (typeof target !== 'string' || !files.has(target)) fail(`importMap target ${JSON.stringify(target)} from ${path} is not scanned`);
      if (target === path) fail(`importMap must not contain a self-import for ${path}`);
      if (seen.has(target)) fail(`importMap contains a duplicate target ${target} from ${path}`);
      seen.add(target);
    }
  }
  for (const path of files.keys()) {
    if (!Object.hasOwn(scan.importMap, path)) fail(`importMap is missing scanned path ${path}`);
  }
  if (scan.namespaceImportMap !== undefined || scan.csharpNamespaces !== undefined) {
    if (!isRecord(scan.namespaceImportMap) || !isRecord(scan.csharpNamespaces)) fail('C# namespace metadata must contain namespaceImportMap and csharpNamespaces objects');
    for (const [id, namespace] of Object.entries(scan.csharpNamespaces)) {
      if (!isRecord(namespace) || typeof namespace.name !== 'string' || typeof namespace.projectPath !== 'string'
        || id !== `module:csharp-namespace:${namespace.projectPath}:${namespace.name}`) fail(`invalid C# namespace identity ${id}`);
      if (namespace.projectPath && (!files.has(namespace.projectPath) || !namespace.projectPath.toLowerCase().endsWith('.csproj'))) fail(`C# namespace ${id} has an unscanned project`);
      if (!Array.isArray(namespace.declaringFiles) || !namespace.declaringFiles.length
        || namespace.declaringFiles.some(path => files.get(path)?.language !== 'csharp')
        || new Set(namespace.declaringFiles).size !== namespace.declaringFiles.length) fail(`C# namespace ${id} requires distinct scanned declaringFiles`);
    }
    for (const [path, targets] of Object.entries(scan.namespaceImportMap)) {
      if (!files.has(path) || !Array.isArray(targets)) fail(`invalid namespaceImportMap entry ${path}`);
      if (files.get(path).language !== 'csharp' && targets.length) fail(`non-C# file ${path} must have an empty namespaceImportMap entry`);
      if (targets.some(id => typeof id !== 'string' || !Object.hasOwn(scan.csharpNamespaces, id))
        || new Set(targets).size !== targets.length) fail(`namespaceImportMap for ${path} must reference distinct declared namespaces`);
    }
    for (const path of files.keys()) {
      if (!Object.hasOwn(scan.namespaceImportMap, path)) fail(`namespaceImportMap is missing scanned path ${path}`);
    }
  }
  if (scan.failures !== undefined && (!Array.isArray(scan.failures) || scan.failures.length)) fail('inventory has unresolved failures');
  if (scan.importFailures !== undefined && (!Array.isArray(scan.importFailures)
    || scan.importFailures.some(failure => failure?.stage !== 'file-analyze' || !files.has(failure.path)
      || typeof failure.message !== 'string' || !failure.message.trim()))) {
    fail('import extraction has invalid or global failures');
  }
  return scan;
}

export function assembleScanResult(inventory, extraction, narrative) {
  if (inventory?.scriptCompleted !== true || extraction?.scriptCompleted !== true) {
    throw new Error('Scan inventory and import extraction must both complete before assembly');
  }
  if (!isRecord(narrative) || typeof narrative.name !== 'string' || !narrative.name.trim()
    || typeof narrative.description !== 'string' || !narrative.description.trim()
    || !Array.isArray(narrative.languages) || !Array.isArray(narrative.frameworks)
    || [...narrative.languages, ...narrative.frameworks].some(value => typeof value !== 'string' || !value.trim())) {
    throw new Error('Scan narrative requires name, description, languages, and frameworks');
  }
  const { scriptCompleted: _inventoryCompleted, stats: _inventoryStats, ...inventoryFields } = inventory;
  const { scriptCompleted: _importsCompleted, stats: _importStats, failures: importFailures = [], ...importFields } = extraction;
  const { name, description, languages, frameworks } = narrative;
  return assertScanResult({ ...importFields, ...inventoryFields, importMap: extraction.importMap, importFailures,
    name, description, languages, frameworks });
}
