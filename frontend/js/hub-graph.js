const LAYERS = ["OLT", "EDFA", "CHASIS", "ODF"];

export function buildGraph(nodes, edgesFromApi, feeders = []) {
  const byLayer = Object.fromEntries(LAYERS.map(layer => [layer, []]));
  const byExternal = new Map();
  const idToExternal = new Map();

  for (const node of nodes) {
    byLayer[node.layer]?.push(node);
    byExternal.set(node.external_id, node);
    idToExternal.set(node.id, node.external_id);
    node.searchBlob = [
      node.external_id,
      node.label,
      ...(node.feeders || []),
      JSON.stringify(node.meta || {}),
    ].join(" ").toLocaleLowerCase();
  }

  const edges = [];
  const seen = new Set();
  for (const edge of edgesFromApi) {
    const from = idToExternal.get(edge.from_node);
    const to = idToExternal.get(edge.to_node);
    if (!from || !to || from === to) continue;
    const key = `${from}>${to}>${edge.from_port_key || ""}>${edge.to_port_key || ""}>${edge.label || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({
      id: edge.id,
      from,
      to,
      label: edge.label || "",
      is_manual: Boolean(edge.is_manual),
      from_port_key: edge.from_port_key || "",
      to_port_key: edge.to_port_key || "",
      from_port_label: edge.from_port_label || "",
      to_port_label: edge.to_port_label || "",
    });
  }

  return { nodes, edges, byLayer, byExternal, feeders };
}

export function filterGraph(graph, filters) {
  const query = filters.query?.toLocaleLowerCase() || "";
  const feederMatches = new Set(
    graph.feeders
      .filter(feeder => JSON.stringify(feeder).toLocaleLowerCase().includes(query))
      .map(feeder => feeder.feeder),
  );
  const nodes = graph.nodes.filter(node => {
    if (filters.layer && node.layer !== filters.layer) return false;
    if (filters.feeder && !(node.feeders || []).includes(filters.feeder)) return false;
    if (query && !node.searchBlob.includes(query) && !(node.feeders || []).some(feeder => feederMatches.has(feeder))) return false;

    const anomaly = node.anomalies || {};
    if (filters.anomaly === "alerts" && !(
      anomaly.hasDamaged || anomaly.hasVacant || anomaly.hasSegmented || anomaly.darkCount > 0
    )) return false;
    if (filters.anomaly === "damaged" && !anomaly.hasDamaged) return false;
    if (filters.anomaly === "vacant" && !anomaly.hasVacant) return false;
    if (filters.anomaly === "segmented" && !anomaly.hasSegmented) return false;
    if (filters.anomaly === "dark" && !(anomaly.darkCount > 0)) return false;
    return true;
  });

  const visible = new Set(nodes.map(node => node.external_id));
  const byLayer = Object.fromEntries(LAYERS.map(layer => [layer, []]));
  for (const node of nodes) byLayer[node.layer]?.push(node);
  return {
    ...graph,
    nodes,
    byLayer,
    edges: graph.edges.filter(edge => visible.has(edge.from) && visible.has(edge.to)),
  };
}

export function traceUpstream(nodeId, graph) {
  if (!nodeId) return [];
  const queue = [[nodeId]];
  const visited = new Set([nodeId]);

  while (queue.length) {
    const path = queue.shift();
    const currentId = path[path.length - 1];
    const currentNode = graph.byExternal.get(currentId);
    if (currentNode?.layer === "OLT") return path.reverse();

    const upstream = graph.edges
      .filter(edge => edge.to === currentId)
      .map(edge => edge.from)
      .sort((a, b) => (graph.byExternal.get(a)?.layer || "").localeCompare(graph.byExternal.get(b)?.layer || ""));
    for (const sourceId of upstream) {
      if (visited.has(sourceId)) continue;
      visited.add(sourceId);
      queue.push([...path, sourceId]);
    }
  }
  return [nodeId];
}

export function traceDownstream(nodeId, graph) {
  if (!nodeId) return new Set();
  const visible = new Set([nodeId]);
  const queue = [nodeId];
  while (queue.length) {
    const current = queue.shift();
    for (const edge of graph.edges) {
      if (edge.from !== current || visible.has(edge.to)) continue;
      visible.add(edge.to);
      queue.push(edge.to);
    }
  }
  return visible;
}
