import { renderDeviceFront } from "./hub-rack.js?v=20261210-v3-11";
import { confirmAction, promptValues } from "./app-dialog.js?v=1";

const $ = id => document.getElementById(id);
const localApi = `${location.protocol}//${location.hostname}:8000/api/v1`;
const API = window.NOC_API_BASE || (location.port === '5500' ? localApi : `${location.origin}/api/v1`);
const state = { projectId: '', nodes: [], edges: [], internals: [], selectedNode: '', activeView: 'topology', tool: 'select', positions: {}, dragging: null, panning: null, connectFirst: '', pendingPort: null, zoom: 1, canvasSize: { width: 760, height: 560 } };
const baseSections = ['.page-heading', '.kpi-grid', '.workspace', '.app-footer'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, { ...options, headers: { ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) } });
  if (!response.ok) { let message = `${response.status} ${response.statusText}`; try { message = (await response.json()).detail || message; } catch {} throw new Error(message); }
  return response.status === 204 ? null : response.json();
}
function projectId() { return $('noc-selector')?.value || ''; }
function showView(view) {
  state.activeView = view;
  const isCabling = view === 'cabling';
  const isTrace = view === 'traceability';
  if (!isCabling && $('cabling-front-modal').open) $('cabling-front-modal').close();
  baseSections.forEach(selector => document.querySelectorAll(selector).forEach(el => el.classList.toggle('hidden', isCabling || isTrace)));
  $('cabling-workspace').classList.toggle('hidden', !isCabling);
  $('traceability-workspace')?.classList.toggle('hidden', !isTrace);
  document.querySelectorAll('.primary-nav [data-view]').forEach(button => {
    button.classList.toggle('active', button.dataset.view === view);
    if (button.dataset.view === view) button.setAttribute('aria-current','page'); else button.removeAttribute('aria-current');
  });
  if (isCabling) load().catch(error => toast(error.message));
  if (isTrace) window.dispatchEvent(new CustomEvent('ftth-traceability-open'));
}
let frontPanelReturnFocus = null;
function openFrontPanel(node) {
  const modal = $('cabling-front-modal');
  $('cabling-front-title').textContent = `${node.external_id} · ${node.layer}`;
  frontPanelReturnFocus = document.activeElement;
  renderDeviceFront($('cabling-front-render'), node, {
    showBuffers: true,
    ports: node.ports || [],
    onPortSelect: selection => {
      const selectedNode = state.nodes.find(item => item.external_id === selection.nodeId);
      if (selectedNode) selectCanvasPort(selectedNode.id, selection.portKey);
    },
  });
  if (!modal.open) modal.showModal();
  $('cabling-front-close').focus();
}
function toast(message) {
  const node = $('toast'); if (!node) return;
  node.textContent = message; node.classList.remove('hidden');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.add('hidden'), 4000);
}
function nodeName(node) { return `${node.external_id} · ${node.layer}`; }
function portName(node, key) { return (node.ports || []).find(port => port.port_key === key)?.alias || (node.ports || []).find(port => port.port_key === key)?.label || key; }
async function load() {
  state.projectId = projectId();
  if (!state.projectId) { $('cabling-tree').innerHTML = '<p class="muted">Selecciona un NOC para comenzar.</p>'; return; }
  const [nodes, edges, internals] = await Promise.all([
    api(`/nodes?project_id=${encodeURIComponent(state.projectId)}`),
    api(`/edges?project_id=${encodeURIComponent(state.projectId)}`),
    api(`/internal-cross-connects?project_id=${encodeURIComponent(state.projectId)}`),
  ]);
  state.nodes = await Promise.all(nodes.map(async node => ({ ...node, ports: await api(`/nodes/${encodeURIComponent(node.id)}/ports?project_id=${encodeURIComponent(state.projectId)}`) })));
  state.edges = edges; state.internals = internals; loadPositions();
  if (!state.selectedNode || !state.nodes.some(node => node.id === state.selectedNode)) state.selectedNode = state.nodes[0]?.id || '';
  renderAll();
}
function renderAll() { renderDirectory(); renderCanvas(); populateForm(); renderConnections(); updateToolButtons(); }
function layoutKey() { return `ftth-cabling-layout:${state.projectId}`; }
function loadPositions() { try { state.positions = JSON.parse(localStorage.getItem(layoutKey()) || '{}') || {}; } catch { state.positions = {}; } }
function savePositions() { try { localStorage.setItem(layoutKey(), JSON.stringify(state.positions)); } catch {} }
function applyCanvasZoom() {
  const svg=$('cabling-svg');
  svg.style.width=`${state.canvasSize.width*state.zoom}px`;
  svg.style.height=`${state.canvasSize.height*state.zoom}px`;
  svg.style.minWidth='0';
  svg.style.minHeight='0';
  $('cabling-zoom-reset').textContent=`${Math.round(state.zoom*100)}%`;
}
function setCanvasZoom(value, focalPoint) {
  const canvas=$('cabling-canvas'),previous=state.zoom;
  const next=Math.min(1.7,Math.max(.55,value));
  if(next===previous)return;
  const anchor=focalPoint||{x:canvas.clientWidth/2,y:canvas.clientHeight/2};
  const contentX=canvas.scrollLeft+anchor.x,contentY=canvas.scrollTop+anchor.y;
  state.zoom=next;
  applyCanvasZoom();
  const ratio=next/previous;
  canvas.scrollLeft=contentX*ratio-anchor.x;
  canvas.scrollTop=contentY*ratio-anchor.y;
}
function updateToolButtons() { document.querySelectorAll('[data-tool]').forEach(button => button.classList.toggle('active', button.dataset.tool === state.tool)); }
function renderDirectory() {
  const groups = ['OLT','EDFA','CHASIS','ODF'];
  const query = ($('cabling-search')?.value || '').trim().toLowerCase();
  $('cabling-tree').innerHTML = groups.map(layer => {
    const nodes = state.nodes.filter(node => node.layer === layer).filter(node => !query || `${node.external_id} ${node.layer} ${(node.ports||[]).map(port => `${port.alias||''} ${port.label||''} ${port.port_key}`).join(' ')}`.toLowerCase().includes(query));
    if (query && !nodes.length) return '';
    return `<div class="tree-group"><button type="button" class="tree-folder" data-layer="${layer}">▾　📁 ${layer} <span>(${nodes.length})</span></button>${nodes.map(node => `<button type="button" class="tree-child ${node.id === state.selectedNode ? 'selected' : ''}" data-node="${esc(node.id)}">▣　${esc(node.external_id)}</button>${node.id === state.selectedNode ? node.ports.slice(0,18).map(port => `<button type="button" class="tree-leaf" data-port-node="${esc(node.id)}" data-port="${esc(port.port_key)}">↳　${esc(port.alias || port.label)}</button>`).join('') : ''}`).join('')}</div>`;
  }).join('') + (query ? '' : `<button type="button" data-filter="external">↗　Enlaces externos (${state.edges.length})</button><button type="button" data-filter="internal">⌁　Cruces internos (${state.internals.length})</button><button type="button" data-filter="pending">◷　Pendientes (${state.internals.filter(row => row.status === 'pending').length})</button>`);
  if (query && !$('cabling-tree').innerHTML) $('cabling-tree').innerHTML = '<p class="muted">No hay coincidencias para esa búsqueda.</p>';
  $('cabling-tree').querySelectorAll('[data-node]').forEach(button => button.addEventListener('click', () => { state.selectedNode = button.dataset.node; renderAll(); }));
  $('cabling-tree').querySelectorAll('[data-port]').forEach(button => button.addEventListener('click', () => { state.selectedNode = button.dataset.portNode; renderAll(); $('cabling-source').value = button.dataset.portNode; updatePorts(button.dataset.portNode); $('cabling-source-port').value = button.dataset.port; updateTargetPorts(); }));
  $('cabling-tree').querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => { const kind = button.dataset.filter; $('cabling-canvas-title').textContent = kind === 'external' ? 'Enlaces externos' : kind === 'internal' ? 'Cruces internos' : 'Conexiones pendientes'; renderCanvas(kind); }));
}
function svgEl(name, attrs = {}) { const el = document.createElementNS('http://www.w3.org/2000/svg', name); Object.entries(attrs).forEach(([key,value]) => el.setAttribute(key,value)); return el; }
function defaultPosition(index) { return { x: 40 + (index % 4) * 210, y: 45 + Math.floor(index / 4) * 175 }; }
function nodePosition(node, index) { return state.positions[node.id] || defaultPosition(index); }
function selectCanvasPort(nodeId, portKey) {
  const node = state.nodes.find(item => item.id === nodeId);
  if (!node) return;
  if (!state.pendingPort) {
    state.pendingPort = { nodeId, portKey };
    state.selectedNode = nodeId;
    state.tool = 'connect';
    renderAll();
    $('cabling-type').value = 'internal';
    $('cabling-source').value = nodeId;
    updatePorts(nodeId);
    $('cabling-source-port').value = portKey;
    updateTargetPorts();
    $('cabling-target-node-wrap').hidden = true;
    $('cabling-status-wrap').hidden = false;
    $('cabling-selection').textContent = `Puerto origen: ${nodeName(node)} / ${portName(node, portKey)}. Selecciona el puerto destino.`;
    updateToolButtons();
    return;
  }
  const first = state.pendingPort;
  if (first.nodeId === nodeId && first.portKey === portKey) {
    toast('Selecciona un puerto distinto para completar la conexión.');
    return;
  }
  const internal = first.nodeId === nodeId;
  state.selectedNode = first.nodeId;
  state.pendingPort = null;
  renderAll();
  $('cabling-source').value = first.nodeId;
  updatePorts(first.nodeId);
  $('cabling-source-port').value = first.portKey;
  $('cabling-type').value = internal ? 'internal' : 'external';
  if (internal) updateTargetPorts();
  $('cabling-target-node-wrap').hidden = internal;
  $('cabling-status-wrap').hidden = !internal;
  if (!internal) {
    $('cabling-target').value = nodeId;
    updateTargetPorts();
  }
  $('cabling-target-port').value = portKey;
  $('cabling-selection').textContent = `${internal ? 'Cruce interno' : 'Enlace externo'} preparado: ${portName(state.nodes.find(n => n.id === first.nodeId), first.portKey)} → ${portName(node, portKey)}. Revisa y guarda.`;
  state.tool = 'select';
  updateToolButtons();
}

function renderCanvas(filter = 'all') {
  const svg = $('cabling-svg'); svg.replaceChildren();
  const nodes = state.nodes; const positions = new Map();
  nodes.forEach((node,index) => positions.set(node.id,nodePosition(node,index)));
  const maxX = Math.max(760, ...[...positions.values()].map(p=>p.x+185));
  const maxY = Math.max(500, ...[...positions.values()].map(p=>p.y+175));
  state.canvasSize={width:maxX+50,height:maxY+45};
  svg.setAttribute('viewBox', `0 0 ${state.canvasSize.width} ${state.canvasSize.height}`);
  svg.setAttribute('width', state.canvasSize.width); svg.setAttribute('height', state.canvasSize.height);
  state.edges.filter(edge => filter === 'all' || filter === 'external').forEach(edge => {
    const a=positions.get(edge.from_node), b=positions.get(edge.to_node); if(!a||!b)return;
    const path=svgEl('path',{d:`M ${a.x+165} ${a.y+58} C ${a.x+205} ${a.y+58}, ${b.x-35} ${b.y+58}, ${b.x} ${b.y+58}`,class:'cabling-link'}); svg.append(path);
    const label=svgEl('text',{x:(a.x+b.x+165)/2,y:(a.y+b.y+116)/2-8,class:'cabling-link-label'}); label.textContent=edge.label||'Enlace externo'; svg.append(label);
  });
  state.internals.filter(row => filter === 'all' || filter === 'internal' || (filter === 'pending' && row.status === 'pending')).forEach(row => {
    const p=positions.get(row.node_id); if(!p)return;
    const path=svgEl('path',{d:`M ${p.x+30} ${p.y+145} C ${p.x-8} ${p.y+180}, ${p.x+170} ${p.y+180}, ${p.x+132} ${p.y+145}`,class:`cabling-link internal ${row.status === 'pending'?'pending':''}`}); svg.append(path);
  });
  nodes.forEach((node,index) => {
    if(filter==='external' && !state.edges.some(edge=>edge.from_node===node.id||edge.to_node===node.id))return;
    if(filter==='internal' && !state.internals.some(row=>row.node_id===node.id))return;
    if(filter==='pending' && !state.internals.some(row=>row.node_id===node.id&&row.status==='pending'))return;
    const p=positions.get(node.id); const group=svgEl('g',{class:`cabling-node ${node.id===state.selectedNode?'selected':''}`,tabindex:'0',role:'button','data-node-id':node.id});
    group.append(svgEl('rect',{x:p.x,y:p.y,width:165,height:150,rx:11}));
    const type=svgEl('text',{x:p.x+13,y:p.y+23,class:'node-type'}); type.textContent=node.layer; group.append(type);
    const title=svgEl('text',{x:p.x+13,y:p.y+49,class:'node-title'}); title.textContent=node.external_id.slice(0,21); group.append(title);
    const ports=svgEl('text',{x:p.x+13,y:p.y+76}); ports.textContent=`${node.ports.length} puertos disponibles`; group.append(ports);
    const conn=svgEl('text',{x:p.x+13,y:p.y+96,class:'node-type'}); conn.textContent=`${state.edges.filter(e=>e.from_node===node.id||e.to_node===node.id).length} enlaces · ${state.internals.filter(e=>e.node_id===node.id).length} cruces`; group.append(conn);
    const portCaption=svgEl('text',{x:p.x+13,y:p.y+116,class:'node-type'}); portCaption.textContent='PUERTOS · SELECCIONA DOS'; group.append(portCaption);
    node.ports.slice(0,6).forEach((port,portIndex)=>{ const col=portIndex%3,row=Math.floor(portIndex/3); const cx=p.x+20+col*61,cy=p.y+130+row*13; const internalUse=state.internals.find(link=>link.node_id===node.id&&(link.from_port_key===port.port_key||link.to_port_key===port.port_key)); const externalUse=state.edges.find(link=>(link.from_node===node.id&&link.from_port_key===port.port_key)||(link.to_node===node.id&&link.to_port_key===port.port_key)); const useClass=internalUse?(internalUse.status==='confirmed'?'connected':'pending'):externalUse?'connected':'available'; const dot=svgEl('circle',{cx,cy,r:4.5,class:`cabling-port ${useClass} ${state.pendingPort?.nodeId===node.id&&state.pendingPort?.portKey===port.port_key?'active':''}`,tabindex:'0',role:'button','data-port-key':port.port_key,'aria-label':`Seleccionar ${port.alias||port.label||port.port_key}`}); const title=svgEl('title'); title.textContent=`${port.alias||port.label||port.port_key} · ${internalUse?'Cruce interno '+internalUse.status:externalUse?'Enlace externo registrado':'Sin conexión documentada'}`; dot.append(title); dot.addEventListener('pointerdown',event=>event.stopPropagation()); dot.addEventListener('click',event=>{event.stopPropagation();selectCanvasPort(node.id,port.port_key);}); dot.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();selectCanvasPort(node.id,port.port_key);}}); group.append(dot); });
    if(node.ports.length>6){const more=svgEl('text',{x:p.x+112,y:p.y+143,class:'node-type'});more.textContent=`+${node.ports.length-6}`;group.append(more);}
    group.addEventListener('click',event=>{
      if(state.dragging?.moved)return;
      if(state.tool==='connect'){
        if(!state.connectFirst){state.connectFirst=node.id;state.selectedNode=node.id;renderAll();$('cabling-source').value=node.id;updatePorts(node.id);$('cabling-selection').textContent=`Origen elegido: ${nodeName(node)}. Elige el equipo destino.`;return;}
        const first=state.connectFirst; state.selectedNode=first; renderAll(); $('cabling-source').value=first; updatePorts(first);
        if(first===node.id){$('cabling-type').value='internal';$('cabling-target-node-wrap').hidden=true;$('cabling-status-wrap').hidden=false;$('cabling-selection').textContent='Equipo seleccionado para cruce interno. Selecciona los dos puertos en el inspector.';}
        else{$('cabling-type').value='external';$('cabling-target-node-wrap').hidden=false;$('cabling-status-wrap').hidden=true;$('cabling-target').value=node.id;updateTargetPorts();$('cabling-selection').textContent='Equipos origen y destino elegidos. Selecciona los puertos en el inspector.';}
        state.connectFirst='';return;
      }
      state.selectedNode=node.id; renderAll();
    });
    group.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();state.selectedNode=node.id;renderAll();}});
    group.addEventListener('dblclick',event=>{event.preventDefault();openFrontPanel(node);});
    group.addEventListener('pointerdown',event=>{
      if(state.tool!=='select') return;
      const rect=svg.getBoundingClientRect(); const scaleX=(svg.viewBox.baseVal.width||maxX+50)/rect.width; const scaleY=(svg.viewBox.baseVal.height||maxY+45)/rect.height;
      state.dragging={id:node.id,startX:event.clientX,startY:event.clientY,origin:{...p},scaleX,scaleY,moved:false};
      group.setPointerCapture?.(event.pointerId);
    });
    group.addEventListener('pointermove',event=>{
      const drag=state.dragging; if(!drag||drag.id!==node.id)return;
      const dx=(event.clientX-drag.startX)*drag.scaleX, dy=(event.clientY-drag.startY)*drag.scaleY;
      if(Math.abs(dx)+Math.abs(dy)>4) drag.moved=true;
      if(drag.moved){state.positions[node.id]={x:Math.max(8,drag.origin.x+dx),y:Math.max(8,drag.origin.y+dy)}; group.setAttribute('transform',`translate(${state.positions[node.id].x-p.x} ${state.positions[node.id].y-p.y})`);}
    });
    group.addEventListener('pointerup',()=>{if(state.dragging?.id===node.id){if(state.dragging.moved){savePositions();state.selectedNode=node.id;renderAll();}state.dragging=null;}});
    svg.append(group);
  });
  applyCanvasZoom();
  $('cabling-counts').textContent=`${nodes.length} equipos · ${state.edges.length} enlaces externos · ${state.internals.length} cruces internos`;
  const selected=nodes.find(node=>node.id===state.selectedNode); $('cabling-selection').textContent=selected?`Seleccionado: ${nodeName(selected)}`:'Selecciona un equipo para inspeccionarlo';
}
function fillSelect(select, options, selected) { select.innerHTML=options.map(option=>`<option value="${esc(option.value)}">${esc(option.label)}</option>`).join(''); if(selected && options.some(option=>option.value===selected)) select.value=selected; }
function populateForm() {
  const source=$('cabling-source'), target=$('cabling-target'), type=$('cabling-type');
  const options=state.nodes.map(node=>({value:node.id,label:nodeName(node)}));
  fillSelect(source,options,state.selectedNode);
  const currentTarget=options.some(option=>option.value===target.value&&option.value!==source.value)?target.value:undefined;
  const targetSelection=type.value==='external'
    ? currentTarget||options.find(option=>option.value!==source.value)?.value
    : state.selectedNode;
  fillSelect(target,options,targetSelection);
  updatePorts(source.value);
  $('cabling-target-node-wrap').hidden=type.value==='internal';
  $('cabling-status-wrap').hidden=type.value==='external';
  updateTargetPorts();
}
function updatePorts(nodeId) { const node=state.nodes.find(item=>item.id===nodeId); fillSelect($('cabling-source-port'),(node?.ports||[]).map(port=>({value:port.port_key,label:port.alias||port.label}))); }
function updateTargetPorts() {
  const type=$('cabling-type').value; const nodeId=type==='internal' ? $('cabling-source').value : $('cabling-target').value;
  const node=state.nodes.find(item=>item.id===nodeId); fillSelect($('cabling-target-port'),(node?.ports||[]).map(port=>({value:port.port_key,label:port.alias||port.label})));
}
function renderConnections() {
  const node=state.nodes.find(item=>item.id===state.selectedNode);
  const frontButton=$('cabling-open-front');
  frontButton.disabled=!node;
  frontButton.textContent=node?`Abrir panel frontal · ${node.external_id}`:'Abrir panel frontal del equipo';
  if(!node){$('cabling-connections').innerHTML='<p class="muted">No hay equipos disponibles.</p>';return;}
  const internals=state.internals.filter(row=>row.node_id===node.id); const externals=state.edges.filter(edge=>edge.from_node===node.id||edge.to_node===node.id);
  const cards=[...internals.map(row=>({kind:'internal',row})),...externals.map(row=>({kind:'external',row}))];
  $('cabling-connections').innerHTML=cards.length?cards.map(({kind,row})=>{
    const internal=kind==='internal'; const a=internal?portName(node,row.from_port_key):row.from_node===node.id?(row.from_port_label||row.from_port_key):row.to_port_label||row.to_port_key;
    const b=internal?portName(node,row.to_port_key):row.from_node===node.id?(row.to_port_label||row.to_port_key):row.from_port_label||row.from_port_key;
    const peer=internal?node.external_id:(state.nodes.find(n=>n.id===(row.from_node===node.id?row.to_node:row.from_node))?.external_id||'Equipo');
    return `<article class="cabling-connection"><strong>${internal?'⌁ Cruce interno':'↗ Enlace externo'} · ${esc(row.label||peer)}</strong><span>${esc(a)} → ${esc(b)}${internal?` · ${row.status==='confirmed'?'Confirmado':'Pendiente'}`:` · ${row.is_manual?'Manual':'Importado'}`}</span>${internal?`${row.notes?`<small>${esc(row.notes)}</small>`:''}<button type="button" data-edit="${row.id}">Editar</button><button type="button" data-status="${row.id}" data-next="${row.status==='confirmed'?'pending':'confirmed'}">${row.status==='confirmed'?'Marcar pendiente':'Confirmar cruce'}</button><button type="button" data-delete="${row.id}">Eliminar</button>`:(row.is_manual?`<button type="button" data-delete-edge="${row.id}">Eliminar enlace manual</button>`:'<small>Registro importado · solo lectura</small>')}</article>`;
  }).join(''):'<p class="muted">Este equipo todavía no tiene conexiones registradas.</p>';
  $('cabling-connections').querySelectorAll('[data-edit]').forEach(button=>button.addEventListener('click',async()=>{
    const row=state.internals.find(item=>item.id===button.dataset.edit);
    if(!row)return;
    const values=await promptValues('Editar cruce interno','Actualiza la etiqueta y las observaciones del cruce.',[
      {name:'label',label:'Etiqueta',value:row.label||'',maxLength:120},
      {name:'notes',label:'Observaciones',value:row.notes||'',maxLength:500,multiline:true},
    ],{confirmLabel:'Guardar cambios'});
    if(!values)return;
    try{await api(`/internal-cross-connects/${row.id}?project_id=${encodeURIComponent(state.projectId)}`,{method:'PATCH',body:JSON.stringify({label:values.label.trim()||null,notes:values.notes.trim()})});await load();toast('Cruce interno actualizado.');}catch(error){toast(error.message);}
  }));
  $('cabling-connections').querySelectorAll('[data-status]').forEach(button=>button.addEventListener('click',async()=>{try{await api(`/internal-cross-connects/${button.dataset.status}?project_id=${encodeURIComponent(state.projectId)}`,{method:'PATCH',body:JSON.stringify({status:button.dataset.next})});await load();toast('Estado de verificación actualizado.');}catch(error){toast(error.message);}}));
  $('cabling-connections').querySelectorAll('[data-delete]').forEach(button=>button.addEventListener('click',async()=>{
    if(!await confirmAction('Eliminar cruce interno','La relación se eliminará permanentemente del inventario.',{confirmLabel:'Eliminar cruce',danger:true}))return;
    try{await api(`/internal-cross-connects/${button.dataset.delete}?project_id=${encodeURIComponent(state.projectId)}`,{method:'DELETE'});await load();toast('Cruce eliminado.');}catch(error){toast(error.message);}
  }));
  $('cabling-connections').querySelectorAll('[data-delete-edge]').forEach(button=>button.addEventListener('click',async()=>{
    if(!await confirmAction('Eliminar enlace externo manual','El enlace dejará de formar parte de las rutas registradas.',{confirmLabel:'Eliminar enlace',danger:true}))return;
    try{await api(`/edges/${button.dataset.deleteEdge}?project_id=${encodeURIComponent(state.projectId)}`,{method:'DELETE'});await load();toast('Enlace externo eliminado.');}catch(error){toast(error.message);}
  }));
}
$('cabling-form').addEventListener('submit',async event=>{
  event.preventDefault(); const internal=$('cabling-type').value==='internal';
  const payload=internal?{project_id:state.projectId,node_id:$('cabling-source').value,from_port_key:$('cabling-source-port').value,to_port_key:$('cabling-target-port').value,label:$('cabling-label').value.trim()||null,status:$('cabling-status').value,notes:$('cabling-notes').value.trim()}:{project_id:state.projectId,from_node:$('cabling-source').value,to_node:$('cabling-target').value,from_port_key:$('cabling-source-port').value,to_port_key:$('cabling-target-port').value,label:$('cabling-label').value.trim()||null};
  try{await api(internal?'/internal-cross-connects':'/edges',{method:'POST',body:JSON.stringify(payload)});state.pendingPort=null;state.selectedNode=payload.node_id||payload.from_node;await load();$('cabling-label').value='';$('cabling-notes').value='';toast(internal?'Cruce interno guardado.':'Enlace externo guardado.');}catch(error){toast(error.message);}
});
$('cabling-type').addEventListener('change',()=>{ $('cabling-target-node-wrap').hidden=$('cabling-type').value==='internal'; $('cabling-status-wrap').hidden=$('cabling-type').value==='external'; updateTargetPorts(); });
$('cabling-source').addEventListener('change',()=>{state.selectedNode=$('cabling-source').value;updatePorts(state.selectedNode);if($('cabling-type').value==='internal')updateTargetPorts();renderCanvas();renderConnections();});
$('cabling-target').addEventListener('change',updateTargetPorts);

function tracePortRoute() {
  const startNode=$('cabling-source').value; const startPort=$('cabling-source-port').value;
  if(!startNode||!startPort){$('cabling-route-result').textContent='Selecciona un equipo y un puerto de origen.';return;}
  const key=(node,port)=>`${node}::${port}`; const adjacency=new Map();
  const connect=(a,b,meta)=>{if(!adjacency.has(a))adjacency.set(a,[]);if(!adjacency.has(b))adjacency.set(b,[]);adjacency.get(a).push({key:b,meta});adjacency.get(b).push({key:a,meta});};
  const edgesWithoutPorts=state.edges.filter(edge=>!edge.from_port_key||!edge.to_port_key).length;
  state.edges.filter(edge=>edge.from_port_key&&edge.to_port_key).forEach(edge=>connect(key(edge.from_node,edge.from_port_key),key(edge.to_node,edge.to_port_key),{type:'external',label:edge.label||'Enlace externo'}));
  state.internals.forEach(row=>connect(key(row.node_id,row.from_port_key),key(row.node_id,row.to_port_key),{type:'internal',label:row.label||'Cruce interno',status:row.status}));
  const start=key(startNode,startPort), queue=[start], previous=new Map([[start,null]]), via=new Map();
  while(queue.length){const current=queue.shift();for(const next of adjacency.get(current)||[]){if(previous.has(next.key))continue;previous.set(next.key,current);via.set(next.key,next.meta);queue.push(next.key);}}
  const reachable=[...previous.keys()]; const parts=reachable.map(item=>{const [nodeId,portKey]=item.split('::');const node=state.nodes.find(value=>value.id===nodeId);return `${node?.external_id||'Equipo'} / ${portName(node||{ports:[]},portKey)}`;});
  const links=[];for(const item of reachable){if(previous.get(item)!==null){const meta=via.get(item);links.push(`${meta.type==='internal'?'Cruce interno':'Enlace externo'}${meta.status==='pending'?' (pendiente)':''}: ${meta.label}`);}}
  $('cabling-route-result').innerHTML=reachable.length>1?`<strong>${reachable.length} puertos alcanzables · ${links.length} conexiones</strong><br>${parts.map(esc).join('<br>')}<br><br>${links.map(esc).join('<br>')}${edgesWithoutPorts?`<br><br><span>${edgesWithoutPorts} enlace(s) no tienen ambos puertos documentados y no pueden trazarse.</span>`:''}`:'<strong>Sin continuidad registrada.</strong><br>No se encontró otra conexión desde este puerto.'+(edgesWithoutPorts?`<br>${edgesWithoutPorts} enlace(s) no tienen ambos puertos documentados.`:'');
}
$('cabling-trace').addEventListener('click',tracePortRoute);
$('cabling-open-front').addEventListener('click',()=>{const node=state.nodes.find(item=>item.id===state.selectedNode);if(node)openFrontPanel(node);});
$('cabling-front-close').addEventListener('click',()=>$('cabling-front-modal').close());
$('cabling-front-modal').addEventListener('click',event=>{if(event.target===$('cabling-front-modal'))$('cabling-front-modal').close();});
$('cabling-front-modal').addEventListener('close',()=>{const target=frontPanelReturnFocus;frontPanelReturnFocus=null;if(target?.isConnected)target.focus();});
$('cabling-search')?.addEventListener('input',renderDirectory);
document.querySelectorAll('[data-tool]').forEach(button=>button.addEventListener('click',()=>{state.tool=button.dataset.tool;state.connectFirst='';state.pendingPort=null;renderCanvas();updateToolButtons();$('cabling-selection').textContent=state.tool==='connect'?'Modo conexión: selecciona equipo origen y destino en el plano; completa los puertos y guarda para confirmar.':'Modo selección: arrastra equipos para organizar el plano.';}));
$('cabling-reset-layout')?.addEventListener('click',()=>{state.positions={};savePositions();renderCanvas();toast('Distribución del plano restablecida.');});
$('cabling-refresh').addEventListener('click',()=>load().catch(error=>toast(error.message)));
$('cabling-zoom-in').addEventListener('click',()=>setCanvasZoom(state.zoom+.1));
$('cabling-zoom-out').addEventListener('click',()=>setCanvasZoom(state.zoom-.1));
$('cabling-zoom-reset').addEventListener('click',()=>setCanvasZoom(1));
$('cabling-fit').addEventListener('click',()=>{
  const canvas=$('cabling-canvas');
  const width=Math.max(1,canvas.clientWidth-24),height=Math.max(1,canvas.clientHeight-24);
  setCanvasZoom(Math.min(1.7,Math.max(.55,Math.min(width/state.canvasSize.width,height/state.canvasSize.height))));
  canvas.scrollTo({left:0,top:0,behavior:'smooth'});
});
$('cabling-canvas').addEventListener('wheel',event=>{
  if(!event.ctrlKey&&!event.metaKey)return;
  event.preventDefault();
  const bounds=$('cabling-canvas').getBoundingClientRect();
  setCanvasZoom(state.zoom+(event.deltaY<0?.08:-.08),{x:event.clientX-bounds.left,y:event.clientY-bounds.top});
},{passive:false});
$('cabling-canvas').addEventListener('pointerdown',event=>{
  if(event.button!==0||event.target.closest?.('.cabling-node'))return;
  const canvas=$('cabling-canvas');
  state.panning={pointerId:event.pointerId,x:event.clientX,y:event.clientY,left:canvas.scrollLeft,top:canvas.scrollTop};
  canvas.setPointerCapture?.(event.pointerId);
  canvas.classList.add('panning');
});
$('cabling-canvas').addEventListener('pointermove',event=>{
  const pan=state.panning;
  if(!pan||pan.pointerId!==event.pointerId)return;
  const canvas=$('cabling-canvas');
  canvas.scrollLeft=pan.left-(event.clientX-pan.x);
  canvas.scrollTop=pan.top-(event.clientY-pan.y);
});
const stopCanvasPan=()=>{$('cabling-canvas').classList.remove('panning');state.panning=null;};
$('cabling-canvas').addEventListener('pointerup',stopCanvasPan);
$('cabling-canvas').addEventListener('pointercancel',stopCanvasPan);
$('nav-cabling').addEventListener('click',()=>showView('cabling'));
$('nav-traceability')?.addEventListener('click',()=>showView('traceability'));
$('nav-topology').addEventListener('click',()=>showView('topology'));
$('nav-inventory').addEventListener('click',()=>showView('inventory'));
$('nav-alerts').addEventListener('click',()=>showView('alerts'));
$('noc-selector').addEventListener('change',()=>{state.pendingPort=null;state.connectFirst='';if(state.activeView==='cabling')load().catch(error=>toast(error.message));});
document.addEventListener('keydown',event=>{const modal=$('cabling-front-modal');if(event.key==='Escape'&&modal.open){event.preventDefault();modal.close();return;}if(event.key==='Escape'&&state.pendingPort){state.pendingPort=null;state.tool='select';renderCanvas();updateToolButtons();$('cabling-selection').textContent='Selección de puerto cancelada.';}});
