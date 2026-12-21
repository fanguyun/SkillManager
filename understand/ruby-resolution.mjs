import { readFileSync } from 'node:fs';
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { camelize, singularize } from 'inflection';

function nearest(path, entries) {
  let directory = posix.dirname(path);
  while (directory !== '.') {
    if (entries.has(directory)) return directory;
    directory = posix.dirname(directory);
  }
  return entries.has('') ? '' : undefined;
}

function constantName(path, inflections, acronyms, project, loader) {
  const usesAcronyms = !loader || loader.endsWith('\0Rails.autoloaders.main') || loader.endsWith('\0Rails.autoloaders.once');
  return path.split('/').map(segment => inflections.get(`${loader ?? project}\0${segment}`)
    ?? segment.split('_').map(word => (usesAcronyms && acronyms.get(`${project}\0${word.toLowerCase()}`)) || camelize(word)).join('')).join('::');
}

export async function buildRubyContext(projectRoot, files, runtime) {
  const rubyFiles = files.filter(file => file.language === 'ruby' && file.fileCategory === 'code');
  const rubyAnalyses = new Map();
  const rubyFailures = [];
  const rubyFailedPaths = new Set();
  const rubyConstantIndex = new Map();
  const rubyProjects = new Map();
  const rubyInflections = new Map();
  const rubyAcronyms = new Map();
  const projectRoots = new Set(['']);
  const roots = new Map();
  const customRoots = new Map();
  const unresolvedLoaders = new Set();
  for (const file of rubyFiles) {
    if (file.path === 'config/application.rb') continue;
    if (file.path.endsWith('/config/application.rb')) projectRoots.add(file.path.slice(0, -'/config/application.rb'.length));
  }
  await runtime.prepare(rubyFiles);
  for (const file of rubyFiles) {
    const project = nearest(file.path, projectRoots) ?? '';
    rubyProjects.set(file.path, project);
    const content = readFileSync(join(projectRoot, file.path), 'utf8');
    const diagnostics = [];
    const { analysis, structureOutcome, callGraphOutcome } = await runtime.analyze(file, content, failure => diagnostics.push(failure));
    const failed = structureOutcome === 'failed' || callGraphOutcome === 'failed';
    if (failed !== (diagnostics.length > 0)) throw new Error(`Ruby analysis outcome and diagnostics disagree for ${file.path}`);
    if (failed) {
      const message = diagnostics.map(diagnostic => diagnostic.message).join('; ');
      if (!message.trim()) throw new Error(`Ruby analysis failure has no diagnostic for ${file.path}`);
      rubyFailures.push({ path: file.path, stage: 'file-analyze', message });
      rubyFailedPaths.add(file.path);
      process.stderr.write(`Warning: extract-import-map: import resolution failed for ${file.path} (${message})\n`);
      continue;
    }
    if (structureOutcome !== 'succeeded') throw new Error(`Ruby structural analysis did not complete for ${file.path}`);
    const ruby = analysis?.ruby;
    if (!ruby) throw new Error(`Ruby structural metadata missing for ${file.path}`);
    rubyAnalyses.set(file.path, ruby);
    const loaderKey = loader => `${project}\0${loader.startsWith('Rails.autoloaders.') ? loader : `${file.path}\0${loader}`}`;
    for (const loader of ruby.unresolvedLoaders) unresolvedLoaders.add(loaderKey(loader));
    for (const [loader, stem, name] of ruby.inflections) {
      const identity = loaderKey(loader);
      const key = `${identity}\0${stem}`;
      if (rubyInflections.has(key) && rubyInflections.get(key) !== name) {
        unresolvedLoaders.add(identity);
        process.stderr.write(`Warning: extract-import-map: ambiguous Ruby loader inflections for ${file.path}: ${stem}\n`);
      } else rubyInflections.set(key, name);
    }
    for (const acronym of ruby.acronyms) rubyAcronyms.set(`${project}\0${acronym.toLowerCase()}`, acronym);
    for (const diagnostic of ruby.diagnostics) process.stderr.write(`Warning: extract-import-map: ${file.path}: ${diagnostic}\n`);
    for (const entry of ruby.loadPaths) {
      const absolute = resolve(projectRoot, project, entry.path);
      const path = relative(projectRoot, absolute).split(sep).join('/');
      if (isAbsolute(path) || path === '..' || path.startsWith('../')) throw new Error(`Ruby autoload path escapes projectRoot: ${entry.path}`);
      const loader = loaderKey(entry.loader ?? 'Rails.autoloaders.main');
      if (!customRoots.has(path)) customRoots.set(path, new Map());
      customRoots.get(path).set(`${project}\0${entry.namespace}\0${loader ?? ''}`, { project, namespace: entry.namespace, loader });
    }
    const parts = file.path.split('/');
    const conventional = { project, namespace: '', loader: loaderKey('Rails.autoloaders.main') };
    const app = parts.lastIndexOf('app');
    if (app >= 0 && parts.length > app + 2) {
      const directory = parts.slice(0, app + 2).join('/');
      if (!roots.has(directory)) roots.set(directory, conventional);
      if (parts[app + 2] === 'concerns') {
        const concerns = parts.slice(0, app + 3).join('/');
        if (!roots.has(concerns)) roots.set(concerns, conventional);
      }
    }
    const lib = project ? `${project}/lib` : 'lib';
    if (!roots.has(lib)) roots.set(lib, conventional);
  }
  for (const [path, candidates] of customRoots) {
    if (candidates.size === 1) roots.set(path, candidates.values().next().value);
    else {
      roots.set(path, { ambiguous: true });
      process.stderr.write(`Warning: extract-import-map: ambiguous Ruby autoload root ${path}\n`);
    }
  }
  for (const file of rubyFiles) {
    if (rubyFailedPaths.has(file.path)) continue;
    const root = nearest(file.path, roots);
    if (root === undefined) continue;
    const { project, namespace, loader, ambiguous } = roots.get(root);
    if (ambiguous || unresolvedLoaders.has(loader)) continue;
    const path = file.path.slice(root ? root.length + 1 : 0).replace(/\.rb$/, '');
    const expected = [namespace, constantName(path, rubyInflections, rubyAcronyms, project, loader)].filter(Boolean).join('::');
    for (const name of rubyAnalyses.get(file.path).definitions) {
      if (name !== expected && !name.startsWith(`${expected}::`)) continue;
      const key = `${project}\0${name}`;
      if (!rubyConstantIndex.has(key)) rubyConstantIndex.set(key, []);
      rubyConstantIndex.get(key).push(file.path);
    }
  }
  for (const [key, paths] of rubyConstantIndex) {
    paths.sort();
    if (paths.length > 1) process.stderr.write(`Warning: extract-import-map: ambiguous Ruby constant ${key.split('\0')[1]}: ${paths.join(', ')}\n`);
  }
  return { rubyAnalyses, rubyFailures, rubyFailedPaths, rubyConstantIndex, rubyProjects, rubyInflections, rubyAcronyms };
}

export function resolveRubyDependencies(file, ruby, ctx) {
  const project = ctx.rubyProjects.get(file.path) ?? '';
  const resolved = new Set();
  const lookup = (name, nesting) => {
    const candidates = name.startsWith('::') ? [name.slice(2)] : [...nesting.map(scope => `${scope}::${name}`), name];
    for (const candidate of candidates) {
      const paths = ctx.rubyConstantIndex.get(`${project}\0${candidate}`);
      if (!paths) continue;
      if (paths.length === 1 && paths[0] !== file.path) resolved.add(paths[0]);
      return;
    }
  };
  for (const reference of ruby.references) lookup(reference.name, reference.nesting);
  for (const association of ruby.associations) {
    if (association.polymorphic) continue;
    const name = association.className ?? constantName(association.plural ? singularize(association.name) : association.name,
      ctx.rubyInflections, ctx.rubyAcronyms, project);
    const nesting = [];
    for (const scope of association.nesting) {
      let current = scope;
      while (current) {
        nesting.push(current);
        current = current.includes('::') ? current.slice(0, current.lastIndexOf('::')) : '';
      }
    }
    lookup(name, [...new Set(nesting)]);
  }
  return [...resolved];
}
