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
  searchQuery: "",
  selectedPortKey: "2_1:1",
  inspectorMode: "read",
  previousRecordSnapshot: null,
  equipType: "olt",
  calibrating: false,
  loaded: false,
};

const HUB_CASTILLITO_FEEDERS = [
  "SD01", "SD02", "SD03", "SD04", "SD05", "SD06",
  "ISA01", "ISA02", "ISA03", "VAL15", "CAS01", "CS01",
  "GSD02", "GSD03", "GISA03",
];
const BUFFER_COLORS = ["Azul", "Naranja", "Verde", "Marrón", "Gris", "Blanco", "Rojo", "Negro", "Amarillo", "Mora", "Rosa", "Agua"];

function storageKey() {
  return `ftth-traceability:${state.projectId || "default"}`;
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
  const [oltPart, slotPon = "1:1"] = portKey.split("_");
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
    },
    status: raw.status || "",
    notes: raw.notes || "",
  };
  rec.status = computeStatus(rec);
  return rec;
}

function matchesSearch(portKey, rec) {
  const q = state.searchQuery.trim().toLowerCase();
  if (!q) return true;
  if (!rec) return portKey.toLowerCase().includes(q);
  const blob = [
    portKey,
    rec.olt?.id, rec.olt?.slot, rec.olt?.pon, rec.olt?.feeder,
    rec.edfa?.device, rec.edfa?.com,
    rec.chasis?.id, rec.chasis?.splitter, rec.chasis?.output, rec.chasis?.tube,
    rec.odf?.id, rec.odf?.tray, rec.odf?.buffer, rec.odf?.hilo, rec.odf?.feeder,
    rec.notes,
  ].filter(Boolean).join(" ").toLowerCase();
  return blob.includes(q);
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
  $("trace-kpi-inuse").textContent = String(inUseTotal);
  $("trace-kpi-complete").textContent = String(complete);
  $("trace-kpi-incomplete").textContent = String(incomplete);
  $("trace-kpi-empty").textContent = String(empty);
}

function renderOltMatrix() {
  const header = $("trace-olt-header");
  const body = $("trace-olt-body");
  if (!header || !body) return;

  const ths = ["<th>Slot \\ PON</th>"];
  for (let pon = 1; pon <= 16; pon++) ths.push(`<th>P${pon}</th>`);
  header.innerHTML = ths.join("");

  const rows = [];
  for (let slot = 1; slot <= 16; slot++) {
    const cells = [`<td class="row-hdr">S${slot}</td>`];
    for (let pon = 1; pon <= 16; pon++) {
      const key = `${state.selectedOlt}_${slot}:${pon}`;
      const rec = state.records[key];
      const st = computeStatus(rec);
      const filterDim = state.matrixFilter !== "all" && st !== state.matrixFilter;
      const searchDim = state.searchQuery.trim() && !matchesSearch(key, rec);
      const dimmed = filterDim || searchDim ? "dimmed" : "";
      const selected = state.selectedPortKey === key ? "selected" : "";
      const feederTag = rec?.odf?.feeder || rec?.olt?.feeder || "";
      const title = feederTag ? `${key} · ${feederTag}` : key;
      cells.push(
        `<td class="trace-cell ${st} ${dimmed} ${selected}" data-port-key="${key}" title="${title}">${slot}:${pon}</td>`
      );
    }
    rows.push(`<tr>${cells.join("")}</tr>`);
  }
  body.innerHTML = rows.join("");
  body.querySelectorAll("[data-port-key]").forEach(cell => {
    cell.addEventListener("click", () => selectPort(cell.dataset.portKey));
  });
}

function filteredRecords() {
  return Object.entries(state.records)
    .filter(([key, rec]) => computeStatus(rec) !== "vacio" && matchesSearch(key, rec))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
}

function statusPillHtml(st) {
  const label = st === "completo" ? "Completo" : st === "incompleto" ? "Incompleto" : "Vacío";
  return `<span class="trace-status-pill ${st}">${label}</span>`;
}

function renderEdfaTable() {
  const body = $("trace-edfa-body");
  if (!body) return;
  const rows = filteredRecords();
  $("trace-edfa-count").textContent = `${rows.length} registros`;
  body.innerHTML = rows.length
    ? rows.map(([key, rec]) => `
      <tr class="trace-table-row" data-port-key="${key}">
        <td><strong>${key}</strong></td>
        <td>${rec.olt?.feeder || rec.odf?.feeder || "N/A"}</td>
        <td>${rec.edfa?.device || "N/A"}</td>
        <td>${rec.edfa?.com || "N/A"}</td>
        <td>${statusPillHtml(computeStatus(rec))}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="5" class="muted">No hay registros EDFA que coincidan con la búsqueda.</td></tr>`;
  body.querySelectorAll("[data-port-key]").forEach(tr => {
    tr.addEventListener("click", () => selectPort(tr.dataset.portKey));
  });
}

function renderChasisTable() {
  const body = $("trace-chasis-body");
  if (!body) return;
  const rows = filteredRecords();
  $("trace-chasis-count").textContent = `${rows.length} registros`;
  body.innerHTML = rows.length
    ? rows.map(([key, rec]) => `
      <tr class="trace-table-row" data-port-key="${key}">
        <td>${statusPillHtml(computeStatus(rec))}</td>
        <td>${rec.edfa?.device || "N/A"} ${rec.edfa?.com || ""}</td>
        <td>${rec.chasis?.id || "N/A"} (${rec.chasis?.splitter || "—"})</td>
        <td>${rec.chasis?.output || "N/A"} · ${rec.chasis?.tube || "—"}</td>
        <td>${rec.odf?.id || "N/A"} ${rec.odf?.hilo || ""}</td>
        <td><strong>${key}</strong></td>
      </tr>
    `).join("")
    : `<tr><td colspan="6" class="muted">No hay registros de Chasis que coincidan con la búsqueda.</td></tr>`;
  body.querySelectorAll("[data-port-key]").forEach(tr => {
    tr.addEventListener("click", () => selectPort(tr.dataset.portKey));
  });
}

function renderFeederTable() {
  const body = $("trace-feeder-body");
  if (!body) return;
  const rows = filteredRecords().sort(([, a], [, b]) => {
    const fa = a.odf?.feeder || a.olt?.feeder || "ZZZ";
    const fb = b.odf?.feeder || b.olt?.feeder || "ZZZ";
    return fa.localeCompare(fb);
  });
  $("trace-feeder-count").textContent = `${rows.length} registros`;
  body.innerHTML = rows.length
    ? rows.map(([key, rec]) => `
      <tr class="trace-table-row" data-port-key="${key}">
        <td><strong>${rec.odf?.feeder || rec.olt?.feeder || "Sin Feeder"}</strong> · ${rec.odf?.id || "N/A"}</td>
        <td>${rec.odf?.tray || "—"} / ${rec.odf?.buffer || "—"} / ${rec.odf?.hilo || "—"}</td>
        <td>${rec.chasis?.id || "N/A"} ${rec.chasis?.output || ""}</td>
        <td>${rec.edfa?.device || "N/A"} ${rec.edfa?.com || ""}</td>
        <td>${key}</td>
        <td>${statusPillHtml(computeStatus(rec))}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="6" class="muted">No hay registros de Feeder que coincidan con la búsqueda.</td></tr>`;
  body.querySelectorAll("[data-port-key]").forEach(tr => {
    tr.addEventListener("click", () => selectPort(tr.dataset.portKey));
  });
}

function defaultEquipmentSvg(type) {
  const titles = {
    olt: `OLT-${state.selectedOlt} · FRONTAL DE ACCESO (16 SLOTS × 16 PON)`,
    edfa: "EDFA 1–20 · AMPLIFICADORES ÓPTICOS (PON IN → COM OUT)",
    chasis: "CHASIS / SA 02 · SPLITTERS 1:4 (S2:1 – S16:4)",
    odf: "ODF 1–8 · MATRIZ DE DISTRIBUCIÓN (BANDEJAS E HILOS)",
  };
  return `
    <svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${titles[type]}">
      <rect x="0" y="0" width="960" height="540" fill="#08121e"/>
      <rect x="24" y="20" width="912" height="500" rx="14" fill="#0f1d2e" stroke="#2b4258" stroke-width="2"/>
      <rect x="24" y="20" width="912" height="44" rx="14" fill="#13253a"/>
      <text x="44" y="48" fill="#45c7e8" font-family="Inter, sans-serif" font-size="14" font-weight="700">${titles[type]}</text>
      <text x="916" y="48" text-anchor="end" fill="#8da1b5" font-family="Inter, sans-serif" font-size="11">FASE 1: DIAGRAMA BASE · FASE 2: PUERTOS</text>
      <rect x="44" y="84" width="872" height="416" rx="8" fill="#07111f" stroke="#1d3043"/>
    </svg>
  `;
}

function getDefaultHotspotCoords(type, index) {
  if (type === "olt") {
    const slot = Math.floor(index / 16);
    const pon = index % 16;
    return {
      left: 6 + slot * 5.55,
      top: 18 + pon * 4.7,
      width: 4.8,
      height: 4.0,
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

function renderEquipmentTwoPhase() {
  const phase1 = $("trace-equip-phase1");
  const phase2 = $("trace-equip-phase2");
  if (!phase1 || !phase2) return;

  const type = state.equipType;
  const customImg = state.calibration.images?.[type];

  // Phase 1: Render equipment image or base SVG diagram first
  if (customImg) {
    phase1.innerHTML = `<img src="${customImg}" alt="Diagrama frontal ${type.toUpperCase()}" />`;
  } else {
    phase1.innerHTML = defaultEquipmentSvg(type);
  }

  // Phase 2: Overlay interactive percentage-positioned hotspots
  phase2.classList.toggle("calibrating", state.calibrating);
  const customHotspots = state.calibration.hotspots?.[type] || {};
  const buttons = [];

  if (type === "olt") {
    for (let slot = 1; slot <= 16; slot++) {
      for (let pon = 1; pon <= 16; pon++) {
        const idx = (slot - 1) * 16 + (pon - 1);
        const key = `${state.selectedOlt}_${slot}:${pon}`;
        const pos = customHotspots[key] || getDefaultHotspotCoords("olt", idx);
        const st = computeStatus(state.records[key]);
        const selected = state.selectedPortKey === key ? "selected" : "";
        buttons.push(
          `<button type="button" class="trace-hotspot ${st} ${selected}" data-hotspot-key="${key}"
            style="left:${pos.left}%;top:${pos.top}%;width:${pos.width}%;height:${pos.height}%"
            title="${key}">${slot}:${pon}</button>`
        );
      }
    }
  } else {
    const activeEntries = Object.entries(state.records)
      .filter(([, rec]) => computeStatus(rec) !== "vacio")
      .slice(0, 60);
    const totalSlots = Math.max(20, activeEntries.length);
    for (let i = 0; i < totalSlots; i++) {
      const entry = activeEntries[i];
      const key = entry ? entry[0] : `${state.selectedOlt}_1:${i + 1}`;
      const rec = entry ? entry[1] : null;
      const label = type === "edfa"
        ? (rec?.edfa?.com || `COM ${i + 1}`)
        : type === "chasis"
          ? (rec?.chasis?.output || `S2:${i + 1}`)
          : (rec?.odf?.feeder || `ODF ${i + 1}`);
      const pos = customHotspots[key] || getDefaultHotspotCoords(type, i);
      const st = computeStatus(rec);
      const selected = state.selectedPortKey === key ? "selected" : "";
      buttons.push(
        `<button type="button" class="trace-hotspot ${st} ${selected}" data-hotspot-key="${key}"
          style="left:${pos.left}%;top:${pos.top}%;width:${pos.width}%;height:${pos.height}%"
          title="${key} · ${label}">${label}</button>`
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
}

function renderInspector() {
  const key = state.selectedPortKey;
  const rec = normalizeRecord(key, state.records[key]);
  const st = computeStatus(rec);

  $("trace-insp-port-title").textContent = key;
  const badge = $("trace-insp-status-badge");
  badge.className = `trace-status-pill ${st}`;
  badge.textContent = st === "completo" ? "Completo" : st === "incompleto" ? "Incompleto" : "Vacío / N/A";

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
  $("read-notes-val").textContent = rec.notes || "Sin observaciones.";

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
  updateKpis();
  renderOltMatrix();
  renderEdfaTable();
  renderChasisTable();
  renderFeederTable();
  renderEquipmentTwoPhase();
  renderInspector();
}

function selectPort(portKey) {
  state.selectedPortKey = portKey;
  const [oltPart] = portKey.split("_");
  if (oltPart && $("trace-olt-selector")) {
    state.selectedOlt = oltPart;
    $("trace-olt-selector").value = oltPart;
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
  renderAll();
  if (state.projectId) {
    try {
      const saved = await upsertTraceabilityRoute(state.projectId, portKey, payload);
      state.records[portKey] = normalizeRecord(portKey, saved);
      saveLocalCache();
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
          },
          notes: isIncomplete ? "Dato pendiente de verificación en campo" : "Enlace verificado Hub Castillito",
        };
      }
    }
  }
  return demo;
}

async function loadWorkspaceData() {
  state.projectId = $("noc-selector")?.value || "";
  const cached = loadLocalCache();
  if (cached) {
    state.records = cached.records || {};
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
  renderAll();
}

function bindEvents() {
  window.addEventListener("ftth-traceability-open", () => {
    loadWorkspaceData();
  });

  window.addEventListener("ftth-traceability-select-port", async event => {
    const { portKey, mode } = event.detail || {};
    if (!state.loaded) await loadWorkspaceData();
    if (mode === "edit" || mode === "read") state.inspectorMode = mode;
    if (portKey) selectPort(portKey);
  });

  $("noc-selector")?.addEventListener("change", () => {
    if (!$("traceability-workspace")?.classList.contains("hidden")) {
      loadWorkspaceData();
    }
  });

  // Sub-tabs
  document.querySelectorAll("[data-trace-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.traceTab;
      document.querySelectorAll("[data-trace-tab]").forEach(b => b.classList.toggle("active", b === btn));
      ["olt", "edfa", "chasis", "feeder", "equipos"].forEach(tab => {
        $(`trace-panel-${tab}`)?.classList.toggle("hidden", tab !== state.activeTab);
      });
    });
  });

  // OLT selector & Matrix status filters
  $("trace-olt-selector")?.addEventListener("change", e => {
    state.selectedOlt = e.target.value;
    updateKpis();
    renderOltMatrix();
    renderEquipmentTwoPhase();
  });

  document.querySelectorAll("[data-trace-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.matrixFilter = btn.dataset.traceFilter;
      document.querySelectorAll("[data-trace-filter]").forEach(b => b.classList.toggle("active", b === btn));
      renderOltMatrix();
    });
  });

  // Debounced global search (200 ms)
  let searchTimer = null;
  $("trace-global-search")?.addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.searchQuery = e.target.value || "";
      renderOltMatrix();
      renderEdfaTable();
      renderChasisTable();
      renderFeederTable();
    }, 200);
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
    form.notes.value = snap.notes || "";
    $("trace-insp-read").classList.add("hidden");
    form.classList.remove("hidden");
    $("trace-mode-read").classList.remove("active");
    $("trace-mode-edit").classList.add("active");
    toast("Valores del registro anterior copiados al formulario.");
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
      renderAll();
      toast(`Sincronizados ${res.synced_count} puertos desde la topología.`);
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
    renderAll();
    if (state.projectId) {
      try {
        await bulkUpsertTraceability(state.projectId, demo, false);
      } catch {
        // Already saved in localStorage.
      }
    }
    toast("Demo Hub Castillito cargada.");
  });

  $("trace-reset-btn")?.addEventListener("click", async () => {
    const ok = await confirmAction({
      title: "Reiniciar base de trazabilidad",
      message: "Se borrarán todos los registros de rutas manuales de este NOC. ¿Deseas continuar?",
      confirmLabel: "Reiniciar DB",
    });
    if (!ok) return;
    state.records = {};
    saveLocalCache();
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

  // 2-Phase Equipment View & Calibration
  $("trace-equip-type")?.addEventListener("change", e => {
    state.equipType = e.target.value;
    renderEquipmentTwoPhase();
  });

  $("trace-equip-img-input")?.addEventListener("change", e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.calibration.images = state.calibration.images || {};
      state.calibration.images[state.equipType] = reader.result;
      saveLocalCache();
      renderEquipmentTwoPhase();
      toast(`Imagen cargada para ${state.equipType.toUpperCase()} (Fase 1).`);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  });

  $("trace-equip-img-reset")?.addEventListener("click", () => {
    if (state.calibration.images) delete state.calibration.images[state.equipType];
    saveLocalCache();
    renderEquipmentTwoPhase();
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
