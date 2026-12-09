import { traceDownstream, traceUpstream } from "./hub-graph.js?v=20261225";

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_WIDTH = 1420;
const CARD_WIDTH = 246;
const CARD_HEIGHT = 80;
const CARD_STEP_X = 270;
const CARD_STEP_Y = 102;
const LEFT = 30;
const COLUMNS = 5;

const LAYERS = {
  OLT: { color: "#45c7e8", title: "OLT · ACCESO", subtitle: "Terminales de línea óptica" },
  EDFA: { color: "#f0ad55", title: "EDFA · AMPLIFICACIÓN", subtitle: "Amplificadores y puertos COM" },
  CHASIS: { color: "#a48df1", title: "CHASIS · SPLITTERS", subtitle: "Distribución óptica pasiva" },
  ODF: { color: "#39c7a1", title: "ODF · DISTRIBUCIÓN", subtitle: "Terminación de fibras y feeders" },
};

function svgNode(name, attributes = {}, label) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (label !== undefined) element.textContent = label;
  return element;
}

function addText(parent, x, y, value, className) {
  const text = svgNode("text", { x, y, class: className }, value);
  parent.appendChild(text);
  return text;
}

function equipmentSummary(node) {
  const meta = node.meta || {};
  if (node.layer === "OLT") return `${meta.ports?.length || 0} puertos PON · ${meta.slots?.length || 0} tarjetas`;
  if (node.layer === "EDFA") return `${meta.coms?.length || 0} puertos COM · ${meta.olts?.length || 0} entradas PON`;
  if (node.layer === "CHASIS") return `${meta.ratio || "Splitter"} · ${meta.inputs?.length || 0} IN / ${meta.outputs?.length || 0} OUT`;
  return `${meta.rows?.length || 0} filas · ${node.anomalies?.darkCount || 0} hilos oscuros`;
}

function addPhysicalPorts(group, node, x, y) {
  const count = node.layer === "ODF"
    ? 12
    : node.layer === "CHASIS"
      ? Math.min(12, Math.max(4, node.meta?.outputs?.length || 0))
      : node.layer === "EDFA"
        ? Math.min(12, Math.max(4, node.meta?.coms?.length || 0))
        : Math.min(12, Math.max(4, node.meta?.ports?.length || 0));
  const startX = x + 17;
  const step = 15;
  for (let index = 0; index < count; index += 1) {
    group.appendChild(svgNode("rect", {
      x: startX + index * step,
      y: y + 61,
      width: 9,
      height: 7,
      rx: 2,
      class: "port-dot",
    }));
  }
  addText(group, x + CARD_WIDTH - 12, y + 68, node.layer === "ODF" ? "HILOS" : "PUERTOS", "port-label")
    ?.setAttribute("text-anchor", "end");
}

function addEquipmentCard(parent, node, position, selected, highlighted, routeActive, portFocus, onSelect, onExpand) {
  const style = LAYERS[node.layer];
  if (!style) return;
  const { x, y } = position;
  const anomaly = node.anomalies || {};
  const hasAlert = anomaly.hasDamaged || anomaly.hasVacant || anomaly.hasSegmented;
  const isSelected = selected === node.external_id;
  const isPortTarget = portFocus?.nodeId === node.external_id;
  const group = svgNode("g", {
    class: [
      "equipment-node",
      isSelected ? "selected" : "",
      hasAlert || anomaly.hasDark ? "has-alert" : "",
      routeActive ? "route-match" : "",
      isPortTarget ? "port-target" : "",
      highlighted && !highlighted.has(node.external_id) ? "route-muted" : "",
    ].filter(Boolean).join(" "),
    "data-node-id": node.external_id,
    role: "button",
    tabindex: "0",
    "aria-label": `${node.layer} ${node.external_id}, ${equipmentSummary(node)}${isPortTarget ? `, puerto buscado: slot ${portFocus.slot}, PON ${portFocus.pon}` : ""}`,
  });
  group.appendChild(svgNode("title", {}, `${node.external_id} · ${equipmentSummary(node)}`));
  group.appendChild(svgNode("rect", {
    x, y, width: CARD_WIDTH, height: CARD_HEIGHT, rx: 6, class: "device-body",
  }));
  group.appendChild(svgNode("rect", {
    x, y: y + 7, width: 3, height: CARD_HEIGHT - 14, fill: style.color, class: "device-accent",
  }));
  group.appendChild(svgNode("circle", {
    cx: x + CARD_WIDTH - 16, cy: y + 16, r: 3.2, class: "device-led",
  }));
  addText(group, x + 15, y + 18, node.layer, "device-kind");
  addText(group, x + 15, y + 38, node.external_id, "device-name");
  addText(group, x + 15, y + 53, equipmentSummary(node), "device-meta");
  addPhysicalPorts(group, node, x, y);
  if (isPortTarget) {
    const badge = svgNode("g", { class: "port-target-badge" });
    badge.appendChild(svgNode("title", {}, `Puerto buscado · Slot ${portFocus.slot} · PON ${portFocus.pon}`));
    badge.appendChild(svgNode("rect", {
      x: x + 108, y: y + 7, width: 106, height: 17, rx: 8, class: "port-target-pill",
    }));
    let badgeText = "";
    if (portFocus.label) badgeText = `· ${portFocus.label}`;
    else if (portFocus.slot) badgeText = `S${portFocus.slot}${portFocus.pon != null ? ` · PON ${portFocus.pon}` : ""}`;
    if (badgeText) {
      addText(badge, x + 161, y + 18.5, badgeText, "port-target-label")
        ?.setAttribute("text-anchor", "middle");
    }
    group.appendChild(badge);
  }

  if (hasAlert || anomaly.darkCount) {
    const count = Number(Boolean(anomaly.hasDamaged))
      + Number(Boolean(anomaly.hasVacant))
      + Number(Boolean(anomaly.hasSegmented))
      + Number((anomaly.darkCount || 0) > 0);
    group.appendChild(svgNode("circle", {
      cx: x + CARD_WIDTH - 16, cy: y + 34, r: 8, class: "alert-badge",
    }));
    addText(group, x + CARD_WIDTH - 16, y + 37, String(count), "alert-count")
      ?.setAttribute("text-anchor", "middle");
  }

  const select = () => onSelect(node);
  const expand = () => onExpand?.(node);
  let selectTimer = null;
  let justDblClicked = false;
  group.addEventListener("click", () => {
    selectTimer = setTimeout(() => {
      if (!justDblClicked) select();
      justDblClicked = false;
    }, 220);
  });
  group.addEventListener("dblclick", event => {
    event.stopPropagation();
    clearTimeout(selectTimer);
    selectTimer = null;
    justDblClicked = true;
    expand();
  });
  group.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) expand();
      else select();
    }
  });
  parent.appendChild(group);
}

export function renderGraph(container, graph, options = {}) {
  const svg = document.getElementById("topology-svg");
  const {
    onSelect = () => {},
    onExpand = () => {},
    selected = null,
    mode = "physical",
    routeActive = false,
    portFocus = null,
    traversedEdgeIds = new Set(),
    onZoomChange = () => {},
  } = options;
  const orderedLayers = ["OLT", "EDFA", "CHASIS", "ODF"];
  const positions = new Map();
  const zoneStarts = new Map();
  let currentY = 18;

  for (const layer of orderedLayers) {
    const nodes = graph.byLayer[layer] || [];
    const rows = Math.max(1, Math.ceil(nodes.length / COLUMNS));
    zoneStarts.set(layer, currentY);
    const zoneHeight = 43 + rows * CARD_STEP_Y;
    for (let index = 0; index < nodes.length; index += 1) {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);
      positions.set(nodes[index].external_id, {
        x: LEFT + column * CARD_STEP_X,
        y: currentY + 43 + row * CARD_STEP_Y,
      });
    }
    currentY += zoneHeight + 10;
  }

  const svgHeight = currentY + 8;
  svg.setAttribute("viewBox", `0 0 ${SVG_WIDTH} ${svgHeight}`);
  svg.setAttribute("width", SVG_WIDTH);
  svg.setAttribute("height", svgHeight);
  svg.dataset.mode = mode;
  svg.replaceChildren();

  const defs = svgNode("defs");
  const marker = svgNode("marker", {
    id: "route-arrow", viewBox: "0 0 10 10", refX: "8", refY: "5",
    markerWidth: "5", markerHeight: "5", orient: "auto-start-reverse",
  });
  marker.appendChild(svgNode("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "#49c9e8" }));
  defs.appendChild(marker);
  svg.appendChild(defs);

  const backgrounds = svgNode("g", { "aria-hidden": "true" });
  orderedLayers.forEach((layer, index) => {
    const nodes = graph.byLayer[layer] || [];
    const rows = Math.max(1, Math.ceil(nodes.length / COLUMNS));
    const y = zoneStarts.get(layer);
    const zoneHeight = 43 + rows * CARD_STEP_Y;
    backgrounds.appendChild(svgNode("rect", {
      x: 15, y, width: SVG_WIDTH - 30, height: zoneHeight - 8, rx: 7,
      class: `zone-band${index % 2 ? " alt" : ""}`,
    }));
    const style = LAYERS[layer];
    backgrounds.appendChild(svgNode("rect", { x: 28, y: y + 16, width: 3, height: 17, rx: 1.5, fill: style.color }));
    addText(backgrounds, 39, y + 25, style.title, "zone-header-text");
    addText(backgrounds, 225, y + 25, style.subtitle, "zone-subtitle");
    addText(backgrounds, SVG_WIDTH - 32, y + 25, `${nodes.length} equipos`, "zone-count")
      ?.setAttribute("text-anchor", "end");
  });
  svg.appendChild(backgrounds);

  const upstreamPath = selected && !routeActive ? traceUpstream(selected, graph) : [];
  const highlighted = routeActive
    ? new Set(graph.nodes.map(node => node.external_id))
    : selected
      ? traceDownstream(selected, graph)
      : null;
  for (const id of upstreamPath) highlighted?.add(id);
  const activeEdges = new Set();
  if (routeActive) {
    for (const edge of graph.edges) activeEdges.add(`${edge.from}>${edge.to}`);
  }
  for (let index = 1; index < upstreamPath.length; index += 1) {
    activeEdges.add(`${upstreamPath[index - 1]}>${upstreamPath[index]}`);
  }

  const edgeGroup = svgNode("g", { "aria-hidden": "true" });
  for (const edge of graph.edges) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    const x1 = from.x + CARD_WIDTH / 2;
    const y1 = from.y + CARD_HEIGHT;
    const x2 = to.x + CARD_WIDTH / 2;
    const y2 = to.y;
    const middle = y1 + Math.max(12, (y2 - y1) / 2);
    const key = `${edge.from}>${edge.to}`;
    const isRoute = routeActive || activeEdges.has(key) || (selected && (edge.from === selected || edge.to === selected));
    const isTraversed = traversedEdgeIds.has(edge.id);
    const path = svgNode("path", {
      d: `M ${x1} ${y1} C ${x1} ${middle}, ${x2} ${middle}, ${x2} ${y2}`,
      class: `edge-path${edge.is_manual ? " manual-edge" : ""}${isRoute ? ` route-edge${routeActive ? " search-route" : ""}` : ""}${isTraversed ? " traversed-route" : ""}${highlighted && !isRoute ? " edge-muted" : ""}`,
      "marker-end": mode === "logical" ? "url(#route-arrow)" : "",
    });
    const portRoute = edge.is_manual
      ? ` · ${edge.from_port_label || edge.from_port_key} → ${edge.to_port_label || edge.to_port_key}`
      : "";
    path.appendChild(svgNode("title", {}, `${edge.is_manual ? "Enlace manual · " : ""}${edge.from} → ${edge.to}${portRoute}${edge.label ? ` · ${edge.label}` : ""}`));
    edgeGroup.appendChild(path);
  }
  svg.appendChild(edgeGroup);

  const equipmentGroup = svgNode("g");
  for (const node of graph.nodes) {
    const position = positions.get(node.external_id);
    if (position) addEquipmentCard(equipmentGroup, node, position, selected, highlighted, routeActive, portFocus, onSelect, onExpand);
  }
  svg.appendChild(equipmentGroup);

  let zoom = 1;
  const setZoom = value => {
    zoom = Math.min(1.7, Math.max(.55, value));
    svg.style.width = `${SVG_WIDTH * zoom}px`;
    svg.style.height = `${svgHeight * zoom}px`;
    onZoomChange(zoom);
  };
  setZoom(1);

  return {
    zoom: delta => setZoom(zoom + delta),
    resetZoom: () => setZoom(1),
    fit: () => setZoom(Math.min(1.7, Math.max(.55, (container.clientWidth - 26) / SVG_WIDTH))),
  };
}
