const localApi = `${window.location.protocol}//${window.location.hostname}:8000/api/v1`;
const API = window.NOC_API_BASE || (window.location.port === "5500" ? localApi : `${window.location.origin}/api/v1`);
export const PROJECT_ID = "";

async function request(path, options) {
  const requestOptions = { ...options };
  const headers = new Headers(requestOptions.headers || {});
  const operator = localStorage.getItem("noc-operator-name")?.trim();
  if (operator && requestOptions.method && requestOptions.method !== "GET") {
    headers.set("X-Operator", encodeURIComponent(operator));
  }
  requestOptions.headers = headers;
  const response = await fetch(`${API}${path}`, requestOptions);
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      detail = body.detail || detail;
    } catch {
      // Keep the HTTP status when the server does not return JSON.
    }
    throw new Error(detail);
  }
  if (response.status === 204) return null;
  return response.json();
}

export function fetchProjects() {
  return request("/projects");
}

export function createProject(project) {
  return request("/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
}

export function updateProject(projectId, project) {
  return request(`/projects/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
}

export function createNode(node) {
  return request("/nodes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(node),
  });
}

export function updateNode(projectId, nodeId, values) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}?project_id=${encodeURIComponent(projectId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
  );
}

export function updateNodePanelProfile(projectId, nodeId, profile) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/panel-profile?project_id=${encodeURIComponent(projectId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    },
  );
}

export function deleteNodePanelProfile(projectId, nodeId) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/panel-profile?project_id=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );
}

export function deleteNode(projectId, nodeId) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}?project_id=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );
}

export function updateNodeTechnical(projectId, nodeId, technical) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/technical?project_id=${encodeURIComponent(projectId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(technical),
    },
  );
}

export function fetchPorts(projectId, nodeId) {
  return request(`/nodes/${encodeURIComponent(nodeId)}/ports?project_id=${encodeURIComponent(projectId)}`);
}

export function createPort(projectId, nodeId, label) {
  return request(`/nodes/${encodeURIComponent(nodeId)}/ports?project_id=${encodeURIComponent(projectId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });
}

export function updatePort(projectId, nodeId, portKey, values) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/ports/${encodeURIComponent(portKey)}?project_id=${encodeURIComponent(projectId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
  );
}

export function fetchPortHistory(projectId, nodeId, portKey) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/ports/${encodeURIComponent(portKey)}/history?project_id=${encodeURIComponent(projectId)}`,
  );
}

export function updatePortsBulk(projectId, nodeId, values) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/ports/bulk?project_id=${encodeURIComponent(projectId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    },
  );
}

export function deletePort(projectId, nodeId, portKey) {
  return request(
    `/nodes/${encodeURIComponent(nodeId)}/ports/${encodeURIComponent(portKey)}?project_id=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );
}

export function createManualEdge(edge) {
  return request("/edges", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(edge),
  });
}

export function applyRouteSimulation(change) {
  return request("/route-simulations/apply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
}

export function deleteManualEdge(projectId, edgeId) {
  return request(
    `/edges/${encodeURIComponent(edgeId)}?project_id=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );
}

export function fetchNodes(projectId) {
  return request(`/nodes?project_id=${encodeURIComponent(projectId)}`);
}

export function fetchEdges(projectId) {
  return request(`/edges?project_id=${encodeURIComponent(projectId)}`);
}

export function fetchFeeders(projectId) {
  return request(`/feeders?project_id=${encodeURIComponent(projectId)}`);
}

export function fetchImports(projectId) {
  return request(`/imports?project_id=${encodeURIComponent(projectId)}`);
}

export function fetchSimulations(projectId) {
  return request(`/simulations?project_id=${encodeURIComponent(projectId)}`);
}

export function analyzeExcelImport(projectId, file) {
  const form = new FormData();
  form.append("project_id", projectId);
  form.append("file", file);
  return request("/imports/analyze", { method: "POST", body: form });
}

export function applyExcelImport(projectId, file) {
  const form = new FormData();
  form.append("project_id", projectId);
  form.append("file", file);
  return request("/imports/apply", { method: "POST", body: form });
}

export async function checkApi() {
  const response = await fetch(`${API.replace("/api/v1", "")}/health`);
  if (!response.ok) throw new Error(`API ${response.status}`);
  return response.json();
}

export function fetchTraceability(projectId) {
  return request(`/traceability?project_id=${encodeURIComponent(projectId)}`);
}

export function upsertTraceabilityRoute(projectId, portKey, payload) {
  return request(
    `/traceability/${encodeURIComponent(portKey)}?project_id=${encodeURIComponent(projectId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

export function deleteTraceabilityRoute(projectId, portKey) {
  return request(
    `/traceability/${encodeURIComponent(portKey)}?project_id=${encodeURIComponent(projectId)}`,
    { method: "DELETE" },
  );
}

export function bulkUpsertTraceability(projectId, records, replace = false) {
  return request(`/traceability/bulk?project_id=${encodeURIComponent(projectId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ replace, records }),
  });
}

export function syncTraceabilityFromTopology(projectId) {
  return request(`/traceability/sync-from-topology?project_id=${encodeURIComponent(projectId)}`, {
    method: "POST",
  });
}

export function saveEquipmentCalibration(projectId, calibration) {
  return request(`/traceability/calibration?project_id=${encodeURIComponent(projectId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ calibration }),
  });
}
