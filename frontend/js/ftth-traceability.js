import {
  bulkUpsertTraceability,
  deleteTraceabilityRoute,
  fetchTraceability,
  saveEquipmentCalibration,
  syncTraceabilityFromTopology,
  upsertTraceabilityRoute,
} from "./hub-api.js?v=20261210-v3-8";
import { confirmAction } from "./app-dialog.js?v=1";

const $ = id => document.getElementById(id);

const FIBER_COLORS = [
  { number: 1, label: "Azul", hex: "#2775d2" },
  { number: 2, label: "Naranja", hex: "#e87922" },
  { number: 3, label: "Verde", hex: "#258850" },
  { number: 4, label: "Marrón", hex: "#815438" },
  { number: 5, label: "Gris", hex: "#78828c" },
  { number: 6, label: "Blanco", hex: "#dce5eb" },
  { number: 7, label: "Rojo", hex: "#c33b45" },
  { number: 8, label: "Negro", hex: "#27313b" },
  { number: 9, label: "Amarillo", hex: "#d2ad24" },
  { number: 10, label: "Mora", hex: "#7651a8" },
  { number: 11, label: "Rosa", hex: "#d96d9c" },
  { number: 12, label: "Agua", hex: "#36aeb4" },
];

const BUFFER_COLORS = FIBER_COLORS.map(item => item.label);

const HUB_CASTILLITO_FEEDERS = [
  "SD01", "SD02", "SD03", "SD04", "SD05", "SD06",
  "ISA01", "ISA02", "ISA03", "VAL15", "CAS01", "CS01",
  "GSD02", "GSD03", "GISA03",
];

const FEEDER_DEFAULT_ZONES = {
  SD01: "Santo Domingo Sector 1",
  SD02: "Santo Domingo Sector 2",
  SD03: "Santo Domingo Sector 3",
  SD04: "Santo Domingo Sector 4",
  SD05: "Santo Domingo Sector 5",
  SD06: "Santo Domingo Sector 6",
  ISA01: "Isabella Norte",
  ISA02: "Isabella Centro",
  ISA03: "Isabella Sur",
  VAL15: "Valera Sector 15",
  CAS01: "Castillito Principal",
  CS01: "Castillito Sur",
  GSD02: "Granja Santo Domingo 2",
  GSD03: "Granja Santo Domingo 3",
  GISA03: "Granja Isabella 3",
};

const state = {
  projectId: "",
  records: {},
  calibration: {
    images: {},
    hotspots: {},
  },
  activeTab: "olt",
  selectedOlt: "2",
  matrixFilter: "all",
  matrixDisplay: "port",
  searchQuery: "",
  selectedPortKey: "2_1:1",
  inspectorMode: "read",
  previousRecordSnapshot: null,
  equipType: "olt",
  equipInstance: "OLT-2",
  calibrating: false,
  loaded: false,
  edfaFilters: { device: "", feeder: "", zona: "" },
  chasisFilters: { id: "", buffer: "", feeder: "", zona: "" },
  feederFilters: { name: "", odf: "", zona: "" },
};

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function norm(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function naturalCompare(a, b) {
  return String(a ?? "").localeCompare(String(b ?? ""), undefined, { numeric: true, sensitivity: "base" });
}

function colorInfoForLabel(value) {
  const n = norm(value);
  if (!n) return null;
  const numMatch = n.match(/^\D*(\d+)/);
  if (numMatch) {
    const idx = Number(numMatch[1]);
    if (idx >= 1 && idx <= 12) return FIBER_COLORS[idx - 1];
  }
  return FIBER_COLORS.find(item => norm(item.label) === n || n.includes(norm(item.label))) || null;
}

function readableInk(hex) {
  const ch = String(hex || "").match(/[0-9a-f]{2}/gi)?.map(v => parseInt(v, 16) / 255);
  if (!ch || ch.length !== 3) return "#f8fbff";
  const lum = ch
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  return lum >= 0.179 ? "#12202d" : "#f8fbff";
}

function fiberBadgeHtml(value) {
  if (!isFilled(value)) return `<span class="muted">—</span>`;
  const info = colorInfoForLabel(value);
  if (!info) return esc(value);
  return `<span class="fiber-swatch-pill" style="--swatch:${info.hex};--swatch-ink:${readableInk(info.hex)}"><i aria-hidden="true"></i>${esc(value)}</span>`;
}

function storageKey() {
  return `ftth-traceability:${state.projectId || "default"}`;
}

function emitUpdated() {
  window.__ftthTraceabilityRecords = state.records;
  window.dispatchEvent(new CustomEvent("ftth-traceability-updated"));
}

function saveLocalCache() {
  window.__ftthTraceabilityRecords = state.records;
  try {
    localStorage.setItem(storageKey(), JSON.stringify({
      records: state.records,
      calibration: state.calibration,
    }));
  } catch {
    // Ignore quota errors in localStorage.
  }
}

function loadLocalCache() {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function toast(message) {
  const node = $("toast");
  if (!node) return;
  node.textContent = message;
  node.classList.remove("hidden");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.add("hidden"), 3600);
}

function isFilled(val) {
  if (val === undefined || val === null) return false;
  const text = String(val).trim();
  return Boolean(text) && text.toUpperCase() !== "N/A" && text !== "—";
}

function computeStatus(rec) {
  if (!rec) return "vacio";
  if (rec.status === "completo" || rec.status === "incompleto" || rec.status === "vacio") {
    return rec.status;
  }
  const olt = rec.olt || {};
  const edfa = rec.edfa || {};
  const chasis = rec.chasis || {};
  const odf = rec.odf || {};
  const checks = [
    isFilled(olt.feeder) || isFilled(odf.feeder),
    isFilled(edfa.device) || isFilled(edfa.com),
    isFilled(chasis.id) || isFilled(chasis.output),
    isFilled(odf.id) || isFilled(odf.hilo) || isFilled(odf.buffer),
  ];
  const count = checks.filter(Boolean).length;
  if (count === 0) return "vacio";
  if (count === 4) return "completo";
  return "incompleto";
}

function normalizeRecord(portKey, raw = {}) {
  const [oltPart, slotPon = "1:1"] = String(portKey).split("_");
  const [slot = "1", pon = "1"] = slotPon.split(":");
  const rec = {
    port_key: portKey,
    olt: {
      id: raw.olt?.id ?? `OLT-${oltPart}`,
      slot: raw.olt?.slot ?? slot,
      pon: raw.olt?.pon ?? pon,
      feeder: raw.olt?.feeder ?? "",
    },
    edfa: {
      device: raw.edfa?.device ?? "",
      com: raw.edfa?.com ?? "",
    },
    chasis: {
      id: raw.chasis?.id ?? "",
      splitter: raw.chasis?.splitter ?? "",
      output: raw.chasis?.output ?? "",
      tube: raw.chasis?.tube ?? "",
    },
    odf: {
      id: raw.odf?.id ?? "",
      tray: raw.odf?.tray ?? "",
      buffer: raw.odf?.buffer ?? "",
      hilo: raw.odf?.hilo ?? "",
      feeder: raw.odf?.feeder ?? "",
      zona: raw.odf?.zona ?? raw.zona ?? "",
    },
    status: raw.status || "",
    notes: raw.notes || "",
  };
  rec.status = computeStatus(rec);
  return rec;
}

function recordFeeder(rec) {
  return rec?.odf?.feeder || rec?.olt?.feeder || "";
}

function recordZona(rec) {
  return rec?.odf?.zona || "";
}

function matchesSearch(portKey, rec) {
  const q = norm(state.searchQuery);
  if (!q) return true;
  if (!rec) return norm(portKey).includes(q);
  const blob = [
    portKey,
    rec.olt?.id, rec.olt?.slot, rec.olt?.pon, rec.olt?.feeder,
    rec.edfa?.device, rec.edfa?.com,
    rec.chasis?.id, rec.chasis?.splitter, rec.chasis?.output, rec.chasis?.tube,
    rec.odf?.id, rec.odf?.tray, rec.odf?.buffer, rec.odf?.hilo, rec.odf?.feeder, rec.odf?.zona,
    rec.notes,
  ].filter(Boolean).join(" ");
  return norm(blob).includes(q);
}

function recordTooltip(portKey, rec) {
  if (!rec) return `${portKey} · Vacío / Sin asignar`;
  const parts = [
    `Puerto ${portKey} (${computeStatus(rec).toUpperCase()})`,
    `OLT: ${rec.olt?.id || "—"} S${rec.olt?.slot}:P${rec.olt?.pon}`,
    rec.edfa?.device ? `EDFA: ${rec.edfa.device} ${rec.edfa.com || ""}`.trim() : "",
    rec.chasis?.id ? `Chasis: ${rec.chasis.id} ${rec.chasis.output || ""}`.trim() : "",
    rec.odf?.id ? `ODF: ${rec.odf.id} ${rec.odf.buffer || ""} ${rec.odf.hilo || ""}`.trim() : "",
    recordFeeder(rec) ? `Feeder: ${recordFeeder(rec)}` : "",
    recordZona(rec) ? `Zona: ${recordZona(rec)}` : "",
  ].filter(Boolean);
  return parts.join("\n");
}

function activeRecordsEntries() {
  return Object.entries(state.records)
    .filter(([, rec]) => computeStatus(rec) !== "vacio")
    .sort(([a], [b]) => naturalCompare(a, b));
}

function filteredRecords() {
  return activeRecordsEntries().filter(([key, rec]) => matchesSearch(key, rec));
}

function collectCatalog() {
  const graph = window.__ftthTopologyGraph;
  const olts = new Set();
  const edfas = new Set();
  const chasis = new Set();
  const odfs = new Set();
  const feeders = new Set(HUB_CASTILLITO_FEEDERS);
  const zonas = new Set();
  const buffers = new Set(BUFFER_COLORS);

  for (const rec of Object.values(state.records)) {
    if (isFilled(rec.olt?.id)) olts.add(rec.olt.id);
    if (isFilled(rec.edfa?.device)) edfas.add(rec.edfa.device);
    if (isFilled(rec.chasis?.id)) chasis.add(rec.chasis.id);
    if (isFilled(rec.odf?.id)) odfs.add(rec.odf.id);
    if (isFilled(recordFeeder(rec))) feeders.add(recordFeeder(rec));
    if (isFilled(recordZona(rec))) zonas.add(recordZona(rec));
    if (isFilled(rec.odf?.buffer)) buffers.add(rec.odf.buffer);
  }

  if (graph?.byLayer) {
    (graph.byLayer.OLT || []).forEach(n => olts.add(n.external_id));
    (graph.byLayer.EDFA || []).forEach(n => edfas.add(n.external_id));
    (graph.byLayer.CHASIS || []).forEach(n => chasis.add(n.external_id));
    (graph.byLayer.ODF || []).forEach(n => odfs.add(n.external_id));
    (graph.feeders || []).forEach(f => { if (isFilled(f.feeder)) feeders.add(f.feeder); });
  }

  for (let i = 1; i <= 12; i++) olts.add(`OLT-${i}`);
  for (let i = 1; i <= 20; i++) edfas.add(`EDFA ${i}`);
  for (let i = 1; i <= 10; i++) chasis.add(`CHASIS ${i}`);
  for (let i = 1; i <= 8; i++) odfs.add(`ODF ${i}`);

  return {
    olts: [...olts].sort(naturalCompare),
    edfas: [...edfas].sort(naturalCompare),
    chasis: [...chasis].sort(naturalCompare),
    odfs: [...odfs].sort(naturalCompare),
    feeders: [...feeders].sort(naturalCompare),
    zonas: [...zonas].sort(naturalCompare),
    buffers: [...buffers].sort((a, b) => {
      const ia = BUFFER_COLORS.findIndex(c => norm(c) === norm(a));
      const ib = BUFFER_COLORS.findIndex(c => norm(c) === norm(b));
      if (ia >= 0 && ib >= 0) return ia - ib;
      return naturalCompare(a, b);
    }),
  };
}

function setSelectOptions(el, values, placeholder, keepValue = "") {
  if (!el) return;
  const current = keepValue || el.value || "";
  const opts = placeholder !== null ? [`<option value="">${esc(placeholder)}</option>`] : [];
  for (const val of values) {
    opts.push(`<option value="${esc(val)}">${esc(val)}</option>`);
  }
  el.innerHTML = opts.join("");
  if (current && values.includes(current)) el.value = current;
  else if (placeholder !== null) el.value = "";
}

function syncDatalistsAndFilters() {
  const cat = collectCatalog();
  const populateList = (id, items) => {
    const dl = $(id);
    if (dl) dl.innerHTML = items.map(v => `<option value="${esc(v)}"></option>`).join("");
  };
  populateList("trace-zona-suggestions", cat.zonas);
  populateList("trace-feeder-suggestions", cat.feeders);
  populateList("trace-edfa-suggestions", cat.edfas);
  populateList("trace-chasis-suggestions", cat.chasis);
  populateList("trace-odf-suggestions", cat.odfs);

  // Dynamic OLT selector keeping live topology OLTs
  const oltSel = $("trace-olt-selector");
  if (oltSel) {
    const oltNums = [...new Set([
      "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12",
      ...cat.olts.map(id => String(id).match(/\d+/)?.[0]).filter(Boolean),
    ])].sort((a, b) => Number(a) - Number(b));
    const hubTags = new Set(["2", "3", "5", "10", "12"]);
    const prev = state.selectedOlt;
    oltSel.innerHTML = oltNums.map(num => {
      const label = hubTags.has(num) ? `OLT ${num} (Hub Castillito)` : `OLT ${num}`;
      return `<option value="${esc(num)}">${esc(label)}</option>`;
    }).join("");
    oltSel.value = oltNums.includes(prev) ? prev : (oltNums[0] || "2");
    state.selectedOlt = oltSel.value;
  }

  // Tab filter dropdowns (show values actually used + full catalog for feeders)
  const used = activeRecordsEntries().map(([, r]) => r);
  const usedEdfas = [...new Set(used.map(r => r.edfa?.device).filter(isFilled))].sort(naturalCompare);
  const usedChasis = [...new Set(used.map(r => r.chasis?.id).filter(isFilled))].sort(naturalCompare);
  const usedOdfs = [...new Set(used.map(r => r.odf?.id).filter(isFilled))].sort(naturalCompare);
  const usedFeeders = [...new Set(used.map(recordFeeder).filter(isFilled))].sort(naturalCompare);
  const usedZonas = [...new Set(used.map(recordZona).filter(isFilled))].sort(naturalCompare);
  const usedBuffers = [...new Set(used.map(r => r.odf?.buffer).filter(isFilled))].sort(naturalCompare);

  setSelectOptions($("trace-edfa-filter-device"), usedEdfas, "Todos los EDFA", state.edfaFilters.device);
  setSelectOptions($("trace-edfa-filter-feeder"), usedFeeders, "Todos los feeders", state.edfaFilters.feeder);
  setSelectOptions($("trace-edfa-filter-zona"), usedZonas, "Todas las zonas", state.edfaFilters.zona);

  setSelectOptions($("trace-chasis-filter-id"), usedChasis, "Todos los chasis", state.chasisFilters.id);
  setSelectOptions($("trace-chasis-filter-buffer"), usedBuffers, "Todos los buffers", state.chasisFilters.buffer);
  setSelectOptions($("trace-chasis-filter-feeder"), usedFeeders, "Todos los feeders", state.chasisFilters.feeder);
  setSelectOptions($("trace-chasis-filter-zona"), usedZonas, "Todas las zonas", state.chasisFilters.zona);

  setSelectOptions($("trace-feeder-filter-name"), usedFeeders, "Todos los feeders", state.feederFilters.name);
  setSelectOptions($("trace-feeder-filter-odf"), usedOdfs, "Todos los ODF", state.feederFilters.odf);
  setSelectOptions($("trace-feeder-filter-zona"), usedZonas, "Todas las zonas", state.feederFilters.zona);

  setSelectOptions($("trace-bulk-zona-feeder"), usedFeeders.length ? usedFeeders : cat.feeders, "Elegir Feeder...", "");

  syncEquipmentInstanceSelector(cat);
}

function syncEquipmentInstanceSelector(cat = collectCatalog()) {
  const sel = $("trace-equip-instance");
  if (!sel) return;
  const list = state.equipType === "olt"
    ? cat.olts
    : state.equipType === "edfa"
      ? cat.edfas
      : state.equipType === "chasis"
        ? cat.chasis
        : cat.odfs;
  if (!list.includes(state.equipInstance)) {
    state.equipInstance = state.equipType === "olt"
      ? (list.find(v => String(v).match(/\d+/)?.[0] === state.selectedOlt) || list[0] || "OLT-2")
      : (list[0] || "");
  }
  sel.innerHTML = list.map(item => `<option value="${esc(item)}">${esc(item)}</option>`).join("");
  if (state.equipInstance) sel.value = state.equipInstance;
}

function statusPillHtml(st) {
  const label = st === "completo" ? "Completo" : st === "incompleto" ? "Incompleto" : "Vacío";
  return `<span class="trace-status-pill ${st}">${label}</span>`;
}

function renderAssocBarHtml(groups) {
  return groups.map(group => {
    const chips = group.items.length
      ? group.items.slice(0, 14).map(item => (
        group.clickable
          ? `<button type="button" class="trace-assoc-chip clickable" data-assoc-kind="${esc(group.kind || "")}" data-assoc-val="${esc(item)}">${esc(item)}</button>`
          : `<span class="trace-assoc-chip ${esc(group.tone || "")}">${esc(item)}</span>`
      )).join("") + (group.items.length > 14 ? `<span class="trace-assoc-chip">+${group.items.length - 14}</span>` : "")
      : `<span class="trace-assoc-empty">—</span>`;
    return `<div class="trace-assoc-group"><small>${esc(group.title)}</small><div class="trace-assoc-chips">${chips}</div></div>`;
  }).join("");
}

function bindAssocBarClicks(container) {
  if (!container) return;
  container.querySelectorAll("[data-assoc-kind]").forEach(btn => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.assocKind;
      const val = btn.dataset.assocVal;
      if (!val) return;
      if (kind === "edfa" || kind === "chasis" || kind === "odf" || kind === "olt") {
        jumpToEquipmentView(kind, val);
      } else if (kind === "feeder") {
        state.feederFilters = { name: val, odf: "", zona: "" };
        switchTraceTab("feeder");
      } else if (kind === "zona") {
        state.feederFilters = { name: "", odf: "", zona: val };
        switchTraceTab("feeder");
      }
    });
  });
}

function updateKpis() {
  const oltPrefix = `${state.selectedOlt}_`;
  let complete = 0;
  let incomplete = 0;
  let empty = 0;
  for (let slot = 1; slot <= 16; slot++) {
    for (let pon = 1; pon <= 16; pon++) {
      const key = `${oltPrefix}${slot}:${pon}`;
      const st = computeStatus(state.records[key]);
      if (st === "completo") complete++;
      else if (st === "incompleto") incomplete++;
      else empty++;
    }
  }
  const allEntries = Object.values(state.records);
  const inUseTotal = allEntries.filter(r => computeStatus(r) !== "vacio").length;
  const zonesCount = new Set(allEntries.map(recordZona).filter(isFilled)).size;
  $("trace-kpi-inuse").textContent = String(inUseTotal);
  $("trace-kpi-complete").textContent = String(complete);
  $("trace-kpi-incomplete").textContent = String(incomplete);
  if ($("trace-kpi-zones")) $("trace-kpi-zones").textContent = String(zonesCount);
  $("trace-kpi-empty").textContent = String(empty);
}

function shortCellText(text, max = 9) {
  const s = String(text || "").trim();
  if (!s) return "·";
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function renderOltMatrix() {
  const header = $("trace-olt-header");
  const body = $("trace-olt-body");
  if (!header || !body) return;

  const ths = ["<th>Slot \\ PON</th>"];
  for (let pon = 1; pon <= 16; pon++) ths.push(`<th>P${pon}</th>`);
  header.innerHTML = ths.join("");

  const oltEntries = [];
  const rows = [];
  for (let slot = 1; slot <= 16; slot++) {
    const cells = [`<td class="row-hdr">S${slot}</td>`];
    for (let pon = 1; pon <= 16; pon++) {
      const key = `${state.selectedOlt}_${slot}:${pon}`;
      const rec = state.records[key];
      const st = computeStatus(rec);
      if (st !== "vacio") oltEntries.push(rec);
      const filterDim = state.matrixFilter !== "all" && st !== state.matrixFilter;
      const searchDim = state.searchQuery.trim() && !matchesSearch(key, rec);
      const dimmed = filterDim || searchDim ? "dimmed" : "";
      const selected = state.selectedPortKey === key ? "selected" : "";

      let cellLabel = `${slot}:${pon}`;
      if (state.matrixDisplay === "feeder" && rec) cellLabel = shortCellText(recordFeeder(rec), 8);
      else if (state.matrixDisplay === "zona" && rec) cellLabel = shortCellText(recordZona(rec), 9);
      else if (state.matrixDisplay === "edfa" && rec) cellLabel = shortCellText(String(rec.edfa?.device || "").replace(/EDFA\s*/i, "E"), 7);
      else if (state.matrixDisplay === "chasis" && rec) cellLabel = shortCellText(String(rec.chasis?.id || "").replace(/CHASIS\s*/i, "C"), 7);

      cells.push(
        `<td class="trace-cell ${st} ${dimmed} ${selected}" data-port-key="${esc(key)}" title="${esc(recordTooltip(key, rec))}">${esc(cellLabel)}</td>`
      );
    }
    rows.push(`<tr>${cells.join("")}</tr>`);
  }
  body.innerHTML = rows.join("");
  body.querySelectorAll("[data-port-key]").forEach(cell => {
    cell.addEventListener("click", () => selectPort(cell.dataset.portKey));
  });

  // Associated EDFA / Chasis / Feeder / Zona bar for active OLT
  const assocBar = $("trace-olt-associations");
  if (assocBar) {
    const edfas = [...new Set(oltEntries.map(r => r.edfa?.device).filter(isFilled))].sort(naturalCompare);
    const chasis = [...new Set(oltEntries.map(r => r.chasis?.id).filter(isFilled))].sort(naturalCompare);
    const feeders = [...new Set(oltEntries.map(recordFeeder).filter(isFilled))].sort(naturalCompare);
    const zonas = [...new Set(oltEntries.map(recordZona).filter(isFilled))].sort(naturalCompare);
    assocBar.innerHTML = renderAssocBarHtml([
      { title: "EDFA ASOCIADOS", items: edfas, kind: "edfa", clickable: true },
      { title: "CHASIS ASOCIADOS", items: chasis, kind: "chasis", clickable: true },
      { title: "FEEDERS", items: feeders, kind: "feeder", clickable: true },
      { title: "ZONAS", items: zonas, kind: "zona", clickable: true, tone: "zone" },
    ]);
    bindAssocBarClicks(assocBar);
  }
}

function renderSummaryCards(container, groups, activeKey, onPick) {
  if (!container) return;
  if (!groups.length) {
    container.innerHTML = "";
    return;
  }
  container.innerHTML = groups.slice(0, 18).map(g => {
    const active = activeKey && norm(activeKey) === norm(g.key);
    return `
      <button type="button" class="trace-summary-card${active ? " active" : ""}" data-summary-key="${esc(g.key)}">
        <div class="tsc-head">
          <strong>${esc(g.title)}</strong>
          <span class="tsc-count">${g.total}</span>
        </div>
        <div class="tsc-meta">${esc(g.meta)}</div>
        <div class="tsc-stats">
          <span class="ok">${g.complete} ok</span>
          <span class="warn">${g.incomplete} inc</span>
          ${g.zones ? `<span class="zone">${g.zones} zona${g.zones === 1 ? "" : "s"}</span>` : ""}
        </div>
      </button>
    `;
  }).join("");
  container.querySelectorAll("[data-summary-key]").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.summaryKey;
      onPick(norm(activeKey) === norm(key) ? "" : key);
    });
  });
}

function renderEdfaTable() {
  const body = $("trace-edfa-body");
  if (!body) return;
  const baseRows = filteredRecords();

  // Summary cards grouped by EDFA
  const edfaMap = new Map();
  for (const [, rec] of baseRows) {
    const key = rec.edfa?.device || "Sin EDFA";
    if (!edfaMap.has(key)) {
      edfaMap.set(key, { key, title: key, total: 0, complete: 0, incomplete: 0, chasis: new Set(), feeders: new Set(), zonas: new Set() });
    }
    const g = edfaMap.get(key);
    g.total++;
    const st = computeStatus(rec);
    if (st === "completo") g.complete++;
    else g.incomplete++;
    if (isFilled(rec.chasis?.id)) g.chasis.add(rec.chasis.id);
    if (isFilled(recordFeeder(rec))) g.feeders.add(recordFeeder(rec));
    if (isFilled(recordZona(rec))) g.zonas.add(recordZona(rec));
  }
  const edfaGroups = [...edfaMap.values()]
    .sort((a, b) => naturalCompare(a.key, b.key))
    .map(g => ({
      ...g,
      zones: g.zonas.size,
      meta: `${g.chasis.size} chasis · ${g.feeders.size} feeder${g.feeders.size === 1 ? "" : "s"}`,
    }));

  renderSummaryCards($("trace-edfa-summary"), edfaGroups, state.edfaFilters.device, picked => {
    state.edfaFilters.device = picked === "Sin EDFA" ? "" : picked;
    if ($("trace-edfa-filter-device")) $("trace-edfa-filter-device").value = state.edfaFilters.device;
    renderEdfaTable();
  });

  const rows = baseRows.filter(([, rec]) => {
    if (state.edfaFilters.device && rec.edfa?.device !== state.edfaFilters.device) return false;
    if (state.edfaFilters.feeder && recordFeeder(rec) !== state.edfaFilters.feeder) return false;
    if (state.edfaFilters.zona && recordZona(rec) !== state.edfaFilters.zona) return false;
    return true;
  });

  $("trace-edfa-count").textContent = `${rows.length} registros`;
  body.innerHTML = rows.length
    ? rows.map(([key, rec]) => `
      <tr class="trace-table-row${state.selectedPortKey === key ? " selected" : ""}" data-port-key="${esc(key)}">
        <td><strong>${esc(key)}</strong></td>
        <td>${esc(rec.edfa?.device || "N/A")}</td>
        <td>${esc(rec.edfa?.com || "N/A")}</td>
        <td>${esc(rec.chasis?.id || "N/A")} ${rec.chasis?.splitter ? `<small class="muted">(${esc(rec.chasis.splitter)})</small>` : ""}</td>
        <td>${esc(recordFeeder(rec) || "N/A")}</td>
        <td>${recordZona(rec) ? `<span class="trace-zone-pill">${esc(recordZona(rec))}</span>` : `<span class="muted">Sin zona</span>`}</td>
        <td>${statusPillHtml(computeStatus(rec))}</td>
        <td><button type="button" class="mini-action-btn" data-open-edfa="${esc(rec.edfa?.device || "")}" title="Renderizar este EDFA">Ver</button></td>
      </tr>
    `).join("")
    : `<tr><td colspan="8" class="muted">No hay registros EDFA que coincidan con los filtros.</td></tr>`;

  body.querySelectorAll("[data-port-key]").forEach(tr => {
    tr.addEventListener("click", () => selectPort(tr.dataset.portKey));
  });
  body.querySelectorAll("[data-open-edfa]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const dev = btn.dataset.openEdfa;
      if (dev) jumpToEquipmentView("edfa", dev);
    });
  });
}

function renderChasisTable() {
  const body = $("trace-chasis-body");
  if (!body) return;
  const baseRows = filteredRecords();

  const chMap = new Map();
  for (const [, rec] of baseRows) {
    const key = rec.chasis?.id || "Sin Chasis";
    if (!chMap.has(key)) {
      chMap.set(key, { key, title: key, total: 0, complete: 0, incomplete: 0, edfas: new Set(), odfs: new Set(), zonas: new Set() });
    }
    const g = chMap.get(key);
    g.total++;
    if (computeStatus(rec) === "completo") g.complete++;
    else g.incomplete++;
    if (isFilled(rec.edfa?.device)) g.edfas.add(rec.edfa.device);
    if (isFilled(rec.odf?.id)) g.odfs.add(rec.odf.id);
    if (isFilled(recordZona(rec))) g.zonas.add(recordZona(rec));
  }
  const chGroups = [...chMap.values()]
    .sort((a, b) => naturalCompare(a.key, b.key))
    .map(g => ({
      ...g,
      zones: g.zonas.size,
      meta: `${g.edfas.size} EDFA · ${g.odfs.size} ODF`,
    }));

  renderSummaryCards($("trace-chasis-summary"), chGroups, state.chasisFilters.id, picked => {
    state.chasisFilters.id = picked === "Sin Chasis" ? "" : picked;
    if ($("trace-chasis-filter-id")) $("trace-chasis-filter-id").value = state.chasisFilters.id;
    renderChasisTable();
  });

  const rows = baseRows.filter(([, rec]) => {
    if (state.chasisFilters.id && rec.chasis?.id !== state.chasisFilters.id) return false;
    if (state.chasisFilters.buffer && norm(rec.odf?.buffer) !== norm(state.chasisFilters.buffer)) return false;
    if (state.chasisFilters.feeder && recordFeeder(rec) !== state.chasisFilters.feeder) return false;
    if (state.chasisFilters.zona && recordZona(rec) !== state.chasisFilters.zona) return false;
    return true;
  });

  $("trace-chasis-count").textContent = `${rows.length} registros`;
  body.innerHTML = rows.length
    ? rows.map(([key, rec]) => `
      <tr class="trace-table-row${state.selectedPortKey === key ? " selected" : ""}" data-port-key="${esc(key)}">
        <td>${statusPillHtml(computeStatus(rec))}</td>
        <td><strong>${esc(rec.chasis?.id || "N/A")}</strong> ${rec.chasis?.splitter ? `<small class="muted">(${esc(rec.chasis.splitter)})</small>` : ""}</td>
        <td>${esc(rec.chasis?.output || "N/A")} · ${esc(rec.chasis?.tube || "—")}</td>
        <td>${esc(rec.edfa?.device || "N/A")} ${esc(rec.edfa?.com || "")}</td>
        <td>${esc(rec.odf?.id || "N/A")} ${rec.odf?.tray ? `/ ${esc(rec.odf.tray)}` : ""}</td>
        <td>${fiberBadgeHtml(rec.odf?.buffer)}</td>
        <td>${fiberBadgeHtml(rec.odf?.hilo)}</td>
        <td>${esc(recordFeeder(rec) || "N/A")}</td>
        <td>${recordZona(rec) ? `<span class="trace-zone-pill">${esc(recordZona(rec))}</span>` : `<span class="muted">Sin zona</span>`}</td>
        <td><strong>${esc(key)}</strong></td>
      </tr>
    `).join("")
    : `<tr><td colspan="10" class="muted">No hay registros de Chasis que coincidan con los filtros.</td></tr>`;
  body.querySelectorAll("[data-port-key]").forEach(tr => {
    tr.addEventListener("click", () => selectPort(tr.dataset.portKey));
  });
}

function renderFeederTable() {
  const body = $("trace-feeder-body");
  if (!body) return;
  const baseRows = filteredRecords();

  const fdMap = new Map();
  for (const [, rec] of baseRows) {
    const key = recordFeeder(rec) || "Sin Feeder";
    if (!fdMap.has(key)) {
      fdMap.set(key, { key, title: key, total: 0, complete: 0, incomplete: 0, edfas: new Set(), chasis: new Set(), zonas: new Set() });
    }
    const g = fdMap.get(key);
    g.total++;
    if (computeStatus(rec) === "completo") g.complete++;
    else g.incomplete++;
    if (isFilled(rec.edfa?.device)) g.edfas.add(rec.edfa.device);
    if (isFilled(rec.chasis?.id)) g.chasis.add(rec.chasis.id);
    if (isFilled(recordZona(rec))) g.zonas.add(recordZona(rec));
  }
  const fdGroups = [...fdMap.values()]
    .sort((a, b) => naturalCompare(a.key, b.key))
    .map(g => ({
      ...g,
      zones: g.zonas.size,
      meta: g.zonas.size ? [...g.zonas].slice(0, 1).join("") : `${g.edfas.size} EDFA · ${g.chasis.size} Ch`,
    }));

  renderSummaryCards($("trace-feeder-summary"), fdGroups, state.feederFilters.name, picked => {
    state.feederFilters.name = picked === "Sin Feeder" ? "" : picked;
    if ($("trace-feeder-filter-name")) $("trace-feeder-filter-name").value = state.feederFilters.name;
    renderFeederTable();
  });

  const rows = baseRows
    .filter(([, rec]) => {
      if (state.feederFilters.name && recordFeeder(rec) !== state.feederFilters.name) return false;
      if (state.feederFilters.odf && rec.odf?.id !== state.feederFilters.odf) return false;
      if (state.feederFilters.zona && recordZona(rec) !== state.feederFilters.zona) return false;
      return true;
    })
    .sort(([, a], [, b]) => {
      const fa = recordFeeder(a) || "ZZZ";
      const fb = recordFeeder(b) || "ZZZ";
      return naturalCompare(fa, fb) || naturalCompare(recordZona(a), recordZona(b));
    });

  $("trace-feeder-count").textContent = `${rows.length} registros`;
  body.innerHTML = rows.length
    ? rows.map(([key, rec]) => `
      <tr class="trace-table-row${state.selectedPortKey === key ? " selected" : ""}" data-port-key="${esc(key)}">
        <td><strong>${esc(recordFeeder(rec) || "Sin Feeder")}</strong> · ${esc(rec.odf?.id || "N/A")}</td>
        <td>${recordZona(rec) ? `<span class="trace-zone-pill">${esc(recordZona(rec))}</span>` : `<span class="muted">Sin zona</span>`}</td>
        <td>${esc(rec.odf?.tray || "—")}</td>
        <td>${fiberBadgeHtml(rec.odf?.buffer)}</td>
        <td>${fiberBadgeHtml(rec.odf?.hilo)}</td>
        <td>${esc(rec.chasis?.id || "N/A")} ${esc(rec.chasis?.output || "")}</td>
        <td>${esc(rec.edfa?.device || "N/A")} ${esc(rec.edfa?.com || "")}</td>
        <td><strong>${esc(key)}</strong></td>
        <td>${statusPillHtml(computeStatus(rec))}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="9" class="muted">No hay registros de Feeder que coincidan con los filtros.</td></tr>`;
  body.querySelectorAll("[data-port-key]").forEach(tr => {
    tr.addEventListener("click", () => selectPort(tr.dataset.portKey));
  });
}

/* =====================================================================
   AUTHENTIC HARDWARE SVG RENDERING PER EQUIPMENT (OLT, EDFA, CHASIS, ODF)
   ===================================================================== */

function statusColor(st) {
  if (st === "completo") return { fill: "#13473d", stroke: "#39c7a1", text: "#b8f7e3" };
  if (st === "incompleto") return { fill: "#4a3312", stroke: "#f0ad55", text: "#fde0a6" };
  return { fill: "#0c1927", stroke: "#284056", text: "#6c849c" };
}

function renderOltHardwareSvg(oltName) {
  const oltNum = String(oltName || state.selectedOlt).match(/\d+/)?.[0] || state.selectedOlt;
  const recs = [];
  for (let s = 1; s <= 16; s++) {
    for (let p = 1; p <= 16; p++) {
      const k = `${oltNum}_${s}:${p}`;
      if (state.records[k] && computeStatus(state.records[k]) !== "vacio") recs.push(state.records[k]);
    }
  }
  const feeders = [...new Set(recs.map(recordFeeder).filter(isFilled))];
  const zonas = [...new Set(recs.map(recordZona).filter(isFilled))];
  const slotsSvg = [];
  for (let slot = 1; slot <= 16; slot++) {
    const x = 118 + (slot - 1) * 51;
    const activeInSlot = recs.filter(r => Number(r.olt?.slot) === slot).length;
    slotsSvg.push(`
      <g>
        <rect x="${x}" y="84" width="46" height="404" rx="5" fill="#0d1b2c" stroke="${activeInSlot ? "#2e5c7a" : "#1d3145"}" stroke-width="1.2"/>
        <rect x="${x + 2}" y="86" width="42" height="22" rx="3" fill="${activeInSlot ? "#15364d" : "#112233"}"/>
        <text x="${x + 23}" y="101" text-anchor="middle" fill="${activeInSlot ? "#6bdbf5" : "#6f879e"}" font-family="Inter,sans-serif" font-size="10" font-weight="700">S${slot}</text>
      </g>
    `);
    for (let pon = 1; pon <= 16; pon++) {
      const key = `${oltNum}_${slot}:${pon}`;
      const rec = state.records[key];
      const st = computeStatus(rec);
      const isSelected = state.selectedPortKey === key;
      const c = statusColor(st);
      const py = 114 + (pon - 1) * 22.5;
      slotsSvg.push(`
        <g class="hw-port" data-hw-port-key="${esc(key)}" style="cursor:pointer">
          <title>${esc(recordTooltip(key, rec))}</title>
          <rect x="${x + 5}" y="${py}" width="36" height="18" rx="3"
            fill="${isSelected ? "#144960" : c.fill}"
            stroke="${isSelected ? "#45c7e8" : c.stroke}"
            stroke-width="${isSelected ? 2 : 1}"/>
          <circle cx="${x + 11}" cy="${py + 9}" r="2.2" fill="${st === "completo" ? "#39c7a1" : st === "incompleto" ? "#f0ad55" : "#3a5166"}"/>
          <text x="${x + 26}" y="${py + 12}" text-anchor="middle" fill="${isSelected ? "#ffffff" : c.text}" font-family="Inter,sans-serif" font-size="8.5" font-weight="700">P${pon}</text>
        </g>
      `);
    }
    slotsSvg.push(`<text x="${x + 23}" y="481" text-anchor="middle" fill="#6f879e" font-family="Inter,sans-serif" font-size="8">${activeInSlot}/16</text>`);
  }

  return `
    <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Frontal ${esc(oltName)}">
      <rect width="960" height="540" fill="#060f1a"/>
      <rect x="16" y="16" width="928" height="508" rx="12" fill="#0c1826" stroke="#2d455e" stroke-width="2"/>
      <rect x="16" y="16" width="928" height="50" rx="12" fill="#122439"/>
      <circle cx="38" cy="41" r="6" fill="#45c7e8"/>
      <text x="54" y="39" fill="#eef6ff" font-family="Inter,sans-serif" font-size="14" font-weight="800">${esc(oltName)} · FRONTAL GPON 16×16</text>
      <text x="54" y="55" fill="#89a3bb" font-family="Inter,sans-serif" font-size="10">${recs.length} puertos activos · ${feeders.length} feeders · ${zonas.length} zonas</text>
      <text x="922" y="45" text-anchor="end" fill="#45c7e8" font-family="Inter,sans-serif" font-size="10" font-weight="700">CLIC EN CUALQUIER PON</text>
      <!-- Left Control / PSU / Fan bay -->
      <rect x="30" y="84" width="76" height="404" rx="6" fill="#0a1522" stroke="#243a4f" stroke-width="1.2"/>
      <text x="68" y="104" text-anchor="middle" fill="#89a3bb" font-family="Inter,sans-serif" font-size="9" font-weight="700">CTRL/PSU</text>
      <circle cx="48" cy="128" r="4" fill="#39c7a1"/><text x="58" y="131" fill="#c7d8e8" font-family="Inter,sans-serif" font-size="9">PWR</text>
      <circle cx="48" cy="150" r="4" fill="#45c7e8"/><text x="58" y="153" fill="#c7d8e8" font-family="Inter,sans-serif" font-size="9">RUN</text>
      <circle cx="48" cy="172" r="4" fill="#f0ad55"/><text x="58" y="175" fill="#c7d8e8" font-family="Inter,sans-serif" font-size="9">ALM</text>
      <rect x="42" y="200" width="52" height="24" rx="3" fill="#132539" stroke="#2d4963"/><text x="68" y="215" text-anchor="middle" fill="#7bd8ef" font-family="Inter,sans-serif" font-size="8" font-weight="700">NMS/MGMT</text>
      <rect x="42" y="236" width="52" height="24" rx="3" fill="#132539" stroke="#2d4963"/><text x="68" y="251" text-anchor="middle" fill="#9fc2df" font-family="Inter,sans-serif" font-size="8" font-weight="700">UPLINK 10G</text>
      ${Array.from({ length: 8 }, (_, i) => `<line x1="40" y1="${310 + i * 16}" x2="96" y2="${310 + i * 16}" stroke="#1f3448" stroke-width="4" stroke-linecap="round"/>`).join("")}
      <text x="68" y="472" text-anchor="middle" fill="#5e768e" font-family="Inter,sans-serif" font-size="8">FAN TRAY</text>
      ${slotsSvg.join("")}
      <text x="32" y="510" fill="#7c96b0" font-family="Inter,sans-serif" font-size="10">Feeders: ${esc(feeders.slice(0, 8).join(", ") || "Ninguno")} · Zonas: ${esc(zonas.slice(0, 4).join(", ") || "Sin zonas")}</text>
    </svg>
  `;
}

function renderEdfaHardwareSvg(edfaName) {
  const recs = activeRecordsEntries()
    .filter(([, r]) => norm(r.edfa?.device) === norm(edfaName));
  const olts = [...new Set(recs.map(([, r]) => `${r.olt?.id || "OLT"} S${r.olt?.slot}:P${r.olt?.pon}`))];
  const chasisSet = [...new Set(recs.map(([, r]) => r.chasis?.id).filter(isFilled))];
  const feeders = [...new Set(recs.map(([, r]) => recordFeeder(r)).filter(isFilled))];
  const zonas = [...new Set(recs.map(([, r]) => recordZona(r)).filter(isFilled))];

  const recByCom = new Map();
  for (const [k, r] of recs) {
    const comNorm = String(r.edfa?.com || "").replace(/\s+/g, " ").toUpperCase();
    if (comNorm) recByCom.set(comNorm, { key: k, rec: r });
  }

  // PON IN (Blue SC/APC) left column
  const ponInputs = recs.slice(0, 12).map(([k, r], idx) => {
    const y = 114 + idx * 30;
    const sel = state.selectedPortKey === k;
    return `
      <g class="hw-port" data-hw-port-key="${esc(k)}" style="cursor:pointer">
        <title>${esc(recordTooltip(k, r))}</title>
        <rect x="34" y="${y}" width="174" height="24" rx="4" fill="${sel ? "#164d68" : "#0e243d"}" stroke="${sel ? "#45c7e8" : "#2775d2"}" stroke-width="${sel ? 2 : 1.2}"/>
        <rect x="40" y="${y + 5}" width="12" height="14" rx="2" fill="#2775d2"/>
        <circle cx="46" cy="${y + 12}" r="3" fill="#081421"/>
        <text x="59" y="${y + 15}" fill="#d8ecff" font-family="Inter,sans-serif" font-size="9" font-weight="700">${esc(k)} · ${esc(recordFeeder(r) || "—")}</text>
      </g>
    `;
  }).join("");

  // COM OUT banks (Green SC/APC) 4 banks × 8 ports
  const banks = [1, 2, 3, 4].map(bank => {
    const y = 104 + (bank - 1) * 96;
    const ports = Array.from({ length: 8 }, (_, idx) => {
      const pNum = idx + 1;
      const comLabel = `COM ${bank}:${pNum}`;
      const match = recByCom.get(comLabel);
      const x = 258 + idx * 82;
      const sel = match && state.selectedPortKey === match.key;
      const st = match ? computeStatus(match.rec) : "vacio";
      const fill = sel ? "#174b60" : st === "completo" ? "#103a30" : st === "incompleto" ? "#453010" : "#0a1623";
      const stroke = sel ? "#45c7e8" : match ? "#25a36b" : "#23394e";
      const sub = match ? (recordFeeder(match.rec) || match.rec.chasis?.id || "ACT") : "LIBRE";
      const zoneShort = match && recordZona(match.rec) ? shortCellText(recordZona(match.rec), 10) : "";
      return `
        <g class="${match ? "hw-port" : ""}" ${match ? `data-hw-port-key="${esc(match.key)}" style="cursor:pointer"` : ""}>
          <title>${match ? esc(recordTooltip(match.key, match.rec)) : `${esc(edfaName)} ${comLabel} · Libre`}</title>
          <rect x="${x}" y="${y + 22}" width="74" height="58" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${sel ? 2 : 1.2}"/>
          <rect x="${x + 25}" y="${y + 27}" width="24" height="14" rx="2" fill="${match ? "#258850" : "#182d3f"}"/>
          <circle cx="${x + 37}" cy="${y + 34}" r="3.2" fill="#07131e"/>
          <text x="${x + 37}" y="${y + 52}" text-anchor="middle" fill="#ecf7f2" font-family="Inter,sans-serif" font-size="9" font-weight="800">${bank}:${pNum}</text>
          <text x="${x + 37}" y="${y + 64}" text-anchor="middle" fill="${match ? "#99e9c7" : "#5e7890"}" font-family="Inter,sans-serif" font-size="7.8" font-weight="700">${esc(shortCellText(sub, 9))}</text>
          <text x="${x + 37}" y="${y + 74}" text-anchor="middle" fill="#f0c36b" font-family="Inter,sans-serif" font-size="6.8">${esc(zoneShort)}</text>
        </g>
      `;
    }).join("");
    return `
      <g>
        <rect x="248" y="${y}" width="676" height="86" rx="7" fill="#0a1624" stroke="#1f354b"/>
        <text x="260" y="${y + 15}" fill="#39c7a1" font-family="Inter,sans-serif" font-size="9.5" font-weight="800">BANCO COM ${bank} · SALIDAS ÓPTICAS (SC/APC VERDE)</text>
        ${ports}
      </g>
    `;
  }).join("");

  return `
    <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Frontal ${esc(edfaName)}">
      <rect width="960" height="540" fill="#060f1a"/>
      <rect x="16" y="16" width="928" height="508" rx="12" fill="#0c1826" stroke="#314c66" stroke-width="2"/>
      <rect x="16" y="16" width="928" height="54" rx="12" fill="#132539"/>
      <circle cx="38" cy="43" r="6" fill="#f0ad55"/>
      <text x="54" y="40" fill="#eef6ff" font-family="Inter,sans-serif" font-size="14" font-weight="800">${esc(edfaName)} · AMPLIFICADOR ÓPTICO (PON IN → COM OUT)</text>
      <text x="54" y="56" fill="#8fa9c2" font-family="Inter,sans-serif" font-size="10">${recs.length} enlaces · ${chasisSet.length} chasis asociados · ${feeders.length} feeders · ${zonas.length} zonas</text>
      <rect x="740" y="25" width="184" height="36" rx="6" fill="#081622" stroke="#2d5b49"/>
      <text x="752" y="40" fill="#39c7a1" font-family="monospace" font-size="9" font-weight="700">OPT: ${recs.length ? "ACTIVO" : "LIBRE"}  ·  WDM: 1550nm</text>
      <text x="752" y="53" fill="#87c2db" font-family="monospace" font-size="8.5">OLT: ${olts.length}  |  CHASIS: ${chasisSet.length}</text>
      <!-- Left PON IN Panel -->
      <rect x="28" y="84" width="198" height="404" rx="8" fill="#091522" stroke="#22405e"/>
      <text x="38" y="102" fill="#52a4ff" font-family="Inter,sans-serif" font-size="9.5" font-weight="800">PON IN · SC/APC AZUL (${recs.length})</text>
      ${ponInputs || `<text x="127" y="240" text-anchor="middle" fill="#6b849e" font-family="Inter,sans-serif" font-size="10">Sin entradas registradas</text>`}
      ${banks}
      <text x="32" y="508" fill="#7c96b0" font-family="Inter,sans-serif" font-size="10">Chasis: ${esc(chasisSet.join(", ") || "—")} · Zonas: ${esc(zonas.slice(0, 4).join(", ") || "Sin zonas")}</text>
    </svg>
  `;
}

function renderChasisHardwareSvg(chasisName) {
  const recs = activeRecordsEntries()
    .filter(([, r]) => norm(r.chasis?.id) === norm(chasisName));
  const edfas = [...new Set(recs.map(([, r]) => r.edfa?.device).filter(isFilled))];
  const odfs = [...new Set(recs.map(([, r]) => r.odf?.id).filter(isFilled))];
  const feeders = [...new Set(recs.map(([, r]) => recordFeeder(r)).filter(isFilled))];
  const zonas = [...new Set(recs.map(([, r]) => recordZona(r)).filter(isFilled))];

  // Group up to 8 splitter modules (1:4)
  const moduleGroups = new Map();
  for (const [k, r] of recs) {
    const out = String(r.chasis?.output || "S2:1");
    const rowMatch = out.match(/S\s*(\d+)/i);
    const modKey = rowMatch ? `S${rowMatch[1]}` : (r.chasis?.tube || "MOD");
    if (!moduleGroups.has(modKey)) moduleGroups.set(modKey, []);
    moduleGroups.get(modKey).push({ key: k, rec: r });
  }
  const modules = [...moduleGroups.entries()].slice(0, 8);
  const displaySlots = modules.length ? modules : [["S2", []], ["S3", []], ["S4", []], ["S5", []]];

  const modsSvg = displaySlots.map(([modName, items], idx) => {
    const y = 94 + idx * 50;
    const sample = items[0]?.rec;
    const ratio = sample?.chasis?.splitter || "1:4";
    const tube = sample?.chasis?.tube || `Tubo ${idx + 1}`;
    const edfaIn = sample?.edfa?.device ? `${sample.edfa.device} ${sample.edfa.com || ""}`.trim() : "Entrada EDFA";
    const outs = Array.from({ length: 4 }, (_, oIdx) => {
      const entry = items[oIdx];
      const ox = 472 + oIdx * 112;
      const sel = entry && state.selectedPortKey === entry.key;
      const st = entry ? computeStatus(entry.rec) : "vacio";
      const bufColor = entry ? colorInfoForLabel(entry.rec.odf?.buffer)?.hex : null;
      const fill = sel ? "#164c63" : st === "completo" ? "#113d34" : st === "incompleto" ? "#453011" : "#0b1724";
      const stroke = sel ? "#45c7e8" : st === "completo" ? "#39c7a1" : st === "incompleto" ? "#f0ad55" : "#22384c";
      const outLabel = entry?.rec?.chasis?.output || `${modName}:${oIdx + 1}`;
      const fLabel = entry ? (recordFeeder(entry.rec) || entry.rec.odf?.id || "—") : "LIBRE";
      const zLabel = entry && recordZona(entry.rec) ? shortCellText(recordZona(entry.rec), 12) : "";
      return `
        <path d="M 412 ${y + 21} C 436 ${y + 21}, 442 ${y + 21}, ${ox} ${y + 21}" stroke="${entry ? "#45c7e8" : "#21364a"}" stroke-width="${entry ? 1.5 : 1}" fill="none" opacity="${entry ? 0.65 : 0.35}"/>
        <g class="${entry ? "hw-port" : ""}" ${entry ? `data-hw-port-key="${esc(entry.key)}" style="cursor:pointer"` : ""}>
          <title>${entry ? esc(recordTooltip(entry.key, entry.rec)) : `${esc(chasisName)} ${outLabel} · Libre`}</title>
          <rect x="${ox}" y="${y + 4}" width="104" height="34" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${sel ? 2 : 1.1}"/>
          <circle cx="${ox + 10}" cy="${y + 14}" r="3.5" fill="${bufColor || "#354c61"}" stroke="#08121e" stroke-width="0.6"/>
          <text x="${ox + 19}" y="${y + 17}" fill="#edf6ff" font-family="Inter,sans-serif" font-size="8.6" font-weight="800">${esc(outLabel)} · ${esc(shortCellText(fLabel, 7))}</text>
          <text x="${ox + 10}" y="${y + 30}" fill="#f0c36b" font-family="Inter,sans-serif" font-size="7.4">${esc(zLabel || (entry ? (entry.rec.odf?.hilo || "Sin zona") : "Disponible"))}</text>
        </g>
      `;
    }).join("");
    return `
      <g>
        <rect x="28" y="${y}" width="904" height="42" rx="6" fill="#091522" stroke="#1f354a"/>
        <rect x="38" y="${y + 6}" width="188" height="30" rx="4" fill="#102135" stroke="#2c4966"/>
        <text x="48" y="${y + 19}" fill="#a48df1" font-family="Inter,sans-serif" font-size="8.8" font-weight="800">IN · ${esc(tube)}</text>
        <text x="48" y="${y + 30}" fill="#93aec7" font-family="Inter,sans-serif" font-size="7.8">${esc(shortCellText(edfaIn, 24))}</text>
        <path d="M 226 ${y + 21} H 268" stroke="#a48df1" stroke-width="1.6"/>
        <rect x="268" y="${y + 6}" width="144" height="30" rx="5" fill="#1a1833" stroke="#a48df1" stroke-width="1.2"/>
        <text x="340" y="${y + 19}" text-anchor="middle" fill="#dfd4ff" font-family="Inter,sans-serif" font-size="9.5" font-weight="800">${esc(modName)} · SPLITTER ${esc(ratio)}</text>
        <text x="340" y="${y + 30}" text-anchor="middle" fill="#9a8ec4" font-family="Inter,sans-serif" font-size="7.5">${items.length} salida${items.length === 1 ? "" : "s"} mapeada${items.length === 1 ? "" : "s"}</text>
        ${outs}
      </g>
    `;
  }).join("");

  return `
    <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Frontal ${esc(chasisName)}">
      <rect width="960" height="540" fill="#060f1a"/>
      <rect x="16" y="16" width="928" height="508" rx="12" fill="#0c1826" stroke="#314c66" stroke-width="2"/>
      <rect x="16" y="16" width="928" height="52" rx="12" fill="#132539"/>
      <circle cx="38" cy="42" r="6" fill="#a48df1"/>
      <text x="54" y="39" fill="#eef6ff" font-family="Inter,sans-serif" font-size="14" font-weight="800">${esc(chasisName)} · DISTRIBUIDOR PASIVO / SPLITTERS</text>
      <text x="54" y="55" fill="#8fa9c2" font-family="Inter,sans-serif" font-size="10">${recs.length} salidas activas · ${edfas.length} EDFAs origen · ${odfs.length} ODFs destino · ${zonas.length} zonas</text>
      <text x="922" y="46" text-anchor="end" fill="#a48df1" font-family="Inter,sans-serif" font-size="10" font-weight="700">IN → SPLITTER → OUT</text>
      ${modsSvg}
      <text x="32" y="510" fill="#7c96b0" font-family="Inter,sans-serif" font-size="10">EDFAs: ${esc(edfas.join(", ") || "—")} · ODFs: ${esc(odfs.join(", ") || "—")} · Feeders: ${esc(feeders.slice(0, 6).join(", ") || "—")}</text>
    </svg>
  `;
}

function renderOdfHardwareSvg(odfName) {
  const recs = activeRecordsEntries()
    .filter(([, r]) => norm(r.odf?.id) === norm(odfName));
  const feeders = [...new Set(recs.map(([, r]) => recordFeeder(r)).filter(isFilled))];
  const zonas = [...new Set(recs.map(([, r]) => recordZona(r)).filter(isFilled))];
  const chasisSet = [...new Set(recs.map(([, r]) => r.chasis?.id).filter(isFilled))];

  const cellMap = new Map();
  for (const [k, r] of recs) {
    const bInfo = colorInfoForLabel(r.odf?.buffer);
    const hInfo = colorInfoForLabel(r.odf?.hilo);
    if (bInfo && hInfo) cellMap.set(`${bInfo.number}-${hInfo.number}`, { key: k, rec: r });
    else if (bInfo) {
      const hMatch = String(r.odf?.hilo || "").match(/\d+/);
      const hNum = hMatch ? Number(hMatch[0]) : 1;
      if (hNum >= 1 && hNum <= 12) cellMap.set(`${bInfo.number}-${hNum}`, { key: k, rec: r });
    }
  }

  const colHeaders = FIBER_COLORS.map((c, idx) => {
    const x = 86 + idx * 70;
    return `
      <rect x="${x}" y="86" width="64" height="22" rx="4" fill="${c.hex}"/>
      <text x="${x + 32}" y="100" text-anchor="middle" fill="${readableInk(c.hex)}" font-family="Inter,sans-serif" font-size="8.6" font-weight="800">B${c.number} ${c.label.slice(0, 3)}</text>
    `;
  }).join("");

  const gridRows = FIBER_COLORS.map((hColor, rIdx) => {
    const y = 114 + rIdx * 31;
    const rowHdr = `
      <rect x="30" y="${y}" width="50" height="26" rx="4" fill="${hColor.hex}"/>
      <text x="55" y="${y + 16}" text-anchor="middle" fill="${readableInk(hColor.hex)}" font-family="Inter,sans-serif" font-size="8.5" font-weight="800">H${hColor.number}</text>
    `;
    const cells = FIBER_COLORS.map((bColor, cIdx) => {
      const x = 86 + cIdx * 70;
      const entry = cellMap.get(`${bColor.number}-${hColor.number}`);
      const sel = entry && state.selectedPortKey === entry.key;
      const st = entry ? computeStatus(entry.rec) : "vacio";
      const fill = sel ? "#174f68" : st === "completo" ? "#113d34" : st === "incompleto" ? "#453011" : "#0b1623";
      const stroke = sel ? "#45c7e8" : st === "completo" ? "#39c7a1" : st === "incompleto" ? "#f0ad55" : "#1d3145";
      const topTxt = entry ? shortCellText(recordFeeder(entry.rec) || entry.rec.chasis?.output || "OK", 9) : "—";
      const botTxt = entry ? shortCellText(recordZona(entry.rec) || entry.key, 10) : "";
      return `
        <g class="${entry ? "hw-port" : ""}" ${entry ? `data-hw-port-key="${esc(entry.key)}" style="cursor:pointer"` : ""}>
          <title>${entry ? esc(recordTooltip(entry.key, entry.rec)) : `${esc(odfName)} · B${bColor.number} ${bColor.label} / H${hColor.number} ${hColor.label} · Libre`}</title>
          <rect x="${x}" y="${y}" width="64" height="26" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="${sel ? 2 : 1}"/>
          <text x="${x + 32}" y="${entry ? y + 11 : y + 16}" text-anchor="middle" fill="${entry ? "#eff8ff" : "#4b6279"}" font-family="Inter,sans-serif" font-size="8" font-weight="800">${esc(topTxt)}</text>
          ${entry ? `<text x="${x + 32}" y="${y + 21}" text-anchor="middle" fill="#f0c36b" font-family="Inter,sans-serif" font-size="6.4">${esc(botTxt)}</text>` : ""}
        </g>
      `;
    }).join("");
    return rowHdr + cells;
  }).join("");

  return `
    <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Frontal ${esc(odfName)}">
      <rect width="960" height="540" fill="#060f1a"/>
      <rect x="16" y="16" width="928" height="508" rx="12" fill="#0c1826" stroke="#314c66" stroke-width="2"/>
      <rect x="16" y="16" width="928" height="52" rx="12" fill="#132539"/>
      <circle cx="38" cy="42" r="6" fill="#39c7a1"/>
      <text x="54" y="39" fill="#eef6ff" font-family="Inter,sans-serif" font-size="14" font-weight="800">${esc(odfName)} · MATRIZ DE 144 FIBRAS (12 BUFFERS × 12 HILOS)</text>
      <text x="54" y="55" fill="#8fa9c2" font-family="Inter,sans-serif" font-size="10">${recs.length} hilos asignados · ${feeders.length} feeders · ${zonas.length} zonas · ${chasisSet.length} chasis</text>
      <text x="922" y="46" text-anchor="end" fill="#39c7a1" font-family="Inter,sans-serif" font-size="10" font-weight="700">ESTÁNDAR TIA-598</text>
      ${colHeaders}
      ${gridRows}
      <text x="32" y="508" fill="#7c96b0" font-family="Inter,sans-serif" font-size="10">Feeders: ${esc(feeders.join(", ") || "—")} · Zonas: ${esc(zonas.slice(0, 5).join(", ") || "Sin zonas")}</text>
    </svg>
  `;
}

function getDefaultHotspotCoords(type, index) {
  if (type === "olt") {
    const slot = Math.floor(index / 16);
    const pon = index % 16;
    return {
      left: 12.4 + slot * 5.32,
      top: 21.1 + pon * 4.16,
      width: 3.7,
      height: 3.3,
    };
  }
  const col = index % 10;
  const row = Math.floor(index / 10);
  return {
    left: 6 + col * 8.9,
    top: 20 + row * 12.5,
    width: 7.8,
    height: 9.5,
  };
}

function renderEquipmentSummaryBar() {
  const bar = $("trace-equip-summary");
  if (!bar) return;
  const name = state.equipInstance || "";
  const recs = activeRecordsEntries()
    .map(([, r]) => r)
    .filter(r => {
      if (state.equipType === "olt") {
        const oltNum = String(name).match(/\d+/)?.[0];
        return (oltNum && String(r.port_key).startsWith(`${oltNum}_`)) || norm(r.olt?.id) === norm(name);
      }
      if (state.equipType === "edfa") return norm(r.edfa?.device) === norm(name);
      if (state.equipType === "chasis") return norm(r.chasis?.id) === norm(name);
      return norm(r.odf?.id) === norm(name);
    });
  const edfas = [...new Set(recs.map(r => r.edfa?.device).filter(isFilled))].sort(naturalCompare);
  const chasis = [...new Set(recs.map(r => r.chasis?.id).filter(isFilled))].sort(naturalCompare);
  const odfs = [...new Set(recs.map(r => r.odf?.id).filter(isFilled))].sort(naturalCompare);
  const feeders = [...new Set(recs.map(recordFeeder).filter(isFilled))].sort(naturalCompare);
  const zonas = [...new Set(recs.map(recordZona).filter(isFilled))].sort(naturalCompare);

  const groups = [];
  if (state.equipType !== "edfa") groups.push({ title: "EDFA ASOCIADOS", items: edfas, kind: "edfa", clickable: true });
  if (state.equipType !== "chasis") groups.push({ title: "CHASIS ASOCIADOS", items: chasis, kind: "chasis", clickable: true });
  if (state.equipType !== "odf") groups.push({ title: "ODF ASOCIADOS", items: odfs, kind: "odf", clickable: true });
  groups.push({ title: "FEEDERS", items: feeders, kind: "feeder", clickable: true });
  groups.push({ title: "ZONAS", items: zonas, kind: "zona", clickable: true, tone: "zone" });

  bar.innerHTML = renderAssocBarHtml(groups);
  bindAssocBarClicks(bar);
}

function renderEquipmentTwoPhase() {
  const phase1 = $("trace-equip-phase1");
  const phase2 = $("trace-equip-phase2");
  if (!phase1 || !phase2) return;

  const type = state.equipType;
  const instance = state.equipInstance || (type === "olt" ? `OLT-${state.selectedOlt}` : type.toUpperCase());
  const customImg = state.calibration.images?.[instance] || state.calibration.images?.[type];

  renderEquipmentSummaryBar();

  if (customImg) {
    phase1.innerHTML = `<img src="${esc(customImg)}" alt="Diagrama frontal ${esc(instance)}" />`;
    phase2.classList.remove("passthrough");
    phase2.classList.toggle("calibrating", state.calibrating);
    const customHotspots = state.calibration.hotspots?.[type] || {};
    const buttons = [];
    if (type === "olt") {
      const oltNum = String(instance).match(/\d+/)?.[0] || state.selectedOlt;
      for (let slot = 1; slot <= 16; slot++) {
        for (let pon = 1; pon <= 16; pon++) {
          const idx = (slot - 1) * 16 + (pon - 1);
          const key = `${oltNum}_${slot}:${pon}`;
          const pos = customHotspots[key] || getDefaultHotspotCoords("olt", idx);
          const st = computeStatus(state.records[key]);
          const selected = state.selectedPortKey === key ? "selected" : "";
          buttons.push(
            `<button type="button" class="trace-hotspot ${st} ${selected}" data-hotspot-key="${esc(key)}"
              style="left:${pos.left}%;top:${pos.top}%;width:${pos.width}%;height:${pos.height}%"
              title="${esc(recordTooltip(key, state.records[key]))}">${slot}:${pon}</button>`
          );
        }
      }
    } else {
      const activeEntries = filteredRecords().slice(0, 60);
      const totalSlots = Math.max(20, activeEntries.length);
      for (let i = 0; i < totalSlots; i++) {
        const entry = activeEntries[i];
        const key = entry ? entry[0] : `${state.selectedOlt}_1:${i + 1}`;
        const rec = entry ? entry[1] : null;
        const label = type === "edfa"
          ? (rec?.edfa?.com || `COM ${i + 1}`)
          : type === "chasis"
            ? (rec?.chasis?.output || `S2:${i + 1}`)
            : (recordFeeder(rec) || `ODF ${i + 1}`);
        const pos = customHotspots[key] || getDefaultHotspotCoords(type, i);
        const st = computeStatus(rec);
        const selected = state.selectedPortKey === key ? "selected" : "";
        buttons.push(
          `<button type="button" class="trace-hotspot ${st} ${selected}" data-hotspot-key="${esc(key)}"
            style="left:${pos.left}%;top:${pos.top}%;width:${pos.width}%;height:${pos.height}%"
            title="${esc(recordTooltip(key, rec))}">${esc(label)}</button>`
        );
      }
    }
    phase2.innerHTML = buttons.join("");
    phase2.querySelectorAll("[data-hotspot-key]").forEach(btn => {
      btn.addEventListener("click", event => {
        event.stopPropagation();
        selectPort(btn.dataset.hotspotKey);
      });
    });
    return;
  }

  // Native authentic hardware SVG rendering per equipment (direct 1:1 port clickability!)
  phase2.innerHTML = "";
  phase2.classList.remove("calibrating");
  phase2.classList.add("passthrough");

  if (type === "olt") phase1.innerHTML = renderOltHardwareSvg(instance);
  else if (type === "edfa") phase1.innerHTML = renderEdfaHardwareSvg(instance);
  else if (type === "chasis") phase1.innerHTML = renderChasisHardwareSvg(instance);
  else phase1.innerHTML = renderOdfHardwareSvg(instance);

  phase1.querySelectorAll("[data-hw-port-key]").forEach(node => {
    node.addEventListener("click", event => {
      event.stopPropagation();
      selectPort(node.dataset.hwPortKey);
    });
  });
}

function renderInspector() {
  const key = state.selectedPortKey;
  const rec = normalizeRecord(key, state.records[key]);
  const st = computeStatus(rec);
  const zona = recordZona(rec);

  $("trace-insp-port-title").textContent = key;
  const badge = $("trace-insp-status-badge");
  badge.className = `trace-status-pill ${st}`;
  badge.textContent = st === "completo" ? "Completo" : st === "incompleto" ? "Incompleto" : "Vacío / N/A";

  const zBadge = $("trace-insp-zone-badge");
  if (zBadge) {
    zBadge.classList.toggle("hidden", !isFilled(zona));
    zBadge.textContent = isFilled(zona) ? zona : "Sin zona";
  }

  // Read mode 4-step cascade
  $("read-olt-val").textContent = `${rec.olt.id || "OLT"} · Slot ${rec.olt.slot} : PON ${rec.olt.pon}`;
  $("read-olt-feeder").textContent = `Feeder: ${rec.olt.feeder || rec.odf.feeder || "N/A"}`;

  $("read-edfa-val").textContent = rec.edfa.device || "Sin amplificador";
  $("read-edfa-com").textContent = `COM: ${rec.edfa.com || "N/A"}`;

  $("read-chasis-val").textContent = rec.chasis.id
    ? `${rec.chasis.id} (${rec.chasis.splitter || "1:4"})`
    : "Sin chasis";
  $("read-chasis-out").textContent = `Salida: ${rec.chasis.output || "N/A"} · ${rec.chasis.tube || "—"}`;

  $("read-odf-val").textContent = rec.odf.id
    ? `${rec.odf.id} · ${rec.odf.feeder || rec.olt.feeder || "Sin feeder"}`
    : (rec.odf.feeder || "Sin ODF");
  $("read-odf-detail").textContent = `Bandeja ${rec.odf.tray || "—"} · Buffer ${rec.odf.buffer || "—"} · Hilo ${rec.odf.hilo || "—"}`;
  if ($("read-odf-zona")) {
    $("read-odf-zona").textContent = `Zona: ${isFilled(zona) ? zona : "Sin asignar"}`;
  }
  $("read-notes-val").textContent = rec.notes || "Sin observaciones.";

  // Toggle quick render buttons availability
  if ($("trace-jump-edfa")) $("trace-jump-edfa").disabled = !isFilled(rec.edfa.device);
  if ($("trace-jump-chasis")) $("trace-jump-chasis").disabled = !isFilled(rec.chasis.id);
  if ($("trace-jump-odf")) $("trace-jump-odf").disabled = !isFilled(rec.odf.id);

  // Edit mode form population
  const form = $("trace-insp-form");
  form.olt_id.value = rec.olt.id || "";
  form.olt_feeder.value = rec.olt.feeder || "";
  form.olt_slot.value = rec.olt.slot || "";
  form.olt_pon.value = rec.olt.pon || "";
  form.edfa_device.value = rec.edfa.device || "";
  form.edfa_com.value = rec.edfa.com || "";
  form.chasis_id.value = rec.chasis.id || "";
  form.chasis_splitter.value = rec.chasis.splitter || "";
  form.chasis_output.value = rec.chasis.output || "";
  form.chasis_tube.value = rec.chasis.tube || "";
  form.odf_id.value = rec.odf.id || "";
  form.odf_tray.value = rec.odf.tray || "";
  form.odf_buffer.value = rec.odf.buffer || "";
  form.odf_hilo.value = rec.odf.hilo || "";
  form.odf_feeder.value = rec.odf.feeder || "";
  if (form.odf_zona) form.odf_zona.value = rec.odf.zona || "";
  form.status.value = state.records[key]?.status && state.records[key].status !== computeStatus({ ...rec, status: "" })
    ? state.records[key].status
    : "";
  form.notes.value = rec.notes || "";

  const isEdit = state.inspectorMode === "edit";
  $("trace-insp-read").classList.toggle("hidden", isEdit);
  form.classList.toggle("hidden", !isEdit);
  $("trace-mode-read").classList.toggle("active", !isEdit);
  $("trace-mode-edit").classList.toggle("active", isEdit);
}

function renderAll() {
  syncDatalistsAndFilters();
  updateKpis();
  renderOltMatrix();
  renderEdfaTable();
  renderChasisTable();
  renderFeederTable();
  renderEquipmentTwoPhase();
  renderInspector();
}

function switchTraceTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll("[data-trace-tab]").forEach(b => {
    b.classList.toggle("active", b.dataset.traceTab === tabName);
  });
  ["olt", "edfa", "chasis", "feeder", "equipos"].forEach(tab => {
    $(`trace-panel-${tab}`)?.classList.toggle("hidden", tab !== tabName);
  });
  if (tabName === "equipos") renderEquipmentTwoPhase();
  else if (tabName === "edfa") renderEdfaTable();
  else if (tabName === "chasis") renderChasisTable();
  else if (tabName === "feeder") renderFeederTable();
  else renderOltMatrix();
}

function jumpToEquipmentView(type, instanceName) {
  state.equipType = type;
  state.equipInstance = instanceName;
  if ($("trace-equip-type")) $("trace-equip-type").value = type;
  syncEquipmentInstanceSelector();
  if ($("trace-equip-instance") && instanceName) {
    if (![...$("trace-equip-instance").options].some(o => o.value === instanceName)) {
      const opt = document.createElement("option");
      opt.value = instanceName;
      opt.textContent = instanceName;
      $("trace-equip-instance").appendChild(opt);
    }
    $("trace-equip-instance").value = instanceName;
  }
  switchTraceTab("equipos");
}

function selectPort(portKey) {
  state.selectedPortKey = portKey;
  const [oltPart] = String(portKey).split("_");
  if (oltPart && $("trace-olt-selector")) {
    state.selectedOlt = oltPart;
    if ([...$("trace-olt-selector").options].some(o => o.value === oltPart)) {
      $("trace-olt-selector").value = oltPart;
    }
  }
  renderAll();
}

function stepAdjacentPort(delta) {
  const [oltPart, slotPon = "1:1"] = state.selectedPortKey.split("_");
  const [slotStr, ponStr] = slotPon.split(":");
  const slot = Math.max(1, Math.min(16, Number(slotStr) || 1));
  const pon = Math.max(1, Math.min(16, Number(ponStr) || 1));
  let idx = (slot - 1) * 16 + (pon - 1) + delta;
  if (idx < 0) idx = 255;
  if (idx > 255) idx = 0;
  const nextSlot = Math.floor(idx / 16) + 1;
  const nextPon = (idx % 16) + 1;
  selectPort(`${oltPart || state.selectedOlt}_${nextSlot}:${nextPon}`);
}

async function persistPort(portKey, payload) {
  const normalized = normalizeRecord(portKey, payload);
  state.records[portKey] = normalized;
  state.previousRecordSnapshot = structuredClone(normalized);
  saveLocalCache();
  emitUpdated();
  renderAll();
  if (state.projectId) {
    try {
      const saved = await upsertTraceabilityRoute(state.projectId, portKey, payload);
      state.records[portKey] = normalizeRecord(portKey, saved);
      saveLocalCache();
      emitUpdated();
      renderAll();
    } catch (err) {
      toast(`Guardado localmente (API: ${err.message})`);
      return;
    }
  }
  toast(`Puerto ${portKey} guardado.`);
}

async function clearPort(portKey) {
  delete state.records[portKey];
  saveLocalCache();
  emitUpdated();
  renderAll();
  if (state.projectId) {
    try {
      await deleteTraceabilityRoute(state.projectId, portKey);
    } catch {
      // Local state already cleared.
    }
  }
  toast(`Puerto ${portKey} marcado como N/A.`);
}

function buildHubCastillitoDemo() {
  const demo = {};
  const olts = ["2", "3", "5", "10", "12"];
  let idx = 0;
  for (const olt of olts) {
    for (let slot = 1; slot <= 4; slot++) {
      for (let pon = 1; pon <= 8; pon++) {
        idx++;
        const key = `${olt}_${slot}:${pon}`;
        const feeder = HUB_CASTILLITO_FEEDERS[idx % HUB_CASTILLITO_FEEDERS.length];
        const zona = FEEDER_DEFAULT_ZONES[feeder] || `Zona ${feeder}`;
        const edfaNum = ((idx - 1) % 20) + 1;
        const comY = ((idx - 1) % 4) + 1;
        const comZ = ((idx - 1) % 8) + 1;
        const chasisNum = ((idx - 1) % 10) + 1;
        const sRow = ((idx - 1) % 15) + 2;
        const sOut = ((idx - 1) % 4) + 1;
        const odfNum = ((idx - 1) % 8) + 1;
        const isIncomplete = idx % 7 === 0;
        demo[key] = {
          olt: { id: `OLT-${olt}`, slot: String(slot), pon: String(pon), feeder },
          edfa: { device: `EDFA ${edfaNum}`, com: `COM ${comY}:${comZ}` },
          chasis: {
            id: isIncomplete ? "" : `CHASIS ${chasisNum}`,
            splitter: isIncomplete ? "" : "1:4",
            output: isIncomplete ? "" : `S${sRow}:${sOut}`,
            tube: isIncomplete ? "" : `Tubo ${((idx - 1) % 6) + 1}`,
          },
          odf: {
            id: isIncomplete ? "" : `ODF ${odfNum}`,
            tray: isIncomplete ? "" : `B${((idx - 1) % 4) + 1}`,
            buffer: isIncomplete ? "" : BUFFER_COLORS[(idx - 1) % BUFFER_COLORS.length],
            hilo: isIncomplete ? "" : `Hilo ${((idx - 1) % 12) + 1}`,
            feeder: isIncomplete ? "" : feeder,
            zona: isIncomplete ? "" : zona,
          },
          notes: isIncomplete ? "Dato pendiente de verificación en campo" : `Enlace verificado · ${zona}`,
        };
      }
    }
  }
  return demo;
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function exportTraceabilityCsv() {
  const headers = [
    "PortKey", "Estado", "OLT", "Slot", "PON", "FeederOLT",
    "EDFA", "COM", "Chasis", "Splitter", "SalidaChasis", "Tubo",
    "ODF", "Bandeja", "Buffer", "Hilo", "FeederFinal", "Zona", "Notas",
  ];
  const rows = activeRecordsEntries().map(([key, rec]) => [
    key, computeStatus(rec),
    rec.olt?.id || "", rec.olt?.slot || "", rec.olt?.pon || "", rec.olt?.feeder || "",
    rec.edfa?.device || "", rec.edfa?.com || "",
    rec.chasis?.id || "", rec.chasis?.splitter || "", rec.chasis?.output || "", rec.chasis?.tube || "",
    rec.odf?.id || "", rec.odf?.tray || "", rec.odf?.buffer || "", rec.odf?.hilo || "",
    rec.odf?.feeder || "", rec.odf?.zona || "", rec.notes || "",
  ]);
  const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `trazabilidad-ftth-zonas-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  toast(`CSV exportado con ${rows.length} hilos y zonas.`);
}

async function loadWorkspaceData() {
  state.projectId = $("noc-selector")?.value || "";
  const cached = loadLocalCache();
  if (cached) {
    state.records = {};
    for (const [k, v] of Object.entries(cached.records || {})) {
      state.records[k] = normalizeRecord(k, v);
    }
    state.calibration = cached.calibration || { images: {}, hotspots: {} };
  }
  if (state.projectId) {
    try {
      const data = await fetchTraceability(state.projectId);
      const normalized = {};
      for (const [k, v] of Object.entries(data.records || {})) {
        normalized[k] = normalizeRecord(k, v);
      }
      state.records = normalized;
      if (data.calibration && Object.keys(data.calibration).length) {
        state.calibration = {
          images: data.calibration.images || {},
          hotspots: data.calibration.hotspots || {},
        };
      }
      saveLocalCache();
    } catch {
      // Fallback to localStorage cache if backend is offline.
    }
  }
  state.loaded = true;
  emitUpdated();
  renderAll();
}

function bindEvents() {
  window.addEventListener("ftth-traceability-open", () => {
    loadWorkspaceData();
  });

  window.addEventListener("ftth-traceability-select-port", async event => {
    const { portKey, mode, tab, equipType, equipInstance } = event.detail || {};
    if (!state.loaded) await loadWorkspaceData();
    if (mode === "edit" || mode === "read") state.inspectorMode = mode;
    if (portKey) selectPort(portKey);
    if (equipType && equipInstance) {
      jumpToEquipmentView(equipType, equipInstance);
    } else if (tab) {
      switchTraceTab(tab);
    }
  });

  window.addEventListener("ftth-traceability-select-equipment", async event => {
    const { equipType, equipInstance } = event.detail || {};
    if (!state.loaded) await loadWorkspaceData();
    if (equipType) jumpToEquipmentView(equipType, equipInstance || "");
  });

  $("noc-selector")?.addEventListener("change", () => {
    if (!$("traceability-workspace")?.classList.contains("hidden")) {
      loadWorkspaceData();
    }
  });

  // Sub-tabs
  document.querySelectorAll("[data-trace-tab]").forEach(btn => {
    btn.addEventListener("click", () => switchTraceTab(btn.dataset.traceTab));
  });

  // OLT selector, label display mode & Matrix status filters
  $("trace-olt-selector")?.addEventListener("change", e => {
    state.selectedOlt = e.target.value;
    if (state.equipType === "olt") {
      state.equipInstance = `OLT-${state.selectedOlt}`;
      syncEquipmentInstanceSelector();
    }
    updateKpis();
    renderOltMatrix();
    renderEquipmentTwoPhase();
  });

  $("trace-matrix-display")?.addEventListener("change", e => {
    state.matrixDisplay = e.target.value;
    renderOltMatrix();
  });

  document.querySelectorAll("[data-trace-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.matrixFilter = btn.dataset.traceFilter;
      document.querySelectorAll("[data-trace-filter]").forEach(b => b.classList.toggle("active", b === btn));
      renderOltMatrix();
    });
  });

  // Mapping tab filters
  $("trace-edfa-filter-device")?.addEventListener("change", e => { state.edfaFilters.device = e.target.value; renderEdfaTable(); });
  $("trace-edfa-filter-feeder")?.addEventListener("change", e => { state.edfaFilters.feeder = e.target.value; renderEdfaTable(); });
  $("trace-edfa-filter-zona")?.addEventListener("change", e => { state.edfaFilters.zona = e.target.value; renderEdfaTable(); });

  $("trace-chasis-filter-id")?.addEventListener("change", e => { state.chasisFilters.id = e.target.value; renderChasisTable(); });
  $("trace-chasis-filter-buffer")?.addEventListener("change", e => { state.chasisFilters.buffer = e.target.value; renderChasisTable(); });
  $("trace-chasis-filter-feeder")?.addEventListener("change", e => { state.chasisFilters.feeder = e.target.value; renderChasisTable(); });
  $("trace-chasis-filter-zona")?.addEventListener("change", e => { state.chasisFilters.zona = e.target.value; renderChasisTable(); });

  $("trace-feeder-filter-name")?.addEventListener("change", e => { state.feederFilters.name = e.target.value; renderFeederTable(); });
  $("trace-feeder-filter-odf")?.addEventListener("change", e => { state.feederFilters.odf = e.target.value; renderFeederTable(); });
  $("trace-feeder-filter-zona")?.addEventListener("change", e => { state.feederFilters.zona = e.target.value; renderFeederTable(); });

  // Bulk zone assignment by feeder
  $("trace-bulk-zona-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const feeder = $("trace-bulk-zona-feeder")?.value?.trim();
    const zona = $("trace-bulk-zona-input")?.value?.trim();
    if (!feeder || !zona) return;
    const targets = Object.entries(state.records).filter(([, rec]) => norm(recordFeeder(rec)) === norm(feeder));
    if (!targets.length) {
      toast(`No hay hilos registrados para el Feeder ${feeder}.`);
      return;
    }
    const patchPayload = {};
    for (const [key, rec] of targets) {
      const updated = normalizeRecord(key, {
        ...rec,
        odf: { ...rec.odf, zona },
      });
      state.records[key] = updated;
      patchPayload[key] = updated;
    }
    saveLocalCache();
    emitUpdated();
    renderAll();
    $("trace-bulk-zona-input").value = "";
    if (state.projectId) {
      try {
        await bulkUpsertTraceability(state.projectId, patchPayload, false);
      } catch (err) {
        toast(`Zona aplicada localmente (${targets.length} hilos · API: ${err.message})`);
        return;
      }
    }
    toast(`Zona «${zona}» aplicada a ${targets.length} hilos de ${feeder}.`);
  });

  // Debounced global search (180 ms)
  let searchTimer = null;
  $("trace-global-search")?.addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.searchQuery = e.target.value || "";
      renderOltMatrix();
      renderEdfaTable();
      renderChasisTable();
      renderFeederTable();
    }, 180);
  });

  // Inspector mode & actions
  $("trace-mode-read")?.addEventListener("click", () => {
    state.inspectorMode = "read";
    renderInspector();
  });
  $("trace-mode-edit")?.addEventListener("click", () => {
    state.inspectorMode = "edit";
    renderInspector();
  });
  $("trace-prev-port")?.addEventListener("click", () => stepAdjacentPort(-1));
  $("trace-next-port")?.addEventListener("click", () => stepAdjacentPort(1));

  $("trace-jump-edfa")?.addEventListener("click", () => {
    const rec = state.records[state.selectedPortKey];
    if (isFilled(rec?.edfa?.device)) jumpToEquipmentView("edfa", rec.edfa.device);
  });
  $("trace-jump-chasis")?.addEventListener("click", () => {
    const rec = state.records[state.selectedPortKey];
    if (isFilled(rec?.chasis?.id)) jumpToEquipmentView("chasis", rec.chasis.id);
  });
  $("trace-jump-odf")?.addEventListener("click", () => {
    const rec = state.records[state.selectedPortKey];
    if (isFilled(rec?.odf?.id)) jumpToEquipmentView("odf", rec.odf.id);
  });
  $("trace-jump-panel")?.addEventListener("click", () => {
    const rec = normalizeRecord(state.selectedPortKey, state.records[state.selectedPortKey]);
    window.dispatchEvent(new CustomEvent("ftth-panel-select-equipment", {
      detail: { externalId: rec.olt?.id, layer: "OLT" },
    }));
  });

  $("trace-copy-prev")?.addEventListener("click", () => {
    if (!state.previousRecordSnapshot) {
      toast("Primero guarda o edita un puerto para copiar sus valores.");
      return;
    }
    state.inspectorMode = "edit";
    const snap = state.previousRecordSnapshot;
    const form = $("trace-insp-form");
    form.olt_feeder.value = snap.olt?.feeder || "";
    form.edfa_device.value = snap.edfa?.device || "";
    form.edfa_com.value = snap.edfa?.com || "";
    form.chasis_id.value = snap.chasis?.id || "";
    form.chasis_splitter.value = snap.chasis?.splitter || "";
    form.chasis_output.value = snap.chasis?.output || "";
    form.chasis_tube.value = snap.chasis?.tube || "";
    form.odf_id.value = snap.odf?.id || "";
    form.odf_tray.value = snap.odf?.tray || "";
    form.odf_buffer.value = snap.odf?.buffer || "";
    form.odf_hilo.value = snap.odf?.hilo || "";
    form.odf_feeder.value = snap.odf?.feeder || "";
    if (form.odf_zona) form.odf_zona.value = snap.odf?.zona || "";
    form.notes.value = snap.notes || "";
    $("trace-insp-read").classList.add("hidden");
    form.classList.remove("hidden");
    $("trace-mode-read").classList.remove("active");
    $("trace-mode-edit").classList.add("active");
    toast("Valores del registro anterior copiados (incluye zona).");
  });

  $("trace-clear-port")?.addEventListener("click", () => clearPort(state.selectedPortKey));

  $("trace-insp-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const form = e.target;
    const payload = {
      olt: {
        id: form.olt_id.value.trim(),
        slot: form.olt_slot.value.trim(),
        pon: form.olt_pon.value.trim(),
        feeder: form.olt_feeder.value.trim(),
      },
      edfa: {
        device: form.edfa_device.value.trim(),
        com: form.edfa_com.value.trim(),
      },
      chasis: {
        id: form.chasis_id.value.trim(),
        splitter: form.chasis_splitter.value.trim(),
        output: form.chasis_output.value.trim(),
        tube: form.chasis_tube.value.trim(),
      },
      odf: {
        id: form.odf_id.value.trim(),
        tray: form.odf_tray.value.trim(),
        buffer: form.odf_buffer.value.trim(),
        hilo: form.odf_hilo.value.trim(),
        feeder: form.odf_feeder.value.trim(),
        zona: form.odf_zona ? form.odf_zona.value.trim() : "",
      },
      status: form.status.value || null,
      notes: form.notes.value.trim(),
    };
    await persistPort(state.selectedPortKey, payload);
  });

  // Data management buttons
  $("trace-sync-topo-btn")?.addEventListener("click", async () => {
    if (!state.projectId) {
      toast("Selecciona un NOC activo primero.");
      return;
    }
    try {
      const res = await syncTraceabilityFromTopology(state.projectId);
      const normalized = {};
      for (const [k, v] of Object.entries(res.records || {})) normalized[k] = normalizeRecord(k, v);
      state.records = normalized;
      saveLocalCache();
      emitUpdated();
      renderAll();
      toast(`Sincronizados ${res.synced_count} puertos desde el panel del hub.`);
    } catch (err) {
      toast(`Error al sincronizar: ${err.message}`);
    }
  });

  $("trace-demo-btn")?.addEventListener("click", async () => {
    const demo = buildHubCastillitoDemo();
    const normalized = {};
    for (const [k, v] of Object.entries(demo)) normalized[k] = normalizeRecord(k, v);
    state.records = { ...state.records, ...normalized };
    saveLocalCache();
    emitUpdated();
    renderAll();
    if (state.projectId) {
      try {
        await bulkUpsertTraceability(state.projectId, demo, false);
      } catch {
        // Already saved in localStorage.
      }
    }
    toast("Demo Hub Castillito cargada con zonas por hilo.");
  });

  $("trace-reset-btn")?.addEventListener("click", async () => {
    const ok = await confirmAction({
      title: "Reiniciar base de trazabilidad",
      message: "Se borrarán todos los registros de rutas y zonas manuales de este NOC. ¿Deseas continuar?",
      confirmLabel: "Reiniciar DB",
    });
    if (!ok) return;
    state.records = {};
    saveLocalCache();
    emitUpdated();
    renderAll();
    if (state.projectId) {
      try {
        await bulkUpsertTraceability(state.projectId, {}, true);
      } catch {
        // Already cleared locally.
      }
    }
    toast("Base de trazabilidad reiniciada.");
  });

  $("trace-export-csv-btn")?.addEventListener("click", exportTraceabilityCsv);

  $("trace-export-json-btn")?.addEventListener("click", () => {
    const payload = {
      exported_at: new Date().toISOString(),
      hub: "Hub Castillito",
      records: state.records,
      calibration: state.calibration,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trazabilidad-ftth-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast("Respaldo JSON exportado.");
  });

  $("trace-import-json")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const rawRecords = parsed.records && typeof parsed.records === "object" ? parsed.records : parsed;
      const normalized = {};
      for (const [k, v] of Object.entries(rawRecords)) {
        if (v && typeof v === "object") normalized[k] = normalizeRecord(k, v);
      }
      state.records = normalized;
      if (parsed.calibration) state.calibration = parsed.calibration;
      saveLocalCache();
      emitUpdated();
      renderAll();
      if (state.projectId) {
        await bulkUpsertTraceability(state.projectId, rawRecords, true);
        if (parsed.calibration) await saveEquipmentCalibration(state.projectId, state.calibration);
      }
      toast(`Importados ${Object.keys(normalized).length} registros JSON.`);
    } catch (err) {
      toast(`Error al importar JSON: ${err.message}`);
    } finally {
      e.target.value = "";
    }
  });

  // Equipment Rendering & Calibration
  $("trace-equip-type")?.addEventListener("change", e => {
    state.equipType = e.target.value;
    state.equipInstance = "";
    syncEquipmentInstanceSelector();
    renderEquipmentTwoPhase();
  });

  $("trace-equip-instance")?.addEventListener("change", e => {
    state.equipInstance = e.target.value;
    if (state.equipType === "olt") {
      const num = String(state.equipInstance).match(/\d+/)?.[0];
      if (num) {
        state.selectedOlt = num;
        if ($("trace-olt-selector")) $("trace-olt-selector").value = num;
        updateKpis();
        renderOltMatrix();
      }
    }
    renderEquipmentTwoPhase();
  });

  $("trace-open-in-panel")?.addEventListener("click", () => {
    const layerMap = { olt: "OLT", edfa: "EDFA", chasis: "CHASIS", odf: "ODF" };
    window.dispatchEvent(new CustomEvent("ftth-panel-select-equipment", {
      detail: {
        externalId: state.equipInstance,
        layer: layerMap[state.equipType] || "OLT",
      },
    }));
  });

  $("trace-equip-img-input")?.addEventListener("change", e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.calibration.images = state.calibration.images || {};
      const targetKey = state.equipInstance || state.equipType;
      state.calibration.images[targetKey] = reader.result;
      saveLocalCache();
      renderEquipmentTwoPhase();
      toast(`Imagen cargada para ${targetKey}.`);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  $("trace-equip-img-reset")?.addEventListener("click", () => {
    if (state.calibration.images) {
      delete state.calibration.images[state.equipInstance];
      delete state.calibration.images[state.equipType];
    }
    saveLocalCache();
    renderEquipmentTwoPhase();
    toast("Frontal SVG interactivo restaurado.");
  });

  $("trace-calib-toggle")?.addEventListener("click", () => {
    state.calibrating = !state.calibrating;
    $("trace-calib-toggle").setAttribute("aria-pressed", String(state.calibrating));
    $("trace-calib-save").classList.toggle("hidden", !state.calibrating);
    $("trace-calib-hint").classList.toggle("hidden", !state.calibrating);
    renderEquipmentTwoPhase();
  });

  $("trace-equip-phase2")?.addEventListener("click", e => {
    if (!state.calibrating) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
    state.calibration.hotspots = state.calibration.hotspots || {};
    state.calibration.hotspots[state.equipType] = state.calibration.hotspots[state.equipType] || {};
    const current = state.calibration.hotspots[state.equipType][state.selectedPortKey] || { width: 4.8, height: 4.0 };
    state.calibration.hotspots[state.equipType][state.selectedPortKey] = {
      left: Number((xPct - current.width / 2).toFixed(2)),
      top: Number((yPct - current.height / 2).toFixed(2)),
      width: current.width,
      height: current.height,
    };
    saveLocalCache();
    renderEquipmentTwoPhase();
  });

  $("trace-calib-save")?.addEventListener("click", async () => {
    saveLocalCache();
    if (state.projectId) {
      try {
        await saveEquipmentCalibration(state.projectId, state.calibration);
      } catch (err) {
        toast(`Calibración guardada localmente (API: ${err.message})`);
        return;
      }
    }
    toast("Calibración de equipos guardada.");
  });
}

bindEvents();
