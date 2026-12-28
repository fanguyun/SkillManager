import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveContainers, getContainerBasis } from '../../packages/core/dist/containers.js';
import { ContainerLabelSchema, GraphEdgeSchema, GraphNodeSchema, LayerSchema } from '../../packages/core/dist/schema.js';
import { resolveUaDir } from '../../packages/core/dist/persistence/data-directory.js';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const memberKey = nodeIds => JSON.stringify([...nodeIds].sort());

function readInputs(projectRoot) {
  const intermediate = join(resolveUaDir(realpathSync(projectRoot)), 'intermediate');
  const assembled = readJson(join(intermediate, 'assembled-graph.json'));
  const layers = LayerSchema.array().parse(readJson(join(intermediate, 'layers.json')));
  const nodes = GraphNodeSchema.array().parse(assembled.nodes);
  const edges = GraphEdgeSchema.array().parse(assembled.edges);
  if (new Set(layers.map(layer => layer.id)).size !== layers.length) {
    throw new Error('Container naming requires unique layer IDs');
  }
  const groups = layers.flatMap(layer => {
    const basis = getContainerBasis(nodes, edges, layer.nodeIds);
    const { containers } = deriveContainers(basis.nodes, basis.edges);
    const communities = containers.filter(container => container.strategy === 'community' && container.nodeIds.length >= 2);
    if (communities.length === 0) return [];
    const byId = new Map(basis.nodes.map(node => [node.id, node]));
    return [{
      layerId: layer.id,
      name: layer.name,
      description: layer.description,
      containers: communities.map(container => ({
        nodeIds: container.nodeIds,
        nodes: container.nodeIds.map(nodeId => {
          const { id, name, filePath, summary, tags } = byId.get(nodeId);
          return { id, name, filePath, summary, tags };
        }),
      })),
    }];
  });
  return { intermediate, layers, groups };
}

function writeJson(path, value) {
  const temporary = `${path}.pending-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

export function prepareContainerLabels(projectRoot) {
  const { intermediate, groups } = readInputs(projectRoot);
  writeJson(join(intermediate, 'container-groups.json'), groups);
  return groups;
}

export function applyContainerLabels(projectRoot) {
  const { intermediate, layers, groups } = readInputs(projectRoot);
  const entries = readJson(join(intermediate, 'container-labels.json'));
  if (!Array.isArray(entries)) throw new Error('Container labels must be an array');
  const expected = new Map(groups.map(group => [group.layerId, group]));
  const labelsByLayer = new Map();
  for (const entry of entries) {
    const group = expected.get(entry?.layerId);
    if (!group || labelsByLayer.has(entry.layerId)) {
      throw new Error(`Unexpected or duplicate container layer: ${entry?.layerId}`);
    }
    const remaining = new Set(group.containers.map(container => memberKey(container.nodeIds)));
    const names = new Set();
    const labels = ContainerLabelSchema.array().parse(entry.labels).map(label => {
      const name = label.name.trim();
      const description = label.description?.trim();
      if (!name || !description || names.has(name)) {
        throw new Error(`Container names must be unique and include a description: ${entry.layerId}`);
      }
      if (!remaining.delete(memberKey(label.nodeIds))) {
        throw new Error(`Container members must match one derived group exactly: ${entry.layerId}`);
      }
      names.add(name);
      return { name, description, nodeIds: label.nodeIds };
    });
    if (remaining.size > 0) throw new Error(`Missing container labels: ${entry.layerId}`);
    labelsByLayer.set(entry.layerId, labels);
  }
  if (labelsByLayer.size !== expected.size) throw new Error('Missing container layers');
  const updatedLayers = layers.map(({ containerLabels: _previousLabels, ...layer }) => ({
    ...layer,
    ...(labelsByLayer.has(layer.id) && { containerLabels: labelsByLayer.get(layer.id) }),
  }));
  writeJson(join(intermediate, 'layers.json'), updatedLayers);
  return updatedLayers;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [action, projectRoot] = process.argv.slice(2);
  if (!projectRoot || process.argv.length !== 4 || !['prepare', 'apply'].includes(action)) {
    throw new Error('Usage: node container-labels.mjs <prepare|apply> <projectRoot>');
  }
  const result = action === 'prepare' ? prepareContainerLabels(projectRoot) : applyContainerLabels(projectRoot);
  process.stdout.write(`${action}: ${result.length} layers\n`);
}
