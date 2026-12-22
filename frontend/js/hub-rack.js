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

function readableTextColor(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi)?.map(value => parseInt(value, 16) / 255);
  if (!channels || channels.length !== 3) return "#fff";
  const luminance = channels
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  return luminance >= .179 ? "#14202b" : "#f8fbff";
}

function edfaPonPortKey(input) {
  return `pon-in-${portSlug(input.olt)}-${portSlug(input.slot)}-${portSlug(input.pon)}`;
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

function drawDeviceBase(svg, node, subtitle, height = FRONT_HEIGHT) {
  svg.appendChild(svgElement("rect", {
    x: 12, y: 12, width: 956, height: height - 24, rx: 9, class: "front-frame",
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
  for (const [x, y] of [[31, 31], [949, 31], [31, height - 31], [949, height - 31]]) {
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

function drawOltFront(svg, node, focusedPorts = [], ports = []) {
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

  appendText(svg, 126, 78, "SLOTS Y PUERTOS REFERENCIADOS EN EL EXCEL", "front-section-label");
  const allPorts = node.meta?.ports || [];
  const slots = [...new Set([
    ...(node.meta?.slots || []),
    ...allPorts.map(port => port.slot),
  ].map(normalizeSlot).filter(slot => slot !== null))].sort((a, b) => a - b);
  const visibleSlots = slots.slice(0, 19);
  const portDetails = new Map(ports.map(port => [port.port_key, port]));
  const cardWidth = visibleSlots.length
    ? Math.min(64, (826 - (visibleSlots.length - 1) * 4) / visibleSlots.length)
    : 38;
  const stride = cardWidth + 4;
  visibleSlots.forEach((slot, index) => {
    const x = 126 + index * stride;
    const slotPorts = allPorts.filter(port => normalizeSlot(port.slot) === slot);
    const card = svgElement("g", { class: `front-slot${slotPorts.length ? " configured" : ""}` });
    card.appendChild(svgElement("title", {}, `Slot ${slot}: ${slotPorts.length} puertos PON registrados`));
    card.appendChild(svgElement("rect", { x, y: 88, width: cardWidth, height: 216, rx: 3, class: "front-slot-body" }));
    appendText(card, x + cardWidth / 2, 105, String(slot).padStart(2, "0"), "front-slot-index", { "text-anchor": "middle" });
    if (slotPorts.length) {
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
          normalizeSlot(target.slot) === slot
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
        const key = `olt-${portSlug(slotPorts[port].slot)}-${portSlug(slotPorts[port].pon)}-${portSlug(slotPorts[port].port)}`;
        const details = portDetails.get(key) || {};
        const source = slotPorts[port].source_cell
          ? ` · OLT!${slotPorts[port].source_cell}`
          : "";
        makePortInteractive(
          connector,
          key,
          `Slot ${slot} · PON ${slotPorts[port].pon}:${slotPorts[port].port} · ${feeder}`,
        );
        connector.appendChild(svgElement("title", {}, [
          `Slot ${slot} · PON ${slotPorts[port].pon}:${slotPorts[port].port}`,
          `Feeder: ${feeder}`,
          `Estado Excel: ${details.source_status || "sin estado indicado"}`,
          source,
          isFocused ? "Puerto buscado" : "",
        ].filter(Boolean).join(" · ")));
        svg.appendChild(connector);
      }
      if (slotPorts.length > 16) {
        appendText(svg, x + cardWidth / 2, 285, `+${slotPorts.length - 16}`, "front-slot-count", { "text-anchor": "middle" });
      }
      appendText(svg, x + cardWidth / 2, 301, `${slotPorts.length} PON`, "front-slot-count", { "text-anchor": "middle" });
    } else {
      appendText(card, x + cardWidth / 2, 201, "SIN", "front-empty-label", { "text-anchor": "middle" });
      appendText(card, x + cardWidth / 2, 213, "PON", "front-empty-label", { "text-anchor": "middle" });
      svg.appendChild(card);
    }
  });
  if (!visibleSlots.length) {
    appendText(svg, 126, 138, "No hay slots referenciados en los datos importados.", "front-display-subtext");
  }
  drawManualPortStrip(svg, node, 126, 310, 30);
  if (node.meta?.custom_ports?.length) appendText(svg, 38, 319, "MANUALES", "front-small-label");
  const portsWithoutSlot = allPorts.filter(port => normalizeSlot(port.slot) === null).length;
  const overflow = slots.length - visibleSlots.length;
  appendText(svg, 38, 337, `${slots.length} slots referenciados · ${allPorts.length} PON · ${portsWithoutSlot} sin slot · ${overflow} fuera de vista · ${node.meta?.custom_ports?.length || 0} manuales · sin telemetría`, "front-footer");
}

function getEdfaPortRows(node) {
  const banks = new Map();
  (node.meta?.coms || []).forEach((value, index) => {
    const match = String(value).match(/COM\s*(\d+)\s*:\s*(\d+)/i);
    const bank = match ? `COM ${match[1]}` : "COM sin clasificar";
    if (!banks.has(bank)) banks.set(bank, []);
    banks.get(bank).push({
      value,
      index,
      number: match ? match[2] : String(index + 1),
      portKey: match ? `com-${match[1]}-${match[2]}` : `com-${index + 1}`,
      sourceCell: node.meta?.com_cells?.[index] || "",
    });
  });
  return [...banks.entries()].flatMap(([bank, ports]) => {
    const rows = [];
    for (let start = 0; start < ports.length; start += 16) {
      rows.push({
        bank,
        start,
        ports: ports.slice(start, start + 16),
      });
    }
    return rows;
  });
}

function edfaInputPanelBottom(node) {
  const inputEnd = 110 + (node.meta?.olts || []).length * 22;
  const statusY = Math.max(244, inputEnd + 14);
  return statusY + 48;
}

function edfaManualPortsY(node) {
  return Math.max(
    310,
    82 + getEdfaPortRows(node).length * 64 + 8,
    edfaInputPanelBottom(node) + 8,
  );
}

function edfaFrontHeight(node) {
  return Math.max(FRONT_HEIGHT, edfaManualPortsY(node) + 54);
}

function drawEdfaFront(svg, node) {
  const panelBottom = edfaInputPanelBottom(node);
  svg.appendChild(svgElement("rect", { x: 36, y: 78, width: 192, height: panelBottom - 78, rx: 5, class: "front-control-panel" }));
  appendText(svg, 50, 98, "PON IN · AZUL · REFERENCIAS OLT", "front-section-label");
  const inputs = node.meta?.olts || [];
  inputs.forEach((input, index) => {
    const x = 49;
    const y = 110 + index * 22;
    const label = `${input.olt} · S${input.slot}/P${input.pon}`;
    const group = svgElement("g", { class: "front-pon-input" });
    makePortInteractive(group, edfaPonPortKey(input), label);
    group.appendChild(svgElement("title", {}, `${label} · entrada óptica EDFA${input.segmentado ? " · SEGMENTADO" : ""}${input.source_cell ? ` · EDFAS!${input.source_cell}` : ""}`));
    group.appendChild(svgElement("rect", { x, y, width: 166, height: 18, rx: 3, class: "front-pon-input-body front-pon-input-body--azul" }));
    group.appendChild(svgElement("circle", { cx: x + 7, cy: y + 9, r: 3, class: "front-pon-input-led" }));
    appendText(group, x + 13, y + 12, label, "front-pon-input-label");
    if (input.segmentado) {
      group.appendChild(svgElement("rect", { x: x + 139, y: y + 2, width: 24, height: 14, rx: 2, class: "front-segmented-badge" }));
      appendText(group, x + 151, y + 11, "SEG", "front-segmented-label", { "text-anchor": "middle" });
    }
    svg.appendChild(group);
  });
  const statusY = Math.max(244, 110 + inputs.length * 22 + 14);
  appendText(svg, 50, statusY, "ESTADO / TELEMETRÍA", "front-section-label");
  appendText(svg, 50, statusY + 16, "NO DISPONIBLE", "front-display-subtext");
  appendText(svg, 50, statusY + 42, "PWR  ·  ALM  ·  OPT", "front-small-label");

  const rows = getEdfaPortRows(node);
  rows.forEach((row, rowIndex) => {
    const y = 82 + rowIndex * 64;
    const first = row.start + 1;
    const last = row.start + row.ports.length;
    appendText(svg, 254, y + 13, `${row.bank} · SALIDAS ${first}–${last}`, "front-section-label");
    svg.appendChild(svgElement("rect", { x: 247, y: y + 20, width: 705, height: 42, rx: 4, class: "front-port-bank" }));
    row.ports.forEach((port, index) => {
      drawConnector(svg, 258 + index * 42, y + 22, port.number, {
        description: `${port.value} · puerto EDFA · ${port.sourceCell ? `EDFAS!${port.sourceCell}` : "celda de origen no disponible"}`,
        portKey: port.portKey,
        portLabel: port.value,
        connectorClass: "front-connector--verde",
      });
    });
  });
  if (!rows.length) appendText(svg, 254, 111, "No hay puertos COM referenciados en los datos importados.", "front-display-subtext");
  const manualY = edfaManualPortsY(node);
  drawManualPortStrip(svg, node, 258, manualY, 24);
  appendText(svg, 250, manualY + 27, `${node.meta?.coms?.length || 0} puertos COM referenciados · ${node.meta?.custom_ports?.length || 0} manuales · sin telemetría`, "front-footer");
}

function drawChassisFront(svg, node) {
  const inputs = node.meta?.inputs || [];
  const outputs = node.meta?.outputs || [];
  const inputCells = node.meta?.input_cells || [];
  const outputCells = node.meta?.output_cells || [];
  appendText(svg, 40, 79, `ENTRADAS · ${inputs.length} REFERENCIAS`, "front-section-label");
  svg.appendChild(svgElement("rect", { x: 34, y: 87, width: 337, height: 224, rx: 5, class: "front-port-bank" }));
  inputs.slice(0, 16).forEach((value, index) => {
    const x = 48 + (index % 4) * 78;
    const y = 110 + Math.floor(index / 4) * 47;
    drawConnector(svg, x, y, `IN ${index + 1}`, {
      description: `${value}${inputCells[index] ? ` · CHASIS!${inputCells[index]}` : ""}`,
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
      description: `${value}${outputCells[index] ? ` · CHASIS!${outputCells[index]}` : ""}`,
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
    .map((row, sourceRowIndex) => ({
      row,
      sourceRowIndex,
      buffer: node.meta?.row_buffers?.[sourceRowIndex] || sourceRowIndex + 1,
    }))
    .filter(({ row }) => !isPortHeaderRow(row));
  const rowsByBuffer = new Map(allRows.map(item => [item.buffer, item]));
  const customPorts = node.meta?.custom_ports || [];
  const manualRows = Math.ceil(customPorts.length / 12);
  const panelHeight = 226 + manualRows * 16;
  appendText(svg, 40, 78, "BUFFERS · COLUMNAS VERTICALES / HILOS · FILAS HORIZONTALES", "front-section-label");
  svg.appendChild(svgElement("rect", { x: 34, y: 86, width: 912, height: panelHeight, rx: 5, class: "front-odf-panel" }));
  for (let buffer = 1; buffer <= 12; buffer += 1) {
    const color = BUFFER_COLOR_SEQUENCE[buffer - 1];
    const x = 78 + (buffer - 1) * 69;
    svg.appendChild(svgElement("rect", {
      x, y: 92, width: 62, height: 14, rx: 2, class: "front-odf-header",
      "aria-label": `Buffer ${buffer} · ${color.label}`,
      style: `--fiber-color:${color.color}`,
    }));
    appendText(svg, x + 31, 102, `B${buffer}`, "front-odf-column", {
      "text-anchor": "middle",
      style: `fill:${readableTextColor(color.color)}`,
    });
  }
  for (let hilo = 1; hilo <= 12; hilo += 1) {
    const color = BUFFER_COLOR_SEQUENCE[hilo - 1];
    const y = 112 + (hilo - 1) * 14;
    svg.appendChild(svgElement("rect", {
      x: 42, y, width: 30, height: 11, rx: 2, class: "front-odf-header",
      "aria-label": `Hilo ${hilo} · ${color.label}`,
      style: `--fiber-color:${color.color}`,
    }));
    appendText(svg, 57, y + 8, `H${hilo}`, "front-odf-row", {
      "text-anchor": "middle",
      style: `fill:${readableTextColor(color.color)}`,
    });
    for (let buffer = 1; buffer <= 12; buffer += 1) {
      const source = rowsByBuffer.get(buffer);
      const value = source?.row?.[hilo - 1] || "";
      const sourceCell = node.meta?.row_cells?.[source?.sourceRowIndex]?.[hilo - 1];
      const x = 78 + (buffer - 1) * 69;
      const dark = String(value).trim().toUpperCase() === "OSCURO";
      const mapped = Boolean(value) && !dark;
      const portKey = `odf-b${buffer}-h${hilo}`;
      const fiber = BUFFER_COLOR_SEQUENCE[buffer - 1];
      const bufferColor = showBuffers && !dark ? fiber.color : null;
      const cell = svgElement("g", {
        class: `front-odf-cell${dark ? " dark" : ""}${mapped ? " mapped" : ""}${bufferColor ? " buffer-marked" : ""}`,
        style: bufferColor
          ? `--buffer-color:${bufferColor};--buffer-ink:${readableTextColor(bufferColor)}`
          : "",
      });
      makePortInteractive(
        cell,
        portKey,
        `${node.external_id} · B${buffer} ${fiber.label} · H${hilo} ${BUFFER_COLOR_SEQUENCE[hilo - 1].label} · ${value || "sin dato"}`,
      );
      cell.appendChild(svgElement("title", {}, [
        `${node.external_id} · Buffer ${buffer} ${fiber.label} · Hilo ${hilo} ${BUFFER_COLOR_SEQUENCE[hilo - 1].label}`,
        value || "Sin dato",
        sourceCell ? `ODF!${sourceCell}` : "",
      ].filter(Boolean).join(" · ")));
      cell.appendChild(svgElement("rect", {
        x, y, width: 62, height: 11, rx: 2, class: "front-odf-adapter",
      }));
      appendText(cell, x + 31, y + 8, value ? shortenFiberReference(value) : "—", "front-odf-label", { "text-anchor": "middle" });
      svg.appendChild(cell);
    }
  }
  customPorts.forEach((port, index) => {
    const rowIndex = 12 + Math.floor(index / 12);
    const col = index % 12;
    const y = 112 + rowIndex * 14;
    const x = 78 + col * 69;
    const override = node.meta?.port_overrides?.[port.port_key] || {};
    const displayLabel = override.alias || port.label;
    const buffer = override.buffer;
    const bufferColor = showBuffers ? BUFFER_COLORS[buffer] : null;
    const cell = svgElement("g", {
      class: `front-odf-cell custom mapped${bufferColor ? " buffer-marked" : ""}`,
      style: bufferColor
        ? `--buffer-color:${bufferColor};--buffer-ink:${readableTextColor(bufferColor)}`
        : "",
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
  appendText(svg, 40, 337 + manualRows * 16, `${allRows.length} buffers con datos fuente · ${customPorts.length} puertos manuales · ${node.anomalies?.darkCount || 0} celdas OSCURO declaradas`, "front-footer");
}

function odfFrontHeight(node) {
  const manualRows = Math.ceil((node.meta?.custom_ports || []).length / 12);
  return Math.max(FRONT_HEIGHT, FRONT_HEIGHT + manualRows * 16);
}

function getConfiguredPanelSections(ports, profile) {
  const portsByKey = new Map(ports.map(port => [port.port_key, port]));
  const assigned = new Set();
  const sections = (profile.sections || []).map(section => ({
    label: section.label,
    ports: section.port_keys.map(key => portsByKey.get(key)).filter(Boolean),
  })).filter(section => section.ports.length);
  for (const section of sections) {
    for (const port of section.ports) assigned.add(port.port_key);
  }
  const ungrouped = ports.filter(port => !assigned.has(port.port_key));
  if (ungrouped.length) sections.push({ label: "Puertos sin grupo", ports: ungrouped });
  return sections;
}

function configuredPanelProfileHeight(sections) {
  const sectionHeight = sections.reduce(
    (height, section) => height + 46 + Math.ceil(section.ports.length / 6) * 24,
    0,
  );
  return Math.max(FRONT_HEIGHT, 140 + sectionHeight);
}

function drawConfiguredPanelProfile(svg, node, sections, profile) {
  const columns = 6;
  const cellWidth = 148;
  const cellHeight = 24;
  let nextY = 108;
  for (const section of sections) {
    const rows = Math.ceil(section.ports.length / columns);
    const blockHeight = 28 + rows * cellHeight + 10;
    svg.appendChild(svgElement("rect", {
      x: 34, y: nextY, width: 912, height: blockHeight, rx: 5, class: "front-port-bank",
    }));
    const portCount = section.ports.length === 1 ? "1 puerto" : `${section.ports.length} puertos`;
    appendText(svg, 46, nextY + 18, `${section.label} · ${portCount}`, "front-section-label");
    section.ports.forEach((port, index) => {
      const x = 44 + (index % columns) * cellWidth;
      const y = nextY + 30 + Math.floor(index / columns) * cellHeight;
      const override = node.meta?.port_overrides?.[port.port_key] || {};
      const label = override.alias || port.alias || port.label;
      const cell = svgElement("g", { class: "front-profile-port" });
      makePortInteractive(cell, port.port_key, label);
      cell.appendChild(svgElement("title", {}, `${label} · ${section.label}`));
      cell.appendChild(svgElement("rect", {
        x, y, width: cellWidth - 8, height: 19, rx: 3, class: "front-profile-port-body",
      }));
      appendText(cell, x + 7, y + 13, String(label).slice(0, 20), "front-profile-port-label");
      svg.appendChild(cell);
    });
    nextY += blockHeight + 8;
  }
  appendText(svg, 40, nextY + 4, `Referencia verificada: ${profile.source_reference}`, "front-display-subtext");
}

export function renderDeviceFront(container, node, options = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  const profile = node.meta?.panel_profile;
  const usePanelProfile = Boolean(profile?.sections?.length && Array.isArray(options.ports) && options.ports.length);
  const panelSections = usePanelProfile ? getConfiguredPanelSections(options.ports, profile) : [];
  const configuredProfile = panelSections.length > 0;
  const height = configuredProfile
    ? configuredPanelProfileHeight(panelSections)
    : node.layer === "EDFA" ? edfaFrontHeight(node)
      : node.layer === "ODF" ? odfFrontHeight(node) : FRONT_HEIGHT;
  svg.setAttribute("viewBox", `0 0 ${FRONT_WIDTH} ${height}`);
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", `Vista frontal detallada esquemática de ${node.external_id}`);
  svg.classList.add("rack-front-svg", `front-${node.layer.toLowerCase()}`);
  if (options.zoom) {
    svg.style.width = `${FRONT_WIDTH * options.zoom}px`;
    svg.style.height = `${height * options.zoom}px`;
  }

  const captions = {
    OLT: "chasis de acceso óptico · bahías y PON",
    EDFA: "amplificador óptico · bancos COM y panel de control",
    CHASIS: "distribuidor pasivo · entradas, relación y salidas",
    ODF: "panel de distribución · bandejas y mapa de fibras",
  };
  drawDeviceBase(
    svg,
    node,
    usePanelProfile ? `Perfil configurado · ${profile.profile_name}` : captions[node.layer] || "vista del equipo",
    height,
  );
  if (configuredProfile) drawConfiguredPanelProfile(svg, node, panelSections, profile);
  else if (node.layer === "OLT") drawOltFront(svg, node, options.focusedPorts || [], options.ports || []);
  else if (node.layer === "EDFA") drawEdfaFront(svg, node);
  else if (node.layer === "CHASIS") drawChassisFront(svg, node);
  else drawOdfFront(svg, node, options.showBuffers);
  const tracedSet = new Set(options.tracedPortKeys || []);
  const hasPortHighlight = Boolean(options.selectedPortKey || tracedSet.size);
  if (hasPortHighlight) svg.classList.add("has-active-port-trace");
  for (const port of svg.querySelectorAll("[data-port-key]")) {
    const key = port.dataset.portKey;
    if (key === options.selectedPortKey) port.classList.add("route-port");
    else if (tracedSet.has(key)) port.classList.add("route-port-linked");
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
