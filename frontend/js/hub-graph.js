const LAYERS = ["OLT", "EDFA", "CHASIS", "ODF"];
const BUFFER_COLOR_NAMES = [
  "AZUL", "NARANJA", "VERDE", "MARRON", "GRIS", "BLANCO",
  "ROJO", "NEGRO", "AMARILLO", "MORA", "ROSA", "AGUA",
];

function normalizeSearch(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

function containsValue(source, query) {
  return normalizeSearch(source).includes(normalizeSearch(query));
}

function matchesSearch(source, query) {
  const terms = normalizeSearch(query).match(/[a-z]+|[0-9]+/g) || [];
  return terms.length
    ? terms.every(term => containsValue(source, term))
    : containsValue(source, query);
}

function matchesNumber(source, query) {
  const sourceNumber = String(source ?? "").match(/[0-9]+/)?.[0];
  const queryNumber = String(query ?? "").match(/[0-9]+/)?.[0];
  return sourceNumber && queryNumber
    ? sourceNumber === queryNumber
    : containsValue(source, query);
}

function matchesOltId(source, query) {
  const sourceNumber = String(source ?? "").match(/[0-9]+$/)?.[0];
  const queryNumber = String(query ?? "").match(/[0-9]+/)?.[0];
  return sourceNumber && queryNumber
    ? sourceNumber === queryNumber
    : containsValue(source, query);
}

function portSlug(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "port";
}

export function parseRouteQuery(query) {
  const text = normalizeSearch(query);
  const route = {};
  const expressions = [
    ["olt", /\b(?:numero\s+de\s+)?olt\s*(?:numero\s*)?[-:#]?\s*([0-9]+)\b/],
    ["slot", /\b(?:numero\s+de\s+)?slot\s*(?:numero\s*)?[-:#]?\s*([0-9]+)\b/],
    ["pon", /\b(?:numero\s+de\s+)?pon\s*(?:numero\s*)?[-:#]?\s*([0-9]+)\b/],
    ["edfa", /\b(?:numero\s+de\s+)?edfa\s*(?:numero\s*)?[-:#]?\s*([0-9]+)\b/],
    ["com", /\b(?:numero\s+de\s+)?com\s*(?:numero\s*)?[-:#]?\s*([0-9]+(?:\s*:\s*[0-9]+)?)\b/],
    ["chasis", /\b(?:numero\s+de\s+)?(?:chasis|chassis)\s*(?:numero\s*)?[-:#]?\s*([0-9]+)\b/],
    ["chasisSlot", /\b(?:chasis|chassis)(?:\s+[0-9]+)?\s+slot\s*(?:numero\s*)?[-:#]?\s*([a-z]?[0-9]+(?:\s*:\s*[0-9]+)?)\b|\b(s[0-9]+\s*:\s*[0-9]+)\b/],
    ["splitter", /\bsplitter\s*[-:#]?\s*(1\s*(?:a|:|x)\s*[24])\b|\b(1\s*a\s*[24])\b/],
    ["odfFeeder", /\b(?:odf\s+)?feeder\s*[-:#]?\s*([a-z0-9-]+)\b/],
    ["buffer", /\bbuffer\b(?:\s+(?:por|color|numero|num|n\.?))*\s+(azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+)(?:\s+(?:azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+))?\b/],
    ["hilo", /\bhilo\b(?:\s+(?:por|color|numero|num|n\.?))*\s+(azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+)(?:\s+(?:azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+))?\b/],
    ["odf", /\b(?:numero\s+de\s+)?odf\s+(?!feeder\b)([a-z0-9-]+)\b/],
  ];
  for (const [field, expression] of expressions) {
    const match = text.match(expression);
    if (match) route[field] = (match[1] || match[2]).replace(/\s+/g, "");
  }
  if (route.splitter) route.splitter = route.splitter.replace(/\s*(?:a|x)\s*/g, ":");
  if (route.buffer === "morado") route.buffer = "mora";
  if (route.hilo === "morado") route.hilo = "mora";
  if (route.chasisSlot && /\b(?:chasis|chassis)\s+[0-9]+\s+slot\b/.test(text)
    && !/\bolt\b.*?\bslot\b/.test(text)) delete route.slot;
  return route;
}

function stripStructuredRouteTerms(query) {
  const patterns = [
    /\b(?:numero\s+de\s+)?olt\s*(?:numero\s*)?[-:#]?\s*[0-9]+\b/g,
    /\b(?:numero\s+de\s+)?slot\s*(?:numero\s*)?[-:#]?\s*(?:s[0-9]+\s*:\s*[0-9]+|[0-9]+)\b/g,
    /\b(?:numero\s+de\s+)?pon\s*(?:numero\s*)?[-:#]?\s*[0-9]+\b/g,
    /\b(?:numero\s+de\s+)?edfa\s*(?:numero\s*)?[-:#]?\s*[0-9]+\b/g,
    /\b(?:numero\s+de\s+)?com\s*(?:numero\s*)?[-:#]?\s*[0-9]+(?:\s*:\s*[0-9]+)?\b/g,
    /\b(?:numero\s+de\s+)?(?:chasis|chassis)\s*(?:numero\s*)?[-:#]?\s*[0-9]+\b/g,
    /\b(?:chasis|chassis)(?:\s+[0-9]+)?\s+slot\s*(?:numero\s*)?[-:#]?\s*[a-z]?[0-9]+(?:\s*:\s*[0-9]+)?\b/g,
    /\bs[0-9]+\s*:\s*[0-9]+\b/g,
    /\bsplitter\s*[-:#]?\s*1\s*(?:a|:|x)\s*[24]\b/g,
    /\b1\s*a\s*[24]\b/g,
    /\b(?:odf\s+)?feeder\s*[-:#]?\s*[a-z0-9-]+\b/g,
    /\bbuffer\b(?:\s+(?:por|color|numero|num|n\.?))*\s+(?:azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+)(?:\s+(?:azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+))?\b/g,
    /\bhilo\b(?:\s+(?:por|color|numero|num|n\.?))*\s+(?:azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+)(?:\s+(?:azul|naranja|verde|marron|gris|blanco|rojo|negro|amarillo|mora|morado|rosa|agua|[0-9]+))?\b/g,
    /\b(?:numero\s+de\s+)?odf\s+(?!feeder\b)[a-z0-9-]+\b/g,
  ];
  return patterns.reduce((text, pattern) => text.replace(pattern, " "), query)
    .replace(/\s+/g, " ")
    .trim();
}

function matchesFiberColor(source, query) {
  const rawQuery = normalizeSearch(query).trim();
  const normalizedQuery = rawQuery === "morado" ? "mora" : rawQuery === "aqua" ? "agua" : rawQuery;
  const numericColor = Number(normalizedQuery);
  if (Number.isInteger(numericColor) && numericColor >= 1 && numericColor <= BUFFER_COLOR_NAMES.length) {
    return String(source ?? "").trim() === normalizedQuery
      || containsValue(source, BUFFER_COLOR_NAMES[numericColor - 1]);
  }
  const colorIndex = BUFFER_COLOR_NAMES.indexOf(normalizedQuery.toUpperCase());
  return containsValue(source, query)
    || (colorIndex >= 0 && String(source ?? "").trim() === String(colorIndex + 1));
}

function routeFilterGroups(graph, route = {}) {
  const groups = [];
  const addGroup = (layer, fields, matcher) => {
    const active = Object.values(fields).some(value => String(value ?? "").trim());
    if (!active) return;
    groups.push({
      layer,
      ids: new Set(
        graph.nodes
          .filter(node => node.layer === layer && matcher(node, fields))
          .map(node => node.external_id),
      ),
    });
  };

  addGroup("OLT", {
    olt: route.olt,
    slot: route.slot,
    pon: route.pon,
  }, (node, fields) => {
    const ports = node.meta?.ports || [];
    return (!fields.olt || matchesOltId(node.external_id, fields.olt))
      && ((!fields.slot && !fields.pon) || ports.some(port =>
        (!fields.slot || matchesNumber(port.slot, fields.slot))
        && (!fields.pon || matchesNumber(port.port ?? port.pon, fields.pon)),
      ));
  });

  addGroup("EDFA", {
    edfa: route.edfa,
    com: route.com,
  }, (node, fields) => {
    const ports = node.meta?.coms || [];
    return (!fields.edfa || containsValue(node.external_id, fields.edfa))
      && (!fields.com || ports.some(port => containsValue(port, fields.com)));
  });

  addGroup("CHASIS", {
    chasis: route.chasis,
    splitter: route.splitter,
    chasisSlot: route.chasisSlot,
  }, (node, fields) => {
    const endpoints = [...(node.meta?.inputs || []), ...(node.meta?.outputs || [])];
    return (!fields.chasis || containsValue(node.external_id, fields.chasis))
      && (!fields.splitter || containsValue(node.meta?.ratio, fields.splitter))
      && (!fields.chasisSlot || endpoints.some(value => containsValue(value, fields.chasisSlot)));
  });

  addGroup("ODF", {
    odf: route.odf,
    odfFeeder: route.odfFeeder,
    buffer: route.buffer,
    hilo: route.hilo,
  }, (node, fields) => {
    const odfRows = (node.meta?.rows || []).filter(row => !(
      row.length > 0 && row.every((value, index) => String(value).trim() === String(index + 1))
    ));
    const rows = odfRows.flat();
    const assignedBuffers = Object.values(node.meta?.port_overrides || {})
      .map(value => value?.buffer)
      .filter(Boolean);
    const relatedFeeders = graph.feeders.filter(item =>
      (node.feeders || []).some(feeder => containsValue(feeder, item.feeder)));
    const feederValues = [
      ...(node.feeders || []),
      ...relatedFeeders.map(item => item.feeder),
    ];
    const bufferValues = [
      ...assignedBuffers,
      ...relatedFeeders.map(item => item.buffer),
      ...rows,
    ];
    const threadValues = [
      ...rows,
      ...odfRows.map((_, index) => String(index + 1)),
      ...relatedFeeders.map(item => item.hilo),
    ];
    return (!fields.odf || containsValue(node.external_id, fields.odf))
      && (!fields.odfFeeder || feederValues.some(value => containsValue(value, fields.odfFeeder)))
      && (!fields.buffer || bufferValues.some(value => matchesFiberColor(value, fields.buffer)))
      && (!fields.hilo || threadValues.some(value => matchesFiberColor(value, fields.hilo)));
  });
  return groups;
}

function connectedComponents(graph) {
  const neighbors = new Map(graph.nodes.map(node => [node.external_id, new Set()]));
  for (const edge of graph.edges) {
    neighbors.get(edge.from)?.add(edge.to);
    neighbors.get(edge.to)?.add(edge.from);
  }
  const components = [];
  const visited = new Set();
  for (const node of graph.nodes) {
    if (visited.has(node.external_id)) continue;
    const component = new Set([node.external_id]);
    const queue = [node.external_id];
    visited.add(node.external_id);
    while (queue.length) {
      const current = queue.shift();
      for (const adjacent of neighbors.get(current) || []) {
        if (visited.has(adjacent)) continue;
        visited.add(adjacent);
        component.add(adjacent);
        queue.push(adjacent);
      }
    }
    components.push(component);
  }
  return components;
}

function edgeMatchesRoute(edge, graph, route) {
  const source = graph.byExternal.get(edge.from);
  if (source?.layer === "OLT") {
    if (edge.from_port_key) {
      const sourcePort = (source.meta?.ports || []).find(port => (
        `olt-${portSlug(port.slot)}-${portSlug(port.pon)}-${portSlug(port.port)}`
        === edge.from_port_key
      ));
      if (sourcePort) {
        return (!route.slot || matchesNumber(sourcePort.slot, route.slot))
          && (!route.pon || matchesNumber(sourcePort.port ?? sourcePort.pon, route.pon));
      }
    }
    const slot = edge.label.match(/\bSLOT\s*([0-9]+)\b/i)?.[1];
    const pon = edge.label.match(/\bPON\s*([0-9]+)\b/i)?.[1];
    if (route.slot && !matchesNumber(slot, route.slot)) return false;
    if (route.pon && !matchesNumber(pon, route.pon)) return false;
  }
  if (source?.layer === "CHASIS" && route.chasisSlot
    && !containsValue(edge.label, route.chasisSlot)) return false;
  return true;
}

function routeNeighborhood(graph, seeds, route, layer) {
  const inbound = new Map(graph.nodes.map(node => [node.external_id, []]));
  const outbound = new Map(graph.nodes.map(node => [node.external_id, []]));
  for (const edge of graph.edges) {
    if (!edgeMatchesRoute(edge, graph, route || {})) continue;
    outbound.get(edge.from)?.push(edge.to);
    inbound.get(edge.to)?.push(edge.from);
  }
  const visible = new Set(seeds);
  const upstreamSeeds = [];
  const downstreamSeeds = [];
  for (const id of seeds) {
    const seedLayer = layer || graph.byExternal.get(id)?.layer;
    if (seedLayer !== "OLT") upstreamSeeds.push(id);
    if (seedLayer !== "ODF") downstreamSeeds.push(id);
  }
  const trace = (startIds, adjacency) => {
    const visited = new Set(startIds);
    const queue = [...startIds];
    while (queue.length) {
      for (const adjacent of adjacency.get(queue.shift()) || []) {
        if (visited.has(adjacent)) continue;
        visited.add(adjacent);
        queue.push(adjacent);
      }
    }
    return visited;
  };
  for (const id of trace(upstreamSeeds, inbound)) visible.add(id);
  for (const id of trace(downstreamSeeds, outbound)) visible.add(id);
  return visible;
}

export function buildGraph(nodes, edgesFromApi, feeders = []) {
  const byLayer = Object.fromEntries(LAYERS.map(layer => [layer, []]));
  const byExternal = new Map();
  const idToExternal = new Map();

  for (const node of nodes) {
    byLayer[node.layer]?.push(node);
    byExternal.set(node.external_id, node);
    idToExternal.set(node.id, node.external_id);
    const portText = [
      ...(node.meta?.ports || []).map(port => [
        port.slot, port.pon, port.port, ...(port.feeders || []), port.raw,
      ].join(" ")),
      ...(node.meta?.coms || []),
      ...(node.meta?.inputs || []),
      ...(node.meta?.outputs || []),
      ...(node.meta?.rows || []).flat(),
      ...Object.entries(node.meta?.port_overrides || {}).flatMap(([key, value]) => [
        key, value.alias, value.notes, value.buffer,
      ]),
    ];
    node.searchBlob = [
      node.external_id,
      node.label,
      ...(node.feeders || []),
      ...portText,
      JSON.stringify(node.meta || {}),
      JSON.stringify(node.meta?.technical || {}),
    ].join(" ");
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
  const query = stripStructuredRouteTerms(normalizeSearch(filters.query));
  const route = { ...parseRouteQuery(filters.query) };
  for (const [field, value] of Object.entries(filters.route || {})) {
    if (String(value ?? "").trim()) route[field] = value;
  }
  const feederMatches = new Set(
    graph.feeders
      .filter(feeder => matchesSearch(JSON.stringify(feeder), query))
      .map(feeder => feeder.feeder),
  );
  const criteria = routeFilterGroups(graph, route);
  if (query) {
    criteria.push({
      layer: null,
      ids: new Set(graph.nodes
        .filter(node => matchesSearch(node.searchBlob, query)
          || (node.feeders || []).some(feeder => feederMatches.has(feeder)))
        .map(node => node.external_id)),
    });
  }
  if (filters.feeder) {
    criteria.push({
      layer: null,
      ids: new Set(graph.nodes
        .filter(node => (node.feeders || []).includes(filters.feeder))
        .map(node => node.external_id)),
    });
  }
  if (filters.anomaly) {
    criteria.push({
      layer: null,
      ids: new Set(graph.nodes
        .filter(node => {
          const anomaly = node.anomalies || {};
          if (filters.anomaly === "alerts") {
            return anomaly.hasDamaged || anomaly.hasVacant || anomaly.hasSegmented || anomaly.darkCount > 0;
          }
          if (filters.anomaly === "damaged") return anomaly.hasDamaged;
          if (filters.anomaly === "vacant") return anomaly.hasVacant;
          if (filters.anomaly === "segmented") return anomaly.hasSegmented;
          if (filters.anomaly === "dark") return anomaly.darkCount > 0;
          return true;
        })
        .map(node => node.external_id)),
    });
  }

  const components = connectedComponents(graph);
  const matchedIds = new Set();
  for (const component of components) {
    if (criteria.some(group => ![...group.ids].some(id => component.has(id)))) continue;
    let routeScope = component;
    for (const group of criteria) {
      const anchors = [...group.ids].filter(id => component.has(id));
      const neighborhood = routeNeighborhood(graph, anchors, route, group.layer);
      routeScope = new Set([...routeScope].filter(id => neighborhood.has(id)));
    }
    for (const id of routeScope) matchedIds.add(id);
  }
  const nodes = graph.nodes.filter(node =>
    matchedIds.has(node.external_id) && (!filters.layer || node.layer === filters.layer),
  );

  const visible = new Set(nodes.map(node => node.external_id));
  const byLayer = Object.fromEntries(LAYERS.map(layer => [layer, []]));
  for (const node of nodes) byLayer[node.layer]?.push(node);
  return {
    ...graph,
    nodes,
    byLayer,
    edges: graph.edges.filter(edge => (
      visible.has(edge.from)
      && visible.has(edge.to)
      && edgeMatchesRoute(edge, graph, route)
    )),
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
