const sourceTypes = new Set(['file', 'function', 'class', 'config', 'document', 'service', 'pipeline', 'schema', 'resource', 'table', 'endpoint']);

export function assertSourceAttribution(nodes, completedFiles, label) {
  const completed = new Set(completedFiles);
  for (const node of nodes) {
    if (sourceTypes.has(node?.type) && (typeof node.filePath !== 'string' || !node.filePath)) {
      throw new Error(`${label}: source node '${node.id}' requires filePath`);
    }
    if (node?.filePath !== undefined && !completed.has(node.filePath)) {
      throw new Error(`${label}: node '${node.id}' is outside completed files; failed files must not contribute graph nodes`);
    }
  }
}
