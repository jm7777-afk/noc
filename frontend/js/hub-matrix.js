function makeCell(value, header = false) {
  const cell = document.createElement(header ? "th" : "td");
  cell.textContent = value === undefined || value === null ? "" : String(value);
  return cell;
}

function renderTable(container, headers, rows, onSelect, countElement) {
  const table = document.createElement("table");
  table.className = "inventory-table";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const header of headers) headerRow.appendChild(makeCell(header, true));
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    if (row.node) {
      tr.dataset.nodeId = row.node.external_id;
      tr.tabIndex = 0;
      tr.setAttribute("aria-label", `Inspeccionar ${row.node.external_id}`);
      tr.addEventListener("click", () => onSelect(row.node));
      tr.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(row.node);
        }
      });
    }
    for (const value of row.values) tr.appendChild(makeCell(value));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  container.replaceChildren(table);
  countElement.textContent = `${rows.length} registros`;
}

function status(node) {
  const anomaly = node.anomalies || {};
  const values = [];
  if (anomaly.hasDamaged) values.push("Dañado");
  if (anomaly.hasVacant) values.push("Vacío");
  if (anomaly.hasSegmented) values.push("Segmentado");
  if (anomaly.darkCount) values.push(`${anomaly.darkCount} oscuros`);
  return values.length ? values.join(" · ") : "Sin anomalías en Excel";
}

function source(node) {
  const origin = node.meta?.origin || {};
  return origin.sheet && origin.cell ? `${origin.sheet}!${origin.cell}` : "No indicada";
}

function zonesForNode(node) {
  const records = window.__ftthTraceabilityRecords || {};
  const nodeId = String(node.external_id || "").toLowerCase();
  const feeders = new Set((node.feeders || []).map(f => String(f).toLowerCase()));
  const found = new Set();
  for (const rec of Object.values(records)) {
    const z = String(rec?.odf?.zona || "").trim();
    if (!z) continue;
    const recFeeder = String(rec?.odf?.feeder || rec?.olt?.feeder || "").toLowerCase();
    const hit = [rec?.olt?.id, rec?.edfa?.device, rec?.chasis?.id, rec?.odf?.id]
      .some(v => v && String(v).toLowerCase() === nodeId);
    if (hit || (recFeeder && feeders.has(recFeeder))) found.add(z);
  }
  return [...found].sort((a, b) => a.localeCompare(b, "es")).join(", ") || "—";
}

function linkedNames(graph, node, direction = "out") {
  const ids = graph.edges
    .filter(edge => direction === "out" ? edge.from === node.external_id : edge.to === node.external_id)
    .map(edge => direction === "out" ? edge.to : edge.from);
  return [...new Set(ids)].join(", ") || "—";
}

export function renderMatrix(container, graph, tab, onSelect, countElement) {
  if (tab === "feeders") {
    const records = Object.values(window.__ftthTraceabilityRecords || {});
    const zoneByFeeder = new Map();
    for (const rec of records) {
      const f = String(rec?.odf?.feeder || rec?.olt?.feeder || "").trim().toUpperCase();
      const z = String(rec?.odf?.zona || "").trim();
      if (f && z) {
        if (!zoneByFeeder.has(f)) zoneByFeeder.set(f, new Set());
        zoneByFeeder.get(f).add(z);
      }
    }
    const rows = graph.feeders.map(feeder => {
      const zSet = zoneByFeeder.get(String(feeder.feeder || "").trim().toUpperCase());
      return {
        values: [
          feeder.feeder,
          zSet ? [...zSet].join(", ") : "—",
          feeder.buffer,
          feeder.hilo,
          feeder.enlace,
          `${feeder.source_sheet || "—"}!${feeder.source_cell || "—"}`,
        ],
      };
    });
    return renderTable(container, ["Feeder", "Zonas", "Buffer", "Hilo", "Destino / enlace", "Origen Excel"], rows, onSelect, countElement);
  }

  if (tab === "olts") {
    const rows = graph.byLayer.OLT.map(node => ({
      node,
      values: [
        node.external_id,
        (node.meta?.slots || []).join(", "),
        node.meta?.ports?.length || 0,
        linkedNames(graph, node, "out"),
        (node.feeders || []).join(", "),
        zonesForNode(node),
        status(node),
        source(node),
      ],
    }));
    return renderTable(container, ["OLT", "Tarjetas / slots", "Puertos PON", "EDFA asociados", "Feeders", "Zonas", "Estado en Excel", "Origen Excel"], rows, onSelect, countElement);
  }

  if (tab === "edfas") {
    const rows = graph.byLayer.EDFA.map(node => ({
      node,
      values: [
        node.external_id,
        linkedNames(graph, node, "in"),
        linkedNames(graph, node, "out"),
        (node.meta?.coms || []).length,
        (node.feeders || []).join(", "),
        zonesForNode(node),
        status(node),
        source(node),
      ],
    }));
    return renderTable(container, ["EDFA", "OLT origen", "Chasis asociados", "COM", "Feeders", "Zonas", "Estado en Excel", "Origen Excel"], rows, onSelect, countElement);
  }

  if (tab === "chasis") {
    const rows = graph.byLayer.CHASIS.map(node => ({
      node,
      values: [
        node.external_id,
        node.meta?.ratio || "",
        linkedNames(graph, node, "in"),
        linkedNames(graph, node, "out"),
        node.meta?.inputs?.length || 0,
        node.meta?.outputs?.length || 0,
        (node.feeders || []).join(", "),
        zonesForNode(node),
        source(node),
      ],
    }));
    return renderTable(container, ["Chasis", "Splitter", "EDFA origen", "ODF destino", "Entradas", "Salidas", "Feeders", "Zonas", "Origen Excel"], rows, onSelect, countElement);
  }

  const rows = graph.byLayer.ODF.map(node => ({
    node,
    values: [
      node.external_id,
      (node.feeders || []).join(", "),
      zonesForNode(node),
      linkedNames(graph, node, "in"),
      node.anomalies?.darkCount || 0,
      node.meta?.rows?.length || 0,
      status(node),
      source(node),
    ],
  }));
  return renderTable(container, ["ODF", "Feeder", "Zonas", "Chasis origen", "Hilos oscuros", "Filas", "Estado en Excel", "Origen Excel"], rows, onSelect, countElement);
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCSV(headers, rows, filename) {
  const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportCSV(graph, filename = "hub-castillito-inventario.csv") {
  const headers = ["Capa", "Equipo", "Feeders", "Dañado", "Vacío", "Segmentado", "Hilos oscuros", "Detalle"];
  const rows = graph.nodes.map(node => {
    const anomaly = node.anomalies || {};
    return [
      node.layer,
      node.external_id,
      (node.feeders || []).join(" | "),
      anomaly.hasDamaged ? "Sí" : "No",
      anomaly.hasVacant ? "Sí" : "No",
      anomaly.hasSegmented ? "Sí" : "No",
      anomaly.darkCount || 0,
      JSON.stringify(node.meta || {}),
    ];
  });
  downloadCSV(headers, rows, filename);
}
