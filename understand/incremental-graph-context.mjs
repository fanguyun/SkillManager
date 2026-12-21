export function indexIncrementalGraph(graph, retainedIds, currentPaths) {
  const nodesByPath = new Map();
  const pathById = new Map();
  const nodesById = new Map();
  for (const node of graph.nodes) {
    if (typeof node.filePath !== 'string') continue;
    const filePath = (process.platform === 'win32' ? node.filePath.replaceAll('\\', '/') : node.filePath)
      .replace(/^\.\//, '');
    pathById.set(node.id, filePath);
    nodesById.set(node.id, node);
    if (!nodesByPath.has(filePath)) nodesByPath.set(filePath, []);
    nodesByPath.get(filePath).push(node);
  }
  const internalEdges = new Map();
  const inboundEdges = new Map();
  const dependentFiles = new Map();
  const semanticTargets = new Map();
  for (const edge of graph.edges) {
    const sourcePath = pathById.get(edge.source);
    const targetPath = pathById.get(edge.target);
    if (!targetPath) continue;
    if (sourcePath === targetPath) {
      if (!internalEdges.has(sourcePath)) internalEdges.set(sourcePath, []);
      internalEdges.get(sourcePath).push(edge);
      continue;
    }
    if (edge.type === 'imports') continue;
    if (retainedIds.has(edge.source)) {
      if (!inboundEdges.has(targetPath)) inboundEdges.set(targetPath, []);
      inboundEdges.get(targetPath).push(edge);
    }
    if (!sourcePath) continue;
    if (currentPaths.has(sourcePath)) {
      if (!dependentFiles.has(targetPath)) dependentFiles.set(targetPath, new Set());
      dependentFiles.get(targetPath).add(sourcePath);
    }
    if (currentPaths.has(targetPath) && retainedIds.has(edge.target)) {
      if (!semanticTargets.has(sourcePath)) semanticTargets.set(sourcePath, new Map());
      const node = nodesById.get(edge.target);
      semanticTargets.get(sourcePath).set(node.id, {
        id: node.id, type: node.type, name: node.name, filePath: targetPath,
        ...(node.lineRange ? { lineRange: node.lineRange } : {}),
      });
    }
  }
  return { nodesByPath, internalEdges, inboundEdges, dependentFiles, semanticTargets };
}
