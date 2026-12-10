const SVG_NS = "http://www.w3.org/2000/svg";
export const BUFFER_COLOR_SEQUENCE = [
  { number: 1, value: "AZUL", label: "Azul", color: "#2775d2" },
  { number: 2, value: "NARANJA", label: "Naranja", color: "#e87922" },
  { number: 3, value: "VERDE", label: "Verde", color: "#258850" },
  { number: 4, value: "MARRON", label: "Marrón", color: "#815438" },
  { number: 5, value: "GRIS", label: "Gris", color: "#78828c" },
  { number: 6, value: "BLANCO", label: "Blanco", color: "#dce5eb" },
  { number: 7, value: "ROJO", label: "Rojo", color: "#c33b45" },
  { number: 8, value: "NEGRO", label: "Negro", color: "#27313b" },
  { number: 9, value: "AMARILLO", label: "Amarillo", color: "#d2ad24" },
  { number: 10, value: "MORA", label: "Mora", color: "#7651a8" },
  { number: 11, value: "ROSA", label: "Rosa", color: "#d96d9c" },
  { number: 12, value: "AGUA", label: "Agua", color: "#36aeb4" },
];

const BUFFER_COLORS = Object.fromEntries([
  ...BUFFER_COLOR_SEQUENCE.map(({ value, color }) => [value, color]),
  ["VIOLETA", "#8257bd"],
]);

const RACK_LAYERS = [
  { id: "OLT", title: "Acceso óptico", subtitle: "OLT" },
  { id: "EDFA", title: "Amplificación", subtitle: "EDFA" },
  { id: "CHASIS", title: "Distribución pasiva", subtitle: "CHASIS / SPLITTER" },
  { id: "ODF", title: "Terminación de fibra", subtitle: "ODF" },
];

function svgElement(name, attributes = {}, text) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text !== undefined) element.textContent = text;
  return element;
}

const FRONT_WIDTH = 980;
const FRONT_HEIGHT = 360;

function appendText(svg, x, y, text, className, attributes = {}) {
  const element = svgElement("text", { x, y, class: className, ...attributes }, text);
  svg.appendChild(element);
  return element;
}

function normalizeSlot(value) {
  const match = String(value ?? "").match(/\d+/);
  return match ? Number(match[0]) : null;
}

function portSlug(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "") || "port";
}

function makePortInteractive(element, portKey, label) {
  if (!portKey) return element;
  element.classList.add("front-port-interactive");
  element.setAttribute("data-port-key", portKey);
  element.setAttribute("data-port-label", label);
  element.setAttribute("role", "button");
  element.setAttribute("tabindex", "0");
  element.setAttribute("aria-label", `Seguir ruta desde ${label}`);
  return element;
}

function isReportedAnomaly(node) {
  const state = node.anomalies || {};
  return state.hasDamaged || state.hasVacant || state.hasSegmented || state.darkCount > 0;
}

function drawDeviceBase(svg, node, subtitle) {
  svg.appendChild(svgElement("rect", {
    x: 12, y: 12, width: 956, height: 336, rx: 9, class: "front-frame",
  }));
  svg.appendChild(svgElement("rect", {
    x: 24, y: 24, width: 932, height: 34, rx: 4, class: "front-header",
  }));
  appendText(svg, 39, 46, `${node.layer} · ${node.external_id}`, "front-title");
  appendText(svg, 300, 45, subtitle, "front-subtitle");

  const reportedAnomaly = isReportedAnomaly(node);
  svg.appendChild(svgElement("circle", {
    cx: 828, cy: 41, r: 5, class: `front-status-led${reportedAnomaly ? " reported" : ""}`,
  }));
  appendText(svg, 840, 44, reportedAnomaly ? "REVISAR DATO DEL EXCEL" : "SIN TELEMETRÍA", "front-status");
  for (const [x, y] of [[31, 31], [949, 31], [31, 329], [949, 329]]) {
    svg.appendChild(svgElement("circle", { cx: x, cy: y, r: 2.5, class: "rack-svg-screw" }));
  }
}

function drawConnector(svg, x, y, label, options = {}) {
  const group = svgElement("g", {
    class: `front-connector${options.connectorClass ? " " + options.connectorClass : ""}${options.dark ? " dark" : ""}${options.empty ? " empty" : ""}`,
  });
  makePortInteractive(group, options.portKey, options.portLabel || label);
  const title = svgElement("title", {}, options.description || label);
  group.appendChild(title);
  group.appendChild(svgElement("rect", { x, y, width: 25, height: 35, rx: 3, class: "front-connector-body" }));
  group.appendChild(svgElement("rect", { x: x + 5, y: y + 5, width: 15, height: 18, rx: 2, class: "front-connector-adapter" }));
  group.appendChild(svgElement("circle", { cx: x + 12.5, cy: y + 14, r: 4, class: "front-connector-core" }));
  appendText(group, x + 12.5, y + 32, label, "front-connector-label", { "text-anchor": "middle" });
  svg.appendChild(group);
  return group;
}

function drawManualPortStrip(svg, node, x, y, limit, step = 28) {
  const ports = node.meta?.custom_ports || [];
  ports.slice(0, limit).forEach((port, index) => {
    const portX = x + index * step;
    const override = node.meta?.port_overrides?.[port.port_key] || {};
    const group = svgElement("g", {
      class: `front-manual-port ${override.status || "unknown"}`,
    });
    makePortInteractive(group, port.port_key, override.alias || port.label);
    group.appendChild(svgElement("title", {}, `${override.alias || port.label} · puerto manual · ${override.status || "no verificado"}`));
    group.appendChild(svgElement("rect", { x: portX, y, width: 23, height: 13, rx: 2 }));
    appendText(group, portX + 11.5, y + 9, String(override.alias || port.label).slice(0, 5), "front-manual-port-label", { "text-anchor": "middle" });
    svg.appendChild(group);
  });
  if (ports.length > limit) {
    appendText(svg, x + limit * step, y + 9, `+${ports.length - limit}`, "front-manual-port-label");
  }
}

function drawOltFront(svg, node, focusedPorts = []) {
  appendText(svg, 40, 78, "CONTROL / ESTADO", "front-section-label");
  svg.appendChild(svgElement("rect", { x: 35, y: 88, width: 75, height: 228, rx: 5, class: "front-control-panel" }));
  for (const [index, label] of ["PWR", "RUN", "ALM"].entries()) {
    const y = 116 + index * 32;
    svg.appendChild(svgElement("circle", { cx: 53, cy: y, r: 4, class: "front-status-led unknown" }));
    appendText(svg, 63, y + 3, label, "front-small-label");
  }
  appendText(svg, 48, 232, "ESTADO", "front-small-label");
  appendText(svg, 48, 247, "NO DISPONIBLE", "front-small-label");
  appendText(svg, 48, 292, "CHASIS", "front-small-label");

  appendText(svg, 126, 78, "BAHÍAS DE TARJETA · LA OCUPACIÓN SE INFIERA SOLO DEL EXCEL", "front-section-label");
  const configuredSlots = new Set((node.meta?.slots || []).map(normalizeSlot).filter(Boolean));
  const allPorts = node.meta?.ports || [];
  for (let index = 1; index <= 19; index += 1) {
    const x = 126 + (index - 1) * 43;
    const configured = configuredSlots.has(index);
    const slotPorts = allPorts.filter(port => normalizeSlot(port.slot) === index);
    const card = svgElement("g", { class: `front-slot${configured ? " configured" : ""}` });
    card.appendChild(svgElement("title", {}, `Slot ${index}: ${configured ? `${slotPorts.length} puertos PON registrados` : "sin referencia de tarjeta en la hoja"}`));
    card.appendChild(svgElement("rect", { x, y: 88, width: 38, height: 228, rx: 3, class: "front-slot-body" }));
    appendText(card, x + 19, 105, String(index).padStart(2, "0"), "front-slot-index", { "text-anchor": "middle" });
    if (configured) {
      svg.appendChild(card);
      for (let port = 0; port < Math.min(slotPorts.length, 16); port += 1) {
        const row = Math.floor(port / 2);
        const col = port % 2;
        const px = x + 8 + col * 15;
        const py = 119 + row * 20;
        const feeder = slotPorts[port].feeders?.join(", ") || "sin feeder";
        const isFocused = focusedPorts.some(target => (
          target.source_cell && target.source_cell === slotPorts[port].source_cell
        ) || (
          normalizeSlot(target.slot) === index
          && String(target.pon) === String(slotPorts[port].pon)
          && String(target.port) === String(slotPorts[port].port)
        ));
        if (isFocused) {
          svg.appendChild(svgElement("circle", {
            cx: px + 5, cy: py + 4, r: 8, class: "front-slot-port-halo",
          }));
        }
        const connector = svgElement("circle", {
          cx: px + 5, cy: py + 4, r: isFocused ? 5 : 4,
          class: `front-slot-port${isFocused ? " port-match" : ""}`,
        });
        makePortInteractive(
          connector,
          `olt-${portSlug(slotPorts[port].slot)}-${portSlug(slotPorts[port].pon)}-${portSlug(slotPorts[port].port)}`,
          `Slot ${index} · PON ${slotPorts[port].pon}:${slotPorts[port].port}`,
        );
        connector.appendChild(svgElement("title", {}, `Slot ${index}, PON ${slotPorts[port].pon}:${slotPorts[port].port}${isFocused ? " · Puerto buscado" : ""} · ${feeder}`));
        svg.appendChild(connector);
      }
      appendText(svg, x + 19, 301, `${slotPorts.length} PON`, "front-slot-count", { "text-anchor": "middle" });
    } else {
      appendText(card, x + 19, 201, "SIN", "front-empty-label", { "text-anchor": "middle" });
      appendText(card, x + 19, 213, "DATO", "front-empty-label", { "text-anchor": "middle" });
      svg.appendChild(card);
    }
  }
  drawManualPortStrip(svg, node, 126, 320, 30);
  if (node.meta?.custom_ports?.length) appendText(svg, 38, 329, "MANUALES", "front-small-label");
  appendText(svg, 38, 337, `${configuredSlots.size} slots referenciados · ${allPorts.length} PON · ${node.meta?.custom_ports?.length || 0} manuales · sin lectura de estado`, "front-footer");
}

function drawEdfaFront(svg, node) {
  svg.appendChild(svgElement("rect", { x: 36, y: 78, width: 192, height: 238, rx: 5, class: "front-control-panel" }));
  appendText(svg, 50, 98, "PON IN · AZUL · REFERENCIAS OLT", "front-section-label");
  const inputs = node.meta?.olts || [];
  inputs.slice(0, 8).forEach((input, index) => {
    const x = 49 + (index % 2) * 84;
    const y = 110 + Math.floor(index / 2) * 24;
    const label = `${input.olt} · S${input.slot}/P${input.pon}`;
    const portKey = `pon-in-${input.slot}-${input.pon}`;
    const group = svgElement("g", { class: "front-pon-input" });
    makePortInteractive(group, portKey, label);
    group.appendChild(svgElement("title", {}, `${label} · entrada óptica EDFA`));
    group.appendChild(svgElement("rect", { x, y, width: 78, height: 18, rx: 3, class: "front-pon-input-body front-pon-input-body--azul" }));
    group.appendChild(svgElement("circle", { cx: x + 7, cy: y + 9, r: 3, class: "front-pon-input-led" }));
    appendText(group, x + 13, y + 12, label, "front-pon-input-label");
    svg.appendChild(group);
  });
  if (inputs.length > 8) appendText(svg, 50, 211, `+${inputs.length - 8} entradas · ver referencias`, "front-small-label");
  appendText(svg, 50, 244, "ESTADO / TELEMETRÍA", "front-section-label");
  appendText(svg, 50, 260, "NO DISPONIBLE", "front-display-subtext");
  appendText(svg, 50, 291, "PWR  ·  ALM  ·  OPT", "front-small-label");

  const ports = node.meta?.coms || [];
  const banks = [
    { prefix: "COM 1:", title: "SALIDAS COM 1 · VERDE" },
    { prefix: "COM 2:", title: "SALIDAS COM 2 · VERDE" },
  ];
  banks.forEach((bank, bankIndex) => {
    const y = 82 + bankIndex * 119;
    appendText(svg, 254, y + 13, bank.title, "front-section-label");
    svg.appendChild(svgElement("rect", { x: 247, y: y + 20, width: 705, height: 94, rx: 4, class: "front-port-bank" }));
    const bankPorts = ports.filter(port => port.startsWith(bank.prefix));
    for (let index = 0; index < 16; index += 1) {
      const x = 258 + index * 42;
      const port = bankPorts[index];
      if (port) {
        const portNumber = port.slice(bank.prefix.length);
        const com = port.match(/COM\s*(\d+)\s*:\s*(\d+)/i);
        drawConnector(svg, x, y + 34, portNumber, {
          description: `${port} · puerto registrado en el Excel`,
          portKey: com ? `com-${com[1]}-${com[2]}` : `com-${ports.indexOf(port) + 1}`,
          portLabel: port,
          connectorClass: "front-connector--verde",
        });
      } else {
        svg.appendChild(svgElement("rect", { x, y: y + 34, width: 25, height: 35, rx: 3, class: "front-connector-body empty" }));
        appendText(svg, x + 12, y + 54, "—", "front-empty-label", { "text-anchor": "middle" });
      }
    }
  });
  drawManualPortStrip(svg, node, 258, 318, 24);
  appendText(svg, 250, 337, `${ports.length} puertos COM · ${node.meta?.custom_ports?.length || 0} manuales · estado operativo no conectado`, "front-footer");
}

function drawChassisFront(svg, node) {
  const inputs = node.meta?.inputs || [];
  const outputs = node.meta?.outputs || [];
  appendText(svg, 40, 79, `ENTRADAS · ${inputs.length} REFERENCIAS`, "front-section-label");
  svg.appendChild(svgElement("rect", { x: 34, y: 87, width: 337, height: 224, rx: 5, class: "front-port-bank" }));
  inputs.slice(0, 16).forEach((value, index) => {
    const x = 48 + (index % 4) * 78;
    const y = 110 + Math.floor(index / 4) * 47;
    drawConnector(svg, x, y, `IN ${index + 1}`, {
      description: value,
      portKey: `in-${index + 1}`,
      portLabel: value,
    });
    appendText(svg, x + 13, y + 44, value.slice(0, 12), "front-connector-note", { "text-anchor": "middle" });
  });

  svg.appendChild(svgElement("rect", { x: 396, y: 118, width: 160, height: 150, rx: 7, class: "front-splitter-block" }));
  appendText(svg, 476, 157, "SPLITTER", "front-splitter-title", { "text-anchor": "middle" });
  appendText(svg, 476, 205, node.meta?.ratio || "RELACIÓN N/D", "front-splitter-ratio", { "text-anchor": "middle" });
  appendText(svg, 476, 231, "PASIVO", "front-small-label", { "text-anchor": "middle" });
  svg.appendChild(svgElement("path", { d: "M 371 198 H 396 M 556 198 H 582", class: "front-signal-line" }));

  appendText(svg, 594, 79, `SALIDAS · ${outputs.length} REFERENCIAS`, "front-section-label");
  svg.appendChild(svgElement("rect", { x: 582, y: 87, width: 364, height: 224, rx: 5, class: "front-port-bank" }));
  outputs.slice(0, 16).forEach((value, index) => {
    const x = 598 + (index % 8) * 42;
    const y = 111 + Math.floor(index / 8) * 91;
    drawConnector(svg, x, y, value.slice(0, 7), {
      description: value,
      portKey: `ou-${index + 1}`,
      portLabel: value,
    });
  });
  drawManualPortStrip(svg, node, 40, 315, 30);
  appendText(svg, 40, 337, `${node.meta?.ratio || "Relación no indicada"} · ${node.meta?.custom_ports?.length || 0} puertos manuales · referencias esquemáticas`, "front-footer");
}

function isPortHeaderRow(row) {
  return row.length > 0 && row.every((value, index) => String(value).trim() === String(index + 1));
}

function shortenFiberReference(value) {
  const match = String(value).match(/CHASIS\s+(\d+)\s+(S\d+:\d+)/i);
  return match ? `${match[1]}·${match[2]}` : String(value).toUpperCase() === "OSCURO" ? "OSC" : String(value).slice(0, 8);
}

function drawOdfFront(svg, node, showBuffers) {
  const allRows = (node.meta?.rows || [])
    .map((row, sourceRowIndex) => ({ row, sourceRowIndex }))
    .filter(({ row }) => !isPortHeaderRow(row));
  const customPorts = node.meta?.custom_ports || [];
  const manualRows = Math.ceil(customPorts.length / 12);
  const rows = allRows.slice(0, Math.max(0, 14 - manualRows));
  appendText(svg, 40, 78, "BANDEJAS / MAPA DE HILOS · CELDAS DEL EXCEL", "front-section-label");
  svg.appendChild(svgElement("rect", { x: 34, y: 86, width: 912, height: 226, rx: 5, class: "front-odf-panel" }));
  for (let col = 0; col < 12; col += 1) {
    const x = 103 + col * 69;
    appendText(svg, x + 20, 105, String(col + 1).padStart(2, "0"), "front-odf-column", { "text-anchor": "middle" });
  }
  rows.forEach(({ row, sourceRowIndex }, rowIndex) => {
    const y = 112 + rowIndex * 14;
    appendText(svg, 45, y + 8, String(rowIndex + 1).padStart(2, "0"), "front-odf-row");
    for (let col = 0; col < 12; col += 1) {
      const value = row[col] || "";
      const sourceCell = node.meta?.row_cells?.[sourceRowIndex]?.[col];
      const x = 78 + col * 69;
      const dark = String(value).trim().toUpperCase() === "OSCURO";
      const mapped = Boolean(value) && !dark;
      const portKey = `odf-r${sourceRowIndex + 1}-c${col + 1}`;
      const buffer = node.meta?.port_overrides?.[portKey]?.buffer;
      const bufferColor = showBuffers ? BUFFER_COLORS[buffer] : null;
      const cell = svgElement("g", {
        class: `front-odf-cell${dark ? " dark" : ""}${mapped ? " mapped" : ""}${bufferColor ? " buffer-marked" : ""}`,
      });
      makePortInteractive(
        cell,
        `odf-r${sourceRowIndex + 1}-c${col + 1}`,
        `Fila ${sourceRowIndex + 1} · puerto ${col + 1} · ${value || "sin dato"}`,
      );
      cell.appendChild(svgElement("title", {}, `${value || "Sin dato"}${buffer ? ` · Buffer ${buffer}` : ""}${sourceCell ? ` · ${node.meta?.origin?.sheet}!${sourceCell}` : ""}`));
      cell.appendChild(svgElement("rect", {
        x, y, width: 62, height: 11, rx: 2, class: "front-odf-adapter",
        style: bufferColor ? `--buffer-color:${bufferColor}` : "",
      }));
      appendText(cell, x + 31, y + 8, value ? shortenFiberReference(value) : "—", "front-odf-label", { "text-anchor": "middle" });
      svg.appendChild(cell);
    }
  });
  customPorts.slice(0, 168).forEach((port, index) => {
    const rowIndex = rows.length + Math.floor(index / 12);
    const col = index % 12;
    const y = 112 + rowIndex * 14;
    const x = 78 + col * 69;
    const override = node.meta?.port_overrides?.[port.port_key] || {};
    const displayLabel = override.alias || port.label;
    const buffer = override.buffer;
    const bufferColor = showBuffers ? BUFFER_COLORS[buffer] : null;
    const cell = svgElement("g", {
      class: `front-odf-cell custom mapped${bufferColor ? " buffer-marked" : ""}`,
    });
    makePortInteractive(cell, port.port_key, displayLabel);
    cell.appendChild(svgElement("title", {}, `${displayLabel} · puerto manual${buffer ? ` · Buffer ${buffer}` : ""}`));
    cell.appendChild(svgElement("rect", {
      x, y, width: 62, height: 11, rx: 2, class: "front-odf-adapter",
      style: bufferColor ? `--buffer-color:${bufferColor}` : "",
    }));
    appendText(cell, x + 31, y + 8, String(displayLabel).slice(0, 8), "front-odf-label", { "text-anchor": "middle" });
    svg.appendChild(cell);
    if (col === 0) appendText(svg, 45, y + 8, `M${Math.floor(index / 12) + 1}`, "front-odf-row");
  });
  appendText(svg, 40, 337, `${rows.length} filas de distribución · ${customPorts.length} puertos manuales · ${node.anomalies?.darkCount || 0} celdas OSCURO declaradas`, "front-footer");
}

export function renderDeviceFront(container, node, options = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${FRONT_WIDTH} ${FRONT_HEIGHT}`);
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", `Vista frontal detallada esquemática de ${node.external_id}`);
  svg.classList.add("rack-front-svg", `front-${node.layer.toLowerCase()}`);
  if (options.zoom) {
    svg.style.width = `${FRONT_WIDTH * options.zoom}px`;
    svg.style.height = `${FRONT_HEIGHT * options.zoom}px`;
  }

  const captions = {
    OLT: "chasis de acceso óptico · bahías y PON",
    EDFA: "amplificador óptico · bancos COM y panel de control",
    CHASIS: "distribuidor pasivo · entradas, relación y salidas",
    ODF: "panel de distribución · bandejas y mapa de fibras",
  };
  drawDeviceBase(svg, node, captions[node.layer] || "vista del equipo");
  if (node.layer === "OLT") drawOltFront(svg, node, options.focusedPorts || []);
  else if (node.layer === "EDFA") drawEdfaFront(svg, node);
  else if (node.layer === "CHASIS") drawChassisFront(svg, node);
  else drawOdfFront(svg, node, options.showBuffers);
  for (const port of svg.querySelectorAll("[data-port-key]")) {
    if (port.dataset.portKey === options.selectedPortKey) port.classList.add("route-port");
  }
  const selectPort = event => {
    const port = event.target.closest("[data-port-key]");
    if (!port || !svg.contains(port)) return;
    options.onPortSelect?.({
      nodeId: node.external_id,
      portKey: port.dataset.portKey,
      label: port.dataset.portLabel,
    });
  };
  svg.addEventListener("click", selectPort);
  svg.addEventListener("keydown", event => {
    if (!["Enter", " "].includes(event.key)) return;
    const port = event.target.closest("[data-port-key]");
    if (!port || !svg.contains(port)) return;
    event.preventDefault();
    selectPort(event);
  });
  container.replaceChildren(svg);
}

export function getDeviceFrontSummary(node) {
  if (node.layer === "OLT") {
    return [
      ["Slots referenciados", (node.meta?.slots || []).length],
      ["Puertos PON en Excel", (node.meta?.ports || []).length],
      ["Feeders asociados", (node.feeders || []).length],
    ];
  }
  if (node.layer === "EDFA") {
    return [
      ["Puertos COM registrados", (node.meta?.coms || []).length],
      ["Referencias OLT", (node.meta?.olts || []).length],
      ["Feeders asociados", (node.feeders || []).length],
    ];
  }
  if (node.layer === "CHASIS") {
    return [
      ["Relación del splitter", node.meta?.ratio || "No indicada"],
      ["Entradas referenciadas", (node.meta?.inputs || []).length],
      ["Salidas referenciadas", (node.meta?.outputs || []).length],
    ];
  }
  const rows = (node.meta?.rows || []).filter(row => !isPortHeaderRow(row));
  return [
    ["Bandejas / filas", rows.length],
    ["Celdas con datos", rows.reduce((total, row) => total + row.filter(Boolean).length, 0)],
    ["Celdas OSCURO", node.anomalies?.darkCount || 0],
  ];
}

function layerDeviceSummary(node) {
  if (node.layer === "OLT") return `${node.meta?.ports?.length || 0} puertos PON`;
  if (node.layer === "EDFA") return `${node.meta?.coms?.length || 0} puertos COM`;
  if (node.layer === "CHASIS") return `${node.meta?.ratio || "Splitter"} · ${node.meta?.outputs?.length || 0} salidas`;
  return `${node.meta?.rows?.length || 0} filas · ${node.anomalies?.darkCount || 0} oscuros`;
}

export function renderRackOverview(container, graph, selectedId, onSelect, query = "") {
  const fragment = document.createDocumentFragment();
  const normalizedQuery = String(query).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
  let visibleCount = 0;
  for (const layer of RACK_LAYERS) {
    const devices = (graph.byLayer[layer.id] || []).filter(node => {
      if (!normalizedQuery) return true;
      const technical = node.meta?.technical || {};
      return [
        node.external_id,
        node.label,
        ...(node.feeders || []),
        technical.rack,
        technical.ru,
      ].filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase().includes(normalizedQuery);
    });
    visibleCount += devices.length;
    const rack = document.createElement("section");
    rack.className = "logical-rack";
    const heading = document.createElement("header");
    heading.className = "logical-rack-heading";
    const headingText = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = layer.title;
    const subtitle = document.createElement("span");
    subtitle.textContent = layer.subtitle;
    headingText.append(title, subtitle);
    const count = document.createElement("span");
    count.className = "logical-rack-count";
    count.textContent = String(devices.length).padStart(2, "0");
    heading.append(headingText, count);

    const frame = document.createElement("div");
    frame.className = "logical-rack-frame";
    const rails = document.createElement("div");
    rails.className = "logical-rack-rails";
    rails.setAttribute("aria-hidden", "true");
    const units = document.createElement("div");
    units.className = "logical-rack-units";
    if (!devices.length) {
      const empty = document.createElement("p");
      empty.className = "rack-search-empty";
      empty.textContent = normalizedQuery ? "Sin coincidencias." : "No hay equipos.";
      units.appendChild(empty);
    }
    for (const node of devices) {
      const unit = document.createElement("button");
      unit.type = "button";
      unit.className = `logical-rack-unit${node.external_id === selectedId ? " selected" : ""}`;
      unit.setAttribute("aria-pressed", String(node.external_id === selectedId));
      unit.setAttribute("aria-label", `${node.external_id}, ${layerDeviceSummary(node)}`);
      const led = document.createElement("span");
      led.className = `rack-unit-led${isReportedAnomaly(node) ? " warning" : " unknown"}`;
      led.title = isReportedAnomaly(node)
        ? "La hoja registra una condición para revisar; no es telemetría en vivo."
        : "Estado operativo desconocido: no hay telemetría conectada.";
      const copy = document.createElement("span");
      copy.className = "rack-unit-copy";
      const name = document.createElement("strong");
      name.textContent = node.external_id;
      const summary = document.createElement("small");
      summary.textContent = layerDeviceSummary(node);
      copy.append(name, summary);
      const ports = document.createElement("span");
      ports.className = "rack-unit-ports";
      for (let index = 0; index < 8; index += 1) {
        const port = document.createElement("i");
        ports.appendChild(port);
      }
      unit.append(led, copy, ports);
      unit.addEventListener("click", () => onSelect(node));
      units.appendChild(unit);
    }
    frame.append(rails, units);
    rack.append(heading, frame);
    fragment.appendChild(rack);
  }
  container.replaceChildren(fragment);
  return visibleCount;
}
