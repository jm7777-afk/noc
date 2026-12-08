import json
import re
from pathlib import Path

from sqlalchemy import delete, select

from app.db import SessionLocal
from app.models import Edge, ImportBatch, Node, Project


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
        technical_by_id = {}
        port_state_by_id = {}
        manual_nodes = []
        manual_edges = []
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
            previous_ids = {node.id: node.external_id for node in previous_nodes}
            technical_by_id = {
                node.external_id: (node.meta or {}).get("technical")
                for node in previous_nodes
                if (node.meta or {}).get("technical")
            }
            port_state_by_id = {
                node.external_id: {
                    key: (node.meta or {})[key]
                    for key in ("port_overrides", "custom_ports")
                    if key in (node.meta or {})
                }
                for node in previous_nodes
                if any(key in (node.meta or {}) for key in ("port_overrides", "custom_ports"))
            }
            manual_nodes = [
                {
                    "id": node.id,
                    "external_id": node.external_id,
                    "layer": node.layer,
                    "label": node.label,
                    "feeders": node.feeders,
                    "anomalies": node.anomalies,
                    "meta": node.meta,
                    "search_blob": node.search_blob,
                }
                for node in previous_nodes
                if (node.meta or {}).get("origin", {}).get("sheet") == "Carga manual"
                and node.external_id not in source_node_ids
            ]
            result = await db.execute(
                select(Edge).where(Edge.project_id == project.id, Edge.is_manual.is_(True))
            )
            manual_edges = [
                {
                    "from_external_id": previous_ids.get(edge.from_node),
                    "to_external_id": previous_ids.get(edge.to_node),
                    "from_port_key": edge.from_port_key,
                    "to_port_key": edge.to_port_key,
                    "label": edge.label,
                }
                for edge in result.scalars().all()
            ]
            await db.execute(delete(Edge).where(Edge.project_id == project.id))
            await db.execute(delete(Node).where(Node.project_id == project.id))
            await db.flush()
        project.config = {
            **(project.config or {}),
            "feeders": hub.get("enlaces_feeders", []),
        }

        node_map = {}
        node_feeders = {}
        edge_pairs = set()

        def add_node(external_id, layer, label, feeders, anomalies, meta, search_values, origin):
            blob = " ".join(str(value) for value in search_values if value).lower()
            meta["origin"] = {
                "sheet": origin.get("source_sheet", "unknown"),
                "row": origin.get("source_row"),
                "cell": origin.get("source_cell"),
            }
            if technical_by_id.get(external_id):
                meta["technical"] = technical_by_id[external_id]
            meta.update(port_state_by_id.get(external_id, {}))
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
                {"rows": odf["rows"], "row_cells": odf.get("row_cells", [])},
                [odf["id"], *flattened],
                odf,
            )

        for manual in manual_nodes:
            node = Node(project_id=project.id, **manual)
            db.add(node)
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

        for manual in manual_edges:
            source_id = manual["from_external_id"]
            destination_id = manual["to_external_id"]
            if source_id in node_map and destination_id in node_map:
                db.add(Edge(
                    project_id=project.id,
                    from_node=node_map[source_id].id,
                    to_node=node_map[destination_id].id,
                    from_port_key=manual["from_port_key"],
                    to_port_key=manual["to_port_key"],
                    label=manual["label"],
                    is_manual=True,
                ))

        counts = {
            "OLTs": len(hub.get("olts", [])),
            "EDFAs": len(hub.get("edfas", [])),
            "CHASIS": len(hub["chasis"]),
            "ODFs": len(hub["odfs"]),
            "Feeders": len(hub["enlaces_feeders"]),
            "Edges": len(edge_pairs),
        }
        source_info = hub.get("source", {})
        quality = hub.get("quality_report", {})
        db.add(ImportBatch(
            project_id=project.id,
            source_file=source_info.get("file_name", source_path.name),
            source_sha256=source_info.get("sha256", ""),
            counts=counts,
            unresolved_references=quality.get("unresolved_references", []),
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
