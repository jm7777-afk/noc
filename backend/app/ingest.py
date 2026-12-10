import json
import re
from pathlib import Path

from sqlalchemy import delete, or_, select

from app.db import SessionLocal
from app.models import Edge, ImportBatch, InternalCrossConnect, Node, Project
from app.ports import canonical_port_key


OLT_REF = re.compile(r"OLT\s*[- ]?\s*(\d+)\s*SLOT\s*(\d+)\s*PON\s*(\d+)", re.IGNORECASE)
EDFA_REF = re.compile(r"EDFA\s*(\d+)\s*COM\s*(\d+):(\d+)", re.IGNORECASE)
CHASIS_REF = re.compile(r"CHASIS\s*(\d+)\s*S(\d+):(\d+)", re.IGNORECASE)


def imported_edge_key(source_id, destination_id, label):
    return "\x1f".join((source_id, destination_id, label or ""))


def detect_anomalies(values, dark=0):
    joined = " ".join(str(value) for value in values).upper()
    return {
        "hasDamaged": "DAÑADO" in joined or "DANADO" in joined,
        "hasVacant": "VACIO" in joined or "VACÍO" in joined,
        "hasSegmented": "SEGMENTADO" in joined,
        "hasDark": dark > 0,
        "darkCount": dark,
    }


def remap_port_references(value):
    if isinstance(value, str):
        return canonical_port_key(value)
    if isinstance(value, list):
        return [remap_port_references(item) for item in value]
    if isinstance(value, dict):
        return {key: remap_port_references(item) for key, item in value.items()}
    return value


def migrate_odf_port_keys(meta):
    meta = dict(meta or {})
    overrides = meta.get("port_overrides", {})
    remapped_overrides = {}
    for is_canonical in (False, True):
        for key, value in overrides.items():
            canonical_key = canonical_port_key(key)
            if (key == canonical_key) != is_canonical:
                continue
            previous = remapped_overrides.get(canonical_key, {})
            remapped_overrides[canonical_key] = {**previous, **value}
    if overrides:
        meta["port_overrides"] = remapped_overrides
    if meta.get("custom_ports"):
        meta["custom_ports"] = [
            {
                **port,
                "port_key": canonical_port_key(port.get("port_key")),
            }
            for port in meta["custom_ports"]
        ]
    for field in ("technical", "panel_profile"):
        if field in meta:
            meta[field] = remap_port_references(meta[field])
    return meta


async def load_hub(
    path: str | None = None,
    project_id: str | None = None,
    hub_data: dict | None = None,
):
    default = Path(__file__).resolve().parents[2] / "data" / "hub-data.json"
    source_path = Path(path) if path else default
    if hub_data is None:
        with source_path.open(encoding="utf-8") as file:
            hub = json.load(file)
    else:
        hub = hub_data

    source_node_ids = {
        item["id"]
        for layer in ("olts", "edfas", "chasis", "odfs")
        for item in hub.get(layer, [])
    }

    async with SessionLocal() as db:
        imported_nodes_by_external = {}
        manual_nodes_by_external = {}
        suppressed_import_edges = set()
        project_query = select(Project)
        if project_id:
            project_query = project_query.where(Project.id == project_id)
        else:
            project_query = (
                project_query
                .where(Project.name == "Hub Castillito", Project.hub_name == hub["hub_name"])
                .order_by(Project.created_at.desc())
                .limit(1)
            )
        result = await db.execute(project_query)
        project = result.scalar_one_or_none()
        if project is None:
            if project_id:
                raise LookupError(f"Project not found: {project_id}")
            project = Project(
                name="Hub Castillito",
                hub_name=hub["hub_name"],
                config={"location": "", "timezone": "America/Caracas"},
            )
            db.add(project)
            await db.flush()
        else:
            suppressed_import_edges = set((project.config or {}).get("suppressed_import_edges", []))
            result = await db.execute(
                select(Node).where(Node.project_id == project.id)
            )
            previous_nodes = result.scalars().all()
            for node in previous_nodes:
                if (node.meta or {}).get("origin", {}).get("sheet") == "Carga manual":
                    manual_nodes_by_external[node.external_id] = node
                else:
                    imported_nodes_by_external[node.external_id] = node
                if node.layer == "ODF":
                    node.meta = migrate_odf_port_keys(node.meta)
                    result = await db.execute(select(Edge).where(
                        Edge.project_id == project.id,
                        or_(Edge.from_node == node.id, Edge.to_node == node.id),
                    ))
                    for edge in result.scalars():
                        if edge.from_node == node.id:
                            edge.from_port_key = canonical_port_key(edge.from_port_key)
                        if edge.to_node == node.id:
                            edge.to_port_key = canonical_port_key(edge.to_port_key)
                    result = await db.execute(select(InternalCrossConnect).where(
                        InternalCrossConnect.project_id == project.id,
                        InternalCrossConnect.node_id == node.id,
                    ))
                    for cross_connect in result.scalars():
                        cross_connect.from_port_key = canonical_port_key(cross_connect.from_port_key)
                        cross_connect.to_port_key = canonical_port_key(cross_connect.to_port_key)
            collisions = source_node_ids.intersection(manual_nodes_by_external)
            if collisions:
                raise ValueError(
                    "El Excel colisiona con equipos agregados manualmente: "
                    + ", ".join(sorted(collisions))
                )
            for node in imported_nodes_by_external.values():
                if node.external_id not in source_node_ids:
                    meta = dict(node.meta or {})
                    origin = dict(meta.get("origin") or {})
                    origin["stale"] = True
                    meta["origin"] = origin
                    node.meta = meta

            await db.execute(
                delete(Edge).where(
                    Edge.project_id == project.id,
                    Edge.is_manual.is_(False),
                )
            )
        project.config = {
            **(project.config or {}),
            "feeders": hub.get("enlaces_feeders", []),
        }

        node_map = {}
        node_feeders = {}
        edge_pairs = set()

        def add_node(external_id, layer, label, feeders, anomalies, meta, search_values, origin):
            blob = " ".join(str(value) for value in search_values if value).lower()
            node_origin = {
                "sheet": origin.get("source_sheet", "unknown"),
                "row": origin.get("source_row"),
                "cell": origin.get("source_cell"),
            }
            existing = imported_nodes_by_external.get(external_id)
            if existing:
                previous_meta = dict(existing.meta or {})
                preserved = {
                    key: previous_meta[key]
                    for key in ("technical", "port_overrides", "custom_ports", "panel_profile")
                    if key in previous_meta
                }
                meta = {**preserved, **meta, "origin": node_origin}
                existing.layer = layer
                existing.label = label
                existing.feeders = sorted(set(feeders))
                existing.anomalies = anomalies
                existing.meta = meta
                existing.search_blob = blob
                node = existing
            else:
                meta["origin"] = node_origin
                node = Node(
                    project_id=project.id,
                    external_id=external_id,
                    layer=layer,
                    label=label,
                    feeders=sorted(set(feeders)),
                    anomalies=anomalies,
                    meta=meta,
                    search_blob=blob,
                )
                db.add(node)
            node_map[external_id] = node
            node_feeders[external_id] = set(feeders)

        for olt in hub.get("olts", []):
            raw_ports = [port["raw"] for port in olt["ports"]]
            add_node(
                olt["id"], "OLT", olt["id"], olt["feeders"],
                detect_anomalies(olt.get("anomalies", [])),
                {
                    "slots": olt["slots"],
                    "ports": olt["ports"],
                },
                [olt["id"], *olt["slots"], *raw_ports, *olt.get("anomalies", [])],
                olt,
            )

        for edfa in hub.get("edfas", []):
            feeder_codes = {
                feeder
                for source in edfa["olts"]
                for feeder in node_feeders.get(source["olt"], set())
            }
            raw_rows = [value for row in edfa["rows"] for value in row]
            add_node(
                edfa["id"], "EDFA", edfa["id"], feeder_codes,
                detect_anomalies([*raw_rows, *edfa["anomalies"]]),
                {
                    "coms": edfa["coms"],
                    "com_cells": edfa.get("com_cells", []),
                    "olts": edfa["olts"],
                    "rows": edfa["rows"],
                },
                [edfa["id"], *raw_rows, *edfa["anomalies"]],
                edfa,
            )

        for chasis in hub.get("chasis", []):
            source_edfas = {
                f"EDFA {match.group(1)}"
                for value in chasis["inputs"]
                for match in EDFA_REF.finditer(value)
            }
            feeder_codes = {
                feeder
                for edfa_id in source_edfas
                for feeder in node_feeders.get(edfa_id, set())
            }
            add_node(
                chasis["id"], "CHASIS", chasis["id"], feeder_codes,
                detect_anomalies([chasis["id"], *chasis["inputs"], *chasis["outputs"]]),
                {
                    "ratio": chasis["ratio"],
                    "inputs": chasis["inputs"],
                    "input_cells": chasis.get("input_cells", []),
                    "outputs": chasis["outputs"],
                    "output_cells": chasis.get("output_cells", []),
                },
                [chasis["id"], chasis["ratio"], *chasis["inputs"], *chasis["outputs"]],
                chasis,
            )

        for odf in hub.get("odfs", []):
            flattened = [value for row in odf["rows"] for value in row]
            dark = sum(1 for value in flattened if value.strip().upper() == "OSCURO")
            source_chasis = {
                f"CHASIS {match.group(1)}"
                for value in flattened
                for match in CHASIS_REF.finditer(value)
            }
            feeder_codes = set(odf.get("feeders", []))
            if not feeder_codes:
                feeder_codes = {
                    feeder
                    for chasis_id in source_chasis
                    for feeder in node_feeders.get(chasis_id, set())
                }
            add_node(
                odf["id"], "ODF", odf["id"], feeder_codes,
                detect_anomalies([odf["id"], *flattened], dark),
                {
                    "rows": odf["rows"],
                    "row_cells": odf.get("row_cells", []),
                    "row_buffers": odf.get("row_buffers", []),
                },
                [odf["id"], *flattened],
                odf,
            )

        for node in manual_nodes_by_external.values():
            node_map[node.external_id] = node
            node_feeders[node.external_id] = set(node.feeders or [])

        await db.flush()

        def add_edge(source_id, destination_id, label):
            key = (source_id, destination_id, label or "")
            if (
                source_id in node_map
                and destination_id in node_map
                and key not in edge_pairs
            ):
                if imported_edge_key(source_id, destination_id, label) in suppressed_import_edges:
                    return
                edge_pairs.add(key)
                db.add(Edge(
                    project_id=project.id,
                    from_node=node_map[source_id].id,
                    to_node=node_map[destination_id].id,
                    label=label or None,
                ))

        for edfa in hub.get("edfas", []):
            for source in edfa["olts"]:
                add_edge(
                    source["olt"], edfa["id"],
                    f"SLOT {source['slot']} · PON {source['pon']}",
                )

        for chasis in hub.get("chasis", []):
            for value in chasis["inputs"]:
                for match in EDFA_REF.finditer(value):
                    add_edge(
                        f"EDFA {match.group(1)}", chasis["id"],
                        f"COM {match.group(2)}:{match.group(3)}",
                    )

        for odf in hub.get("odfs", []):
            for row in odf["rows"]:
                for value in row:
                    for match in CHASIS_REF.finditer(value):
                        add_edge(
                            f"CHASIS {match.group(1)}", odf["id"],
                            f"S{match.group(2)}:{match.group(3)}",
                        )

        counts = {
            "OLTs": len(hub.get("olts", [])),
            "EDFAs": len(hub.get("edfas", [])),
            "CHASIS": len(hub["chasis"]),
            "ODFs": len(hub["odfs"]),
            "Feeders": len(hub["enlaces_feeders"]),
            "Edges": len(edge_pairs),
            "Retained stale equipment": sum(
                node.external_id not in source_node_ids
                for node in imported_nodes_by_external.values()
            ),
        }
        source_info = hub.get("source", {})
        quality = hub.get("quality_report", {})
        db.add(ImportBatch(
            project_id=project.id,
            source_file=source_info.get("file_name", source_path.name),
            source_sha256=source_info.get("sha256", ""),
            counts=counts,
            unresolved_references=quality.get("unresolved_references", []),
            quality_report=quality,
        ))
        await db.commit()
        print(f"Proyecto actualizado: {project.id}")
        for label, count in counts.items():
            print(f"  {label}: {count}")
        return project.id


async def restore_imported_edge_fanout():
    async with SessionLocal() as db:
        projects = (await db.execute(select(Project))).scalars().all()
        for project in projects:
            nodes = (await db.execute(
                select(Node).where(Node.project_id == project.id)
            )).scalars().all()
            nodes_by_external = {node.external_id: node for node in nodes}
            expected = set()

            for edfa in nodes:
                if edfa.layer != "EDFA":
                    continue
                for source in (edfa.meta or {}).get("olts", []):
                    source_id = source.get("olt")
                    if source_id in nodes_by_external:
                        expected.add((
                            source_id,
                            edfa.external_id,
                            f"SLOT {source.get('slot', '')} · PON {source.get('pon', '')}",
                        ))

            for chasis in nodes:
                if chasis.layer != "CHASIS":
                    continue
                for value in (chasis.meta or {}).get("inputs", []):
                    for match in EDFA_REF.finditer(str(value)):
                        source_id = f"EDFA {match.group(1)}"
                        if source_id in nodes_by_external:
                            expected.add((
                                source_id,
                                chasis.external_id,
                                f"COM {match.group(2)}:{match.group(3)}",
                            ))

            for odf in nodes:
                if odf.layer != "ODF":
                    continue
                for row in (odf.meta or {}).get("rows", []):
                    for value in row:
                        for match in CHASIS_REF.finditer(str(value)):
                            source_id = f"CHASIS {match.group(1)}"
                            if source_id in nodes_by_external:
                                expected.add((
                                    source_id,
                                    odf.external_id,
                                    f"S{match.group(2)}:{match.group(3)}",
                                ))

            existing_edges = (await db.execute(
                select(Edge).where(
                    Edge.project_id == project.id,
                    Edge.is_manual.is_(False),
                )
            )).scalars().all()
            existing_keys = {
                (edge.from_node, edge.to_node, edge.label or "")
                for edge in existing_edges
            }
            suppressed = set((project.config or {}).get("suppressed_import_edges", []))
            for source_id, destination_id, label in expected:
                source = nodes_by_external[source_id]
                destination = nodes_by_external[destination_id]
                key = (source.id, destination.id, label)
                if key in existing_keys or imported_edge_key(source_id, destination_id, label) in suppressed:
                    continue
                db.add(Edge(
                    project_id=project.id,
                    from_node=source.id,
                    to_node=destination.id,
                    label=label,
                    is_manual=False,
                ))
                existing_keys.add(key)
        await db.commit()
