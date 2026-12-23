import json
import os
import tempfile
import uuid
from datetime import timezone
from pathlib import Path
from urllib.parse import unquote
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from fastapi import FastAPI, Depends, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from openpyxl.utils.exceptions import InvalidFileException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.db import SessionLocal, get_session, init_db
from app.ingest import load_hub, restore_imported_edge_fanout
from app.schemas import (
    EdgeOut,
    EquipmentCalibrationUpdate,
    NodeCreate,
    NodeOut,
    NodePanelProfileUpdate,
    NodeUpdate,
    NodePortCreate,
    NodePortUpdate,
    NodePortsBulkUpdate,
    NodeTechnicalUpdate,
    ManualEdgeCreate,
    InternalCrossConnectCreate,
    InternalCrossConnectUpdate,
    ProjectCreate,
    ProjectOut,
    ProjectUpdate,
    RouteSimulationApply,
    SimulationIn,
    SimulationOut,
    TraceabilityBulkIn,
    TraceabilityRouteIn,
)
from app import crud
from app.ingest import imported_edge_key
from app.models import Edge, ImportBatch, InternalCrossConnect, Node, PortChange, Project, Simulation, TraceabilityRoute
from app.ports import list_node_ports
from scripts.build_hub_data import parse_workbook

app = FastAPI(title="FTTH NOC API", version="1.0.0")
MAX_EXCEL_IMPORT_BYTES = 20 * 1024 * 1024
PORT_CHANGE_ACTOR_FALLBACK = "Operador local (sin autenticar)"

frontend_origins = [
    origin.strip()
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "http://localhost:5500,http://127.0.0.1:5500",
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-Operator"],
)


def port_change_snapshot(port):
    return {
        key: port.get(key)
        for key in ("status", "state", "alias", "notes", "zona", "buffer", "hilo", "location")
    }


def record_port_change(db, node, port_key, actor, before, after):
    if before == after:
        return
    db.add(PortChange(
        project_id=node.project_id,
        node_id=node.id,
        node_external_id=node.external_id,
        port_key=port_key,
        actor=unquote((actor or "").strip())[:120] or PORT_CHANGE_ACTOR_FALLBACK,
        before=before,
        after=after,
    ))


@app.on_event("startup")
async def _startup():
    await init_db()
    async with SessionLocal() as db:
        result = await db.execute(select(Project.id).limit(1))
        if result.scalar_one_or_none() is None:
            db.add(Project(
                name="NOC FTTH",
                hub_name="Hub principal",
                config={"location": "", "timezone": "UTC", "feeders": []},
            ))
            await db.commit()
    await restore_imported_edge_fanout()


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/api/v1/projects/{project_id}", response_model=ProjectOut)
async def get_project(project_id: str, db: AsyncSession = Depends(get_session)):
    p = await crud.get_project(db, project_id)
    if not p: raise HTTPException(404, "Project not found")
    return p


@app.get("/api/v1/projects", response_model=list[ProjectOut])
async def list_projects(db: AsyncSession = Depends(get_session)):
    return await crud.list_projects(db)


@app.post("/api/v1/projects", response_model=ProjectOut, status_code=201)
async def create_project(payload: ProjectCreate, db: AsyncSession = Depends(get_session)):
    name = payload.name.strip()
    hub_name = payload.hub_name.strip()
    if not name or not hub_name:
        raise HTTPException(422, "NOC name and hub name are required")
    project = Project(
        name=name,
        hub_name=hub_name,
        config={
            "location": payload.location.strip(),
            "timezone": payload.timezone.strip() or "America/Caracas",
            "feeders": [],
        },
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return project


@app.patch("/api/v1/projects/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: str,
    payload: ProjectUpdate,
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    changes = payload.model_dump(exclude_unset=True)
    config = dict(project.config or {})
    for key in ("name", "hub_name"):
        if key in changes:
            value = changes.pop(key).strip()
            if not value:
                raise HTTPException(422, f"{key} cannot be empty")
            setattr(project, key, value)
    for key, value in changes.items():
        config[key] = value.strip() if value is not None else ""
    project.config = config
    await db.commit()
    await db.refresh(project)
    return project


@app.get("/api/v1/nodes", response_model=list[NodeOut])
async def list_nodes(project_id: str, layer: str | None = None,
                     q: str | None = None, db: AsyncSession = Depends(get_session)):
    return await crud.list_nodes(db, project_id, layer=layer, q=q)


@app.post("/api/v1/nodes", response_model=NodeOut, status_code=201)
async def create_node(payload: NodeCreate, db: AsyncSession = Depends(get_session)):
    project = await crud.get_project(db, payload.project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    external_id = payload.external_id.strip()
    if not external_id:
        raise HTTPException(422, "Equipment ID cannot be empty")
    duplicate = await db.execute(
        select(Node.id).where(
            Node.project_id == payload.project_id,
            Node.external_id == external_id,
        )
    )
    if duplicate.scalar_one_or_none():
        raise HTTPException(409, "Equipment ID already exists in this NOC")
    layer_meta = {
        "OLT": {"slots": [], "ports": []},
        "EDFA": {"coms": [], "olts": [], "rows": []},
        "CHASIS": {"ratio": "", "inputs": [], "input_cells": [], "outputs": [], "output_cells": []},
        "ODF": {"rows": [], "row_cells": [], "row_buffers": []},
    }
    technical = payload.technical.model_dump()
    label = (payload.label or "").strip() or external_id
    feeders = sorted({feeder.strip() for feeder in payload.feeders if feeder.strip()})
    node = Node(
        id=str(uuid.uuid4()),
        project_id=payload.project_id,
        external_id=external_id,
        layer=payload.layer,
        label=label,
        feeders=feeders,
        anomalies={},
        meta={
            **layer_meta[payload.layer],
            "origin": {"sheet": "Carga manual", "row": None, "cell": None},
            "technical": technical,
        },
        search_blob=" ".join(
            [external_id, label, *feeders, *[value or "" for value in technical.values()]]
        ).lower(),
    )
    db.add(node)
    await db.commit()
    await db.refresh(node)
    return node


@app.get("/api/v1/nodes/{node_id}", response_model=NodeOut)
async def get_node(node_id: str, db: AsyncSession = Depends(get_session)):
    node = await crud.get_node(db, node_id)
    if not node: raise HTTPException(404, "Node not found")
    return node


@app.patch("/api/v1/nodes/{node_id}", response_model=NodeOut)
async def update_node(
    node_id: str,
    project_id: str,
    payload: NodeUpdate,
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")

    changes = payload.model_dump(exclude_unset=True)
    if "external_id" in changes:
        previous_external_id = node.external_id
        external_id = (changes["external_id"] or "").strip()
        if not external_id:
            raise HTTPException(422, "Equipment ID cannot be empty")
        duplicate = await db.execute(
            select(Node.id).where(
                Node.project_id == project_id,
                Node.external_id == external_id,
                Node.id != node.id,
            )
        )
        if duplicate.scalar_one_or_none():
            raise HTTPException(409, "Equipment ID already exists in this NOC")
        node.external_id = external_id
        if "label" not in changes and node.label == previous_external_id:
            node.label = external_id

    if "label" in changes:
        node.label = (changes["label"] or "").strip() or node.external_id
    if "feeders" in changes:
        node.feeders = sorted({
            feeder.strip()
            for feeder in (changes["feeders"] or [])
            if feeder.strip()
        })

    node.search_blob = " ".join(
        [
            node.external_id,
            node.label,
            *(node.feeders or []),
            json.dumps(node.meta or {}, ensure_ascii=False),
        ]
    ).lower()
    await db.commit()
    await db.refresh(node)
    return node


@app.delete("/api/v1/nodes/{node_id}", status_code=204)
async def delete_node(
    node_id: str,
    project_id: str,
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")

    edges = await db.execute(
        select(Edge.id, Edge.is_manual).where(
            Edge.project_id == project_id,
            (Edge.from_node == node.id) | (Edge.to_node == node.id),
        )
    )
    cross_connects = await db.execute(
        select(InternalCrossConnect.id).where(
            InternalCrossConnect.project_id == project_id,
            InternalCrossConnect.node_id == node.id,
        )
    )
    edge_rows = edges.all()
    cross_rows = cross_connects.all()
    if edge_rows or cross_rows:
        imported_edges = sum(not is_manual for _, is_manual in edge_rows)
        raise HTTPException(
            409,
            "Equipment has documented connections; remove manual links and cross-connects, "
            f"and update the source Excel before deleting it ({imported_edges} imported links remain).",
        )

    await db.delete(node)
    await db.commit()


@app.put("/api/v1/nodes/{node_id}/panel-profile", response_model=NodeOut)
async def update_node_panel_profile(
    node_id: str,
    project_id: str,
    payload: NodePanelProfileUpdate,
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")

    profile_name = payload.profile_name.strip()
    source_reference = payload.source_reference.strip()
    sections = [
        {
            "label": section.label.strip(),
            "port_keys": section.port_keys,
        }
        for section in payload.sections
    ]
    if not profile_name or not source_reference or any(not section["label"] for section in sections):
        raise HTTPException(422, "Profile name, source reference, and section labels cannot be empty")

    section_labels = [section["label"].casefold() for section in sections]
    if len(set(section_labels)) != len(section_labels):
        raise HTTPException(422, "Panel section labels must be unique")
    port_keys = [key for section in sections for key in section["port_keys"]]
    if len(set(port_keys)) != len(port_keys):
        raise HTTPException(422, "A port can only be assigned to one panel section")

    known_ports = {port["port_key"] for port in list_node_ports(node)}
    if any(key not in known_ports for key in port_keys):
        raise HTTPException(422, "Panel profile contains a port that does not exist on this equipment")

    meta = dict(node.meta or {})
    meta["panel_profile"] = {
        "version": 1,
        "profile_name": profile_name,
        "source_reference": source_reference,
        "sections": sections,
    }
    node.meta = meta
    node.search_blob = " ".join(
        [
            node.external_id,
            node.label,
            *(node.feeders or []),
            json.dumps(meta, ensure_ascii=False),
        ]
    ).lower()
    await db.commit()
    await db.refresh(node)
    return node


@app.delete("/api/v1/nodes/{node_id}/panel-profile", response_model=NodeOut)
async def delete_node_panel_profile(
    node_id: str,
    project_id: str,
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    meta = dict(node.meta or {})
    if "panel_profile" not in meta:
        raise HTTPException(404, "Configured panel profile not found")
    meta.pop("panel_profile")
    node.meta = meta
    node.search_blob = " ".join(
        [
            node.external_id,
            node.label,
            *(node.feeders or []),
            json.dumps(meta, ensure_ascii=False),
        ]
    ).lower()
    await db.commit()
    await db.refresh(node)
    return node


@app.patch("/api/v1/nodes/{node_id}/technical", response_model=NodeOut)
async def update_node_technical(
    node_id: str,
    project_id: str,
    payload: NodeTechnicalUpdate,
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    technical = dict((node.meta or {}).get("technical") or {})
    technical.update({
        key: value.strip() if value is not None else None
        for key, value in payload.model_dump(exclude_unset=True).items()
    })
    node.meta = {**(node.meta or {}), "technical": technical}
    node.search_blob = " ".join(
        [
            node.external_id,
            node.label,
            *(node.feeders or []),
            json.dumps(node.meta, ensure_ascii=False),
        ]
    ).lower()
    await db.commit()
    await db.refresh(node)
    return node


@app.get("/api/v1/nodes/{node_id}/ports")
async def get_node_ports(node_id: str, project_id: str, db: AsyncSession = Depends(get_session)):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    return list_node_ports(node)


@app.post("/api/v1/nodes/{node_id}/ports", status_code=201)
async def create_node_port(
    node_id: str,
    project_id: str,
    payload: NodePortCreate,
    operator: str | None = Header(default=None, alias="X-Operator"),
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    label = payload.label.strip()
    if not label:
        raise HTTPException(422, "Port label cannot be empty")
    port_key = f"custom-{uuid.uuid4().hex}"
    meta = dict(node.meta or {})
    custom_ports = list(meta.get("custom_ports", []))
    custom_ports.append({"port_key": port_key, "label": label})
    meta["custom_ports"] = custom_ports
    node.meta = meta
    created = next(port for port in list_node_ports(node) if port["port_key"] == port_key)
    record_port_change(db, node, port_key, operator, {}, port_change_snapshot(created))
    await db.commit()
    return created


@app.patch("/api/v1/nodes/{node_id}/ports/bulk")
async def bulk_update_node_ports(
    node_id: str,
    project_id: str,
    payload: NodePortsBulkUpdate,
    operator: str | None = Header(default=None, alias="X-Operator"),
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    alias_prefix = payload.alias_prefix.strip() if payload.alias_prefix else ""
    zona_value = payload.zona.strip() if payload.zona is not None else None
    if payload.status is None and not alias_prefix and zona_value is None and payload.buffer is None and payload.hilo is None:
        raise HTTPException(422, "Select a status, alias prefix, zona, buffer, or hilo color to apply")
    if (payload.buffer is not None or payload.hilo is not None) and node.layer != "ODF":
        raise HTTPException(422, "Buffer colors can only be assigned to ODF ports")

    ports = list_node_ports(node)
    ports_by_key = {port["port_key"]: port for port in ports}
    if len(set(payload.port_keys)) != len(payload.port_keys):
        raise HTTPException(422, "Port list contains duplicates")
    if any(key not in ports_by_key for key in payload.port_keys):
        raise HTTPException(404, "One or more selected ports do not exist on this equipment")
    if (payload.buffer is not None or payload.hilo is not None) and any(
        isinstance(ports_by_key[key].get("buffer"), int)
        for key in payload.port_keys
    ):
        raise HTTPException(422, "Buffer and hilo are derived from the physical ODF position")

    meta = dict(node.meta or {})
    overrides = dict(meta.get("port_overrides", {}))
    for index, port_key in enumerate(payload.port_keys, start=1):
        current = ports_by_key[port_key]
        override = {
            "status": payload.status or current["status"],
            "alias": f"{alias_prefix} {index}" if alias_prefix else current["alias"],
            "notes": current["notes"],
            "zona": zona_value if zona_value is not None else current.get("zona", ""),
        }
        if payload.buffer is not None:
            override["buffer"] = payload.buffer
        elif "manual_buffer" in current:
            override["buffer"] = current["manual_buffer"]
        elif current.get("buffer") is None:
            override["buffer"] = None
        elif current.get("is_custom"):
            override["buffer"] = current["buffer"]
        if payload.hilo is not None:
            override["hilo"] = payload.hilo
        elif "manual_hilo" in current:
            override["hilo"] = current["manual_hilo"]
        elif current.get("hilo") is None:
            override["hilo"] = None
        elif current.get("is_custom"):
            override["hilo"] = current["hilo"]
        overrides[port_key] = override
    meta["port_overrides"] = overrides
    node.meta = meta
    updated = {
        port["port_key"]: port
        for port in list_node_ports(node)
        if port["port_key"] in set(payload.port_keys)
    }
    for port_key in payload.port_keys:
        record_port_change(
            db, node, port_key, operator,
            port_change_snapshot(ports_by_key[port_key]),
            port_change_snapshot(updated[port_key]),
        )
    await db.commit()
    return [updated[port_key] for port_key in payload.port_keys]


@app.patch("/api/v1/nodes/{node_id}/ports/{port_key}")
async def update_node_port(
    node_id: str,
    port_key: str,
    project_id: str,
    payload: NodePortUpdate,
    operator: str | None = Header(default=None, alias="X-Operator"),
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    ports = {port["port_key"]: port for port in list_node_ports(node)}
    if port_key not in ports:
        raise HTTPException(404, "Port not found on this equipment")
    if (payload.buffer is not None or payload.hilo is not None) and node.layer != "ODF":
        raise HTTPException(422, "Buffer colors can only be assigned to ODF ports")
    if (payload.buffer is not None or payload.hilo is not None) and isinstance(ports[port_key].get("buffer"), int):
        raise HTTPException(422, "Buffer and hilo are derived from the physical ODF position")
    meta = dict(node.meta or {})
    overrides = dict(meta.get("port_overrides", {}))
    override = payload.model_dump()
    override["alias"] = override["alias"].strip()
    override["notes"] = override["notes"].strip()
    override["zona"] = override.get("zona", "").strip()
    overrides[port_key] = override
    meta["port_overrides"] = overrides
    node.meta = meta
    updated = next(port for port in list_node_ports(node) if port["port_key"] == port_key)
    record_port_change(
        db, node, port_key, operator,
        port_change_snapshot(ports[port_key]),
        port_change_snapshot(updated),
    )
    await db.commit()
    return updated


@app.get("/api/v1/nodes/{node_id}/ports/{port_key}/history")
async def list_port_history(
    node_id: str,
    port_key: str,
    project_id: str,
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    result = await db.execute(
        select(PortChange)
        .where(
            PortChange.project_id == project_id,
            PortChange.node_id == node_id,
            PortChange.port_key == port_key,
        )
        .order_by(PortChange.changed_at.desc())
        .limit(200)
    )
    return [
        {
            "id": item.id,
            "node_external_id": item.node_external_id,
            "port_key": item.port_key,
            "actor": item.actor,
            "before": item.before,
            "after": item.after,
            "changed_at": (
                item.changed_at.replace(tzinfo=timezone.utc)
                if item.changed_at.tzinfo is None
                else item.changed_at
            ).isoformat(),
        }
        for item in result.scalars().all()
    ]


@app.delete("/api/v1/nodes/{node_id}/ports/{port_key}", status_code=204)
async def delete_node_port(
    node_id: str,
    port_key: str,
    project_id: str,
    operator: str | None = Header(default=None, alias="X-Operator"),
    db: AsyncSession = Depends(get_session),
):
    node = await crud.get_project_node(db, project_id, node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    meta = dict(node.meta or {})
    custom_ports = list(meta.get("custom_ports", []))
    current = next((port for port in list_node_ports(node) if port["port_key"] == port_key), None)
    if not any(port["port_key"] == port_key for port in custom_ports):
        raise HTTPException(404, "Only manually-added ports can be removed")
    linked = await db.execute(select(Edge.id).where(
        ((Edge.from_node == node.id) & (Edge.from_port_key == port_key))
        | ((Edge.to_node == node.id) & (Edge.to_port_key == port_key))
    ))
    if linked.first():
        raise HTTPException(409, "Remove manual links using this port first")
    meta["custom_ports"] = [port for port in custom_ports if port["port_key"] != port_key]
    overrides = dict(meta.get("port_overrides", {}))
    overrides.pop(port_key, None)
    meta["port_overrides"] = overrides
    node.meta = meta
    record_port_change(
        db, node, port_key, operator,
        port_change_snapshot(current or {}),
        {},
    )
    await db.commit()


@app.get("/api/v1/edges", response_model=list[EdgeOut])
async def list_edges(project_id: str, db: AsyncSession = Depends(get_session)):
    edges = await crud.list_edges(db, project_id)
    if not edges:
        return []
    node_ids = {node_id for edge in edges for node_id in (edge.from_node, edge.to_node)}
    result = await db.execute(select(Node).where(Node.id.in_(node_ids)))
    port_labels = {
        node.id: {
            port["port_key"]: port["alias"] or port["label"]
            for port in list_node_ports(node)
        }
        for node in result.scalars().all()
    }
    return [
        {
            **EdgeOut.model_validate(edge).model_dump(),
            "from_port_label": port_labels.get(edge.from_node, {}).get(edge.from_port_key),
            "to_port_label": port_labels.get(edge.to_node, {}).get(edge.to_port_key),
        }
        for edge in edges
    ]


@app.post("/api/v1/edges", response_model=EdgeOut, status_code=201)
async def create_manual_edge(payload: ManualEdgeCreate, db: AsyncSession = Depends(get_session)):
    source = await crud.get_project_node(db, payload.project_id, payload.from_node)
    destination = await crud.get_project_node(db, payload.project_id, payload.to_node)
    if not source or not destination:
        raise HTTPException(404, "Both equipment endpoints must belong to this NOC")
    if source.id == destination.id:
        raise HTTPException(422, "A manual link must connect two different pieces of equipment")
    if not any(port["port_key"] == payload.from_port_key for port in list_node_ports(source)):
        raise HTTPException(422, "Source port does not exist on the selected equipment")
    if not any(port["port_key"] == payload.to_port_key for port in list_node_ports(destination)):
        raise HTTPException(422, "Destination port does not exist on the selected equipment")
    # A physical port can participate in only one manually documented path.
    # Imported edges remain visible as source data; conflicts with them are
    # reported by trace/audit rather than silently rewriting the import.
    occupied = await db.execute(select(Edge).where(
        Edge.project_id == payload.project_id,
        Edge.is_manual.is_(True),
        (
            ((Edge.from_node == source.id) & (Edge.from_port_key == payload.from_port_key))
            | ((Edge.to_node == source.id) & (Edge.to_port_key == payload.from_port_key))
            | ((Edge.from_node == destination.id) & (Edge.from_port_key == payload.to_port_key))
            | ((Edge.to_node == destination.id) & (Edge.to_port_key == payload.to_port_key))
        ),
    ))
    if occupied.scalars().first():
        raise HTTPException(409, "One of the selected ports already has a manual external connection")
    internal_usage = await db.execute(select(InternalCrossConnect.id).where(
        InternalCrossConnect.project_id == payload.project_id,
        (
            ((InternalCrossConnect.node_id == source.id) & InternalCrossConnect.from_port_key.in_([payload.from_port_key]))
            | ((InternalCrossConnect.node_id == source.id) & InternalCrossConnect.to_port_key.in_([payload.from_port_key]))
            | ((InternalCrossConnect.node_id == destination.id) & InternalCrossConnect.from_port_key.in_([payload.to_port_key]))
            | ((InternalCrossConnect.node_id == destination.id) & InternalCrossConnect.to_port_key.in_([payload.to_port_key]))
        ),
    ))
    if internal_usage.scalars().first():
        raise HTTPException(409, "One of the selected ports already has an internal cross-connect")
    edge = Edge(
        project_id=payload.project_id,
        from_node=source.id,
        to_node=destination.id,
        from_port_key=payload.from_port_key,
        to_port_key=payload.to_port_key,
        label=payload.label.strip() if payload.label and payload.label.strip() else None,
        is_manual=True,
    )
    db.add(edge)
    await db.commit()
    await db.refresh(edge)
    return edge


@app.get("/api/v1/internal-cross-connects")
async def list_internal_cross_connects(project_id: str, db: AsyncSession = Depends(get_session)):
    result = await db.execute(select(InternalCrossConnect).where(InternalCrossConnect.project_id == project_id).order_by(InternalCrossConnect.created_at))
    rows = result.scalars().all()
    node_ids = {row.node_id for row in rows}
    nodes_result = await db.execute(select(Node).where(Node.id.in_(node_ids))) if node_ids else None
    nodes = {node.id: node for node in nodes_result.scalars().all()} if nodes_result else {}
    return [{**{key: getattr(row, key) for key in ("id", "project_id", "node_id", "from_port_key", "to_port_key", "label", "status", "notes", "created_at", "updated_at")},
             "node_label": nodes[row.node_id].label if row.node_id in nodes else row.node_id,
             "node_external_id": nodes[row.node_id].external_id if row.node_id in nodes else row.node_id,
             "node_layer": nodes[row.node_id].layer if row.node_id in nodes else ""} for row in rows]


@app.post("/api/v1/internal-cross-connects", status_code=201)
async def create_internal_cross_connect(payload: InternalCrossConnectCreate, db: AsyncSession = Depends(get_session)):
    node = await crud.get_project_node(db, payload.project_id, payload.node_id)
    if not node:
        raise HTTPException(404, "Equipment not found in this NOC")
    ports = {port["port_key"] for port in list_node_ports(node)}
    if payload.from_port_key not in ports or payload.to_port_key not in ports:
        raise HTTPException(422, "Both ports must exist on the selected equipment")
    if payload.from_port_key == payload.to_port_key:
        raise HTTPException(422, "An internal cross-connect must join two different ports")
    existing = await db.execute(select(InternalCrossConnect.id).where(
        InternalCrossConnect.project_id == payload.project_id,
        InternalCrossConnect.node_id == payload.node_id,
        (InternalCrossConnect.from_port_key.in_([payload.from_port_key, payload.to_port_key]))
        | (InternalCrossConnect.to_port_key.in_([payload.from_port_key, payload.to_port_key]))
    ))
    if existing.scalars().first():
        raise HTTPException(409, "One of these ports is already assigned to an internal cross-connect")
    external_usage = await db.execute(select(Edge.id).where(
        Edge.project_id == payload.project_id,
        Edge.is_manual.is_(True),
        (
            ((Edge.from_node == payload.node_id) & Edge.from_port_key.in_([payload.from_port_key, payload.to_port_key]))
            | ((Edge.to_node == payload.node_id) & Edge.to_port_key.in_([payload.from_port_key, payload.to_port_key]))
        ),
    ))
    if external_usage.scalars().first():
        raise HTTPException(409, "One of these ports already has a manual external connection")
    row = InternalCrossConnect(**payload.model_dump())
    row.label = row.label.strip() if row.label and row.label.strip() else None
    row.notes = row.notes.strip()
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return {"id": row.id, "project_id": row.project_id, "node_id": row.node_id, "from_port_key": row.from_port_key, "to_port_key": row.to_port_key, "label": row.label, "status": row.status, "notes": row.notes, "node_label": node.label, "node_external_id": node.external_id, "node_layer": node.layer}


@app.patch("/api/v1/internal-cross-connects/{cross_connect_id}")
async def update_internal_cross_connect(cross_connect_id: str, project_id: str, payload: InternalCrossConnectUpdate, db: AsyncSession = Depends(get_session)):
    result = await db.execute(select(InternalCrossConnect).where(InternalCrossConnect.id == cross_connect_id, InternalCrossConnect.project_id == project_id))
    row = result.scalar_one_or_none()
    if not row:
        raise HTTPException(404, "Internal cross-connect not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        if value is not None:
            setattr(row, key, value.strip() if isinstance(value, str) else value)
    await db.commit()
    await db.refresh(row)
    return {"id": row.id, "project_id": row.project_id, "node_id": row.node_id, "from_port_key": row.from_port_key, "to_port_key": row.to_port_key, "label": row.label, "status": row.status, "notes": row.notes}


@app.delete("/api/v1/internal-cross-connects/{cross_connect_id}", status_code=204)
async def delete_internal_cross_connect(cross_connect_id: str, project_id: str, db: AsyncSession = Depends(get_session)):
    result = await db.execute(select(InternalCrossConnect).where(InternalCrossConnect.id == cross_connect_id, InternalCrossConnect.project_id == project_id))
    row = result.scalar_one_or_none()
    if not row:
        raise HTTPException(404, "Internal cross-connect not found")
    await db.delete(row)
    await db.commit()


@app.post("/api/v1/route-simulations/apply", response_model=SimulationOut, status_code=201)
async def apply_route_simulation(
    payload: RouteSimulationApply,
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, payload.project_id)
    if not project:
        raise HTTPException(404, "NOC not found")
    source = await crud.get_project_node(db, payload.project_id, payload.from_node)
    destination = await crud.get_project_node(db, payload.project_id, payload.to_node)
    if not source or not destination:
        raise HTTPException(404, "Both equipment endpoints must belong to this NOC")
    if source.id == destination.id:
        raise HTTPException(422, "A route must connect two different pieces of equipment")
    if not any(port["port_key"] == payload.from_port_key for port in list_node_ports(source)):
        raise HTTPException(422, "Source port does not exist on this equipment")
    if not any(port["port_key"] == payload.to_port_key for port in list_node_ports(destination)):
        raise HTTPException(422, "Destination port does not exist on this equipment")

    replaced_edge = None
    if payload.replace_edge_id:
        result = await db.execute(select(Edge).where(
            Edge.id == payload.replace_edge_id,
            Edge.project_id == payload.project_id,
        ))
        replaced_edge = result.scalar_one_or_none()
        if not replaced_edge:
            raise HTTPException(409, "The connection selected for replacement no longer exists")

    port_usage = await db.execute(select(Edge).where(
        Edge.project_id == payload.project_id,
        Edge.is_manual.is_(True),
        (
            ((Edge.from_node == source.id) & (Edge.from_port_key == payload.from_port_key))
            | ((Edge.to_node == source.id) & (Edge.to_port_key == payload.from_port_key))
            | ((Edge.from_node == destination.id) & (Edge.from_port_key == payload.to_port_key))
            | ((Edge.to_node == destination.id) & (Edge.to_port_key == payload.to_port_key))
        ),
    ))
    conflicting_edges = [
        edge for edge in port_usage.scalars().all()
        if replaced_edge is None or edge.id != replaced_edge.id
    ]
    if conflicting_edges:
        raise HTTPException(409, "One of the selected ports already has a manual connection")

    internal_usage = await db.execute(select(InternalCrossConnect.id).where(
        InternalCrossConnect.project_id == payload.project_id,
        (
            ((InternalCrossConnect.node_id == source.id) & (InternalCrossConnect.from_port_key == payload.from_port_key))
            | ((InternalCrossConnect.node_id == source.id) & (InternalCrossConnect.to_port_key == payload.from_port_key))
            | ((InternalCrossConnect.node_id == destination.id) & (InternalCrossConnect.from_port_key == payload.to_port_key))
            | ((InternalCrossConnect.node_id == destination.id) & (InternalCrossConnect.to_port_key == payload.to_port_key))
        ),
    ))
    if internal_usage.scalars().first():
        raise HTTPException(409, "One of the selected ports already has an internal cross-connect")

    duplicate = await db.execute(select(Edge.id).where(
        Edge.project_id == payload.project_id,
        Edge.is_manual.is_(True),
        Edge.from_node == source.id,
        Edge.to_node == destination.id,
        Edge.from_port_key == payload.from_port_key,
        Edge.to_port_key == payload.to_port_key,
        Edge.id != (replaced_edge.id if replaced_edge else ""),
    ))
    if duplicate.scalar_one_or_none():
        raise HTTPException(409, "This connection already exists")

    before = None
    config = dict(project.config or {})
    suppressed = set(config.get("suppressed_import_edges", []))
    if replaced_edge:
        old_source = await crud.get_project_node(db, payload.project_id, replaced_edge.from_node)
        old_destination = await crud.get_project_node(db, payload.project_id, replaced_edge.to_node)
        if old_source and old_destination:
            before = {
                "from_node": old_source.external_id,
                "from_port_key": replaced_edge.from_port_key,
                "to_node": old_destination.external_id,
                "to_port_key": replaced_edge.to_port_key,
                "label": replaced_edge.label,
                "is_manual": replaced_edge.is_manual,
            }
            if not replaced_edge.is_manual:
                suppressed.add(imported_edge_key(
                    old_source.external_id,
                    old_destination.external_id,
                    replaced_edge.label,
                ))
        await db.delete(replaced_edge)

    config["suppressed_import_edges"] = sorted(suppressed)
    project.config = config
    edge = Edge(
        project_id=payload.project_id,
        from_node=source.id,
        to_node=destination.id,
        from_port_key=payload.from_port_key,
        to_port_key=payload.to_port_key,
        label=payload.label.strip() if payload.label and payload.label.strip() else None,
        is_manual=True,
    )
    db.add(edge)
    simulation = Simulation(
        project_id=payload.project_id,
        name=payload.name.strip(),
        state={
            "status": "applied",
            "operation": "move_connection" if before else "add_connection",
            "before": before,
            "after": {
                "from_node": source.external_id,
                "from_port_key": payload.from_port_key,
                "to_node": destination.external_id,
                "to_port_key": payload.to_port_key,
                "label": edge.label,
            },
        },
    )
    db.add(simulation)
    await db.commit()
    await db.refresh(simulation)
    return simulation


@app.delete("/api/v1/edges/{edge_id}", status_code=204)
async def delete_manual_edge(edge_id: str, project_id: str, db: AsyncSession = Depends(get_session)):
    result = await db.execute(select(Edge).where(
        Edge.id == edge_id,
        Edge.project_id == project_id,
        Edge.is_manual.is_(True),
    ))
    edge = result.scalar_one_or_none()
    if not edge:
        raise HTTPException(404, "Manual link not found")
    await db.delete(edge)
    await db.commit()


@app.get("/api/v1/feeders")
async def list_feeders(project_id: str, db: AsyncSession = Depends(get_session)):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    config = project.config or {}
    if "feeders" in config:
        return config["feeders"]
    if project.name != "Hub Castillito":
        return []
    data_path = Path(__file__).resolve().parents[2] / "data" / "hub-data.json"
    try:
        with data_path.open(encoding="utf-8") as file:
            return json.load(file)["enlaces_feeders"]
    except (OSError, KeyError, json.JSONDecodeError) as error:
        raise HTTPException(503, "Feeder inventory is unavailable") from error


async def parse_excel_upload(file: UploadFile) -> dict:
    file_name = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
    if not file_name.lower().endswith(".xlsx"):
        raise HTTPException(415, "Selecciona un archivo Excel .xlsx")
    try:
        contents = await file.read(MAX_EXCEL_IMPORT_BYTES + 1)
    finally:
        await file.close()
    if not contents:
        raise HTTPException(422, "El archivo Excel está vacío")
    if len(contents) > MAX_EXCEL_IMPORT_BYTES:
        raise HTTPException(413, "El archivo supera el límite de 20 MB")

    try:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "upload.xlsx"
            path.write_bytes(contents)
            return await run_in_threadpool(parse_workbook, path, file_name=file_name)
    except (BadZipFile, InvalidFileException, IndexError, KeyError, OSError, ParseError, StopIteration, ValueError) as error:
        raise HTTPException(422, f"No se pudo analizar el libro Excel: {error}") from error


def imported_equipment_ids(hub: dict) -> set[str]:
    return {
        item["id"]
        for layer in ("olts", "edfas", "chasis", "odfs")
        for item in hub.get(layer, [])
    }


async def existing_equipment_ids(db: AsyncSession, project_id: str) -> tuple[set[str], set[str]]:
    result = await db.execute(
        select(Node.external_id, Node.meta).where(Node.project_id == project_id)
    )
    rows = result.all()
    existing_ids = {external_id for external_id, _ in rows}
    imported_ids = {
        external_id
        for external_id, meta in rows
        if (meta or {}).get("origin", {}).get("sheet") != "Carga manual"
    }
    return existing_ids, imported_ids


@app.post("/api/v1/imports/analyze")
async def analyze_excel_import(
    project_id: str = Form(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "NOC not found")
    hub = await parse_excel_upload(file)
    existing_ids, imported_ids = await existing_equipment_ids(db, project_id)
    incoming_ids = imported_equipment_ids(hub)
    return {
        "project_id": project_id,
        "source_file": hub["source"]["file_name"],
        "source_sha256": hub["source"]["sha256"],
        "hub_name": project.hub_name,
        "counts": hub["quality_report"]["counts"],
        "equipment_total": len(incoming_ids),
        "new_equipment": len(incoming_ids - existing_ids),
        "updated_equipment": len(incoming_ids & existing_ids),
        "removed_equipment": len(imported_ids - incoming_ids),
        "retained_stale_equipment": len(imported_ids - incoming_ids),
        "unresolved_references": hub["quality_report"]["unresolved_references"],
        "quality_report": hub["quality_report"],
    }


@app.post("/api/v1/imports/apply")
async def apply_excel_import(
    project_id: str = Form(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "NOC not found")
    hub = await parse_excel_upload(file)
    existing_ids, imported_ids = await existing_equipment_ids(db, project_id)
    incoming_ids = imported_equipment_ids(hub)
    try:
        await load_hub(project_id=project_id, hub_data=hub)
    except LookupError as error:
        raise HTTPException(404, "NOC not found") from error
    except ValueError as error:
        raise HTTPException(409, str(error)) from error
    return {
        "project_id": project_id,
        "source_file": hub["source"]["file_name"],
        "counts": hub["quality_report"]["counts"],
        "added_equipment": len(incoming_ids - existing_ids),
        "updated_equipment": len(incoming_ids & existing_ids),
        "removed_equipment": len(imported_ids - incoming_ids),
        "retained_stale_equipment": len(imported_ids - incoming_ids),
        "unresolved_references": hub["quality_report"]["unresolved_references"],
        "quality_report": hub["quality_report"],
    }


@app.get("/api/v1/imports")
async def list_imports(project_id: str, db: AsyncSession = Depends(get_session)):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    result = await db.execute(
        select(ImportBatch)
        .where(ImportBatch.project_id == project_id)
        .order_by(ImportBatch.imported_at.desc())
        .limit(20)
    )
    return [
        {
            "id": batch.id,
            "source_file": batch.source_file,
            "source_sha256": batch.source_sha256,
            "imported_at": batch.imported_at.isoformat() if batch.imported_at else None,
            "counts": batch.counts,
            "unresolved_references": batch.unresolved_references,
            "quality_report": batch.quality_report or {},
        }
        for batch in result.scalars().all()
    ]


@app.post("/api/v1/simulations", response_model=SimulationOut, status_code=201)
async def save_simulation(payload: SimulationIn, db: AsyncSession = Depends(get_session)):
    return await crud.save_simulation(db, payload)


@app.get("/api/v1/simulations", response_model=list[SimulationOut])
async def list_simulations(project_id: str, db: AsyncSession = Depends(get_session)):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    result = await db.execute(
        select(Simulation)
        .where(Simulation.project_id == project_id)
        .order_by(Simulation.created_at.desc())
        .limit(50)
    )
    return result.scalars().all()


@app.get("/api/v1/simulations/{sim_id}", response_model=SimulationOut)
async def load_simulation(sim_id: str, db: AsyncSession = Depends(get_session)):
    sim = await crud.load_simulation(db, sim_id)
    if not sim: raise HTTPException(404, "Simulation not found")
    return sim


def _is_filled(val) -> bool:
    if val is None:
        return False
    text = str(val).strip()
    return bool(text) and text.upper() != "N/A" and text != "—"


def _compute_traceability_status(olt: dict, edfa: dict, chasis: dict, odf: dict, explicit: str | None = None) -> str:
    if explicit in ("completo", "incompleto", "vacio"):
        return explicit
    checks = [
        _is_filled(olt.get("feeder")) or _is_filled(odf.get("feeder")),
        _is_filled(edfa.get("device")) or _is_filled(edfa.get("com")),
        _is_filled(chasis.get("id")) or _is_filled(chasis.get("output")),
        _is_filled(odf.get("id")) or _is_filled(odf.get("hilo")) or _is_filled(odf.get("buffer")),
    ]
    filled_count = sum(1 for c in checks if c)
    if filled_count == 0:
        return "vacio"
    if filled_count == 4:
        return "completo"
    return "incompleto"


def _serialize_trace_row(row: TraceabilityRoute) -> dict:
    return {
        "port_key": row.port_key,
        "olt": row.olt or {},
        "edfa": row.edfa or {},
        "chasis": row.chasis or {},
        "odf": row.odf or {},
        "status": row.status,
        "notes": row.notes or "",
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


@app.get("/api/v1/traceability")
async def get_traceability(project_id: str, db: AsyncSession = Depends(get_session)):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    result = await db.execute(
        select(TraceabilityRoute).where(TraceabilityRoute.project_id == project_id)
    )
    rows = result.scalars().all()
    records = {row.port_key: _serialize_trace_row(row) for row in rows}
    calibration = (project.config or {}).get("equipment_calibration", {})
    return {"project_id": project_id, "records": records, "calibration": calibration}


@app.put("/api/v1/traceability/calibration")
async def update_traceability_calibration(
    project_id: str,
    payload: EquipmentCalibrationUpdate,
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    cfg = dict(project.config or {})
    cfg["equipment_calibration"] = payload.calibration
    project.config = cfg
    await db.commit()
    return {"project_id": project_id, "calibration": cfg["equipment_calibration"]}


@app.post("/api/v1/traceability/bulk")
async def bulk_upsert_traceability(
    project_id: str,
    payload: TraceabilityBulkIn,
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    if payload.replace:
        await db.execute(delete(TraceabilityRoute).where(TraceabilityRoute.project_id == project_id))
    existing_res = await db.execute(
        select(TraceabilityRoute).where(TraceabilityRoute.project_id == project_id)
    )
    existing_map = {row.port_key: row for row in existing_res.scalars().all()}
    for port_key, item in payload.records.items():
        clean_key = port_key.strip()[:64]
        if not clean_key:
            continue
        status = _compute_traceability_status(item.olt, item.edfa, item.chasis, item.odf, item.status)
        if clean_key in existing_map:
            row = existing_map[clean_key]
            row.olt = item.olt
            row.edfa = item.edfa
            row.chasis = item.chasis
            row.odf = item.odf
            row.status = status
            row.notes = item.notes or ""
        else:
            row = TraceabilityRoute(
                project_id=project_id,
                port_key=clean_key,
                olt=item.olt,
                edfa=item.edfa,
                chasis=item.chasis,
                odf=item.odf,
                status=status,
                notes=item.notes or "",
            )
            db.add(row)
    await db.commit()
    res = await db.execute(select(TraceabilityRoute).where(TraceabilityRoute.project_id == project_id))
    return {"project_id": project_id, "records": {r.port_key: _serialize_trace_row(r) for r in res.scalars().all()}}


@app.post("/api/v1/traceability/sync-from-topology")
async def sync_traceability_from_topology(project_id: str, db: AsyncSession = Depends(get_session)):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    nodes = (await db.execute(select(Node).where(Node.project_id == project_id))).scalars().all()
    edges = (await db.execute(select(Edge).where(Edge.project_id == project_id))).scalars().all()
    node_by_id = {n.id: n for n in nodes}
    adj: dict[str, list[tuple[Node, Edge]]] = {}
    for edge in edges:
        src = node_by_id.get(edge.from_node)
        dst = node_by_id.get(edge.to_node)
        if src and dst:
            adj.setdefault(src.id, []).append((dst, edge))

    existing_res = await db.execute(
        select(TraceabilityRoute).where(TraceabilityRoute.project_id == project_id)
    )
    existing_map = {row.port_key: row for row in existing_res.scalars().all()}
    synced = 0

    for node in nodes:
        if node.layer != "OLT":
            continue
        olt_num = "".join(ch for ch in node.external_id if ch.isdigit()) or node.external_id
        ports = (node.meta or {}).get("ports") or []
        edfa_neighbors = [dst for dst, _ in adj.get(node.id, []) if dst.layer == "EDFA"]
        chasis_neighbors = []
        for edfa_node in edfa_neighbors:
            chasis_neighbors.extend([dst for dst, _ in adj.get(edfa_node.id, []) if dst.layer == "CHASIS"])
        odf_neighbors = []
        for ch_node in chasis_neighbors:
            odf_neighbors.extend([dst for dst, _ in adj.get(ch_node.id, []) if dst.layer == "ODF"])

        first_edfa = edfa_neighbors[0] if edfa_neighbors else None
        first_chasis = chasis_neighbors[0] if chasis_neighbors else None
        first_odf = odf_neighbors[0] if odf_neighbors else None
        feeder_val = (node.feeders or [None])[0] or ((first_odf.feeders or [None])[0] if first_odf else None) or ""

        for port_entry in ports:
            if isinstance(port_entry, dict):
                raw_slot = str(port_entry.get("slot") or "").strip()
                raw_pon = str(port_entry.get("pon") or port_entry.get("port") or "").strip()
                port_feeders = port_entry.get("feeders") or []
                port_feeder_val = port_feeders[0] if port_feeders else feeder_val
                if raw_slot or raw_pon:
                    slot = "".join(ch for ch in raw_slot if ch.isdigit()) or "1"
                    pon = "".join(ch for ch in raw_pon if ch.isdigit()) or "1"
                else:
                    raw_label = port_entry.get("label") or port_entry.get("port_key") or ""
                    if ":" in raw_label:
                        slot_part, pon_part = raw_label.split(":", 1)
                        slot = "".join(ch for ch in slot_part if ch.isdigit()) or "1"
                        pon = "".join(ch for ch in pon_part if ch.isdigit()) or "1"
                    else:
                        slot, pon = "1", "".join(ch for ch in raw_label if ch.isdigit()) or "1"
            else:
                raw_label = str(port_entry or "")
                port_feeder_val = feeder_val
                if ":" in raw_label:
                    slot_part, pon_part = raw_label.split(":", 1)
                    slot = "".join(ch for ch in slot_part if ch.isdigit()) or "1"
                    pon = "".join(ch for ch in pon_part if ch.isdigit()) or "1"
                else:
                    slot, pon = "1", "".join(ch for ch in raw_label if ch.isdigit()) or "1"
            port_key = f"{olt_num}_{slot}:{pon}"
            if port_key in existing_map:
                continue
            olt_data = {"id": node.external_id, "slot": slot, "pon": pon, "feeder": port_feeder_val}
            edfa_data = {
                "device": first_edfa.external_id if first_edfa else "",
                "com": ((first_edfa.meta or {}).get("coms") or [""])[0] if first_edfa else "",
            }
            chasis_data = {
                "id": first_chasis.external_id if first_chasis else "",
                "splitter": ((first_chasis.meta or {}).get("ratio") or "1:4") if first_chasis else "",
                "output": ((first_chasis.meta or {}).get("outputs") or [""])[0] if first_chasis else "",
                "tube": "",
            }
            zona_val = ""
            if first_odf:
                odf_meta = first_odf.meta or {}
                zona_val = odf_meta.get("zona") or (odf_meta.get("technical") or {}).get("zona") or ""
            odf_data = {
                "id": first_odf.external_id if first_odf else "",
                "tray": "",
                "buffer": "",
                "hilo": "",
                "feeder": port_feeder_val,
                "zona": zona_val,
            }
            status = _compute_traceability_status(olt_data, edfa_data, chasis_data, odf_data)
            db.add(TraceabilityRoute(
                project_id=project_id,
                port_key=port_key,
                olt=olt_data,
                edfa=edfa_data,
                chasis=chasis_data,
                odf=odf_data,
                status=status,
                notes="Sincronizado desde topología",
            ))
            synced += 1

    await db.commit()
    res = await db.execute(select(TraceabilityRoute).where(TraceabilityRoute.project_id == project_id))
    return {
        "project_id": project_id,
        "synced_count": synced,
        "records": {r.port_key: _serialize_trace_row(r) for r in res.scalars().all()},
    }


@app.put("/api/v1/traceability/{port_key}")
async def upsert_traceability_route(
    port_key: str,
    project_id: str,
    payload: TraceabilityRouteIn,
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    clean_key = port_key.strip()[:64]
    if not clean_key:
        raise HTTPException(422, "port_key is required")
    status = _compute_traceability_status(payload.olt, payload.edfa, payload.chasis, payload.odf, payload.status)
    result = await db.execute(
        select(TraceabilityRoute).where(
            TraceabilityRoute.project_id == project_id,
            TraceabilityRoute.port_key == clean_key,
        )
    )
    row = result.scalar_one_or_none()
    if row:
        row.olt = payload.olt
        row.edfa = payload.edfa
        row.chasis = payload.chasis
        row.odf = payload.odf
        row.status = status
        row.notes = payload.notes or ""
    else:
        row = TraceabilityRoute(
            project_id=project_id,
            port_key=clean_key,
            olt=payload.olt,
            edfa=payload.edfa,
            chasis=payload.chasis,
            odf=payload.odf,
            status=status,
            notes=payload.notes or "",
        )
        db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_trace_row(row)


@app.delete("/api/v1/traceability/{port_key}", status_code=204)
async def delete_traceability_route(
    port_key: str,
    project_id: str,
    db: AsyncSession = Depends(get_session),
):
    project = await crud.get_project(db, project_id)
    if not project:
        raise HTTPException(404, "Project not found")
    await db.execute(
        delete(TraceabilityRoute).where(
            TraceabilityRoute.project_id == project_id,
            TraceabilityRoute.port_key == port_key.strip()[:64],
        )
    )
    await db.commit()


frontend_path = Path(__file__).resolve().parents[2] / "frontend"
app.mount("/", StaticFiles(directory=frontend_path, html=True), name="frontend")
