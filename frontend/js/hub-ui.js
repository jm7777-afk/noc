import {
  PROJECT_ID,
  analyzeExcelImport,
  applyExcelImport,
  applyRouteSimulation,
  checkApi,
  createNode as createProjectNode,
  createPort,
  createProject as createNocProject,
  deleteManualEdge,
  deleteNode,
  deleteNodePanelProfile,
  deletePort,
  fetchEdges,
  fetchFeeders,
  fetchImports,
  fetchPorts,
  fetchPortHistory,
  fetchNodes,
  fetchProjects,
  fetchSimulations,
  updatePort,
  updatePortsBulk,
  updateNodeTechnical,
  updateNode,
  updateNodePanelProfile,
  updateProject,
} from "./hub-api.js?v=20261210-v3-8";
import { confirmAction } from "./app-dialog.js?v=1";
import { buildGraph, filterGraph, parseRouteQuery, traceDownstream, traceUpstream } from "./hub-graph.js?v=20261225";
import { exportCSV, renderMatrix } from "./hub-matrix.js?v=20261214";
import { BUFFER_COLOR_SEQUENCE, getDeviceFrontSummary, renderDeviceFront, renderRackOverview } from "./hub-rack.js?v=20261210-v3-11";
import { createDevicePanelProfileEditor } from "./device-panel-profile.js?v=20261210-v3-1";

const byId = id => document.getElementById(id);
const els = {
  connectionStatus: byId("connection-status"),
  statusDot: document.querySelector(".status-dot"),
  search: byId("search-input"),
  layer: byId("layer-filter"),
  feeder: byId("feeder-filter"),
  anomaly: byId("anomaly-filter"),
  resetFilters: byId("btn-reset-filters"),
  diagram: byId("diagram-scroll"),
  empty: byId("diagram-empty"),
  resultCount: byId("result-count"),
  subtitle: byId("diagram-subtitle"),
  total: byId("kpi-total"),
  links: byId("kpi-links"),
  alerts: byId("kpi-alerts"),
  dark: byId("kpi-dark"),
  alertCount: byId("nav-alert-count"),
  inspector: byId("inspector"),
  inspectorLayer: byId("insp-layer"),
  inspectorTitle: byId("insp-title"),
  inspectorSub: byId("insp-sub"),
  inspectorBody: byId("insp-body"),
  portSearchResult: byId("port-search-result"),
  portSearchResultText: byId("port-search-result-text"),
  panelStrip: byId("panel-equipment-strip"),
  panelLayerTabs: byId("panel-layer-tabs"),
  panelStage: byId("panel-stage"),
  panelActiveMeta: byId("panel-active-meta"),
  mainPanelRender: byId("main-panel-render"),
  mainPanelAssociations: byId("main-panel-associations"),
  panelBufferModeWrap: byId("panel-buffer-mode-wrap"),
  panelBufferMode: byId("panel-buffer-mode"),
  route: byId("route-chain"),
  routeReview: byId("route-review"),
  routeReviewCount: byId("route-review-count"),
  routeReviewPosition: byId("route-review-position"),
  routeReviewSteps: byId("route-review-steps"),
  routeStepPrevious: byId("btn-route-step-previous"),
  routeStepNext: byId("btn-route-step-next"),
  diagramHint: byId("diagram-selection-hint"),
  toast: byId("toast"),
  modal: byId("matrix-view"),
  matrix: byId("matrix-content"),
  matrixCount: byId("inventory-row-count"),
  rackModal: byId("rack-view"),
  rackLayout: byId("rack-layout"),
  rackSearch: byId("rack-search-input"),
  rackSelected: byId("rack-selected-label"),
  rackTotal: byId("rack-total-label"),
  importModal: byId("import-history-view"),
  importHistoryContent: byId("import-history-content"),
  importHistoryCount: byId("import-history-count"),
  excelImportModal: byId("excel-import-view"),
  excelImportForm: byId("excel-import-form"),
  excelImportFile: byId("excel-import-file"),
  excelImportAnalysis: byId("excel-import-analysis"),
  excelImportStatus: byId("excel-import-status"),
  excelImportAnalyze: byId("btn-analyze-excel"),
  excelImportApply: byId("btn-apply-excel-import"),
  deviceModal: byId("device-detail-view"),
  deviceModalPanel: document.querySelector(".device-detail-modal"),
  deviceExpand: byId("btn-device-expand"),
  deviceTechnicalForm: byId("device-technical-form"),
  deviceIdentityForm: byId("device-identity-form"),
  devicePanelProfileForm: byId("device-panel-profile-form"),
  deviceProfileSectionLabel: byId("device-profile-section-label"),
  deviceProfileSectionPorts: byId("device-profile-section-ports"),
  devicePanelProfileSections: byId("device-panel-profile-sections"),
  deviceDetailTitle: byId("device-detail-title"),
  deviceRouteTrace: byId("device-route-trace"),
  deviceDetailRender: byId("device-detail-render"),
  deviceDetailSummary: byId("device-detail-summary"),
  devicePortList: byId("device-port-list"),
  devicePortCount: byId("device-port-count"),
  devicePortSearch: byId("device-port-search"),
  devicePortStateFilter: byId("device-port-state-filter"),
  devicePortBulkForm: byId("device-port-bulk-form"),
  devicePortBulkBuffer: byId("device-port-bulk-buffer"),
  devicePortBulkHilo: byId("device-port-bulk-hilo"),
  devicePortCreateForm: byId("device-port-create-form"),
  deviceBufferModeWrap: byId("device-buffer-mode-wrap"),
  deviceBufferMode: byId("device-buffer-mode"),
  odfFiberGuide: byId("odf-fiber-guide"),
  slotPortGuide: byId("slot-port-guide"),
  manualLinkForm: byId("manual-link-form"),
  manualLinkSourceSearch: byId("manual-link-source-search"),
  manualLinkSourcePort: byId("manual-link-source-port"),
  manualLinkTargetSearch: byId("manual-link-target-search"),
  manualLinkTargetNode: byId("manual-link-target-node"),
  manualLinkTargetPortSearch: byId("manual-link-target-port-search"),
  manualLinkTargetPort: byId("manual-link-target-port"),
  manualLinkReplaceSearch: byId("manual-link-replace-search"),
  manualLinkReplaceEdge: byId("manual-link-replace-edge"),
  manualLinkList: byId("manual-link-list"),
  routeChangeHistory: byId("route-change-history"),
  routeSimulationPreview: byId("route-simulation-preview"),
  routeSimulationSummary: byId("route-simulation-summary"),
  projectSelector: byId("noc-selector"),
  nocSettings: byId("noc-settings-view"),
  nocProfileForm: byId("noc-profile-form"),
  createNocForm: byId("create-noc-form"),
  createEquipmentForm: byId("create-equipment-form"),
};

let sourceGraph = null;
let visibleGraph = null;
let graphControls = null;
let selectedNodeId = null;
let routeSteps = [];
let currentTab = "feeders";
let panelLayerFilter = "";
let mainPanelZoom = 1;
let searchTimer = null;
let toastTimer = null;
let importHistory = [];
let routeSimulations = [];
let excelImportPreview = null;
let currentProjectId = localStorage.getItem("noc-project-id") || PROJECT_ID;
let projects = [];
let devicePorts = [];
let deviceZoom = 1;
let sharedPortHandled = false;
let pendingRouteSimulation = null;
let activePortSearchKey = null;
let routeTrail = [];
let routeTrailIndex = -1;
let frontRouteTraversal = {
  nodeIds: [],
  edgeIds: [],
  direction: "downstream",
  activeEdgeId: null,
};
let frontRouteChoices = [];
let frontRouteMessage = "";
let routeSelectedPort = null;

function toast(message, duration = 3000) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), duration);
}

function setApiStatus(online, message) {
  els.connectionStatus.textContent = message;
  els.statusDot.classList.toggle("offline", !online);
}

function filters() {
  const parsedRoute = parseRouteQuery(els.search.value);
  return {
    query: els.search.value.trim(),
    layer: els.layer.value,
    feeder: els.feeder.value,
    anomaly: els.anomaly.value,
    route: Object.fromEntries([
      "olt", "slot", "pon", "edfa", "com", "chasis", "chasis-slot",
      "splitter", "odf", "odf-feeder", "buffer", "hilo",
    ].map(key => {
      const field = key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      return [field, byId(`route-${key}`).value.trim() || parsedRoute[field] || ""];
    })),
  };
}

function hasActiveFilters(activeFilters) {
  return Boolean(
    activeFilters.query
    || activeFilters.layer
    || activeFilters.feeder
    || activeFilters.anomaly
    || Object.values(activeFilters.route).some(Boolean),
  );
}

function clearFrontRoute() {
  routeTrail = [];
  routeTrailIndex = -1;
  frontRouteTraversal = {
    nodeIds: [],
    edgeIds: [],
    direction: "downstream",
    activeEdgeId: null,
  };
  frontRouteChoices = [];
  frontRouteMessage = "";
  routeSelectedPort = null;
}

function copyRouteTraversal(traversal = frontRouteTraversal) {
  return {
    nodeIds: [...traversal.nodeIds],
    edgeIds: [...traversal.edgeIds],
    direction: traversal.direction,
    activeEdgeId: traversal.activeEdgeId,
  };
}

function routeSnapshot(nodeId) {
  return {
    nodeId,
    traversal: copyRouteTraversal(),
    selectedPort: routeSelectedPort ? { ...routeSelectedPort } : null,
  };
}

function pushRouteSnapshot(nodeId) {
  routeTrail = routeTrail.slice(0, routeTrailIndex + 1);
  routeTrail.push(routeSnapshot(nodeId));
  routeTrailIndex = routeTrail.length - 1;
}

function restoreRouteHistory(index) {
  const snapshot = routeTrail[index];
  if (!snapshot) return;
  routeTrailIndex = index;
  selectedNodeId = snapshot.nodeId;
  frontRouteTraversal = copyRouteTraversal(snapshot.traversal);
  routeSelectedPort = snapshot.selectedPort ? { ...snapshot.selectedPort } : null;
  frontRouteChoices = [];
  frontRouteMessage = "";
  render();
  if (!els.deviceModal.classList.contains("hidden")) openDeviceDetail();
}

function renderRouteNavigation(node) {
  if (routeTrail.length < 2 || routeTrail[routeTrailIndex]?.nodeId !== node.external_id) return null;
  const navigation = document.createElement("nav");
  navigation.className = "route-history-nav";
  navigation.setAttribute("aria-label", "Historial de navegación de la ruta");
  const back = document.createElement("button");
  back.type = "button";
  back.className = "route-history-arrow";
  back.textContent = "←";
  back.title = "Retroceder en la ruta";
  back.setAttribute("aria-label", back.title);
  back.disabled = routeTrailIndex <= 0;
  back.addEventListener("click", () => restoreRouteHistory(routeTrailIndex - 1));
  const breadcrumbs = document.createElement("div");
  breadcrumbs.className = "route-breadcrumbs";
  const currentPath = frontRouteTraversal.nodeIds.length
    ? frontRouteTraversal.nodeIds
    : [node.external_id];
  currentPath.forEach((nodeId, pathIndex) => {
    if (pathIndex) {
      const separator = document.createElement("span");
      separator.className = "route-breadcrumb-separator";
      separator.textContent = "›";
      breadcrumbs.appendChild(separator);
    }
    let snapshotIndex = -1;
    for (let index = routeTrailIndex; index >= 0; index -= 1) {
      const item = routeTrail[index];
      if (
        item.nodeId === nodeId
        && (item.traversal.nodeIds.length === pathIndex + 1
          && item.traversal.nodeIds.every((id, indexInPath) => id === currentPath[indexInPath])
          || pathIndex === 0 && item.traversal.nodeIds.length === 0)
      ) {
        snapshotIndex = index;
        break;
      }
    }
    const crumb = document.createElement("button");
    crumb.type = "button";
    crumb.className = "route-breadcrumb";
    const name = document.createElement("span");
    name.textContent = nodeId;
    crumb.appendChild(name);
    if (pathIndex > 0) {
      const edge = sourceGraph.edges.find(item => item.id === frontRouteTraversal.edgeIds[pathIndex - 1]);
      const routeNode = sourceGraph.byExternal.get(nodeId);
      if (edge && routeNode) {
        const peer = sourceGraph.byExternal.get(nodeId === edge.from ? edge.to : edge.from);
        const endpoint = edge.from === nodeId ? "from" : "to";
        const port = document.createElement("small");
        port.textContent = edgePortLabel(routeNode, edge, endpoint);
        port.title = peer ? `Conectado a ${peer.external_id}` : "";
        crumb.appendChild(port);
      }
    }
    if (pathIndex === currentPath.length - 1) crumb.setAttribute("aria-current", "location");
    crumb.disabled = snapshotIndex < 0 || pathIndex === currentPath.length - 1;
    crumb.addEventListener("click", () => restoreRouteHistory(snapshotIndex));
    breadcrumbs.appendChild(crumb);
  });
  const forward = document.createElement("button");
  forward.type = "button";
  forward.className = "route-history-arrow";
  forward.textContent = "→";
  forward.title = "Avanzar en la ruta";
  forward.setAttribute("aria-label", forward.title);
  forward.disabled = routeTrailIndex >= routeTrail.length - 1;
  forward.addEventListener("click", () => restoreRouteHistory(routeTrailIndex + 1));
  navigation.append(back, breadcrumbs, forward);
  return navigation;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

function matchesAnyNumber(value, needle) {
  const source = String(value ?? "").match(/[0-9]+/)?.[0];
  const query = String(needle ?? "").match(/[0-9]+/)?.[0];
  return Boolean(source && query && source === query);
}

function findExternalNode(graph, layer, value) {
  const needle = normalizeText(value);
  const number = String(value ?? "").match(/[0-9]+$/)?.[0];
  const candidates = graph.nodes.filter(node => node.layer === layer);
  if (number) {
    const exact = candidates.filter(node => String(node.external_id).match(/[0-9]+$/)?.[0] === number);
    if (exact.length) return exact[0];
  }
  const byName = candidates.filter(node => normalizeText(node.external_id).includes(needle));
  return byName.length === 1 ? byName[0] : null;
}

function comRefKey(value) {
  const text = String(value ?? "").replace(/\s+/g, "");
  const match = text.match(/^COM(\d+):(\d+)$/i);
  return match ? { com: match[1], port: match[2], key: `${match[1]}:${match[2]}` } : null;
}

function odfCoordinates(portKey, node) {
  const physical = String(portKey || "").match(/^odf-b(\d+)-h(\d+)$/i);
  if (physical) {
    const rowIndex = (node.meta?.row_buffers || []).indexOf(Number(physical[1]));
    return {
      buffer: Number(physical[1]),
      hilo: Number(physical[2]),
      rowIndex: rowIndex >= 0 ? rowIndex : Number(physical[1]) - 1,
      columnIndex: Number(physical[2]) - 1,
    };
  }
  const legacy = String(portKey || "").match(/^odf-r(\d+)-c(\d+)$/i);
  return legacy ? {
    buffer: Number(legacy[1]),
    hilo: Number(legacy[2]),
    rowIndex: Number(legacy[1]) - 1,
    columnIndex: Number(legacy[2]) - 1,
  } : null;
}

function resolvePortFocus(graph, request) {
  const { olt, slot, pon } = request;
  if (olt && slot && pon) {
    const oltNumber = String(olt).match(/[0-9]+/)?.[0];
    const slotNumber = String(slot).match(/[0-9]+/)?.[0];
    const requestedPon = String(pon).match(/[0-9]+/)?.[0];
    if (!oltNumber || !slotNumber || !requestedPon) return null;
    const oltNodes = graph.nodes.filter(node => (
      node.layer === "OLT"
      && String(node.external_id).match(/[0-9]+$/)?.[0] === oltNumber
    ));
    if (oltNodes.length !== 1) return { node: null };

    const node = oltNodes[0];
    const slotPorts = (node.meta?.ports || []).filter(port => (
      String(port.slot).match(/[0-9]+/)?.[0] === slotNumber
    ));
    const portNumberMatches = slotPorts.filter(port => (
      String(port.port ?? "").match(/[0-9]+/)?.[0] === requestedPon
    ));
    const ponMatches = slotPorts.filter(port => (
      String(port.pon ?? "").match(/[0-9]+/)?.[0] === requestedPon
    ));
    const matches = portNumberMatches.length ? portNumberMatches : ponMatches;
    const port = matches.length === 1 ? matches[0] : null;
    return {
      node,
      port,
      portKey: port ? `olt-${portSlug(port.slot)}-${portSlug(port.pon)}-${portSlug(port.port)}` : null,
      label: port ? `Slot ${port.slot} · PON ${port.pon}:${port.port}` : null,
    };
  }

  const { edfa, com } = request;
  if (edfa && com) {
    const node = findExternalNode(graph, "EDFA", edfa);
    if (!node) return { node: null };
    const ref = comRefKey(com);
    const matches = (node.meta?.coms || []).filter(value => ref
      ? comRefKey(value)?.key === ref.key
      : matchesAnyNumber(value, com));
    if (matches.length === 1) {
      const parsed = comRefKey(matches[0]) || { com, port: com };
      return {
        node,
        portKey: `com-${parsed.com}-${parsed.port}`,
        label: `COM ${parsed.com}:${parsed.port}`,
      };
    }
    return { node, port: null };
  }

  const { chasis, chasisSlot } = request;
  if (chasis && chasisSlot) {
    const node = findExternalNode(graph, "CHASIS", chasis);
    if (!node) return { node: null };
    const ref = String(chasisSlot).match(/[sS]?([0-9]+)\s*:\s*([0-9]+)/);
    const inputs = (node.meta?.inputs || []).map((value, index) => ({ value, index, kind: "in" }));
    const outputs = (node.meta?.outputs || []).map((value, index) => ({ value, index, kind: "ou" }));
    const match = ref
      ? [...inputs, ...outputs].find(candidate => candidate.value.toLowerCase().includes(`s${ref[1]}:${ref[2]}`))
      : [...inputs, ...outputs].find(candidate => matchesAnyNumber(candidate.value, chasisSlot));
    if (match) {
      return {
        node,
        portKey: `${match.kind}-${match.index + 1}`,
        label: match.value,
      };
    }
    return { node, port: null };
  }

  const { odf, odfFeeder, buffer, hilo } = request;
  if ((odf || odfFeeder) && (buffer || hilo)) {
    const nodes = graph.nodes.filter(node => {
      if (node.layer !== "ODF") return false;
      if (odf && !/^ODF\s*\d+$/i.test(node.external_id)
        ? normalizeText(node.external_id) !== normalizeText(odf)
        : odf && String(node.external_id).match(/\d+$/)?.[0] !== String(odf).match(/\d+/)?.[0]) {
        return false;
      }
      return !odfFeeder || (node.feeders || []).some(value => normalizeText(value) === normalizeText(odfFeeder));
    });
    if (nodes.length !== 1) return { node: null, reason: nodes.length ? "ambiguous" : "not-found" };
    const node = nodes[0];
    const colorNumber = value => {
      const numeric = String(value).match(/^\d+$/)?.[0];
      if (numeric) return Number(numeric);
      const aliases = { MORADO: "MORA", AQUA: "AGUA" };
      const normalized = aliases[String(value).toUpperCase()] || String(value).toUpperCase();
      return BUFFER_COLOR_SEQUENCE.findIndex(color => color.value === normalized) + 1 || null;
    };
    const bufferNumber = buffer ? colorNumber(buffer) : null;
    const hiloNumber = hilo ? colorNumber(hilo) : null;
    if ((buffer && !(bufferNumber >= 1 && bufferNumber <= 12))
      || (hilo && !(hiloNumber >= 1 && hiloNumber <= 12))) {
      return { node, reason: "invalid-position", label: `Buffer ${buffer || "—"} · Hilo ${hilo || "—"}` };
    }
    if (bufferNumber && hiloNumber) {
      const portKey = `odf-b${bufferNumber}-h${hiloNumber}`;
      const color = number => BUFFER_COLOR_SEQUENCE[number - 1]?.label || String(number);
      return {
        node,
        portKey,
        label: `B${bufferNumber} ${color(bufferNumber)} · H${hiloNumber} ${color(hiloNumber)}`,
      };
    }
    return { node, label: buffer ? `Buffer ${buffer}` : `Hilo ${hilo}` };
  }

  return null;
}

async function expandNodeFront(node) {
  selectNode(node);
  await openDeviceDetail();
  setDeviceExpanded(true);
}

function getPortSearchFocus() {
  if (!sourceGraph) return null;
  const parsed = parseRouteQuery(els.search.value);
  const route = filters().route;
  const request = {
    olt: route.olt || parsed.olt,
    slot: route.slot || parsed.slot,
    pon: route.pon || parsed.pon,
    edfa: route.edfa || parsed.edfa,
    com: route.com || parsed.com,
    chasis: route.chasis || parsed.chasis,
    chasisSlot: route.chasisSlot || parsed.chasisSlot,
    odf: route.odf || parsed.odf,
    odfFeeder: route.odfFeeder || parsed.odfFeeder,
    buffer: route.buffer || parsed.buffer,
    hilo: route.hilo || parsed.hilo,
  };
  const key = Object.values(request).join("|");
  const isExactPortRequest = Boolean(
    (request.olt && request.slot && request.pon)
    || (request.edfa && request.com)
    || (request.chasis && request.chasisSlot)
    || ((request.odf || request.odfFeeder) && request.buffer && request.hilo)
  );
  if (!isExactPortRequest) return null;
  const focus = resolvePortFocus(sourceGraph, request);
  return { key, request, ...(focus || { node: null, reason: "not-found" }) };
}

function focusedPortForNode(node) {
  const focus = getPortSearchFocus();
  if (!focus || focus.node?.external_id !== node.external_id) return null;
  return focus.portKey ? focus : null;
}

function portSlug(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "port";
}

function updatePortSearchResult(focus) {
  const visible = Boolean(focus?.request);
  els.portSearchResult.classList.toggle("hidden", !visible);
  if (!visible) return;
  if (!focus.node) {
    els.portSearchResultText.textContent = focus.reason === "ambiguous"
      ? "La búsqueda coincide con varios equipos. Añade el nombre del ODF o un feeder más específico."
      : "No se encontró un puerto con esos datos. Comprueba el equipo, buffer e hilo indicados.";
    byId("btn-open-port-result").classList.add("hidden");
    return;
  }
  if (focus.reason === "invalid-position") {
    els.portSearchResultText.textContent = `${focus.node.external_id}: ${focus.label} no corresponde a una posición de buffer/hilo válida (1–12).`;
    byId("btn-open-port-result").classList.add("hidden");
    return;
  }
  if (!focus.portKey) {
    els.portSearchResultText.textContent =
      `Se encontró ${focus.node.external_id} (${focus.node.layer}) · ${focus.label ?? ""}, pero no se identificó un puerto único.`;
    byId("btn-open-port-result").classList.add("hidden");
    return;
  }
  els.portSearchResultText.textContent =
    `${focus.node.external_id} · ${focus.label} seleccionado`;
  byId("btn-open-port-result").classList.remove("hidden");
}

function orderedRouteNodes(graph) {
  const layerOrder = new Map([["OLT", 0], ["EDFA", 1], ["CHASIS", 2], ["ODF", 3]]);
  return [...graph.nodes].sort((a, b) =>
    (layerOrder.get(a.layer) ?? 4) - (layerOrder.get(b.layer) ?? 4)
    || a.external_id.localeCompare(b.external_id, undefined, { numeric: true, sensitivity: "base" }),
  );
}

function renderRouteReview(active) {
  const visible = active && routeSteps.length > 0;
  els.routeReview.classList.toggle("hidden", !visible);
  if (!visible) return;

  const currentIndex = routeSteps.findIndex(node => node.external_id === selectedNodeId);
  els.routeReviewCount.textContent = `${routeSteps.length} equipos · ${visibleGraph.edges.length} enlaces`;
  els.routeReviewPosition.textContent = currentIndex < 0
    ? `0 / ${routeSteps.length} · Selecciona un equipo`
    : `${currentIndex + 1} / ${routeSteps.length} · ${routeSteps[currentIndex].external_id}`;
  els.routeStepPrevious.disabled = currentIndex <= 0;
  els.routeStepNext.disabled = currentIndex === routeSteps.length - 1;

  const buttons = routeSteps.map((node, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "route-step-chip";
    button.setAttribute("aria-label", `Paso ${index + 1} de ${routeSteps.length}: ${node.layer} ${node.external_id}`);
    if (node.external_id === selectedNodeId) button.setAttribute("aria-current", "step");
    const layer = document.createElement("small");
    layer.textContent = `${String(index + 1).padStart(2, "0")} · ${node.layer}`;
    const name = document.createElement("strong");
    name.textContent = node.external_id;
    button.append(layer, name);
    button.addEventListener("click", () => selectNode(node));
    return button;
  });
  els.routeReviewSteps.replaceChildren(...buttons);
  els.routeReviewSteps.querySelector('[aria-current="step"]')?.scrollIntoView({
    block: "nearest",
    inline: "nearest",
  });
}

function exportRouteSvg() {
  const graph = hasActiveFilters(filters()) && visibleGraph ? visibleGraph : sourceGraph;
  if (!graph?.nodes.length) {
    toast("No hay una ruta disponible para exportar.");
    return;
  }
  const currentNode = selectedNodeId ? sourceGraph.byExternal.get(selectedNodeId) : null;
  const traversalIds = frontRouteTraversal.nodeIds;
  const downstreamIds = currentNode
    ? [...traceDownstream(currentNode.external_id, sourceGraph)]
    : [];
  const nodeIds = [...new Set([
    ...traversalIds,
    ...(traversalIds.length ? downstreamIds : []),
  ])];
  if (!nodeIds.length) nodeIds.push(...graph.nodes.map(node => node.external_id));
  const layerOrder = new Map([["OLT", 0], ["EDFA", 1], ["CHASIS", 2], ["ODF", 3]]);
  const routeNodes = nodeIds
    .map(id => sourceGraph.byExternal.get(id))
    .filter(Boolean)
    .sort((a, b) => (layerOrder.get(a.layer) ?? 4) - (layerOrder.get(b.layer) ?? 4)
      || a.external_id.localeCompare(b.external_id, undefined, { numeric: true, sensitivity: "base" }));
  const routeNodeIds = new Set(routeNodes.map(node => node.external_id));
  const routeEdges = graph.edges.filter(edge => routeNodeIds.has(edge.from) && routeNodeIds.has(edge.to));
  const width = 1120;
  const equipmentTop = 90;
  const equipmentHeight = 68;
  const edgeTop = equipmentTop + routeNodes.length * 82 + 24;
  const height = edgeTop + routeEdges.length * 34 + 70;
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("xmlns", namespace);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Exportación de ruta FTTH");
  const add = (tag, attributes, text) => {
    const element = document.createElementNS(namespace, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text) element.textContent = text;
    svg.appendChild(element);
    return element;
  };
  add("rect", { width, height, fill: "#071522", rx: 18 });
  add("text", { x: 34, y: 42, fill: "#e5f1f5", "font-size": 24, "font-family": "Arial, sans-serif", "font-weight": 700 }, "FTTH NOC · Trazado de puerto");
  const exactPort = routeSelectedPort?.nodeId === currentNode?.id
    ? routeSelectedPort.label || routeSelectedPort.portKey
    : null;
  add("text", { x: 36, y: 67, fill: "#90a9b5", "font-size": 13, "font-family": "Arial, sans-serif" },
    `${currentNode?.external_id || "Ruta visible"}${exactPort ? ` · ${exactPort}` : ""} · ${new Date().toLocaleString("es")}`);
  routeNodes.forEach((node, index) => {
    const y = equipmentTop + index * 82;
    add("rect", { x: 32, y, width: width - 64, height: equipmentHeight, fill: "#10283b", stroke: "#31566a", rx: 9 });
    add("text", { x: 54, y: y + 28, fill: "#62d1e4", "font-size": 12, "font-family": "Arial, sans-serif", "font-weight": 700 }, `${String(index + 1).padStart(2, "0")} · ${node.layer}`);
    add("text", { x: 54, y: y + 51, fill: "#eef7fa", "font-size": 16, "font-family": "Arial, sans-serif", "font-weight": 700 }, node.external_id);
    const details = [node.label !== node.external_id ? node.label : "", ...(node.feeders || [])].filter(Boolean).join(" · ");
    if (details) add("text", { x: 330, y: y + 40, fill: "#b1c6d0", "font-size": 13, "font-family": "Arial, sans-serif" }, details.slice(0, 110));
  });
  add("text", { x: 36, y: edgeTop - 8, fill: "#62d1e4", "font-size": 15, "font-family": "Arial, sans-serif", "font-weight": 700 }, `Conexiones registradas (${routeEdges.length})`);
  routeEdges.forEach((edge, index) => {
    const label = `${edge.from} · ${edge.from_port_label || edge.from_port_key || "puerto"} → ${edge.to} · ${edge.to_port_label || edge.to_port_key || "puerto"}${edge.is_manual ? " · manual" : ""}`;
    add("text", { x: 44, y: edgeTop + 22 + index * 34, fill: "#c5d6de", "font-size": 12, "font-family": "Arial, sans-serif" }, label.slice(0, 165));
  });
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${(currentNode?.external_id || "ruta-ftth").replace(/[^a-z0-9_-]+/gi, "-")}-ruta.svg`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast("Ruta exportada como imagen SVG.");
}

function updateSummary(graph) {
  const alertNodes = graph.nodes.filter(node => {
    const state = node.anomalies || {};
    return state.hasDamaged || state.hasVacant || state.hasSegmented || state.darkCount > 0;
  }).length;
  const criticalAlertNodes = graph.nodes.filter(node => {
    const state = node.anomalies || {};
    return state.hasDamaged || state.hasVacant || state.hasSegmented;
  }).length;
  const darkCount = graph.nodes.reduce((total, node) => total + (node.anomalies?.darkCount || 0), 0);
  els.total.textContent = graph.nodes.length;
  els.links.textContent = graph.edges.length;
  els.alerts.textContent = criticalAlertNodes;
  els.dark.textContent = darkCount;
  els.alertCount.textContent = alertNodes;
  for (const layer of ["OLT", "EDFA", "CHASIS", "ODF"]) {
    byId(`stat-${layer}`).textContent = graph.byLayer[layer].length;
  }
}

function fillFeederOptions(graph) {
  const selected = els.feeder.value;
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Todos los feeders";
  els.feeder.replaceChildren(placeholder);
  const feeders = [...new Set(graph.nodes.flatMap(node => node.feeders || []))].sort();
  for (const feeder of feeders) {
    const option = document.createElement("option");
    option.value = feeder;
    option.textContent = feeder;
    els.feeder.appendChild(option);
  }
  if (feeders.includes(selected)) els.feeder.value = selected;
}

function detailSection(title, rows) {
  const section = document.createElement("section");
  section.className = "detail-section";
  const heading = document.createElement("h3");
  heading.className = "detail-heading";
  heading.textContent = title;
  section.appendChild(heading);
  const list = document.createElement("dl");
  list.className = "detail-list";
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    row.className = "detail-row";
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = String(value ?? "—");
    row.append(term, detail);
    list.appendChild(row);
  }
  section.appendChild(list);
  els.inspectorBody.appendChild(section);
}

function listSection(title, values, limit = 32, highlightedIndex = -1) {
  if (!values?.length) return;
  const section = document.createElement("section");
  section.className = "detail-section";
  const heading = document.createElement("h3");
  heading.className = "detail-heading";
  heading.textContent = `${title} · ${values.length}`;
  const list = document.createElement("div");
  list.className = "port-list";
  for (const [index, value] of values.slice(0, limit).entries()) {
    const item = document.createElement("div");
    item.className = `port-item${index === highlightedIndex ? " route-port-entry" : ""}`;
    item.textContent = Array.isArray(value) ? value.join(" · ") : String(value);
    list.appendChild(item);
  }
  if (values.length > limit) {
    const remaining = document.createElement("div");
    remaining.className = "port-item";
    remaining.textContent = `y ${values.length - limit} registros más...`;
    list.appendChild(remaining);
  }
  section.append(heading, list);
  els.inspectorBody.appendChild(section);
}

function frontPortMatchesEdge(node, edge, portKey, label) {
  if (edge.from === node.external_id) {
    if (edge.from_port_key === portKey) return true;
    if (node.layer === "OLT") {
      const port = label.match(/SLOT\s*(\d+).*?PON\s*\d+\s*:\s*(\d+)/i);
      const reference = edge.label.match(/SLOT\s*(\d+).*?PON\s*(\d+)/i);
      return Boolean(port && reference && port[1] === reference[1] && port[2] === reference[2]);
    }
    if (node.layer === "EDFA") {
      return label.replace(/[^a-z0-9]/gi, "").toLowerCase()
        === edge.label.replace(/[^a-z0-9]/gi, "").toLowerCase();
    }
    if (node.layer === "CHASIS") {
      const output = label.match(/\bS\d+:\d+\b/i)?.[0];
      const reference = edge.label.match(/\bS\d+:\d+\b/i)?.[0];
      return Boolean(output && reference && output.toLowerCase() === reference.toLowerCase());
    }
  }

  if (edge.to !== node.external_id) return false;
  if (edge.to_port_key === portKey) return true;
  if (node.layer === "EDFA") {
    const input = (node.meta?.olts || []).find(item => (
      `pon-in-${portSlug(item.olt)}-${portSlug(item.slot)}-${portSlug(item.pon)}` === portKey
    ));
    const reference = edge.label.match(/\bSLOT\s*(\d+).*?\bPON\s*(\d+)/i);
    return Boolean(input && reference
      && input.olt === edge.from
      && String(input.slot) === reference[1]
      && String(input.pon) === reference[2]);
  }
  if (node.layer === "CHASIS") {
    const com = label.match(/\bCOM\s*\d+\s*:\s*\d+\b/i)?.[0];
    return Boolean(com && edge.label.replace(/\s+/g, "").toLowerCase() === com.replace(/\s+/g, "").toLowerCase());
  }
  if (node.layer === "ODF") {
    const port = odfCoordinates(portKey, node);
    const cell = port
      ? String(node.meta?.rows?.[port.rowIndex]?.[port.columnIndex] || "")
      : label;
    const source = cell.match(/\bCHASIS\s*(\d+).*?\b(S\d+:\d+)/i);
    if (!source) return false;
    return edge.from === `CHASIS ${source[1]}`
      && edge.label.toLowerCase() === source[2].toLowerCase();
  }
  return false;
}

function targetPortForEdge(edge, targetNode) {
  const portKey = edge.from === targetNode.external_id ? edge.from_port_key : edge.to_port_key;
  if (portKey) {
    const portLabel = edge.from === targetNode.external_id ? edge.from_port_label : edge.to_port_label;
    return { nodeId: targetNode.id, portKey, label: portLabel || portKey };
  }

  if (targetNode.layer === "OLT" && edge.from === targetNode.external_id) {
    const ref = edge.label.match(/\bSLOT\s*(\d+).*?\bPON\s*(\d+)/i);
    if (!ref) return null;
    const matches = (targetNode.meta?.ports || []).filter(port => (
      String(port.slot) === ref[1]
      && String(port.port ?? port.pon) === ref[2]
    ));
    if (matches.length !== 1) return null;
    const port = matches[0];
    return {
      nodeId: targetNode.id,
      portKey: `olt-${portSlug(port.slot)}-${portSlug(port.pon)}-${portSlug(port.port)}`,
      label: `Slot ${port.slot} · PON ${port.pon}:${port.port}`,
    };
  }

  if (targetNode.layer === "EDFA" && edge.from === targetNode.external_id) {
    const com = edge.label.match(/\bCOM\s*(\d+)\s*:\s*(\d+)/i);
    if (!com) return null;
    const portKey = `com-${com[1]}-${com[2]}`;
    return (targetNode.meta?.coms || []).some(value => (
      String(value).replace(/\s+/g, "").toLowerCase()
      === `com${com[1]}:${com[2]}`.toLowerCase()
    )) ? { nodeId: targetNode.id, portKey, label: `COM ${com[1]}:${com[2]}` } : null;
  }

  if (targetNode.layer === "EDFA" && edge.to === targetNode.external_id) {
    const pon = edge.label.match(/\bSLOT\s*(\d+).*?\bPON\s*(\d+)/i);
    if (!pon) return null;
    const source = sourceGraph.byExternal.get(edge.from);
    const matches = (targetNode.meta?.olts || []).filter(item => (
      item.olt === edge.from
      && String(item.slot) === pon[1]
      && String(item.pon) === pon[2]
    ));
    if (matches.length !== 1) return null;
    const input = matches[0];
    return {
      nodeId: targetNode.id,
      portKey: `pon-in-${portSlug(input.olt)}-${portSlug(input.slot)}-${portSlug(input.pon)}`,
      label: `${source?.external_id || edge.from} · entrada PON · slot ${input.slot} · PON ${input.pon}${input.segmentado ? " · segmentado" : ""}`,
    };
  }

  if (targetNode.layer === "CHASIS" && edge.to === targetNode.external_id) {
    const com = edge.label.match(/\bCOM\s*(\d+)\s*:\s*(\d+)\b/i);
    if (!com) return null;
    const sourceId = edge.from.replace(/\s+/g, "").toLowerCase();
    const matches = (targetNode.meta?.inputs || []).flatMap((value, index) => {
      const input = String(value).match(/\bEDFA\s*(\d+).*?\bCOM\s*(\d+)\s*:\s*(\d+)/i);
      if (!input
        || `edfa${input[1]}` !== sourceId
        || input[2] !== com[1]
        || input[3] !== com[2]) return [];
      return [{ portKey: `in-${index + 1}`, label: String(value) }];
    });
    return matches.length === 1 ? { nodeId: targetNode.id, ...matches[0] } : null;
  }

  if (targetNode.layer === "CHASIS" && edge.from === targetNode.external_id) {
    const reference = edge.label.match(/\bS\d+:\d+\b/i)?.[0];
    const matches = (targetNode.meta?.outputs || []).flatMap((value, index) => (
      String(value).toLowerCase() === reference?.toLowerCase()
        ? [{ portKey: `ou-${index + 1}`, label: String(value) }]
        : []
    ));
    return matches.length === 1 ? { nodeId: targetNode.id, ...matches[0] } : null;
  }

  if (targetNode.layer === "ODF" && edge.to === targetNode.external_id) {
    const splitter = edge.from.match(/\d+$/)?.[0];
    const reference = edge.label.match(/\bS\d+:\d+\b/i)?.[0];
    if (!splitter || !reference) return null;
    const matches = (targetNode.meta?.rows || []).flatMap((row, rowIndex) =>
      row.flatMap((value, columnIndex) => {
        const cell = String(value);
        const chassis = cell.match(/\bCHASIS\s*(\d+).*?\b(S\d+:\d+)/i);
        if (!chassis || chassis[1] !== splitter || chassis[2].toLowerCase() !== reference.toLowerCase()) return [];
        const buffer = targetNode.meta?.row_buffers?.[rowIndex] || rowIndex + 1;
        return [{
          portKey: `odf-b${buffer}-h${columnIndex + 1}`,
          label: `Buffer ${buffer} · Hilo ${columnIndex + 1} · ${cell}`,
        }];
      }),
    );
    return matches.length === 1 ? { nodeId: targetNode.id, ...matches[0] } : null;
  }
  return null;
}

function edgePortLabel(node, edge, endpoint) {
  if (!node) return edge.label || "Puerto sin etiqueta";
  const isSource = endpoint === "from";
  const key = isSource ? edge.from_port_key : edge.to_port_key;
  const explicitLabel = isSource ? edge.from_port_label : edge.to_port_label;
  if (explicitLabel) return explicitLabel;
  if (key) {
    const customPort = (node.meta?.custom_ports || []).find(port => port.port_key === key);
    if (customPort) return node.meta?.port_overrides?.[key]?.alias || customPort.label;
    if (node.layer === "EDFA") {
      const input = (node.meta?.olts || []).find(item => (
        `pon-in-${portSlug(item.olt)}-${portSlug(item.slot)}-${portSlug(item.pon)}` === key
      ));
      if (input) {
        return `Entrada PON · ${input.olt} · slot ${input.slot} · PON ${input.pon}${input.segmentado ? " · segmentado" : ""}`;
      }
    }
    if (node.layer === "CHASIS") {
      const index = Number(key.match(/^(?:in|ou)-(\d+)$/i)?.[1]) - 1;
      const values = key.startsWith("in-") ? node.meta?.inputs : node.meta?.outputs;
      if (index >= 0 && values?.[index]) return values[index];
    }
    if (node.layer === "ODF") {
      const port = odfCoordinates(key, node);
      if (port) {
        const row = node.meta?.rows?.[port.rowIndex];
        const value = row?.[port.columnIndex];
        if (value) return `Buffer ${port.buffer} · Hilo ${port.hilo} · ${value}`;
      }
    }
    return key;
  }

  if (isSource && node.layer === "OLT") {
    const ref = edge.label.match(/\bSLOT\s*(\d+).*?\bPON\s*(\d+)/i);
    if (ref) {
      const port = (node.meta?.ports || []).find(item => (
        String(item.slot) === ref[1]
        && String(item.port ?? item.pon) === ref[2]
      ));
      if (port) return `Slot ${port.slot} · PON ${port.pon}:${port.port}`;
    }
  }
  if (!isSource && node.layer === "EDFA") {
    const ref = edge.label.match(/\bSLOT\s*(\d+).*?\bPON\s*(\d+)/i);
    if (ref) return `Entrada PON · slot ${ref[1]} · PON ${ref[2]}`;
  }
  if (!isSource && node.layer === "CHASIS") {
    const ref = edge.label.match(/\bCOM\s*\d+\s*:\s*\d+\b/i)?.[0];
    if (ref) {
      const inputIndex = (node.meta?.inputs || []).findIndex(value => (
        value.replace(/\s+/g, "").toLowerCase()
        === `${edge.from}${ref}`.replace(/\s+/g, "").toLowerCase()
      ));
      if (inputIndex >= 0) return `Entrada ${inputIndex + 1} · ${edge.from} ${ref}`;
    }
  }
  if (!isSource && node.layer === "ODF") {
    const ref = edge.label.match(/\bS\d+:\d+\b/i)?.[0];
    const splitter = edge.from.match(/\d+$/)?.[0];
    if (ref && splitter) {
      for (const [rowIndex, row] of (node.meta?.rows || []).entries()) {
        const columnIndex = row.findIndex(value => {
          const match = String(value).match(/\bCHASIS\s*(\d+).*?\b(S\d+:\d+)/i);
          return match
            && match[1] === splitter
            && match[2].toLowerCase() === ref.toLowerCase();
        });
        if (columnIndex >= 0) {
          return `Fila ${rowIndex + 1} · puerto ${columnIndex + 1} · ${ref}`;
        }
      }
    }
  }
  return edge.label || "Puerto sin etiqueta";
}

function routePortCaption(node, edge, endpoint) {
  const peerId = endpoint === "from" ? edge.to : edge.from;
  const peer = sourceGraph.byExternal.get(peerId);
  return `${edgePortLabel(node, edge, endpoint)}${peer ? ` · ${peer.external_id}` : ""}`;
}

function renderRoutePortTrace(node, includeNavigation = false) {
  let nodeIds = frontRouteTraversal.nodeIds;
  let edgeIds = frontRouteTraversal.edgeIds;
  let searchEdges = [];
  const focus = getPortSearchFocus();
  if (!nodeIds.length && focus?.node?.external_id === node.external_id && focus.port) {
    nodeIds = [node.external_id];
    searchEdges = sourceGraph.edges.filter(edge => frontPortMatchesEdge(
      node,
      edge,
      `olt-${portSlug(focus.port.slot)}-${portSlug(focus.port.pon)}-${portSlug(focus.port.port)}`,
      `Slot ${focus.port.slot} · PON ${focus.port.pon}:${focus.port.port}`,
    ));
  }
  if (!nodeIds.length || nodeIds[nodeIds.length - 1] !== node.external_id) return null;

  const section = document.createElement("section");
  section.className = "route-port-trace";
  const heading = document.createElement("strong");
  heading.textContent = "ENTRADA / SALIDA POR EQUIPO";
  section.appendChild(heading);
  if (includeNavigation) {
    const navigation = renderRouteNavigation(node);
    if (navigation) section.appendChild(navigation);
  }
  const tracingUpstream = frontRouteTraversal.direction === "upstream";
  const activeEdge = frontRouteTraversal.activeEdgeId
    ? sourceGraph.edges.find(edge => edge.id === frontRouteTraversal.activeEdgeId)
    : null;
  const availableEdges = searchEdges.length
    ? searchEdges
    : sourceGraph.edges.filter(edge => (
      tracingUpstream ? edge.to === node.external_id : edge.from === node.external_id
    ));

  for (const [index, nodeId] of nodeIds.entries()) {
    const routeNode = sourceGraph.byExternal.get(nodeId);
    if (!routeNode) continue;
    const adjacentEdges = [
      index ? sourceGraph.edges.find(edge => edge.id === edgeIds[index - 1]) : null,
      index < edgeIds.length ? sourceGraph.edges.find(edge => edge.id === edgeIds[index]) : null,
    ].filter(Boolean);
    const isCurrentNode = nodeId === node.external_id;
    const reverseEntry = isCurrentNode && tracingUpstream && activeEdge?.from === nodeId
      ? activeEdge
      : null;
    const entry = reverseEntry || adjacentEdges.find(edge => edge.to === nodeId);
    const exit = isCurrentNode && tracingUpstream
      ? index ? sourceGraph.edges.find(edge => edge.id === edgeIds[index - 1]) : null
      : adjacentEdges.find(edge => edge.from === nodeId);
    const card = document.createElement("div");
    card.className = `route-hop${nodeId === node.external_id ? " current" : ""}`;
    const title = document.createElement("span");
    title.className = "route-hop-device";
    title.textContent = routeNode.external_id;
    const ports = document.createElement("div");
    ports.className = "route-hop-ports";
    const entryRow = document.createElement("span");
    entryRow.append("ENTRA · ");
    entryRow.append(entry
      ? reverseEntry
        ? `${routePortCaption(routeNode, entry, "from")} ← ${edgePortLabel(sourceGraph.byExternal.get(entry.to), entry, "to")}`
        : `${routePortCaption(routeNode, entry, "to")} ← ${edgePortLabel(sourceGraph.byExternal.get(entry.from), entry, "from")}`
      : index === 0 && !tracingUpstream
        ? "Origen de la búsqueda"
        : nodeId === node.external_id && tracingUpstream && availableEdges.length
          ? "Elige una entrada conectada abajo"
          : "Entrada no documentada en el tramo recorrido");
    const exitRow = document.createElement("span");
    exitRow.append("SALE · ");
    const pendingOutputs = nodeId === node.external_id
      && !exit
      && availableEdges.length > 0;
    exitRow.append(exit
      ? tracingUpstream && isCurrentNode
        ? `${routePortCaption(routeNode, exit, "to")} → ${edgePortLabel(sourceGraph.byExternal.get(exit.from), exit, "from")}`
        : `${routePortCaption(routeNode, exit, "from")} → ${edgePortLabel(sourceGraph.byExternal.get(exit.to), exit, "to")}`
      : routeNode.layer === "ODF"
        ? "Extremo del trazado conocido"
        : tracingUpstream && routeNode.layer === "OLT"
          ? "Origen del trazado conocido"
        : pendingOutputs
          ? tracingUpstream ? "Tramo anterior disponible abajo" : "Elige la salida conectada abajo"
          : "Selecciona un puerto enlazado para continuar");
    ports.append(entryRow, exitRow);
    if ((entry && exit) || (nodeId === node.external_id && (entry || exit) && availableEdges.length)) {
      const note = document.createElement("small");
      note.className = "route-hop-note";
      note.textContent = "El inventario identifica los enlaces externos, pero no confirma el cruce interno entre puertos.";
      ports.appendChild(note);
    }
    card.append(title, ports);
    section.appendChild(card);
  }

  if (!edgeIds.length && searchEdges.length) {
    const options = document.createElement("div");
    options.className = "route-trace-choices";
    for (const edge of searchEdges) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "route-edge-choice";
      const destination = sourceGraph.byExternal.get(edge.to);
      button.textContent = `SALE · ${routePortCaption(node, edge, "from")} → ${edgePortLabel(destination, edge, "to")}`;
      button.addEventListener("click", () => followFrontEdge(edge, node));
      options.appendChild(button);
    }
    section.appendChild(options);
  } else if (!exitForRouteNode(node.external_id, edgeIds) && node.layer !== "ODF" && !frontRouteChoices.length) {
    if (availableEdges.length) {
      const options = document.createElement("div");
      options.className = "route-trace-choices";
      for (const edge of availableEdges) {
        const peer = sourceGraph.byExternal.get(tracingUpstream ? edge.from : edge.to);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "route-edge-choice";
        button.textContent = tracingUpstream
          ? `ENTRA · ${routePortCaption(node, edge, "to")} ← ${edgePortLabel(peer, edge, "from")}`
          : `SALE · ${routePortCaption(node, edge, "from")} → ${edgePortLabel(peer, edge, "to")}`;
        button.addEventListener("click", () => followFrontEdge(edge, node));
        options.appendChild(button);
      }
      section.appendChild(options);
    }
  }
  return section;
}

function exitForRouteNode(nodeId, edgeIds) {
  const nodeIndex = frontRouteTraversal.nodeIds.lastIndexOf(nodeId);
  return nodeIndex >= 0 && nodeIndex < edgeIds.length;
}

function followFrontEdge(edge, node) {
  const nextId = edge.from === node.external_id ? edge.to : edge.from;
  const nextNode = sourceGraph.byExternal.get(nextId);
  if (!nextNode) return;
  const direction = edge.from === node.external_id ? "downstream" : "upstream";

  if (routeTrail[routeTrailIndex]?.nodeId !== node.external_id) {
    routeTrail = [routeSnapshot(node.external_id)];
    routeTrailIndex = 0;
  } else {
    routeTrail = routeTrail.slice(0, routeTrailIndex + 1);
  }
  if (!visibleGraph.byExternal.has(nextId)) {
    els.layer.value = "";
    els.feeder.value = "";
    els.anomaly.value = "";
  }
  const currentIndex = frontRouteTraversal.nodeIds.lastIndexOf(node.external_id);
  const previousIndex = frontRouteTraversal.nodeIds.lastIndexOf(nextId);
  if (
    currentIndex > 0
    && previousIndex === currentIndex - 1
    && frontRouteTraversal.edgeIds[previousIndex] === edge.id
  ) {
    frontRouteTraversal.nodeIds = frontRouteTraversal.nodeIds.slice(0, previousIndex + 1);
    frontRouteTraversal.edgeIds = frontRouteTraversal.edgeIds.slice(0, previousIndex);
    frontRouteTraversal.direction = direction;
  } else {
    if (previousIndex >= 0 || currentIndex !== frontRouteTraversal.nodeIds.length - 1) {
      frontRouteTraversal = { nodeIds: [node.external_id], edgeIds: [], direction };
    } else if (currentIndex < 0) {
      frontRouteTraversal = { nodeIds: [node.external_id], edgeIds: [], direction };
    }
    frontRouteTraversal.edgeIds.push(edge.id);
    frontRouteTraversal.nodeIds.push(nextId);
  }
  frontRouteChoices = [];
  frontRouteMessage = "";
  frontRouteTraversal.activeEdgeId = edge.id;
  routeSelectedPort = targetPortForEdge(edge, nextNode);
  selectedNodeId = nextId;
  pushRouteSnapshot(nextId);
  render();
  if (!els.deviceModal.classList.contains("hidden")) openDeviceDetail();
}

function tracedPortKeysForNode(node) {
  if (!node || !sourceGraph) return [];
  const keys = new Set();
  for (const edgeId of frontRouteTraversal.edgeIds || []) {
    const edge = sourceGraph.edges.find(item => item.id === edgeId);
    if (!edge) continue;
    if (edge.from === node.external_id && edge.from_port_key) keys.add(edge.from_port_key);
    if (edge.to === node.external_id && edge.to_port_key) keys.add(edge.to_port_key);
  }
  if (routeSelectedPort?.nodeId === node.id) {
    for (const edge of sourceGraph.edges) {
      if (frontPortMatchesEdge(node, edge, routeSelectedPort.portKey, routeSelectedPort.label)) {
        if (edge.from === node.external_id && edge.from_port_key) keys.add(edge.from_port_key);
        if (edge.to === node.external_id && edge.to_port_key) keys.add(edge.to_port_key);
      }
    }
  }
  return [...keys];
}

function findTraceabilityRecordForPort(node, portKey, label) {
  try {
    const raw = localStorage.getItem(`ftth-traceability:${currentProjectId || "default"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    const records = window.__ftthTraceabilityRecords || parsed?.records || {};
    const oltNum = String(node.external_id || "").match(/\d+/)?.[0];
    const slotMatch = String(portKey || label || "").match(/(\d+)[-:](\d+)/);
    if (node.layer === "OLT" && oltNum && slotMatch) {
      const candidate = `${oltNum}_${slotMatch[1]}:${slotMatch[2]}`;
      if (records[candidate]) return records[candidate];
    }
    const labelNorm = String(label || "").toLowerCase();
    return Object.values(records).find(rec => {
      const hay = [
        rec?.olt?.id, rec?.edfa?.device, rec?.edfa?.com,
        rec?.chasis?.id, rec?.chasis?.output, rec?.odf?.id, rec?.odf?.feeder,
      ].filter(Boolean).join(" ").toLowerCase();
      return labelNorm && hay.includes(labelNorm);
    }) || null;
  } catch {
    return null;
  }
}

function computePortE2EChain(node, portKey, label) {
  if (!node || !sourceGraph) return { hops: [], manualRecord: null };
  const upstream = [];
  const seenUp = new Set([node.external_id]);
  let curr = node;
  let currPortKey = portKey;
  let currLabel = label;

  while (curr && curr.layer !== "OLT") {
    const inEdges = sourceGraph.edges.filter(edge => edge.to === curr.external_id);
    const chosen = inEdges.find(e => currPortKey && e.to_port_key === currPortKey)
      || inEdges.find(e => frontPortMatchesEdge(curr, e, currPortKey, currLabel))
      || inEdges[0];
    if (!chosen || seenUp.has(chosen.from)) break;
    const prevNode = sourceGraph.byExternal.get(chosen.from);
    if (!prevNode) break;
    seenUp.add(prevNode.external_id);
    upstream.unshift({
      node: prevNode,
      portKey: chosen.from_port_key || "",
      inPort: "Origen",
      outPort: chosen.from_port_label || chosen.label || "Salida",
    });
    curr = prevNode;
    currPortKey = chosen.from_port_key || "";
    currLabel = chosen.from_port_label || "";
  }

  const downstream = [];
  const seenDown = new Set([node.external_id]);
  curr = node;
  currPortKey = portKey;
  currLabel = label;
  while (curr && curr.layer !== "ODF") {
    const outEdges = sourceGraph.edges.filter(edge => edge.from === curr.external_id);
    const chosen = outEdges.find(e => currPortKey && e.from_port_key === currPortKey)
      || outEdges.find(e => frontPortMatchesEdge(curr, e, currPortKey, currLabel))
      || outEdges[0];
    if (!chosen || seenDown.has(chosen.to)) break;
    const nextNode = sourceGraph.byExternal.get(chosen.to);
    if (!nextNode) break;
    seenDown.add(nextNode.external_id);
    downstream.push({
      node: nextNode,
      portKey: chosen.to_port_key || "",
      inPort: chosen.to_port_label || chosen.label || "Entrada",
      outPort: (nextNode.feeders || []).length ? `Feeder ${nextNode.feeders.join(", ")}` : "Siguiente tramo",
    });
    curr = nextNode;
    currPortKey = chosen.to_port_key || "";
    currLabel = chosen.to_port_label || "";
  }

  const currentHop = {
    node,
    portKey: portKey || "",
    inPort: upstream.length ? "Entrada óptica" : "Origen seleccionado",
    outPort: label || portKey || "Puerto",
    isCurrent: true,
  };
  const hops = [...upstream, currentHop, ...downstream];
  const manualRecord = findTraceabilityRecordForPort(node, portKey, label);
  return { hops, manualRecord };
}

function renderPortE2EChainCard(node) {
  const activePort = routeSelectedPort?.nodeId === node.id ? routeSelectedPort : null;
  if (!activePort) return null;
  const { hops, manualRecord } = computePortE2EChain(node, activePort.portKey, activePort.label);
  const card = document.createElement("section");
  card.className = "e2e-fiber-card";

  const head = document.createElement("div");
  head.className = "e2e-fiber-head";
  const title = document.createElement("strong");
  title.textContent = "RECORRIDO DE FIBRA PUERTO A PUERTO (INICIO → FIN)";
  const sel = document.createElement("span");
  sel.className = "e2e-fiber-selected";
  sel.textContent = `Puerto: ${activePort.label || activePort.portKey}`;
  head.append(title, sel);
  card.appendChild(head);

  const stepsWrap = document.createElement("div");
  stepsWrap.className = "e2e-fiber-steps";
  hops.forEach((hop, idx) => {
    const isLast = idx === hops.length - 1;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `e2e-fiber-hop${hop.isCurrent ? " current" : ""}${isLast && hop.node.layer === "ODF" ? " termination" : ""}`;
    const badge = document.createElement("span");
    badge.className = "e2e-hop-badge";
    badge.textContent = String(idx + 1);
    const info = document.createElement("div");
    info.className = "e2e-hop-info";
    const strong = document.createElement("strong");
    strong.textContent = `${hop.node.external_id} (${hop.node.layer})`;
    const span = document.createElement("span");
    span.textContent = `${hop.inPort} → ${hop.outPort}`;
    info.append(strong, span);
    btn.append(badge, info);
    btn.addEventListener("click", () => {
      selectedNodeId = hop.node.external_id;
      if (hop.portKey) {
        routeSelectedPort = { nodeId: hop.node.id, portKey: hop.portKey, label: hop.outPort || hop.inPort };
      }
      render();
      if (!els.deviceModal.classList.contains("hidden")) openDeviceDetail();
    });
    stepsWrap.appendChild(btn);
  });
  card.appendChild(stepsWrap);

  const lastHop = hops[hops.length - 1];
  const termBox = document.createElement("div");
  termBox.className = "e2e-termination-box";
  if (manualRecord) {
    const zonaText = manualRecord.odf?.zona ? ` · Zona ${manualRecord.odf.zona}` : "";
    termBox.textContent = `Terminación de hilo: ${manualRecord.odf?.id || "ODF"} · Bandeja ${manualRecord.odf?.tray || "—"} · Buffer ${manualRecord.odf?.buffer || "—"} · Hilo ${manualRecord.odf?.hilo || "—"} · Feeder ${manualRecord.odf?.feeder || manualRecord.olt?.feeder || "N/A"}${zonaText}`;
  } else if (lastHop?.node?.layer === "ODF") {
    termBox.textContent = `Terminación detectada: ${lastHop.node.external_id} · Feeders: ${(lastHop.node.feeders || []).join(", ") || "Sin feeder"}`;
  } else {
    termBox.textContent = "Terminación ODF/Hilo/Zona aún no documentada para este puerto. Puedes cargarla en Trazabilidad.";
  }
  card.appendChild(termBox);

  const actions = document.createElement("div");
  actions.className = "e2e-fiber-actions";
  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "button button-primary";
  editBtn.textContent = "Editar ruta y zona en Trazabilidad";
  editBtn.addEventListener("click", () => {
    const oltNum = String(node.external_id || "").match(/\d+/)?.[0] || "2";
    const slotMatch = String(activePort.portKey || activePort.label || "").match(/(\d+)[-:](\d+)/);
    const targetKey = manualRecord?.port_key || (slotMatch ? `${oltNum}_${slotMatch[1]}:${slotMatch[2]}` : `${oltNum}_1:1`);
    byId("nav-traceability")?.click();
    window.dispatchEvent(new CustomEvent("ftth-traceability-select-port", {
      detail: { portKey: targetKey, mode: "edit" },
    }));
  });
  actions.appendChild(editBtn);
  card.appendChild(actions);

  return card;
}

function handleFrontPortSelect({ nodeId, portKey, label }) {
  const node = sourceGraph?.byExternal.get(nodeId);
  if (!node) return;
  routeSelectedPort = { nodeId: node.id, portKey, label };

  const matches = sourceGraph.edges.filter(edge => (
    frontPortMatchesEdge(node, edge, portKey, label)
  ));
  const outgoing = matches.filter(edge => edge.from === node.external_id);
  const candidates = outgoing.length ? outgoing : matches;
  if (!candidates.length) {
    frontRouteChoices = [];
    frontRouteMessage = node.layer === "ODF"
      ? `Fin del trazado conocido en ${node.external_id} · ${label}.`
      : `Puerto ${label} seleccionado en el frontal.`;
    showInspector(node);
    showRoute(node);
    if (!els.deviceModal.classList.contains("hidden")) setFrontZoom(deviceZoom);
    return;
  }
  if (candidates.length === 1) {
    followFrontEdge(candidates[0], node);
    return;
  }
  const continuingTraversal = frontRouteTraversal.nodeIds[frontRouteTraversal.nodeIds.length - 1] === node.external_id;
  frontRouteTraversal = {
    nodeIds: continuingTraversal
      ? frontRouteTraversal.nodeIds
      : [node.external_id],
    edgeIds: continuingTraversal ? frontRouteTraversal.edgeIds : [],
    direction: candidates[0].from === node.external_id ? "downstream" : "upstream",
    activeEdgeId: continuingTraversal ? frontRouteTraversal.activeEdgeId : null,
  };
  frontRouteChoices = candidates;
  frontRouteMessage = `${label} tiene varias conexiones registradas. Elige el siguiente tramo para continuar.`;
  showInspector(node);
  showRoute(node);
  if (!els.deviceModal.classList.contains("hidden")) setFrontZoom(deviceZoom);
}

function showInspector(node) {
  if (!node) {
    els.inspector.classList.add("hidden");
    return;
  }
  els.inspector.classList.remove("hidden");
  els.inspectorLayer.textContent = node.layer;
  els.inspectorTitle.textContent = node.external_id;
  els.inspectorSub.textContent = node.label === node.external_id ? "Inventario del hub" : node.label;
  els.inspectorBody.replaceChildren();
  const state = node.anomalies || {};
  const statuses = [];
  if (state.hasDamaged) statuses.push("Puerto dañado");
  if (state.hasVacant) statuses.push("Posición vacía");
  if (state.hasSegmented) statuses.push("Segmentado");
  if (state.darkCount) statuses.push(`${state.darkCount} hilos oscuros`);
  const statusSection = document.createElement("section");
  statusSection.className = "detail-section";
  const statusHeading = document.createElement("h3");
  statusHeading.className = "detail-heading";
  statusHeading.textContent = "Condición indicada en Excel · no es estado en vivo";
  const statusContainer = document.createElement("div");
  if (!statuses.length) {
    const chip = document.createElement("span");
    chip.className = "anomaly-chip ok";
    chip.textContent = "Sin anomalías registradas en la hoja";
    statusContainer.appendChild(chip);
  } else {
    for (const status of statuses) {
      const chip = document.createElement("span");
      chip.className = "anomaly-chip";
      chip.textContent = status;
      statusContainer.appendChild(chip);
    }
  }
  statusSection.append(statusHeading, statusContainer);
  els.inspectorBody.appendChild(statusSection);

  const feeders = node.feeders || [];
  const incoming = sourceGraph.edges.filter(edge => edge.to === node.external_id);
  const outgoing = sourceGraph.edges.filter(edge => edge.from === node.external_id);
  const nodeZones = getZonesForNode(node);
  const origin = node.meta?.origin || {};
  detailSection("Conectividad y zonas", [
    ["Feeders asociados", feeders.join(", ") || "No identificados"],
    ["Zonas asociadas", nodeZones.join(", ") || "Sin zonas asignadas"],
    ["Entradas", incoming.length],
    ["Salidas", outgoing.length],
  ]);
  detailSection("Trazabilidad de origen", [
    ["Hoja", origin.sheet || "—"],
    ["Fila", origin.row || "—"],
    ["Celda", origin.cell || "—"],
    ["Archivo", importHistory[0]?.source_file || "—"],
    ["SHA-256", importHistory[0]?.source_sha256?.slice(0, 12) || "—"],
  ]);

  const meta = node.meta || {};
  if (node.layer === "OLT") {
    detailSection("Equipo", [
      ["Tarjetas / slots", (meta.slots || []).join(", ") || "—"],
      ["Puertos PON", (meta.ports || []).length],
    ]);
    listSection("Puertos y asignación", meta.ports?.map(port => (
      `Tarjeta ${port.slot || "—"} · PON ${port.pon}:${port.port}${port.feeders?.length ? ` · ${port.feeders.join(", ")}` : ""}${port.source_cell ? ` · ${origin.sheet}!${port.source_cell}` : ""}`
    )), 40);
  } else if (node.layer === "EDFA") {
    detailSection("Equipo", [
      ["Puertos COM registrados", (meta.coms || []).length],
      ["Referencias PON", (meta.olts || []).length],
    ]);
    listSection("Puertos COM", meta.coms, 32);
    const activePonInput = routeSelectedPort?.nodeId === node.id
      ? (meta.olts || []).findIndex(item => (
        routeSelectedPort.portKey === `pon-in-${item.slot}-${item.pon}`
      ))
      : -1;
    listSection("Entradas OLT", meta.olts?.map(item => (
      `${item.olt} · slot ${item.slot} · PON ${item.pon}${item.source_cell ? ` · ${origin.sheet}!${item.source_cell}` : ""}`
    )), 32, activePonInput);
  } else if (node.layer === "CHASIS") {
    detailSection("Splitter", [
      ["Relación", meta.ratio || "—"],
      ["Entradas registradas", (meta.inputs || []).length],
      ["Salidas registradas", (meta.outputs || []).length],
    ]);
    listSection("Entradas", meta.inputs?.map((value, index) => (
      `${value}${meta.input_cells?.[index] ? ` · ${origin.sheet}!${meta.input_cells[index]}` : ""}`
    )), 20);
    listSection("Salidas", meta.outputs?.map((value, index) => (
      `${value}${meta.output_cells?.[index] ? ` · ${origin.sheet}!${meta.output_cells[index]}` : ""}`
    )), 20);
  } else {
    detailSection("Distribución", [
      ["Filas de hilos", (meta.rows || []).length],
      ["Hilos oscuros", state.darkCount || 0],
    ]);
    listSection("Mapa de hilos", meta.rows?.map((row, index) => (
      `${row.join(" · ")}${meta.row_cells?.[index]?.length ? ` · ${origin.sheet}!${meta.row_cells[index].join(", ")}` : ""}`
    )) || [], 24);
  }
}

function showRoute(node) {
  els.route.replaceChildren();
  const caption = document.createElement("span");
  caption.className = "route-caption";
  caption.textContent = "RUTA DE SEÑAL";
  const text = document.createElement("p");
  if (!node) {
    els.deviceRouteTrace.replaceChildren();
    text.textContent = "Selecciona un nodo del diagrama para mostrar su trazabilidad.";
    els.route.append(caption, text);
    return;
  }
  els.route.appendChild(caption);
  const navigation = renderRouteNavigation(node);
  if (navigation) els.route.appendChild(navigation);
  const traversingCurrent = frontRouteTraversal.nodeIds.length > 1
    && frontRouteTraversal.nodeIds[frontRouteTraversal.nodeIds.length - 1] === node.external_id;
  const routeGraph = hasActiveFilters(filters()) && visibleGraph?.byExternal.has(node.external_id)
    ? visibleGraph
    : sourceGraph;
  const path = traversingCurrent
    ? frontRouteTraversal.nodeIds
    : traceUpstream(node.external_id, routeGraph);
  const downstream = traceDownstream(node.external_id, routeGraph).size - 1;
  if (path.length === 1 && node.layer !== "OLT") path.unshift("Origen no identificado");
  path.forEach((id, index) => {
    if (index) {
      const arrow = document.createElement("span");
      arrow.className = "route-arrow";
      arrow.textContent = "→";
      text.appendChild(arrow);
    }
    const step = document.createElement("span");
    step.className = "route-step";
    const traversedEdgeId = traversingCurrent ? frontRouteTraversal.edgeIds[index - 1] : null;
    const incoming = index
      ? routeGraph.edges.find(edge => traversedEdgeId
        ? edge.id === traversedEdgeId
        : edge.from === path[index - 1] && edge.to === id)
        || sourceGraph.edges.find(edge => edge.id === traversedEdgeId)
      : null;
    const portTrace = incoming
      ? [incoming.label, incoming.to_port_label].filter(Boolean).join(" · ")
      : "";
    step.textContent = portTrace ? `${id} (${portTrace})` : id;
    text.appendChild(step);
  });
  if (downstream > 0) {
    const suffix = document.createElement("span");
    suffix.textContent = ` · ${downstream} equipos aguas abajo`;
    text.appendChild(suffix);
  }
  els.route.appendChild(text);
  const e2eCard = renderPortE2EChainCard(node);
  const portTrace = renderRoutePortTrace(node);
  els.deviceRouteTrace.replaceChildren();
  if (e2eCard) {
    els.route.appendChild(e2eCard);
    els.deviceRouteTrace.appendChild(renderPortE2EChainCard(node));
  }
  if (portTrace) {
    els.route.appendChild(portTrace);
    els.deviceRouteTrace.appendChild(renderRoutePortTrace(node, true));
  }

  if (node.layer === "ODF" && !downstream && !frontRouteMessage) {
    const endpoint = document.createElement("p");
    endpoint.className = "route-feedback";
    endpoint.textContent = `Extremo del trazado conocido en ${node.external_id}${node.feeders?.length ? ` · feeders: ${node.feeders.join(", ")}` : ""}. No hay circuitos de cliente asociados en los datos actuales.`;
    els.route.appendChild(endpoint);
  } else if (node.layer !== "ODF" && !frontRouteMessage && !frontRouteChoices.length && !portTrace) {
    const instruction = document.createElement("p");
    instruction.className = "route-feedback";
    instruction.textContent = "Selecciona un conector de salida en el frontal para seguir el siguiente tramo confirmado en la topología.";
    els.route.appendChild(instruction);
  }

  if (frontRouteMessage) {
    const message = document.createElement("p");
    message.className = "route-feedback";
    message.textContent = frontRouteMessage;
    els.route.appendChild(message);
  }
  if (frontRouteChoices.length) {
    const choices = document.createElement("div");
    choices.className = "route-edge-choices";
    const label = document.createElement("strong");
    label.textContent = "Hay varias salidas registradas; selecciona el siguiente tramo:";
    choices.appendChild(label);
    for (const edge of frontRouteChoices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "route-edge-choice";
      button.textContent = `${edge.label || "Enlace"} → ${edge.to === node.external_id ? edge.from : edge.to}`;
      button.addEventListener("click", () => followFrontEdge(edge, node));
      choices.appendChild(button);
    }
    els.route.appendChild(choices);
  }
}

function getTraceabilityRecordsMap() {
  if (window.__ftthTraceabilityRecords && Object.keys(window.__ftthTraceabilityRecords).length) {
    return window.__ftthTraceabilityRecords;
  }
  try {
    const raw = localStorage.getItem(`ftth-traceability:${currentProjectId || "default"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.records || {};
  } catch {
    return {};
  }
}

function getZonesForNode(node) {
  if (!node) return [];
  const zones = new Set();
  const records = Object.values(getTraceabilityRecordsMap());
  const nodeIdNorm = String(node.external_id || "").toLowerCase();
  const nodeFeeders = new Set((node.feeders || []).map(f => String(f).toLowerCase()));
  for (const rec of records) {
    const zona = String(rec?.odf?.zona || "").trim();
    if (!zona) continue;
    const recFeeder = String(rec?.odf?.feeder || rec?.olt?.feeder || "").toLowerCase();
    const matchesNode = [
      rec?.olt?.id, rec?.edfa?.device, rec?.chasis?.id, rec?.odf?.id,
    ].some(v => v && String(v).toLowerCase() === nodeIdNorm);
    if (matchesNode || (recFeeder && nodeFeeders.has(recFeeder))) {
      zones.add(zona);
    }
  }
  return [...zones].sort((a, b) => a.localeCompare(b, "es"));
}

function openNodeInTraceability(node) {
  if (!node) return;
  const activePort = routeSelectedPort?.nodeId === node.id ? routeSelectedPort : null;
  byId("nav-traceability")?.click();
  if (node.layer === "OLT") {
    const oltNum = String(node.external_id || "").match(/\d+/)?.[0] || "2";
    const slotMatch = String(activePort?.portKey || activePort?.label || "").match(/(\d+)[-:](\d+)/);
    const portKey = slotMatch ? `${oltNum}_${slotMatch[1]}:${slotMatch[2]}` : `${oltNum}_1:1`;
    window.dispatchEvent(new CustomEvent("ftth-traceability-select-port", {
      detail: { portKey, mode: "read", tab: "equipos", equipType: "olt", equipInstance: node.external_id },
    }));
    return;
  }
  const typeMap = { EDFA: "edfa", CHASIS: "chasis", ODF: "odf" };
  const equipType = typeMap[node.layer] || "olt";
  window.dispatchEvent(new CustomEvent("ftth-traceability-select-equipment", {
    detail: { equipType, equipInstance: node.external_id },
  }));
}

function renderPanelEquipmentStrip(graph, activeNode) {
  if (!els.panelStrip) return;
  const layerButtons = els.panelLayerTabs?.querySelectorAll("[data-panel-layer]") || [];
  layerButtons.forEach(btn => {
    btn.classList.toggle("active", btn.dataset.panelLayer === panelLayerFilter);
  });
  const pool = panelLayerFilter
    ? (graph.byLayer[panelLayerFilter] || [])
    : graph.nodes;
  const fragment = document.createDocumentFragment();
  if (!pool.length) {
    const empty = document.createElement("span");
    empty.className = "panel-strip-empty";
    empty.textContent = "Sin equipos en esta capa con los filtros actuales.";
    fragment.appendChild(empty);
  } else {
    for (const item of pool) {
      const btn = document.createElement("button");
      btn.type = "button";
      const anomaly = item.anomalies || {};
      const hasAlert = anomaly.hasDamaged || anomaly.hasVacant || anomaly.hasSegmented || anomaly.darkCount > 0;
      const isSelected = activeNode?.external_id === item.external_id;
      const isTraversed = (frontRouteTraversal.nodeIds || []).includes(item.external_id);
      btn.className = [
        "panel-equip-chip",
        `layer-${String(item.layer).toLowerCase()}`,
        isSelected ? "selected" : "",
        isTraversed && !isSelected ? "route-linked" : "",
        hasAlert ? "has-alert" : "",
      ].filter(Boolean).join(" ");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", String(isSelected));
      const dot = document.createElement("i");
      dot.className = "panel-chip-dot";
      const label = document.createElement("strong");
      label.textContent = item.external_id;
      const meta = document.createElement("small");
      const feederTag = (item.feeders || [])[0];
      meta.textContent = feederTag ? `${item.layer} · ${feederTag}` : item.layer;
      btn.append(dot, label, meta);
      btn.addEventListener("click", () => selectNode(item));
      fragment.appendChild(btn);
    }
  }
  els.panelStrip.replaceChildren(fragment);
  els.panelStrip.querySelector(".panel-equip-chip.selected")?.scrollIntoView({
    behavior: "auto",
    inline: "nearest",
    block: "nearest",
  });
}

function setMainPanelZoom(value) {
  mainPanelZoom = Math.min(2.6, Math.max(0.55, Number(value) || 1));
  const label = byId("btn-zoom-reset");
  if (label) label.textContent = `${Math.round(mainPanelZoom * 100)}%`;
  const svg = els.mainPanelRender?.querySelector("svg.rack-front-svg");
  if (!svg) return;
  const viewBox = (svg.getAttribute("viewBox") || "0 0 980 360").split(/\s+/).map(Number);
  const w = viewBox[2] || 980;
  const h = viewBox[3] || 360;
  svg.style.width = `${Math.round(w * mainPanelZoom)}px`;
  svg.style.height = `${Math.round(h * mainPanelZoom)}px`;
}

function renderMainPanelAssociations(node) {
  if (!els.mainPanelAssociations) return;
  if (!node || !sourceGraph) {
    els.mainPanelAssociations.replaceChildren();
    return;
  }
  const incoming = sourceGraph.edges.filter(edge => edge.to === node.external_id);
  const outgoing = sourceGraph.edges.filter(edge => edge.from === node.external_id);
  const upstreamIds = [...new Set(incoming.map(e => e.from))];
  const downstreamIds = [...new Set(outgoing.map(e => e.to))];
  const feeders = node.feeders || [];
  const zones = getZonesForNode(node);

  const mkGroup = (title, items, clickable = false) => {
    const group = document.createElement("div");
    group.className = "panel-assoc-group";
    const cap = document.createElement("small");
    cap.textContent = title;
    const list = document.createElement("div");
    list.className = "panel-assoc-chips";
    if (!items.length) {
      const none = document.createElement("span");
      none.className = "panel-assoc-empty";
      none.textContent = "—";
      list.appendChild(none);
    } else {
      for (const item of items.slice(0, 12)) {
        const chip = document.createElement(clickable ? "button" : "span");
        if (clickable) chip.type = "button";
        chip.className = `panel-assoc-chip${clickable ? " clickable" : ""}`;
        chip.textContent = item;
        if (clickable) {
          chip.addEventListener("click", () => {
            const target = sourceGraph.byExternal.get(item);
            if (target) selectNode(target);
          });
        }
        list.appendChild(chip);
      }
      if (items.length > 12) {
        const more = document.createElement("span");
        more.className = "panel-assoc-chip";
        more.textContent = `+${items.length - 12}`;
        list.appendChild(more);
      }
    }
    group.append(cap, list);
    return group;
  };

  els.mainPanelAssociations.replaceChildren(
    mkGroup("AGUAS ARRIBA", upstreamIds, true),
    mkGroup("AGUAS ABAJO", downstreamIds, true),
    mkGroup("FEEDERS", feeders, false),
    mkGroup("ZONAS ASOCIADAS", zones, false),
  );
}

function renderMainPanelStage(node) {
  if (!els.panelStage || !els.mainPanelRender) return;
  els.panelStage.classList.toggle("hidden", !node);
  if (!node) {
    els.mainPanelRender.replaceChildren();
    els.panelActiveMeta?.replaceChildren();
    els.mainPanelAssociations?.replaceChildren();
    els.panelBufferModeWrap?.classList.add("hidden");
    return;
  }
  els.panelBufferModeWrap?.classList.toggle("hidden", node.layer !== "ODF");
  const titleEl = document.createElement("strong");
  titleEl.textContent = `${node.layer} · ${node.external_id}`;
  const subEl = document.createElement("span");
  const zones = getZonesForNode(node);
  subEl.textContent = [
    node.label !== node.external_id ? node.label : "",
    (node.feeders || []).length ? `Feeders: ${node.feeders.join(", ")}` : "Sin feeders",
    zones.length ? `Zonas: ${zones.slice(0, 3).join(", ")}${zones.length > 3 ? ` +${zones.length - 3}` : ""}` : "",
  ].filter(Boolean).join(" · ");
  els.panelActiveMeta?.replaceChildren(titleEl, subEl);

  const focusedPort = focusedPortForNode(node);
  renderDeviceFront(els.mainPanelRender, node, {
    showBuffers: (els.panelBufferMode?.value || "on") === "on",
    focusedPorts: focusedPort ? [focusedPort] : [],
    selectedPortKey: routeSelectedPort?.nodeId === node.id ? routeSelectedPort.portKey : null,
    tracedPortKeys: tracedPortKeysForNode(node),
    onPortSelect: handleFrontPortSelect,
  });
  setMainPanelZoom(mainPanelZoom);
  renderMainPanelAssociations(node);

  graphControls = {
    zoom: delta => setMainPanelZoom(mainPanelZoom + delta),
    resetZoom: () => setMainPanelZoom(1),
    fit: () => {
      const containerWidth = (els.diagram?.clientWidth || 980) - 36;
      const svg = els.mainPanelRender?.querySelector("svg.rack-front-svg");
      const baseWidth = Number((svg?.getAttribute("viewBox") || "0 0 980 360").split(/\s+/)[2]) || 980;
      setMainPanelZoom(Math.min(1.5, Math.max(0.55, containerWidth / baseWidth)));
    },
  };
}

function render() {
  if (!sourceGraph) return;
  window.__ftthTopologyGraph = sourceGraph;
  const activeFilters = filters();
  const routeActive = hasActiveFilters(activeFilters);
  visibleGraph = filterGraph(sourceGraph, activeFilters);
  const portFocus = getPortSearchFocus();
  if (portFocus?.key !== activePortSearchKey) {
    activePortSearchKey = portFocus?.key || null;
    clearFrontRoute();
    if (portFocus) {
      selectedNodeId = portFocus.node && visibleGraph.byExternal.has(portFocus.node.external_id)
        ? portFocus.node.external_id
        : null;
    }
  }
  updatePortSearchResult(portFocus);
  routeSteps = orderedRouteNodes(visibleGraph);
  if (selectedNodeId && !visibleGraph.byExternal.has(selectedNodeId)) {
    selectedNodeId = null;
  }
  if (!selectedNodeId && visibleGraph.nodes.length) {
    const preferredPool = panelLayerFilter
      ? (visibleGraph.byLayer[panelLayerFilter] || visibleGraph.nodes)
      : visibleGraph.nodes;
    selectedNodeId = preferredPool[0]?.external_id || visibleGraph.nodes[0].external_id;
  }
  const node = selectedNodeId ? sourceGraph.byExternal.get(selectedNodeId) : null;
  els.empty.classList.toggle("hidden", visibleGraph.nodes.length > 0);
  els.resultCount.textContent = `${visibleGraph.nodes.length} de ${sourceGraph.nodes.length} equipos · ${visibleGraph.edges.length} enlaces visibles`;
  els.subtitle.textContent = node
    ? `Frontal interactivo de ${node.external_id} (${node.layer}) · trazado E2E por puerto`
    : "Vista frontal unificada por equipo · trazado puerto a puerto";
  els.diagramHint.textContent = routeActive
    ? visibleGraph.nodes.length
      ? "Filtrado activo · selecciona un equipo o puerto para revisar su ruta"
      : "Sin coincidencias · ajusta los criterios de búsqueda"
    : "Haz clic en un puerto del frontal para seguir su ruta óptica y zona";
  renderPanelEquipmentStrip(visibleGraph, node);
  renderMainPanelStage(node);
  renderRouteReview(routeActive);
  if (node) {
    showInspector(node);
    showRoute(node);
  } else {
    showInspector(null);
    showRoute(null);
  }
  if (!els.modal.classList.contains("hidden")) renderInventory();
  if (!els.rackModal.classList.contains("hidden")) renderRackView();
}

function renderInventory() {
  if (!visibleGraph) return;
  renderMatrix(els.matrix, visibleGraph, currentTab, node => {
    selectedNodeId = node.external_id;
    showInspector(node);
    showRoute(node);
    els.modal.classList.add("hidden");
    render();
  }, els.matrixCount);
}

function selectNode(node, resetFilters = false) {
  if (frontRouteTraversal.nodeIds.length
    && !frontRouteTraversal.nodeIds.includes(node.external_id)) clearFrontRoute();
  if (resetFilters) {
    els.search.value = "";
    els.layer.value = "";
    els.feeder.value = "";
    els.anomaly.value = "";
  }
  selectedNodeId = node.external_id;
  showInspector(node);
  showRoute(node);
  render();
}

function moveRouteStep(direction) {
  if (!routeSteps.length) return;
  const currentIndex = routeSteps.findIndex(node => node.external_id === selectedNodeId);
  const nextIndex = currentIndex < 0
    ? 0
    : Math.max(0, Math.min(routeSteps.length - 1, currentIndex + direction));
  selectNode(routeSteps[nextIndex]);
}

function setActiveNavigation(view) {
  document.querySelectorAll(".primary-nav [data-view]").forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function renderRackView() {
  if (!sourceGraph) return;
  const visibleCount = renderRackOverview(
    els.rackLayout,
    sourceGraph,
    selectedNodeId,
    node => selectNode(node, true),
    els.rackSearch.value,
  );
  const selected = selectedNodeId ? sourceGraph.byExternal.get(selectedNodeId) : null;
  els.rackSelected.textContent = selected
    ? `Equipo resaltado: ${selected.external_id} · ${selected.layer}`
    : "Selecciona un equipo para resaltarlo en el rack lógico.";
  els.rackTotal.textContent = `${visibleCount} de ${sourceGraph.nodes.length} equipos · racks lógicos`;
  if (selected) {
    els.rackLayout.querySelector(".logical-rack-unit.selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function populateProjectForm(project) {
  if (!project) return;
  for (const key of ["name", "hub_name"]) {
    els.nocProfileForm.elements.namedItem(key).value = project[key] || "";
  }
  for (const key of ["location", "timezone"]) {
    els.nocProfileForm.elements.namedItem(key).value = project.config?.[key] || "";
  }
}

function syncProjectSelector() {
  els.projectSelector.replaceChildren();
  for (const project of projects) {
    const option = document.createElement("option");
    option.value = project.id;
    option.textContent = `${project.name} · ${project.hub_name}`;
    els.projectSelector.appendChild(option);
  }
  els.projectSelector.value = currentProjectId;
  const active = projects.find(project => project.id === currentProjectId);
  if (active) {
    byId("site-code").textContent = active.hub_name.toUpperCase();
    byId("brand-name").textContent = active.name.toUpperCase();
    byId("noc-breadcrumb").textContent = `OPERACIONES / ${active.name.toUpperCase()} / ${active.hub_name.toUpperCase()}`;
    byId("noc-footer-name").textContent = `${active.name.toUpperCase()} · COPIA DIGITAL`;
    populateProjectForm(active);
  }
}

function setFrontZoom(value) {
  deviceZoom = Math.min(3.5, Math.max(.65, value));
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (!node) return;
  byId("btn-device-zoom-reset").textContent = `${Math.round(deviceZoom * 100)}%`;
  const focusedPort = focusedPortForNode(node);
  renderDeviceFront(els.deviceDetailRender, node, {
    zoom: deviceZoom,
    showBuffers: els.deviceBufferMode.value === "on",
    focusedPorts: focusedPort ? [focusedPort] : [],
    selectedPortKey: routeSelectedPort?.nodeId === node.id ? routeSelectedPort.portKey : null,
    tracedPortKeys: tracedPortKeysForNode(node),
    ports: devicePorts,
    onPortSelect: handleFrontPortSelect,
  });
}

function renderPortOptions(select, ports, emptyLabel) {
  const options = [];
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = emptyLabel;
  options.push(placeholder);
  for (const port of ports) {
    const option = document.createElement("option");
    option.value = port.port_key;
    option.textContent = `${port.alias || port.label}${port.status !== "unknown" ? ` · ${port.status.replaceAll("_", " ")}` : ""}`;
    options.push(option);
  }
  select.replaceChildren(...options);
}

function renderOdfFiberGuide(node) {
  const visible = node.layer === "ODF";
  els.odfFiberGuide.classList.toggle("hidden", !visible);
  els.odfFiberGuide.replaceChildren();
  if (!visible) return;
  const axes = document.createElement("p");
  axes.className = "odf-fiber-axes";
  axes.textContent = "BUFFER · columnas verticales B1–B12 / HILO · filas horizontales H1–H12";
  const colors = document.createElement("div");
  colors.className = "odf-fiber-colors";
  for (const fiber of BUFFER_COLOR_SEQUENCE) {
    const item = document.createElement("span");
    item.className = "odf-fiber-color";
    item.title = `${fiber.number} · ${fiber.label}`;
    const swatch = document.createElement("i");
    swatch.style.backgroundColor = fiber.color;
    const label = document.createElement("span");
    label.textContent = `${fiber.number} · ${fiber.label}`;
    item.append(swatch, label);
    colors.appendChild(item);
  }
  els.odfFiberGuide.append(axes, colors);
}

function renderSlotPortGuide(node) {
  els.slotPortGuide.classList.remove("hidden");
  els.slotPortGuide.replaceChildren();
  const title = document.createElement("div");
  title.className = "slot-port-guide-title";
  title.textContent = "GUÍA DE RANURAS Y PUERTOS";
  els.slotPortGuide.appendChild(title);
  const rows = [];
  if (node.layer === "OLT") {
    rows.push(["Ranuras", "Verticales = slot (tarjetas). Los conectores de la ranura son los PON del slot."]);
    rows.push(["Puerto", "Slot N · PON X:Y"]);
  } else if (node.layer === "EDFA") {
    rows.push(["PON IN", "Azul · referencias de OLT (slot / PON de origen)."]);
    rows.push(["COM OUT", "Verde · salidas COM 1:1 … COM 2:N."]);
  } else if (node.layer === "CHASIS") {
    rows.push(["Entradas", "IN 1…N · referencias EDFA COM X:Y."]);
    rows.push(["Splitter", `Relación ${node.meta?.ratio ?? "1:2 / 1:4"} (1 a 2 o 1 a 4).`]);
    rows.push(["Salidas", "OU 1…N · CHASIS N · Sx:y hacia ODF."]);
  } else if (node.layer === "ODF") {
    rows.push(["Buffers", "Columnas verticales (eje X): 1 Azul … 12 Agua."]);
    rows.push(["Hilos", "Filas horizontales (eje Y) por número de hilo."]);
  }
  const list = document.createElement("dl");
  list.className = "slot-port-guide-list";
  for (const [term, detail] of rows) {
    const row = document.createElement("div");
    row.className = "slot-port-guide-row";
    const dt = document.createElement("dt");
    dt.textContent = term;
    const dd = document.createElement("dd");
    dd.textContent = detail;
    row.append(dt, dd);
    list.appendChild(row);
  }
  els.slotPortGuide.appendChild(list);
}

function filterManualLinkOptions(input, select) {
  const terms = input.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  for (const option of select.options) {
    const text = `${option.textContent} ${option.value}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
    option.hidden = Boolean(option.value) && !terms.every(term => text.includes(term));
  }
  if (select.selectedOptions[0]?.hidden) select.value = "";
}

let linkComboInput = null;
let linkComboSelect = null;
let linkComboListbox = null;
let linkComboHighlighted = -1;

function closeLinkCombo() {
  if (linkComboListbox) {
    linkComboListbox.remove();
    linkComboListbox = null;
  }
  linkComboInput = null;
  linkComboSelect = null;
  linkComboHighlighted = -1;
}

function bindLinkCombo(input, select) {
  function visibleOptions() {
    const terms = input.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const out = [];
    for (const option of select.options) {
      if (!option.value) continue;
      const text = `${option.textContent} ${option.value}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
      if (terms.length && !terms.every(term => text.includes(term))) continue;
      out.push({ element: option, label: option.textContent, value: option.value });
    }
    return out;
  }

  function renderListbox() {
    if (linkComboListbox) linkComboListbox.remove();
    const matches = visibleOptions();
    linkComboListbox = document.createElement("div");
    linkComboListbox.className = "manual-link-listbox";
    linkComboListbox.setAttribute("role", "listbox");
    linkComboListbox.style.cssText = `
      position: fixed;
      z-index: 60;
      border: 1px solid #344d63;
      border-top: 0;
      border-radius: 0 0 4px 4px;
      background: #081522;
      color: var(--text);
      font-size: 9px;
      max-height: 220px;
      overflow-y: auto;
      display: none;
    `;
    const rect = input.getBoundingClientRect();
    linkComboListbox.style.left = `${rect.left + window.scrollX}px`;
    linkComboListbox.style.top = `${rect.bottom + window.scrollY}px`;
    linkComboListbox.style.width = `${rect.width}px`;
    if (!matches.length) {
      linkComboListbox.style.display = "block";
      const empty = document.createElement("div");
      empty.className = "manual-link-option manual-link-option--empty";
      empty.textContent = "Sin coincidencias";
      linkComboListbox.appendChild(empty);
    } else {
      linkComboListbox.style.display = "block";
      matches.forEach((match, index) => {
        const item = document.createElement("div");
        item.className = `manual-link-option${index === linkComboHighlighted ? " manual-link-option--active" : ""}`;
        item.setAttribute("role", "option");
        item.textContent = match.label;
        item.dataset.value = match.value;
        item.addEventListener("mousedown", event => {
          event.preventDefault();
          pickLinkCombo(match.value, match.label);
        });
        linkComboListbox.appendChild(item);
      });
    }
    document.body.appendChild(linkComboListbox);
    input.setAttribute("aria-expanded", String(matches.length > 0));
  }

  function pickLinkCombo(value, label) {
    select.value = value;
    input.value = label;
    closeLinkCombo();
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  input.addEventListener("input", () => {
    linkComboHighlighted = -1;
    renderListbox();
  });
  input.addEventListener("focus", renderListbox);
  input.addEventListener("blur", () => {
    setTimeout(closeLinkCombo, 180);
  });
  input.addEventListener("keydown", event => {
    if (!linkComboListbox) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const matches = visibleOptions();
      linkComboHighlighted = Math.min(linkComboHighlighted + 1, matches.length - 1);
      renderListbox();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      linkComboHighlighted = Math.max(linkComboHighlighted - 1, -1);
      renderListbox();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const matches = visibleOptions();
      const target = linkComboHighlighted >= 0 ? matches[linkComboHighlighted] : matches[0];
      if (target) pickLinkCombo(target.value, target.label);
    } else if (event.key === "Escape") {
      closeLinkCombo();
    }
  });

  select.addEventListener("change", () => {
    const option = select.selectedOptions[0];
    input.value = option ? option.textContent : "";
    closeLinkCombo();
  });
}

document.addEventListener("mousedown", event => {
  if (linkComboListbox && !linkComboListbox.contains(event.target) && event.target !== linkComboInput) {
    closeLinkCombo();
  }
});

function filteredDevicePorts(ports) {
  const query = els.devicePortSearch.value.trim().toLocaleLowerCase();
  const state = els.devicePortStateFilter.value;
  return ports.filter(port => [
    port.label, port.alias, port.status, port.state, port.notes, port.buffer, port.hilo, port.source,
  ].join(" ").toLocaleLowerCase().includes(query)
    && (!state || (port.state || "unknown") === state));
}

async function copyPortText(text, description) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("el navegador no permite acceso al portapapeles");
    await navigator.clipboard.writeText(text);
    toast(`${description} copiado al portapapeles`);
  } catch (error) {
    console.error(error);
    toast(`No se pudo copiar: ${error.message}`, 5000);
  }
}

function portShareUrl(node, port) {
  const url = new URL(window.location.href);
  url.searchParams.set("project", currentProjectId);
  url.searchParams.set("node", node.external_id);
  url.searchParams.set("port", port.port_key);
  return url.toString();
}

async function loadPortHistory(target, node, port) {
  target.textContent = "Cargando historial...";
  try {
    const entries = await fetchPortHistory(currentProjectId, node.id, port.port_key);
    if (!entries.length) {
      target.textContent = "Este puerto todavía no tiene cambios registrados.";
    } else {
      const list = document.createElement("ol");
      list.className = "port-history-list";
      for (const entry of entries) {
        const item = document.createElement("li");
        const heading = document.createElement("strong");
        heading.textContent = `${entry.actor || "Operador no identificado"} · ${new Date(entry.changed_at).toLocaleString("es")}`;
        const change = document.createElement("pre");
        change.textContent = `Antes: ${JSON.stringify(entry.before || {}, null, 2)}\nDespués: ${JSON.stringify(entry.after || {}, null, 2)}`;
        item.append(heading, change);
        list.appendChild(item);
      }
      target.replaceChildren(list);
    }
    target.dataset.loaded = "true";
  } catch (error) {
    console.error(error);
    target.textContent = `No se pudo cargar el historial: ${error.message}`;
  }
}

function renderDevicePorts(ports, node) {
  const visible = filteredDevicePorts(ports);
  const focusedPort = focusedPortForNode(node);
  els.devicePortCount.textContent = `${visible.length}/${ports.length} puertos`;
  const supportsManualOdfPosition = node.layer === "ODF"
    && visible.length > 0
    && visible.every(port => !Number.isInteger(port.buffer));
  els.devicePortBulkBuffer.classList.toggle("hidden", !supportsManualOdfPosition);
  els.devicePortBulkHilo.classList.toggle("hidden", !supportsManualOdfPosition);
  els.devicePortBulkForm.querySelector('button[type="submit"]').textContent =
    `Aplicar a ${visible.length} visibles`;
  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "device-port-empty";
    empty.textContent = ports.length ? "No hay puertos que coincidan con la búsqueda." : "No hay puertos configurados. Agrega uno manualmente para poder conectarlo.";
    els.devicePortList.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const port of visible) {
    const form = document.createElement("form");
    form.className = "device-port-row";
    form.dataset.portKey = port.port_key;
    const portIsFocused = Boolean(focusedPort && (
      (focusedPort.source_cell && port.source === focusedPort.source_cell)
      || port.label === `Slot ${focusedPort.slot} · PON ${focusedPort.pon}:${focusedPort.port}`
    ));
    const portIsOnRoute = routeSelectedPort?.nodeId === node.id
      && routeSelectedPort.portKey === port.port_key;
    if (portIsFocused || portIsOnRoute) form.classList.add("port-search-match");
    const heading = document.createElement("div");
    heading.className = "device-port-row-heading";
    const name = document.createElement("strong");
    name.textContent = port.alias || port.label;
    const source = document.createElement("small");
    source.textContent = `${port.is_custom ? "Puerto manual" : "Origen: Excel"}${port.source ? ` · ${node.meta?.origin?.sheet || "hoja"}!${port.source}` : ""}${port.state ? ` · Estado fuente: ${port.state}` : ""}`;
    heading.append(name, source);
    if (portIsFocused || portIsOnRoute) {
      const badge = document.createElement("span");
      badge.className = "device-port-search-badge";
      badge.textContent = portIsFocused ? "PUERTO BUSCADO" : "SIGUIENTE TRAMO";
      heading.appendChild(badge);
    }

    const fields = document.createElement("div");
    fields.className = "device-port-fields";
    const statusLabel = document.createElement("label");
    statusLabel.textContent = "Estado configurado";
    const status = document.createElement("select");
    status.name = "status";
    for (const [value, label] of [
      ["unknown", "No verificado"],
      ["free", "Libre"],
      ["occupied", "Ocupado"],
      ["damaged", "Dañado"],
      ["in_service", "En servicio"],
      ["reserved", "Reservado"],
      ["segmented", "Segmentado"],
      ["dark", "Oscuro"],
      ["out_of_service", "Fuera de servicio"],
    ]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      status.appendChild(option);
    }
    status.value = port.status;
    statusLabel.appendChild(status);

    const aliasLabel = document.createElement("label");
    aliasLabel.textContent = "Alias";
    const alias = document.createElement("input");
    alias.name = "alias";
    alias.maxLength = 120;
    alias.value = port.alias || "";
    aliasLabel.appendChild(alias);
    fields.append(statusLabel, aliasLabel);

    if (node.layer === "ODF" && !Number.isInteger(port.buffer)) {
      for (const [name, title, current] of [
        ["buffer", "Color del buffer", port.buffer],
        ["hilo", "Color del hilo", port.hilo],
      ]) {
        const colorLabel = document.createElement("label");
        colorLabel.textContent = title;
        const color = document.createElement("select");
        color.name = name;
        const options = [
          ["", "Sin asignar"],
          ...BUFFER_COLOR_SEQUENCE.map(fiber => [fiber.value, `${fiber.number} · ${fiber.label}`]),
        ];
        if (current === "VIOLETA") options.push(["VIOLETA", "Violeta · legado"]);
        for (const [value, label] of options) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          color.appendChild(option);
        }
        color.value = current || "";
        colorLabel.appendChild(color);
        fields.appendChild(colorLabel);
      }
    }

    const notesLabel = document.createElement("label");
    notesLabel.className = "form-span";
    notesLabel.textContent = "Notas";
    const notes = document.createElement("textarea");
    notes.name = "notes";
    notes.maxLength = 500;
    notes.value = port.notes || "";
    notesLabel.appendChild(notes);
    fields.appendChild(notesLabel);

    const actions = document.createElement("div");
    actions.className = "device-port-row-actions";
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "button button-secondary";
    save.textContent = "Guardar puerto";
    actions.appendChild(save);
    const copyLocation = document.createElement("button");
    copyLocation.type = "button";
    copyLocation.textContent = "Copiar ubicación";
    copyLocation.addEventListener("click", () => copyPortText(
      port.location || `${node.external_id} · ${port.label}`,
      "Ubicación",
    ));
    const share = document.createElement("button");
    share.type = "button";
    share.textContent = "Copiar enlace";
    share.addEventListener("click", () => copyPortText(portShareUrl(node, port), "Enlace"));
    actions.append(copyLocation, share);
    const historyDetails = document.createElement("details");
    historyDetails.className = "device-port-history";
    const historySummary = document.createElement("summary");
    historySummary.textContent = "Historial de cambios";
    const historyContent = document.createElement("div");
    historyContent.className = "device-port-history-content";
    historyDetails.append(historySummary, historyContent);
    historyDetails.addEventListener("toggle", () => {
      if (historyDetails.open && historyContent.dataset.loaded !== "true") {
        loadPortHistory(historyContent, node, port);
      }
    });
    actions.appendChild(historyDetails);
    if (port.is_custom) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Eliminar";
      remove.addEventListener("click", () => removeCustomPort(port.port_key));
      actions.appendChild(remove);
    }
    form.append(heading, fields, actions);
    form.addEventListener("submit", savePortConfiguration);
    fragment.appendChild(form);
  }
  els.devicePortList.replaceChildren(fragment);
}

function renderManualLinks(node) {
  const links = sourceGraph.edges.filter(edge => edge.is_manual && (
    edge.from === node.external_id || edge.to === node.external_id
  ));
  if (!links.length) {
    const empty = document.createElement("p");
    empty.className = "manual-link-empty";
    empty.textContent = "No hay enlaces manuales para este equipo.";
    els.manualLinkList.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const edge of links) {
    const item = document.createElement("div");
    item.className = "manual-link-item";
    const copy = document.createElement("div");
    copy.className = "manual-link-copy";
    const endpoints = document.createElement("strong");
    endpoints.textContent = `${edge.from} · ${edge.from_port_label || edge.from_port_key} → ${edge.to} · ${edge.to_port_label || edge.to_port_key}`;
    const label = document.createElement("small");
    label.textContent = edge.label || "Enlace manual";
    copy.append(endpoints, label);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Eliminar";
    remove.addEventListener("click", () => removeManualLink(edge.id));
    item.append(copy, remove);
    fragment.appendChild(item);
  }
  els.manualLinkList.replaceChildren(fragment);
}

function renderRouteHistory(node) {
  const history = routeSimulations
    .filter(simulation => {
      const state = simulation.state || {};
      if (state.status !== "applied") return false;
      if (!node) return true;
      return [state.before?.from_node, state.before?.to_node, state.after?.from_node, state.after?.to_node]
        .includes(node.external_id);
    })
    .slice(0, 10);
  if (!history.length) {
    const empty = document.createElement("p");
    empty.className = "route-history-empty";
    empty.textContent = "Los cambios confirmados aparecerán aquí.";
    els.routeChangeHistory.replaceChildren(empty);
    return;
  }
  const items = history.map(simulation => {
    const item = document.createElement("article");
    item.className = "route-history-item";
    const title = document.createElement("strong");
    title.textContent = simulation.name;
    const when = document.createElement("small");
    when.textContent = simulation.created_at
      ? new Date(simulation.created_at).toLocaleString("es")
      : "Fecha no disponible";
    const before = simulation.state.before;
    const after = simulation.state.after || {};
    const change = document.createElement("span");
    change.textContent = `${before ? `${before.from_node} → ${before.to_node}` : "Sin conexión previa"} ⇒ ${after.from_node} · ${after.from_port_key} → ${after.to_node} · ${after.to_port_key}`;
    item.append(title, when, change);
    return item;
  });
  els.routeChangeHistory.replaceChildren(...items);
}

async function loadTargetPortOptions() {
  const target = sourceGraph?.byExternal.get(els.manualLinkTargetNode.value);
  if (!target) {
    renderPortOptions(els.manualLinkTargetPort, [], "Selecciona un equipo");
    return;
  }
  try {
    const ports = await fetchPorts(currentProjectId, target.id);
    renderPortOptions(els.manualLinkTargetPort, ports, "Selecciona un puerto");
    filterManualLinkOptions(els.manualLinkTargetPortSearch, els.manualLinkTargetPort);
  } catch (error) {
    console.error(error);
    toast(`No se pudieron cargar los puertos destino: ${error.message}`, 5000);
  }
}

function populateManualLinkForm(node, ports) {
  els.manualLinkSourceSearch.value = "";
  els.manualLinkTargetSearch.value = "";
  els.manualLinkTargetPortSearch.value = "";
  els.manualLinkReplaceSearch.value = "";
  renderPortOptions(els.manualLinkSourcePort, ports, "Selecciona un puerto");
  const targets = sourceGraph.nodes.filter(item => item.id !== node.id);
  const options = targets.map(target => {
    const option = document.createElement("option");
    option.value = target.external_id;
    option.textContent = `${target.external_id} · ${target.layer}`;
    return option;
  });
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = targets.length ? "Selecciona equipo destino" : "Agrega otro equipo primero";
  els.manualLinkTargetNode.replaceChildren(placeholder, ...options);
  const replaceOptions = [new Option("No reemplazar · agregar segmento", "")];
  for (const edge of sourceGraph.edges.filter(item => item.from === node.external_id || item.to === node.external_id)) {
    const option = new Option(
      `${edge.is_manual ? "Manual" : "Excel"} · ${edge.from} → ${edge.to}${edge.label ? ` · ${edge.label}` : ""}`,
      edge.id,
    );
    replaceOptions.push(option);
  }
  els.manualLinkReplaceEdge.replaceChildren(...replaceOptions);
  filterManualLinkOptions(els.manualLinkSourceSearch, els.manualLinkSourcePort);
  filterManualLinkOptions(els.manualLinkReplaceSearch, els.manualLinkReplaceEdge);
  renderPortOptions(els.manualLinkTargetPort, [], "Selecciona un equipo");
  renderManualLinks(node);
  renderRouteHistory(node);
}

async function openDeviceDetail() {
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (!node) return;

  devicePorts = [];
  els.deviceDetailTitle.textContent = `${node.external_id} · ${node.layer}`;
  deviceZoom = 1;
  byId("btn-device-zoom-reset").textContent = "100%";
  els.deviceBufferModeWrap.classList.toggle("hidden", node.layer !== "ODF");
  renderOdfFiberGuide(node);
  const focusedPort = focusedPortForNode(node);
  renderDeviceFront(els.deviceDetailRender, node, {
    zoom: deviceZoom,
    showBuffers: els.deviceBufferMode.value === "on",
    focusedPorts: focusedPort ? [focusedPort] : [],
    selectedPortKey: routeSelectedPort?.nodeId === node.id ? routeSelectedPort.portKey : null,
    onPortSelect: handleFrontPortSelect,
  });
  const technical = node.meta?.technical || {};
  const identity = {
    external_id: node.external_id,
    label: node.label === node.external_id ? "" : node.label,
    feeders: (node.feeders || []).join(", "),
  };
  for (const field of els.deviceIdentityForm.elements) {
    if (field.name) field.value = identity[field.name] || "";
  }
  devicePanelProfileEditor.setDevice(node, devicePorts);
  for (const field of els.deviceTechnicalForm.elements) {
    if (field.name) field.value = technical[field.name] || "";
  }
  try {
    devicePorts = await fetchPorts(currentProjectId, node.id);
    if (routeSelectedPort?.nodeId === node.id) {
      const selectedRoutePort = devicePorts.find(port => port.port_key === routeSelectedPort.portKey);
      if (selectedRoutePort) {
        routeSelectedPort.label = selectedRoutePort.alias || selectedRoutePort.label;
      } else {
        routeSelectedPort = null;
        toast("El puerto del enlace compartido ya no existe en el inventario.", 5000);
      }
    }
    renderDevicePorts(devicePorts, node);
    els.devicePortList.querySelector(".port-search-match")?.scrollIntoView({ block: "nearest" });
    populateManualLinkForm(node, devicePorts);
    renderSlotPortGuide(node);
    devicePanelProfileEditor.setDevice(node, devicePorts);
    renderDeviceFront(els.deviceDetailRender, node, {
      zoom: deviceZoom,
      showBuffers: els.deviceBufferMode.value === "on",
      focusedPorts: focusedPort ? [focusedPort] : [],
      selectedPortKey: routeSelectedPort?.nodeId === node.id ? routeSelectedPort.portKey : null,
      tracedPortKeys: tracedPortKeysForNode(node),
      ports: devicePorts,
      onPortSelect: handleFrontPortSelect,
    });
  } catch (error) {
    console.error(error);
    toast(`No se pudieron cargar los puertos: ${error.message}`, 5000);
    devicePorts = [];
    renderDevicePorts(devicePorts, node);
    devicePanelProfileEditor.setDevice(node, devicePorts);
  }
  els.deviceDetailSummary.replaceChildren();
  for (const [label, value] of getDeviceFrontSummary(node)) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = String(value);
    row.append(term, detail);
    els.deviceDetailSummary.appendChild(row);
  }
  els.modal.classList.add("hidden");
  els.rackModal.classList.add("hidden");
  els.importModal.classList.add("hidden");
  els.deviceModal.classList.remove("hidden");
}

async function savePortConfiguration(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const node = sourceGraph?.byExternal.get(selectedNodeId);
  if (!node) return;
  const values = Object.fromEntries(new FormData(form).entries());
  try {
    const saved = await updatePort(currentProjectId, node.id, form.dataset.portKey, {
      status: values.status,
      alias: values.alias,
      notes: values.notes,
      buffer: values.buffer || null,
      hilo: values.hilo || null,
    });
    node.meta = {
      ...node.meta,
      port_overrides: {
        ...(node.meta?.port_overrides || {}),
        [saved.port_key]: {
          status: saved.status,
          alias: saved.alias,
          notes: saved.notes,
          buffer: saved.buffer,
          hilo: saved.hilo,
        },
      },
    };
    devicePorts = await fetchPorts(currentProjectId, node.id);
    renderDevicePorts(devicePorts, node);
    populateManualLinkForm(node, devicePorts);
    setFrontZoom(deviceZoom);
    showInspector(node);
    toast(`Puerto actualizado: ${saved.alias || saved.label}`);
  } catch (error) {
    console.error(error);
    toast(`No se pudo guardar el puerto: ${error.message}`, 5000);
  }
}

async function applyBulkPortConfiguration(event) {
  event.preventDefault();
  const node = sourceGraph?.byExternal.get(selectedNodeId);
  if (!node) return;
  const values = Object.fromEntries(new FormData(els.devicePortBulkForm).entries());
  const visiblePorts = filteredDevicePorts(devicePorts);
  const aliasPrefix = String(values.alias_prefix || "").trim();
  const status = values.status || null;
  const manualOdfPositions = node.layer === "ODF" && visiblePorts.length > 0
    && visiblePorts.every(port => !Number.isInteger(port.buffer));
  const buffer = manualOdfPositions ? values.buffer || null : null;
  const hilo = manualOdfPositions ? values.hilo || null : null;
  if (!status && !buffer && !hilo && !aliasPrefix) {
    toast("Selecciona al menos un cambio para aplicar a los puertos visibles.");
    return;
  }
  if (!visiblePorts.length) {
    toast("No hay puertos visibles para actualizar.");
    return;
  }
  const submit = els.devicePortBulkForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = "Guardando...";
  try {
    await updatePortsBulk(currentProjectId, node.id, {
      port_keys: visiblePorts.map(port => port.port_key),
      status,
      alias_prefix: aliasPrefix || null,
      buffer,
      hilo,
    });
    const selected = node.external_id;
    if (await loadData()) {
      selectedNodeId = selected;
      render();
      await openDeviceDetail();
      toast(`Actualizados ${visiblePorts.length} puertos de ${node.external_id}`);
    }
  } catch (error) {
    console.error(error);
    toast(`No se pudieron actualizar los puertos: ${error.message}`, 5000);
  } finally {
    submit.disabled = false;
    submit.textContent = `Aplicar a ${filteredDevicePorts(devicePorts).length} visibles`;
  }
}

async function addCustomPort(event) {
  event.preventDefault();
  const node = sourceGraph?.byExternal.get(selectedNodeId);
  const label = new FormData(els.devicePortCreateForm).get("label");
  if (!node || typeof label !== "string") return;
  try {
    await createPort(currentProjectId, node.id, label);
    els.devicePortCreateForm.reset();
    devicePorts = await fetchPorts(currentProjectId, node.id);
    renderDevicePorts(devicePorts, node);
    populateManualLinkForm(node, devicePorts);
    toast(`Puerto manual agregado a ${node.external_id}`);
  } catch (error) {
    console.error(error);
    toast(`No se pudo agregar el puerto: ${error.message}`, 5000);
  }
}

async function removeCustomPort(portKey) {
  const node = sourceGraph?.byExternal.get(selectedNodeId);
  if (!node || !await confirmAction(
    "Eliminar puerto manual",
    "Se eliminará el puerto y dejará de estar disponible para nuevas conexiones.",
    { confirmLabel: "Eliminar", danger: true },
  )) return;
  try {
    await deletePort(currentProjectId, node.id, portKey);
    devicePorts = await fetchPorts(currentProjectId, node.id);
    renderDevicePorts(devicePorts, node);
    populateManualLinkForm(node, devicePorts);
    toast("Puerto manual eliminado");
  } catch (error) {
    console.error(error);
    toast(`No se pudo eliminar el puerto: ${error.message}`, 5000);
  }
}

function proposeRouteChange(event) {
  event.preventDefault();
  const source = sourceGraph?.byExternal.get(selectedNodeId);
  const values = Object.fromEntries(new FormData(els.manualLinkForm).entries());
  const target = sourceGraph?.byExternal.get(values.to_node);
  if (!source || !target) return;
  const sourcePort = devicePorts.find(port => port.port_key === values.from_port_key);
  const targetPort = els.manualLinkTargetPort.selectedOptions[0];
  if (!sourcePort || !values.to_port_key || !targetPort?.value) {
    toast("Busca y selecciona un puerto origen, un equipo destino y un puerto destino.");
    return;
  }
  const replaced = values.replace_edge_id
    ? sourceGraph.edges.find(edge => edge.id === values.replace_edge_id)
    : null;
  pendingRouteSimulation = {
    project_id: currentProjectId,
    name: `Mudanza ${source.external_id} → ${target.external_id}`,
    from_node: source.id,
    to_node: target.id,
    from_port_key: values.from_port_key,
    to_port_key: values.to_port_key,
    label: values.label.trim() || null,
    replace_edge_id: values.replace_edge_id || null,
    sourceExternalId: source.external_id,
    targetExternalId: target.external_id,
    sourcePortLabel: sourcePort?.alias || sourcePort?.label || values.from_port_key,
    targetPortLabel: targetPort?.textContent || values.to_port_key,
    replaced,
  };
  els.routeSimulationSummary.replaceChildren();
  const before = document.createElement("p");
  before.textContent = replaced
    ? `ANTES: ${replaced.from} · ${replaced.from_port_label || replaced.label || "enlace"} → ${replaced.to} · ${replaced.to_port_label || replaced.label || "enlace"}`
    : "ANTES: No se retirará ningún enlace.";
  const after = document.createElement("p");
  after.textContent = `DESPUÉS: ${source.external_id} · ${pendingRouteSimulation.sourcePortLabel} → ${target.external_id} · ${pendingRouteSimulation.targetPortLabel}${pendingRouteSimulation.label ? ` · ${pendingRouteSimulation.label}` : ""}`;
  const note = document.createElement("p");
  note.textContent = replaced?.is_manual
    ? "Al confirmar, se reemplazará el enlace manual seleccionado."
    : replaced
      ? "Al confirmar, se ocultará esa relación importada y prevalecerá la conexión manual. La fuente original y su auditoría se conservan."
      : "Al confirmar, se agrega este segmento a la ruta. Comprueba que los puertos seleccionados son los correctos.";
  els.routeSimulationSummary.append(before, after, note);
  els.routeSimulationPreview.classList.remove("hidden");
}

async function applyPendingRouteSimulation() {
  if (!pendingRouteSimulation) return;
  const change = pendingRouteSimulation;
  const applyButton = byId("btn-apply-route-simulation");
  applyButton.disabled = true;
  try {
    const result = await applyRouteSimulation({
      project_id: change.project_id,
      name: change.name,
      from_node: change.from_node,
      to_node: change.to_node,
      from_port_key: change.from_port_key,
      to_port_key: change.to_port_key,
      label: change.label,
      replace_edge_id: change.replace_edge_id,
    });
    pendingRouteSimulation = null;
    els.routeSimulationPreview.classList.add("hidden");
    if (await loadData()) {
      selectedNodeId = change.sourceExternalId;
      render();
      await openDeviceDetail();
      toast(`Cambio aplicado y auditado: ${result.name}`, 5000);
    }
  } catch (error) {
    console.error(error);
    toast(`No se pudo aplicar la simulación: ${error.message}`, 5000);
  } finally {
    applyButton.disabled = false;
  }
}

function cancelPendingRouteSimulation() {
  pendingRouteSimulation = null;
  els.routeSimulationPreview.classList.add("hidden");
}

async function removeManualLink(edgeId) {
  if (!await confirmAction(
    "Eliminar enlace manual",
    "Se eliminará esta relación del trazado y ya no aparecerá en las rutas.",
    { confirmLabel: "Eliminar", danger: true },
  )) return;
  try {
    await deleteManualEdge(currentProjectId, edgeId);
  } catch (error) {
    console.error(error);
    toast(`No se pudo eliminar el enlace: ${error.message}`, 5000);
    return;
  }
  const selected = selectedNodeId;
  if (await loadData()) {
    selectedNodeId = selected;
    render();
    await openDeviceDetail();
    toast("Enlace manual eliminado");
  }
}

function setDeviceExpanded(expanded) {
  els.deviceModalPanel.classList.toggle("expanded", expanded);
  els.deviceExpand.setAttribute("aria-pressed", String(expanded));
  els.deviceExpand.textContent = expanded ? "Restaurar panel" : "Ampliar panel";
}

function renderImportHistory() {
  els.importHistoryContent.replaceChildren();
  if (!importHistory.length) {
    const empty = document.createElement("p");
    empty.className = "import-history-empty";
    empty.textContent = "Todavía no hay importaciones registradas.";
    els.importHistoryContent.appendChild(empty);
    els.importHistoryCount.textContent = "Sin registros";
    return;
  }

  for (const batch of importHistory) {
    const article = document.createElement("article");
    article.className = "import-batch";
    const heading = document.createElement("header");
    heading.className = "import-batch-heading";
    const sourceFile = document.createElement("h3");
    sourceFile.textContent = batch.source_file;
    const importedAt = document.createElement("time");
    importedAt.textContent = batch.imported_at
      ? new Date(batch.imported_at).toLocaleString("es")
      : "Fecha no disponible";
    heading.append(sourceFile, importedAt);

    const counts = Object.entries(batch.counts || {})
      .map(([name, count]) => `${name}: ${count}`)
      .join(" · ") || "Sin conteos registrados";
    const details = document.createElement("dl");
    details.className = "import-batch-details";
    for (const [label, value] of [
      ["SHA-256", batch.source_sha256 || "No disponible"],
      ["Registros", counts],
    ]) {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      term.textContent = label;
      const detail = document.createElement("dd");
      if (label === "SHA-256") {
        const hash = document.createElement("code");
        hash.textContent = value;
        detail.appendChild(hash);
      } else {
        detail.textContent = value;
      }
      row.append(term, detail);
      details.appendChild(row);
    }

    const unresolved = batch.unresolved_references || [];
    const issues = batch.quality_report?.issues || unresolved;
    const quality = document.createElement("p");
    quality.className = `import-quality${issues.length ? " warning" : ""}`;
    quality.textContent = issues.length
      ? `${issues.length} hallazgos de calidad · ${unresolved.length} referencias sin resolver`
      : "Calidad: sin hallazgos detectados.";
    article.append(heading, details, quality);
    if (issues.length) {
      const referenceList = document.createElement("ul");
      referenceList.className = "import-reference-list";
      for (const reference of issues) {
        const item = document.createElement("li");
        item.textContent = [
          reference.sheet || "Hoja desconocida",
          reference.cell ? `${reference.cell} · fila ${reference.row}` : reference.row ? `fila ${reference.row}` : "",
          reference.equipment || "",
          reference.reference ? `→ ${reference.reference}` : "",
          reference.message || "",
        ].filter(Boolean).join(" · ");
        referenceList.appendChild(item);
      }
      article.appendChild(referenceList);
    }
    els.importHistoryContent.appendChild(article);
  }
  els.importHistoryCount.textContent = `${importHistory.length} importaciones recientes · máximo 20`;
}

function renderExcelImportAnalysis(analysis) {
  els.excelImportAnalysis.replaceChildren();
  const summary = document.createElement("dl");
  summary.className = "excel-import-summary";
  const counts = analysis.counts || {};
  for (const [label, value] of [
    ["Archivo", analysis.source_file],
    ["Equipos en el libro", analysis.equipment_total],
    ["Nuevos", analysis.new_equipment],
    ["Se actualizarán", analysis.updated_equipment],
    ["Ausentes del Excel (se conservarán)", analysis.retained_stale_equipment ?? analysis.removed_equipment ?? 0],
    ["Referencias sin resolver", analysis.unresolved_references?.length ?? 0],
    ["Hallazgos de calidad", analysis.quality_report?.issues?.length ?? 0],
    ["Feeders", counts.feeders ?? 0],
    ["OLT · EDFA · Chasis · ODF", `${counts.olts ?? 0} · ${counts.edfas ?? 0} · ${counts.chasis ?? 0} · ${counts.odfs ?? 0}`],
  ]) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const detail = document.createElement("dd");
    detail.textContent = String(value ?? "—");
    row.append(term, detail);
    summary.appendChild(row);
  }
  const fingerprint = document.createElement("p");
  fingerprint.className = "excel-import-fingerprint";
  fingerprint.textContent = `SHA-256: ${analysis.source_sha256}`;
  const synchronization = document.createElement("p");
  synchronization.className = "excel-import-warning";
  synchronization.textContent = "La vista previa no modifica el inventario. Al aplicar, los equipos ausentes quedan marcados como obsoletos para no perder conexiones, perfiles ni puertos manuales.";
  els.excelImportAnalysis.append(summary, fingerprint, synchronization);

  const issues = analysis.quality_report?.issues || analysis.unresolved_references || [];
  if (issues.length) {
    const warning = document.createElement("p");
    warning.className = "excel-import-warning";
    warning.textContent = `${issues.length} hallazgos detectados. Revisa las referencias y celdas; no se corregirán silenciosamente:`;
    const list = document.createElement("ul");
    for (const reference of issues.slice(0, 30)) {
      const item = document.createElement("li");
      item.textContent = [
        reference.sheet || "Hoja",
        reference.cell || (reference.row ? `fila ${reference.row}` : ""),
        reference.equipment || "",
        reference.reference ? `→ ${reference.reference}` : "",
        reference.message || "",
      ].filter(Boolean).join(" · ");
      list.appendChild(item);
    }
    els.excelImportAnalysis.append(warning, list);
  }
  els.excelImportAnalysis.classList.remove("hidden");
}

function resetExcelImport() {
  excelImportPreview = null;
  els.excelImportFile.value = "";
  els.excelImportAnalyze.textContent = "Analizar libro";
  els.excelImportApply.textContent = "Aplicar sincronización";
  els.excelImportAnalysis.replaceChildren();
  els.excelImportAnalysis.classList.add("hidden");
  els.excelImportApply.disabled = true;
  els.excelImportStatus.textContent = "La carga no modifica el inventario hasta confirmar.";
}

function setExcelImportBusy(busy) {
  els.excelImportFile.disabled = busy;
  els.excelImportAnalyze.disabled = busy;
  els.excelImportApply.disabled = busy || !excelImportPreview;
  els.excelImportAnalyze.textContent = busy ? "Procesando..." : "Analizar libro";
  if (excelImportPreview) {
    els.excelImportApply.textContent = busy ? "Aplicando..." : "Aplicar sincronización";
  }
}

async function analyzeSelectedExcel(event) {
  event.preventDefault();
  const file = els.excelImportFile.files[0];
  if (!file) {
    els.excelImportStatus.textContent = "Selecciona un archivo .xlsx para analizar.";
    return;
  }
  const projectId = currentProjectId;
  setExcelImportBusy(true);
  els.excelImportStatus.textContent = "Analizando hojas, equipos y referencias...";
  try {
    const analysis = await analyzeExcelImport(projectId, file);
    if (projectId !== currentProjectId) {
      throw new Error("Cambió el NOC activo durante el análisis. Vuelve a abrir la importación.");
    }
    excelImportPreview = { analysis, file, projectId };
    renderExcelImportAnalysis(analysis);
    els.excelImportStatus.textContent = "Análisis listo. Confirma la sincronización para aplicar los datos.";
  } catch (error) {
    excelImportPreview = null;
    els.excelImportAnalysis.replaceChildren();
    els.excelImportAnalysis.classList.add("hidden");
    els.excelImportStatus.textContent = `No se pudo analizar: ${error.message}`;
  } finally {
    setExcelImportBusy(false);
  }
}

async function applySelectedExcel() {
  if (!excelImportPreview || excelImportPreview.projectId !== currentProjectId) {
    els.excelImportStatus.textContent = "Analiza nuevamente el libro para el NOC activo.";
    return;
  }
  const { file, projectId } = excelImportPreview;
  setExcelImportBusy(true);
  els.excelImportStatus.textContent = "Aplicando sincronización...";
  try {
    const result = await applyExcelImport(projectId, file);
    els.excelImportModal.classList.add("hidden");
    const refreshed = await loadData();
    toast(
      `Importación aplicada: ${result.added_equipment} equipos nuevos, ${result.updated_equipment} actualizados${refreshed ? "" : ". La vista requiere sincronización"}`,
      6000,
    );
    resetExcelImport();
  } catch (error) {
    els.excelImportStatus.textContent = `No se pudo aplicar la importación: ${error.message}`;
  } finally {
    setExcelImportBusy(false);
  }
}

function setLayer(layer) {
  els.layer.value = layer;
  render();
}

const diagramPanel = document.querySelector(".diagram-panel");
const expandButton = byId("btn-expand");
let lastTopologyClick = null;

diagramPanel.addEventListener("click", event => {
  const equipment = event.target.closest(".equipment-node[data-node-id]");
  if (!equipment) {
    lastTopologyClick = null;
    return;
  }
  const nodeId = equipment.dataset.nodeId;
  const now = Date.now();
  const isDoubleClick = event.detail >= 2
    || lastTopologyClick?.nodeId === nodeId && now - lastTopologyClick.time < 450;
  lastTopologyClick = isDoubleClick ? null : { nodeId, time: now };
  if (isDoubleClick) openDeviceDetail();
});

function syncExpandControl() {
  const expanded = document.fullscreenElement === diagramPanel || diagramPanel.classList.contains("expanded");
  expandButton.title = expanded ? "Restaurar diagrama de panel" : "Ampliar diagrama de panel";
  expandButton.setAttribute("aria-label", expandButton.title);
  requestAnimationFrame(() => graphControls?.fit());
}

async function toggleDiagramExpand() {
  if (document.fullscreenElement === diagramPanel) {
    await document.exitFullscreen();
    return;
  }
  if (diagramPanel.classList.contains("expanded")) {
    diagramPanel.classList.remove("expanded");
    syncExpandControl();
    return;
  }
  if (diagramPanel.requestFullscreen) {
    try {
      await diagramPanel.requestFullscreen();
      return;
    } catch (error) {
      console.warn("El navegador bloqueó pantalla completa; se usará la expansión de ventana.", error);
      toast("El navegador no permitió pantalla completa; se abrió la vista ampliada.");
    }
  }
  diagramPanel.classList.add("expanded");
  syncExpandControl();
}

async function loadData() {
  setApiStatus(false, "Conectando al hub...");
  try {
    const sharedUrl = new URLSearchParams(window.location.search);
    if (!sharedPortHandled && sharedUrl.has("project")) currentProjectId = sharedUrl.get("project");
    projects = await fetchProjects();
    if (!projects.length) throw new Error("No hay perfiles NOC configurados");
    if (!projects.some(project => project.id === currentProjectId)) {
      currentProjectId = projects.find(project => project.id === PROJECT_ID)?.id || projects[0].id;
    }
    localStorage.setItem("noc-project-id", currentProjectId);
    syncProjectSelector();
    const [nodes, edges, feeders, imports, simulations] = await Promise.all([
      fetchNodes(currentProjectId),
      fetchEdges(currentProjectId),
      fetchFeeders(currentProjectId),
      fetchImports(currentProjectId),
      fetchSimulations(currentProjectId),
      checkApi(),
    ]);
    importHistory = imports;
    routeSimulations = simulations;
    sourceGraph = buildGraph(nodes, edges, feeders);
    let openSharedPort = false;
    let sharedLinkInvalid = false;
    if (!sharedPortHandled) {
      const sharedNode = sourceGraph.byExternal.get(sharedUrl.get("node"));
      const sharedPortKey = sharedUrl.get("port");
      if (sharedNode && sharedPortKey) {
        selectedNodeId = sharedNode.external_id;
        routeSelectedPort = { nodeId: sharedNode.id, portKey: sharedPortKey, label: sharedPortKey };
        const upstream = traceUpstream(sharedNode.external_id, sourceGraph);
        const pathEdges = upstream.slice(1).map((id, index) => sourceGraph.edges.find(edge => (
          edge.from === upstream[index] && edge.to === id
        ))?.id).filter(Boolean);
        frontRouteTraversal = {
          nodeIds: upstream,
          edgeIds: pathEdges,
          direction: "downstream",
        };
        openSharedPort = true;
      } else if (sharedUrl.has("node") || sharedUrl.has("port")) {
        sharedLinkInvalid = true;
      }
      sharedPortHandled = true;
    }
    activePortSearchKey = null;
    fillFeederOptions(sourceGraph);
    updateSummary(sourceGraph);
    setApiStatus(true, "Inventario sincronizado · sin telemetría");
    const latestImport = importHistory[0];
    if (latestImport) {
      const importedAt = new Date(latestImport.imported_at).toLocaleString("es");
      const unresolved = latestImport.unresolved_references?.length || 0;
      byId("last-sync").textContent = `${latestImport.source_file} · importado ${importedAt} · ${unresolved} referencias sin resolver`;
      if (unresolved) toast(`La importación detectó ${unresolved} referencias sin resolver. Revisa el origen del Excel.`, 6000);
    } else {
      byId("last-sync").textContent = "Excel fuente · aún no hay historial de importación";
    }
    render();
    if (openSharedPort) await openDeviceDetail();
    if (sharedLinkInvalid) {
      toast("El enlace compartido no coincide con un equipo y puerto existentes en este NOC.", 5000);
    } else if (!openSharedPort) {
      toast(`Inventario actualizado: ${nodes.length} equipos, ${edges.length} enlaces`);
    }
    return true;
  } catch (error) {
    console.error(error);
    setApiStatus(false, "API no disponible");
    toast(`No se pudo sincronizar: ${error.message}`, 5000);
    return false;
  }
}

async function saveDeviceTechnical(event) {
  event.preventDefault();
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (!node) return;
  const technical = Object.fromEntries(new FormData(els.deviceTechnicalForm).entries());
  try {
    await updateNodeTechnical(currentProjectId, node.id, technical);
    if (await loadData()) {
      selectedNodeId = node.external_id;
      render();
      openDeviceDetail();
      toast(`Datos físicos guardados para ${node.external_id}`);
    }
  } catch (error) {
    console.error(error);
    toast(`No se pudieron guardar los datos: ${error.message}`, 5000);
  }
}

async function saveDeviceIdentity(event) {
  event.preventDefault();
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (!node) return;
  const values = Object.fromEntries(new FormData(els.deviceIdentityForm).entries());
  values.feeders = String(values.feeders || "").split(",").map(value => value.trim()).filter(Boolean);
  try {
    const updated = await updateNode(currentProjectId, node.id, values);
    selectedNodeId = updated.external_id;
    if (await loadData()) {
      render();
      await openDeviceDetail();
      toast(`Datos del equipo guardados: ${updated.external_id}`);
    }
  } catch (error) {
    console.error(error);
    toast(`No se pudieron guardar los datos del equipo: ${error.message}`, 5000);
  }
}

async function deleteSelectedDevice() {
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (!node || !await confirmAction(
    `Eliminar ${node.external_id}`,
    "Se quitará este equipo del inventario. La API rechazará la operación si aún tiene conexiones documentadas.",
    { confirmLabel: "Eliminar equipo", danger: true },
  )) return;
  try {
    await deleteNode(currentProjectId, node.id);
    selectedNodeId = null;
    els.deviceModal.classList.add("hidden");
    setDeviceExpanded(false);
    if (await loadData()) toast(`Equipo eliminado: ${node.external_id}`);
  } catch (error) {
    console.error(error);
    toast(`No se pudo eliminar el equipo: ${error.message}`, 5000);
  }
}

const devicePanelProfileEditor = createDevicePanelProfileEditor({
  form: els.devicePanelProfileForm,
  sectionLabelInput: els.deviceProfileSectionLabel,
  sectionPortsSelect: els.deviceProfileSectionPorts,
  sectionsContainer: els.devicePanelProfileSections,
  resetButton: byId("device-panel-profile-reset"),
  updateProfile: (node, profile) => updateNodePanelProfile(currentProjectId, node.id, profile),
  deleteProfile: node => deleteNodePanelProfile(currentProjectId, node.id),
  afterChange: async (updated, message) => {
    selectedNodeId = updated.external_id;
    if (await loadData()) {
      render();
      await openDeviceDetail();
      toast(message);
    }
  },
  toast,
});

async function saveNocProfile(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(els.nocProfileForm).entries());
  try {
    await updateProject(currentProjectId, values);
    if (await loadData()) toast("Configuración del NOC actualizada");
  } catch (error) {
    console.error(error);
    toast(`No se pudo actualizar el NOC: ${error.message}`, 5000);
  }
}

async function createNoc(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(els.createNocForm).entries());
  try {
    const project = await createNocProject(values);
    currentProjectId = project.id;
    els.createNocForm.reset();
    if (await loadData()) toast(`NOC ${project.name} creado con inventario independiente`);
  } catch (error) {
    console.error(error);
    toast(`No se pudo crear el NOC: ${error.message}`, 5000);
  }
}

async function createEquipment(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(els.createEquipmentForm).entries());
  try {
    const node = await createProjectNode({
      project_id: currentProjectId,
      external_id: values.external_id,
      layer: values.layer,
      label: values.label,
      feeders: values.feeders.split(",").map(value => value.trim()).filter(Boolean),
    });
    els.createEquipmentForm.reset();
    if (await loadData()) {
      selectedNodeId = node.external_id;
      render();
      openDeviceDetail();
      els.nocSettings.classList.add("hidden");
      toast(`${node.external_id} agregado; completa sus datos físicos en el frontal`);
    }
  } catch (error) {
    console.error(error);
    toast(`No se pudo agregar el equipo: ${error.message}`, 5000);
  }
}

els.search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(render, 180);
});
els.layer.addEventListener("change", render);
els.feeder.addEventListener("change", render);
els.anomaly.addEventListener("change", render);
els.resetFilters.addEventListener("click", () => {
  els.search.value = "";
  els.layer.value = "";
  els.feeder.value = "";
  els.anomaly.value = "";
  document.querySelectorAll(".route-filter-grid input").forEach(input => { input.value = ""; });
  render();
});
document.querySelectorAll(".route-filter-grid input").forEach(input => {
  input.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 180);
  });
});
byId("btn-reset-route-filters").addEventListener("click", () => {
  document.querySelectorAll(".route-filter-grid input").forEach(input => { input.value = ""; });
  render();
});
document.querySelectorAll("[data-layer-short]").forEach(button => {
  button.addEventListener("click", () => {
    const value = els.layer.value === button.dataset.layerShort ? "" : button.dataset.layerShort;
    setLayer(value);
  });
});
byId("nav-topology").addEventListener("click", () => {
  els.modal.classList.add("hidden");
  els.rackModal.classList.add("hidden");
  els.importModal.classList.add("hidden");
  setActiveNavigation("topology");
});
byId("function-menu").addEventListener("click", event => {
  const button = event.target.closest("[data-menu-target]");
  if (!button) return;
  byId("function-menu").open = false;
  byId(button.dataset.menuTarget)?.click();
});
byId("nav-inventory").addEventListener("click", () => {
  setActiveNavigation("inventory");
  currentTab = "feeders";
  els.modal.classList.remove("hidden");
  document.querySelectorAll(".tab-btn").forEach(button => button.classList.toggle("active", button.dataset.tab === currentTab));
  renderInventory();
});
byId("nav-alerts").addEventListener("click", () => {
  setActiveNavigation("alerts");
  els.anomaly.value = "alerts";
  render();
});
byId("btn-close-matrix").addEventListener("click", () => {
  els.modal.classList.add("hidden");
  setActiveNavigation("topology");
});
els.routeStepPrevious.addEventListener("click", () => moveRouteStep(-1));
els.routeStepNext.addEventListener("click", () => moveRouteStep(1));
byId("btn-open-rack").addEventListener("click", () => {
  els.modal.classList.add("hidden");
  els.rackModal.classList.remove("hidden");
  renderRackView();
});
byId("btn-close-rack").addEventListener("click", () => els.rackModal.classList.add("hidden"));
els.rackSearch.addEventListener("input", renderRackView);
byId("btn-import-history").addEventListener("click", () => {
  els.modal.classList.add("hidden");
  els.rackModal.classList.add("hidden");
  els.importModal.classList.remove("hidden");
  renderImportHistory();
});
byId("btn-close-import-history").addEventListener("click", () => els.importModal.classList.add("hidden"));
byId("btn-open-excel-import").addEventListener("click", () => {
  resetExcelImport();
  byId("excel-import-target").textContent =
    projects.find(project => project.id === currentProjectId)?.name || "NOC activo";
  els.excelImportModal.classList.remove("hidden");
});
byId("btn-close-excel-import").addEventListener("click", () => els.excelImportModal.classList.add("hidden"));
els.excelImportForm.addEventListener("submit", analyzeSelectedExcel);
els.excelImportFile.addEventListener("change", () => {
  excelImportPreview = null;
  els.excelImportAnalysis.replaceChildren();
  els.excelImportAnalysis.classList.add("hidden");
  els.excelImportApply.disabled = true;
  els.excelImportStatus.textContent = "Analiza el libro antes de aplicar cambios.";
});
els.excelImportApply.addEventListener("click", applySelectedExcel);
byId("btn-open-device-detail").addEventListener("click", openDeviceDetail);
byId("btn-panel-open-detail")?.addEventListener("click", openDeviceDetail);
byId("btn-panel-open-trace")?.addEventListener("click", () => {
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (node) openNodeInTraceability(node);
});
byId("btn-insp-open-trace")?.addEventListener("click", () => {
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (node) openNodeInTraceability(node);
});
els.panelLayerTabs?.addEventListener("click", event => {
  const btn = event.target.closest("[data-panel-layer]");
  if (!btn) return;
  panelLayerFilter = btn.dataset.panelLayer || "";
  if (selectedNodeId && panelLayerFilter) {
    const curr = sourceGraph?.byExternal.get(selectedNodeId);
    if (curr && curr.layer !== panelLayerFilter) selectedNodeId = null;
  }
  render();
});
els.panelBufferMode?.addEventListener("change", () => {
  const node = selectedNodeId ? sourceGraph?.byExternal.get(selectedNodeId) : null;
  if (node) renderMainPanelStage(node);
});
els.mainPanelRender?.addEventListener("dblclick", event => {
  if (!event.target.closest(".front-port-interactive")) openDeviceDetail();
});
window.addEventListener("ftth-traceability-updated", () => {
  if (!sourceGraph) return;
  const node = selectedNodeId ? sourceGraph.byExternal.get(selectedNodeId) : null;
  if (node) {
    renderMainPanelAssociations(node);
    showInspector(node);
    showRoute(node);
  }
});
window.addEventListener("ftth-panel-select-equipment", event => {
  const { externalId, layer, portKey } = event.detail || {};
  if (!sourceGraph) return;
  let target = externalId ? sourceGraph.byExternal.get(externalId) : null;
  if (!target && externalId) {
    const needle = String(externalId).toLowerCase().replace(/[^a-z0-9]/g, "");
    target = sourceGraph.nodes.find(n => (
      (!layer || n.layer === layer)
      && String(n.external_id).toLowerCase().replace(/[^a-z0-9]/g, "") === needle
    )) || sourceGraph.nodes.find(n => (
      (!layer || n.layer === layer)
      && String(n.external_id).toLowerCase().replace(/[^a-z0-9]/g, "").includes(needle)
    ));
  }
  byId("nav-topology")?.click();
  if (target) {
    panelLayerFilter = "";
    selectedNodeId = target.external_id;
    if (portKey) routeSelectedPort = { nodeId: target.id, portKey, label: portKey };
    render();
  }
});
byId("btn-export-route-svg").addEventListener("click", exportRouteSvg);
byId("btn-export-port-route-svg").addEventListener("click", exportRouteSvg);
byId("btn-open-port-result").addEventListener("click", () => {
  const focus = getPortSearchFocus();
  if (!focus?.node || !focus.portKey) return;
  selectedNodeId = focus.node.external_id;
  render();
  openDeviceDetail();
});
els.deviceExpand.addEventListener("click", () => {
  setDeviceExpanded(!els.deviceModalPanel.classList.contains("expanded"));
});
els.deviceTechnicalForm.addEventListener("submit", saveDeviceTechnical);
els.deviceIdentityForm.addEventListener("submit", saveDeviceIdentity);
byId("device-profile-add-section").addEventListener("click", () => devicePanelProfileEditor.addSection());
byId("device-panel-profile-reset").addEventListener("click", () => devicePanelProfileEditor.remove());
byId("btn-delete-device").addEventListener("click", deleteSelectedDevice);
byId("btn-device-zoom-in").addEventListener("click", () => setFrontZoom(deviceZoom + .2));
byId("btn-device-zoom-out").addEventListener("click", () => setFrontZoom(deviceZoom - .2));
byId("btn-device-zoom-reset").addEventListener("click", () => setFrontZoom(1));
els.deviceDetailRender.addEventListener("wheel", event => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  setFrontZoom(deviceZoom + (event.deltaY < 0 ? .12 : -.12));
}, { passive: false });
els.deviceBufferMode.addEventListener("change", () => setFrontZoom(deviceZoom));
els.devicePortSearch.addEventListener("input", () => {
  const node = sourceGraph?.byExternal.get(selectedNodeId);
  if (node) renderDevicePorts(devicePorts, node);
});
els.devicePortStateFilter.addEventListener("change", () => {
  const node = sourceGraph?.byExternal.get(selectedNodeId);
  if (node) renderDevicePorts(devicePorts, node);
});
els.devicePortBulkForm.addEventListener("submit", applyBulkPortConfiguration);
els.devicePortCreateForm.addEventListener("submit", addCustomPort);
els.manualLinkForm.addEventListener("submit", proposeRouteChange);
byId("btn-apply-route-simulation").addEventListener("click", applyPendingRouteSimulation);
byId("btn-cancel-route-simulation").addEventListener("click", cancelPendingRouteSimulation);
els.manualLinkSourceSearch.addEventListener("input", () => filterManualLinkOptions(els.manualLinkSourceSearch, els.manualLinkSourcePort));
els.manualLinkTargetSearch.addEventListener("input", () => filterManualLinkOptions(els.manualLinkTargetSearch, els.manualLinkTargetNode));
els.manualLinkTargetPortSearch.addEventListener("input", () => filterManualLinkOptions(els.manualLinkTargetPortSearch, els.manualLinkTargetPort));
els.manualLinkReplaceSearch.addEventListener("input", () => filterManualLinkOptions(els.manualLinkReplaceSearch, els.manualLinkReplaceEdge));
bindLinkCombo(els.manualLinkSourceSearch, els.manualLinkSourcePort);
bindLinkCombo(els.manualLinkTargetSearch, els.manualLinkTargetNode);
bindLinkCombo(els.manualLinkTargetPortSearch, els.manualLinkTargetPort);
bindLinkCombo(els.manualLinkReplaceSearch, els.manualLinkReplaceEdge);
els.manualLinkTargetNode.addEventListener("change", () => {
  els.manualLinkTargetPortSearch.value = "";
  loadTargetPortOptions();
});
byId("btn-close-device-detail").addEventListener("click", () => {
  els.deviceModal.classList.add("hidden");
  setDeviceExpanded(false);
});
byId("btn-noc-settings").addEventListener("click", () => {
  syncProjectSelector();
  byId("operator-name").value = localStorage.getItem("noc-operator-name") || "";
  els.nocSettings.classList.remove("hidden");
});
byId("btn-close-noc-settings").addEventListener("click", () => els.nocSettings.classList.add("hidden"));
byId("btn-field-mode").addEventListener("click", event => {
  const active = !document.body.classList.contains("field-mode");
  document.body.classList.toggle("field-mode", active);
  event.currentTarget.setAttribute("aria-pressed", String(active));
  event.currentTarget.setAttribute("aria-label", active ? "Salir del modo campo" : "Activar modo campo");
  if (active) els.search.focus();
});
byId("operator-name").addEventListener("change", event => {
  const name = event.currentTarget.value.trim();
  if (name) localStorage.setItem("noc-operator-name", name);
  else localStorage.removeItem("noc-operator-name");
});
els.nocProfileForm.addEventListener("submit", saveNocProfile);
els.createNocForm.addEventListener("submit", createNoc);
els.createEquipmentForm.addEventListener("submit", createEquipment);
els.projectSelector.addEventListener("change", async () => {
  currentProjectId = els.projectSelector.value;
  selectedNodeId = null;
  showInspector(null);
  showRoute(null);
  await loadData();
});
byId("btn-close-insp").addEventListener("click", () => {
  selectedNodeId = null;
  showInspector(null);
  showRoute(null);
  render();
});
byId("btn-reload").addEventListener("click", loadData);
byId("btn-export-csv").addEventListener("click", () => {
  if (sourceGraph) exportCSV(sourceGraph);
});
byId("btn-export-inventory").addEventListener("click", () => {
  if (sourceGraph) exportCSV(sourceGraph);
});
byId("btn-zoom-in").addEventListener("click", () => graphControls?.zoom(.1));
byId("btn-zoom-out").addEventListener("click", () => graphControls?.zoom(-.1));
byId("btn-zoom-reset").addEventListener("click", () => graphControls?.resetZoom());
byId("btn-fit").addEventListener("click", () => graphControls?.fit());
expandButton.addEventListener("click", toggleDiagramExpand);
document.addEventListener("fullscreenchange", syncExpandControl);
document.querySelectorAll(".tab-btn").forEach(button => {
  button.addEventListener("click", () => {
    currentTab = button.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach(tab => tab.classList.toggle("active", tab === button));
    renderInventory();
  });
});
byId("diagram-scroll").addEventListener("wheel", event => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  graphControls?.zoom(event.deltaY < 0 ? .08 : -.08);
}, { passive: false });
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    els.search.focus();
  }
  if (event.altKey && routeTrail.length >= 2) {
    const target = document.activeElement;
    const isTextInput = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
    if (!isTextInput) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        restoreRouteHistory(routeTrailIndex - 1);
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        restoreRouteHistory(routeTrailIndex + 1);
      }
    }
  }
  if (event.key === "Escape") {
    if (!els.deviceModal.classList.contains("hidden")) {
      els.deviceModal.classList.add("hidden");
      setDeviceExpanded(false);
    } else if (!els.nocSettings.classList.contains("hidden")) {
      els.nocSettings.classList.add("hidden");
    } else if (!els.excelImportModal.classList.contains("hidden")) {
      els.excelImportModal.classList.add("hidden");
    } else if (!els.importModal.classList.contains("hidden")) {
      els.importModal.classList.add("hidden");
    } else if (!els.rackModal.classList.contains("hidden")) {
      els.rackModal.classList.add("hidden");
    } else if (!els.modal.classList.contains("hidden")) {
      els.modal.classList.add("hidden");
    } else if (document.fullscreenElement === diagramPanel) {
      document.exitFullscreen();
    } else if (diagramPanel.classList.contains("expanded")) {
      diagramPanel.classList.remove("expanded");
      syncExpandControl();
    }
  }
});

loadData();
