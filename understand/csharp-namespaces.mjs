import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import sax from 'sax';

function projectIndex(projectRoot, files) {
  const projects = new Map();
  const byDirectory = new Map();
  for (const file of files) {
    if (!/\.csproj$/i.test(file.path)) continue;
    const directory = posix.dirname(file.path);
    if (!byDirectory.has(directory)) byDirectory.set(directory, []);
    byDirectory.get(directory).push(file.path);
    projects.set(file.path, new Set([file.path]));
  }
  for (const [path, references] of projects) {
    const parser = sax.parser(true, { xmlns: true });
    const stack = [];
    parser.onopentag = tag => {
      const attributes = Object.fromEntries(Object.values(tag.attributes).map(attribute => [attribute.local, attribute.value]));
      stack.push({ name: tag.local, attributes, excluded: Boolean(attributes.Condition) || stack.at(-1)?.excluded, text: '' });
    };
    parser.ontext = text => { if (stack.length) stack.at(-1).text += text; };
    parser.oncdata = parser.ontext;
    parser.onclosetag = () => {
      const entry = stack.pop();
      if (entry.name === 'ReferenceOutputAssembly' && entry.text.trim().toLowerCase() === 'false' && stack.length) stack.at(-1).excluded = true;
      if (entry.name !== 'ProjectReference' || entry.excluded || entry.attributes.ReferenceOutputAssembly?.toLowerCase() === 'false') return;
      const include = entry.attributes.Include;
      if (!include || /[$*?;]/.test(include)) return;
      const target = posix.normalize(posix.join(posix.dirname(path), include.replaceAll('\\', '/')));
      if (projects.has(target)) references.add(target);
    };
    parser.write(readFileSync(join(projectRoot, path), 'utf8')).close();
  }
  for (const references of projects.values()) {
    for (const project of references) for (const target of projects.get(project) ?? []) references.add(target);
  }
  const owners = new Map();
  for (const file of files) {
    let directory = posix.dirname(file.path);
    while (!byDirectory.has(directory) && directory !== '.') directory = posix.dirname(directory);
    owners.set(file.path, byDirectory.get(directory) ?? ['']);
  }
  return { projects, owners };
}

export function buildCSharpNamespaces(projectRoot, files, analyses) {
  const { projects, owners } = projectIndex(projectRoot, files);
  const declarations = new Map();
  const byName = new Map();
  const globalImports = new Map();
  const namespaceImportMap = Object.fromEntries(files.map(file => [file.path, []]));
  for (const [path, analysis] of analyses) {
    for (const projectPath of owners.get(path)) {
      for (const name of analysis.namespaces ?? []) {
        const id = `module:csharp-namespace:${projectPath}:${name}`;
        if (!declarations.has(id)) {
          declarations.set(id, { name, projectPath, declaringFiles: new Set() });
          if (!byName.has(name)) byName.set(name, []);
          byName.get(name).push(id);
        }
        declarations.get(id).declaringFiles.add(path);
      }
      if (!globalImports.has(projectPath)) globalImports.set(projectPath, []);
      globalImports.get(projectPath).push(...(analysis.imports ?? []).filter(imported => imported.isGlobal));
    }
  }
  for (const [path, analysis] of analyses) {
    const resolved = new Set();
    for (const project of owners.get(path)) {
      const visible = projects.get(project) ?? new Set([project]);
      const imports = [...(analysis.imports ?? []), ...(globalImports.get(project) ?? [])];
      for (const imported of imports) {
        if (imported.kind === 'static') continue;
        const source = imported.source.replace(/^global::/, '');
        if (source.includes('::')) continue;
        const candidates = [];
        let namespace = imported.source.startsWith('global::') ? '' : imported.namespace ?? '';
        while (namespace) {
          candidates.push(`${namespace}.${source}`);
          namespace = namespace.includes('.') ? namespace.slice(0, namespace.lastIndexOf('.')) : '';
        }
        candidates.push(source);
        for (const name of candidates) {
          const matches = (byName.get(name) ?? []).filter(id => visible.has(declarations.get(id).projectPath));
          for (const id of matches) resolved.add(id);
          if (matches.length) break;
        }
      }
    }
    namespaceImportMap[path] = [...resolved].sort();
  }
  const csharpNamespaces = Object.fromEntries([...declarations].sort(([first], [second]) => first < second ? -1 : first > second ? 1 : 0)
    .map(([id, declaration]) => [id, { ...declaration, declaringFiles: [...declaration.declaringFiles].sort() }]));
  return { namespaceImportMap, csharpNamespaces };
}
