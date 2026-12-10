import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import delete

from test_excel_import import create_workbook


_DATABASE_DIRECTORY = tempfile.TemporaryDirectory(prefix="ftth-route-tests-")
os.environ["DATABASE_URL"] = (
    f"sqlite+aiosqlite:///{(Path(_DATABASE_DIRECTORY.name) / 'routes.db').as_posix()}"
)

from app.main import app
from app.db import SessionLocal
from app.ingest import restore_imported_edge_fanout
from app.models import Edge, InternalCrossConnect, Node


class RouteWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.client_context = TestClient(app)
        self.client = self.client_context.__enter__()
        response = self.client.post(
            "/api/v1/projects",
            json={"name": f"Route test {uuid4()}", "hub_name": "Test Hub"},
        )
        self.assertEqual(response.status_code, 201, response.text)
        self.project_id = response.json()["id"]

    def tearDown(self):
        self.client_context.__exit__(None, None, None)

    def upload_form(self, path: Path):
        return {
            "project_id": self.project_id,
        }, {
            "file": (
                path.name,
                path.read_bytes(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
        }

    def test_import_preserves_multiple_port_links_between_the_same_equipment(self):
        with tempfile.TemporaryDirectory() as directory:
            workbook_path = Path(directory) / "multi-port-route.xlsx"
            create_workbook(workbook_path)
            workbook = load_workbook(workbook_path)
            workbook["EDFAS"].append(["OLT-1 SLOT 1 PON 2", "EDFA 1 COM 1:2"])
            workbook["OLT"].append(["", "2:1\nSD01"])
            workbook.save(workbook_path)
            workbook.close()

            form, files = self.upload_form(workbook_path)
            imported = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(imported.status_code, 200, imported.text)

        nodes = self.client.get(
            f"/api/v1/nodes?project_id={self.project_id}"
        ).json()
        node_ids = {node["external_id"]: node["id"] for node in nodes}
        edges = self.client.get(
            f"/api/v1/edges?project_id={self.project_id}"
        ).json()
        olt_to_edfa = [
            edge for edge in edges
            if edge["from_node"] == node_ids["OLT-1"]
            and edge["to_node"] == node_ids["EDFA 1"]
        ]
        self.assertEqual(
            {edge["label"] for edge in olt_to_edfa},
            {"SLOT 1 · PON 1", "SLOT 1 · PON 2"},
        )

    def test_edfa_exposes_selectable_pon_input_and_com_ports_with_sources(self):
        with tempfile.TemporaryDirectory() as directory:
            workbook_path = Path(directory) / "edfa-ports.xlsx"
            create_workbook(workbook_path)
            workbook = load_workbook(workbook_path)
            workbook["EDFAS"]["A2"] = "OLT-1 SLOT 1 PON 1\nSEGMENTADO"
            workbook.save(workbook_path)
            workbook.close()
            form, files = self.upload_form(workbook_path)
            applied = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(applied.status_code, 200, applied.text)

        nodes = self.client.get(f"/api/v1/nodes?project_id={self.project_id}").json()
        edfa = next(node for node in nodes if node["external_id"] == "EDFA 1")
        ports = self.client.get(
            f"/api/v1/nodes/{edfa['id']}/ports?project_id={self.project_id}"
        ).json()
        pon = next(port for port in ports if port["port_key"] == "pon-in-olt-1-1-1")
        com = next(port for port in ports if port["port_key"] == "com-1-1")
        self.assertEqual(pon["source"], "A2")
        self.assertTrue(pon["segmentado"])
        self.assertEqual(com["source"], "B2")

    def test_manual_odf_without_imported_grid_still_has_144_physical_positions(self):
        created = self.client.post("/api/v1/nodes", json={
            "project_id": self.project_id,
            "external_id": "ODF-MANUAL",
            "layer": "ODF",
        })
        self.assertEqual(created.status_code, 201, created.text)
        ports = self.client.get(
            f"/api/v1/nodes/{created.json()['id']}/ports?project_id={self.project_id}"
        ).json()
        self.assertEqual(len(ports), 144)
        last = next(port for port in ports if port["port_key"] == "odf-b12-h12")
        self.assertEqual(last["location"], "ODF-MANUAL · B12 Agua · H12 Agua")

    def test_reimport_preserves_port_customization_profiles_cross_connects_and_manual_edges(self):
        with tempfile.TemporaryDirectory() as directory:
            workbook_path = Path(directory) / "preserve-manual.xlsx"
            create_workbook(workbook_path)
            form, files = self.upload_form(workbook_path)
            applied = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(applied.status_code, 200, applied.text)

            nodes = self.client.get(
                f"/api/v1/nodes?project_id={self.project_id}"
            ).json()
            olt = next(node for node in nodes if node["external_id"] == "OLT-1")
            odf = next(node for node in nodes if node["external_id"] == "ODF 1")
            original_olt_ports = self.client.get(
                f"/api/v1/nodes/{olt['id']}/ports?project_id={self.project_id}"
            ).json()
            imported_odf_ports = self.client.get(
                f"/api/v1/nodes/{odf['id']}/ports?project_id={self.project_id}"
            ).json()
            self.assertEqual(len(imported_odf_ports), 144)
            pink_water_port = next(
                port for port in imported_odf_ports
                if port["buffer"] == 11 and port["hilo"] == 12
            )
            self.assertEqual(pink_water_port["port_key"], "odf-b11-h12")
            self.assertEqual(pink_water_port["location"], "ODF 1 · B11 Rosa · H12 Agua")
            custom_olt_ports = [
                self.client.post(
                    f"/api/v1/nodes/{olt['id']}/ports?project_id={self.project_id}",
                    json={"label": f"Manual {index}"},
                ).json()
                for index in range(1, 4)
            ]
            custom_odf_port = self.client.post(
                f"/api/v1/nodes/{odf['id']}/ports?project_id={self.project_id}",
                json={"label": "Enlace externo manual"},
            ).json()
            self.client.patch(
                f"/api/v1/nodes/{olt['id']}/ports/{custom_olt_ports[2]['port_key']}?project_id={self.project_id}",
                json={"alias": "Alias que sobrevive", "status": "reserved", "notes": "Prueba"},
            )
            profile = self.client.put(
                f"/api/v1/nodes/{olt['id']}/panel-profile?project_id={self.project_id}",
                json={
                    "profile_name": "Panel persistente",
                    "source_reference": "Ficha verificada",
                    "sections": [{
                        "label": "Grupo manual",
                        "port_keys": [custom_olt_ports[0]["port_key"]],
                    }],
                },
            )
            self.assertEqual(profile.status_code, 200, profile.text)
            cross = self.client.post("/api/v1/internal-cross-connects", json={
                "project_id": self.project_id,
                "node_id": olt["id"],
                "from_port_key": custom_olt_ports[0]["port_key"],
                "to_port_key": custom_olt_ports[1]["port_key"],
            })
            self.assertEqual(cross.status_code, 201, cross.text)
            manual_edge = self.client.post("/api/v1/edges", json={
                "project_id": self.project_id,
                "from_node": olt["id"],
                "to_node": odf["id"],
                "from_port_key": custom_olt_ports[2]["port_key"],
                "to_port_key": custom_odf_port["port_key"],
                "label": "Enlace manual persistente",
            })
            self.assertEqual(manual_edge.status_code, 201, manual_edge.text)

            form, files = self.upload_form(workbook_path)
            reimported = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(reimported.status_code, 200, reimported.text)

        updated_nodes = self.client.get(
            f"/api/v1/nodes?project_id={self.project_id}"
        ).json()
        updated_olt = next(node for node in updated_nodes if node["external_id"] == "OLT-1")
        self.assertEqual(updated_olt["id"], olt["id"])
        self.assertEqual(
            updated_olt["meta"]["panel_profile"]["profile_name"],
            "Panel persistente",
        )
        self.assertTrue(all(
            port["port_key"] in {item["port_key"] for item in self.client.get(
                f"/api/v1/nodes/{updated_olt['id']}/ports?project_id={self.project_id}"
            ).json()}
            for port in custom_olt_ports
        ))
        updated_ports = self.client.get(
            f"/api/v1/nodes/{updated_olt['id']}/ports?project_id={self.project_id}"
        ).json()
        aliased_port = next(port for port in updated_ports if port["port_key"] == custom_olt_ports[2]["port_key"])
        self.assertEqual(aliased_port["alias"], "Alias que sobrevive")
        self.assertEqual(aliased_port["status"], "reserved")
        crosses = self.client.get(
            f"/api/v1/internal-cross-connects?project_id={self.project_id}"
        ).json()
        self.assertEqual(len(crosses), 1)
        edges = self.client.get(f"/api/v1/edges?project_id={self.project_id}").json()
        self.assertTrue(any(edge["id"] == manual_edge.json()["id"] for edge in edges))
        imported_ports = self.client.get(
            f"/api/v1/nodes/{updated_olt['id']}/ports?project_id={self.project_id}"
        ).json()
        self.assertIn(original_olt_ports[0]["port_key"], {port["port_key"] for port in imported_ports})

    def test_reimport_migrates_legacy_odf_port_keys_without_losing_manual_data(self):
        with tempfile.TemporaryDirectory() as directory:
            workbook_path = Path(directory) / "legacy-odf-keys.xlsx"
            create_workbook(workbook_path)
            form, files = self.upload_form(workbook_path)
            applied = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(applied.status_code, 200, applied.text)

            nodes = self.client.get(
                f"/api/v1/nodes?project_id={self.project_id}"
            ).json()
            odf = next(node for node in nodes if node["external_id"] == "ODF 1")
            olt = next(node for node in nodes if node["external_id"] == "OLT-1")
            olt_port = self.client.get(
                f"/api/v1/nodes/{olt['id']}/ports?project_id={self.project_id}"
            ).json()[0]["port_key"]

            async def seed_legacy_data():
                async with SessionLocal() as db:
                    stored_odf = await db.get(Node, odf["id"])
                    meta = dict(stored_odf.meta)
                    meta["port_overrides"] = {
                        "odf-r11-c12": {
                            "alias": "Alias ODF anterior",
                            "status": "reserved",
                        },
                    }
                    meta["panel_profile"] = {
                        "sections": [{"port_keys": ["odf-r11-c12"]}],
                    }
                    stored_odf.meta = meta
                    db.add(Edge(
                        project_id=self.project_id,
                        from_node=odf["id"],
                        to_node=olt["id"],
                        from_port_key="odf-r11-c12",
                        to_port_key=olt_port,
                        label="Enlace manual con clave antigua",
                        is_manual=True,
                    ))
                    db.add(InternalCrossConnect(
                        project_id=self.project_id,
                        node_id=odf["id"],
                        from_port_key="odf-r11-c12",
                        to_port_key="odf-r1-c1",
                    ))
                    await db.commit()

            asyncio.run(seed_legacy_data())
            form, files = self.upload_form(workbook_path)
            reimported = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(reimported.status_code, 200, reimported.text)

        updated_nodes = self.client.get(
            f"/api/v1/nodes?project_id={self.project_id}"
        ).json()
        updated_odf = next(node for node in updated_nodes if node["external_id"] == "ODF 1")
        self.assertEqual(
            updated_odf["meta"]["panel_profile"]["sections"][0]["port_keys"],
            ["odf-b11-h12"],
        )
        ports = self.client.get(
            f"/api/v1/nodes/{updated_odf['id']}/ports?project_id={self.project_id}"
        ).json()
        migrated_alias = next(port for port in ports if port["port_key"] == "odf-b11-h12")
        self.assertEqual(migrated_alias["alias"], "Alias ODF anterior")
        self.assertEqual(migrated_alias["status"], "reserved")
        edges = self.client.get(f"/api/v1/edges?project_id={self.project_id}").json()
        self.assertTrue(any(
            edge["is_manual"]
            and edge["from_port_key"] == "odf-b11-h12"
            and edge["label"] == "Enlace manual con clave antigua"
            for edge in edges
        ))
        crosses = self.client.get(
            f"/api/v1/internal-cross-connects?project_id={self.project_id}"
        ).json()
        self.assertEqual(crosses[0]["from_port_key"], "odf-b11-h12")
        self.assertEqual(crosses[0]["to_port_key"], "odf-b1-h1")

    def test_startup_repair_restores_missing_imported_port_links(self):
        with tempfile.TemporaryDirectory() as directory:
            workbook_path = Path(directory) / "multi-port-route.xlsx"
            create_workbook(workbook_path)
            workbook = load_workbook(workbook_path)
            workbook["EDFAS"].append(["OLT-1 SLOT 1 PON 2", "EDFA 1 COM 1:2"])
            workbook["OLT"].append(["", "2:1\nSD01"])
            workbook.save(workbook_path)
            workbook.close()

            form, files = self.upload_form(workbook_path)
            imported = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(imported.status_code, 200, imported.text)

        edges = self.client.get(
            f"/api/v1/edges?project_id={self.project_id}"
        ).json()
        missing_edge = next(edge for edge in edges if edge["label"] == "SLOT 1 · PON 2")

        async def remove_imported_edge():
            async with SessionLocal() as db:
                await db.execute(delete(Edge).where(Edge.id == missing_edge["id"]))
                await db.commit()

        asyncio.run(remove_imported_edge())
        asyncio.run(restore_imported_edge_fanout())

        restored_edges = self.client.get(
            f"/api/v1/edges?project_id={self.project_id}"
        ).json()
        olt_to_edfa = [
            edge for edge in restored_edges
            if edge["label"] in {"SLOT 1 · PON 1", "SLOT 1 · PON 2"}
        ]
        self.assertEqual(
            {edge["label"] for edge in olt_to_edfa},
            {"SLOT 1 · PON 1", "SLOT 1 · PON 2"},
        )

    def test_route_move_is_audited_and_survives_excel_resync(self):
        with tempfile.TemporaryDirectory() as directory:
            workbook_path = Path(directory) / "route.xlsx"
            create_workbook(workbook_path)
            form, files = self.upload_form(workbook_path)
            applied = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(applied.status_code, 200, applied.text)

            nodes = self.client.get(
                f"/api/v1/nodes?project_id={self.project_id}"
            ).json()
            olt = next(node for node in nodes if node["external_id"] == "OLT-1")
            odf = next(node for node in nodes if node["external_id"] == "ODF 1")
            olt_ports = self.client.get(
                f"/api/v1/nodes/{olt['id']}/ports?project_id={self.project_id}"
            ).json()
            odf_ports = self.client.get(
                f"/api/v1/nodes/{odf['id']}/ports?project_id={self.project_id}"
            ).json()
            old_edges = self.client.get(
                f"/api/v1/edges?project_id={self.project_id}"
            ).json()
            old_link = next(
                edge for edge in old_edges
                if edge["from_node"] == olt["id"] and edge["to_node"] != odf["id"]
            )

            simulation = self.client.post(
                "/api/v1/route-simulations/apply",
                json={
                    "project_id": self.project_id,
                    "name": "Move OLT port",
                    "from_node": olt["id"],
                    "to_node": odf["id"],
                    "from_port_key": olt_ports[0]["port_key"],
                    "to_port_key": odf_ports[0]["port_key"],
                    "label": "Moved route",
                    "replace_edge_id": old_link["id"],
                },
            )
            self.assertEqual(simulation.status_code, 201, simulation.text)
            state = simulation.json()["state"]
            self.assertEqual(state["status"], "applied")
            self.assertEqual(state["before"]["to_node"], "EDFA 1")
            self.assertEqual(state["after"]["to_node"], "ODF 1")

            form, files = self.upload_form(workbook_path)
            resync = self.client.post("/api/v1/imports/apply", data=form, files=files)
            self.assertEqual(resync.status_code, 200, resync.text)
            asyncio.run(restore_imported_edge_fanout())
            refreshed_nodes = self.client.get(
                f"/api/v1/nodes?project_id={self.project_id}"
            ).json()
            refreshed_ids = {
                node["external_id"]: node["id"]
                for node in refreshed_nodes
            }
            edges = self.client.get(
                f"/api/v1/edges?project_id={self.project_id}"
            ).json()
            self.assertFalse(any(
                edge["from_node"] == refreshed_ids["OLT-1"]
                and edge["to_node"] == refreshed_ids["EDFA 1"]
                for edge in edges
            ))
            self.assertTrue(any(
                edge["is_manual"]
                and edge["from_node"] == refreshed_ids["OLT-1"]
                and edge["to_node"] == refreshed_ids["ODF 1"]
                for edge in edges
            ))
            history = self.client.get(
                f"/api/v1/simulations?project_id={self.project_id}"
            ).json()
            self.assertEqual(len(history), 1)

    def create_device_with_ports(self, external_id, layer, labels):
        created = self.client.post(
            "/api/v1/nodes",
            json={"project_id": self.project_id, "external_id": external_id, "layer": layer},
        )
        self.assertEqual(created.status_code, 201, created.text)
        node_id = created.json()["id"]
        ports = []
        for label in labels:
            response = self.client.post(
                f"/api/v1/nodes/{node_id}/ports?project_id={self.project_id}",
                json={"label": label},
            )
            self.assertEqual(response.status_code, 201, response.text)
            ports.append(response.json())
        return node_id, ports

    def test_port_history_tracks_operator_and_manual_odf_colors(self):
        olt_id, olt_ports = self.create_device_with_ports("OLT-HISTORY", "OLT", ["PON 1"])
        updated_olt = self.client.patch(
            f"/api/v1/nodes/{olt_id}/ports/{olt_ports[0]['port_key']}?project_id={self.project_id}",
            json={"status": "reserved", "alias": "Ruta norte", "notes": "Verificada"},
            headers={"X-Operator": "T%C3%A9cnico%20NOC"},
        )
        self.assertEqual(updated_olt.status_code, 200, updated_olt.text)
        history = self.client.get(
            f"/api/v1/nodes/{olt_id}/ports/{olt_ports[0]['port_key']}/history?project_id={self.project_id}"
        )
        self.assertEqual(history.status_code, 200, history.text)
        edit = history.json()[0]
        self.assertEqual(edit["actor"], "T\u00e9cnico NOC")
        self.assertEqual(edit["before"]["status"], "unknown")
        self.assertEqual(edit["after"]["alias"], "Ruta norte")
        self.assertTrue(edit["changed_at"].endswith("+00:00"))

        odf_id, odf_ports = self.create_device_with_ports("ODF-HISTORY", "ODF", ["Posición manual"])
        manual_port = odf_ports[0]["port_key"]
        manual_update = self.client.patch(
            f"/api/v1/nodes/{odf_id}/ports/{manual_port}?project_id={self.project_id}",
            json={"status": "occupied", "buffer": "ROSA", "hilo": "AGUA"},
            headers={"X-Operator": "Operador 2"},
        )
        self.assertEqual(manual_update.status_code, 200, manual_update.text)
        self.assertEqual(manual_update.json()["hilo"], "AGUA")
        self.assertEqual(manual_update.json()["location"], "ODF-HISTORY · B11 Rosa · H12 Agua")

        physical_update = self.client.patch(
            f"/api/v1/nodes/{odf_id}/ports/odf-b1-h1?project_id={self.project_id}",
            json={"status": "unknown", "hilo": "AGUA"},
        )
        self.assertEqual(physical_update.status_code, 422, physical_update.text)

        bulk_update = self.client.patch(
            f"/api/v1/nodes/{odf_id}/ports/bulk?project_id={self.project_id}",
            json={"port_keys": [manual_port], "hilo": "ROSA"},
            headers={"X-Operator": "Operador 3"},
        )
        self.assertEqual(bulk_update.status_code, 200, bulk_update.text)
        self.assertEqual(bulk_update.json()[0]["hilo"], "ROSA")
        self.assertEqual(bulk_update.json()[0]["location"], "ODF-HISTORY · B11 Rosa · H11 Rosa")
        odf_history = self.client.get(
            f"/api/v1/nodes/{odf_id}/ports/{manual_port}/history?project_id={self.project_id}"
        ).json()
        self.assertEqual(odf_history[0]["actor"], "Operador 3")
        self.assertEqual(odf_history[0]["after"]["hilo"], "ROSA")

    def test_equipment_update_changes_search_identity_and_enforces_unique_ids(self):
        node_id, _ = self.create_device_with_ports("OLT-OLD", "OLT", [])
        other_id, _ = self.create_device_with_ports("OLT-OTHER", "OLT", [])

        updated = self.client.patch(
            f"/api/v1/nodes/{node_id}?project_id={self.project_id}",
            json={
                "external_id": "OLT-NEW",
                "label": "Acceso principal",
                "feeders": ["FD-02", "FD-01", "FD-02"],
            },
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(updated.json()["external_id"], "OLT-NEW")
        self.assertEqual(updated.json()["label"], "Acceso principal")
        self.assertEqual(updated.json()["feeders"], ["FD-01", "FD-02"])

        search = self.client.get(
            f"/api/v1/nodes?project_id={self.project_id}&q=fd-02"
        )
        self.assertEqual([node["id"] for node in search.json()], [node_id])

        duplicate = self.client.patch(
            f"/api/v1/nodes/{node_id}?project_id={self.project_id}",
            json={"external_id": "OLT-OTHER"},
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.text)
        renamed_default_label = self.client.patch(
            f"/api/v1/nodes/{other_id}?project_id={self.project_id}",
            json={"external_id": "OLT-OTHER-RENAMED"},
        )
        self.assertEqual(renamed_default_label.status_code, 200, renamed_default_label.text)
        self.assertEqual(renamed_default_label.json()["label"], "OLT-OTHER-RENAMED")
        wrong_project = self.client.patch(
            f"/api/v1/nodes/{other_id}?project_id=missing-project",
            json={"label": "No autorizado"},
        )
        self.assertEqual(wrong_project.status_code, 404, wrong_project.text)

    def test_equipment_delete_requires_all_connections_to_be_removed(self):
        node_a, ports_a = self.create_device_with_ports("OLT-DELETE", "OLT", ["PON 1", "PON 2"])
        node_b, ports_b = self.create_device_with_ports("ODF-DELETE", "ODF", ["Hilo 1"])
        cross = self.client.post("/api/v1/internal-cross-connects", json={
            "project_id": self.project_id,
            "node_id": node_a,
            "from_port_key": ports_a[0]["port_key"],
            "to_port_key": ports_a[1]["port_key"],
        })
        self.assertEqual(cross.status_code, 201, cross.text)

        blocked_cross = self.client.delete(
            f"/api/v1/nodes/{node_a}?project_id={self.project_id}"
        )
        self.assertEqual(blocked_cross.status_code, 409, blocked_cross.text)
        remove_cross = self.client.delete(
            f"/api/v1/internal-cross-connects/{cross.json()['id']}?project_id={self.project_id}"
        )
        self.assertEqual(remove_cross.status_code, 204, remove_cross.text)

        edge = self.client.post("/api/v1/edges", json={
            "project_id": self.project_id,
            "from_node": node_a,
            "to_node": node_b,
            "from_port_key": ports_a[0]["port_key"],
            "to_port_key": ports_b[0]["port_key"],
        })
        self.assertEqual(edge.status_code, 201, edge.text)
        blocked_edge = self.client.delete(
            f"/api/v1/nodes/{node_a}?project_id={self.project_id}"
        )
        self.assertEqual(blocked_edge.status_code, 409, blocked_edge.text)

        remove_edge = self.client.delete(
            f"/api/v1/edges/{edge.json()['id']}?project_id={self.project_id}"
        )
        self.assertEqual(remove_edge.status_code, 204, remove_edge.text)
        deleted = self.client.delete(
            f"/api/v1/nodes/{node_a}?project_id={self.project_id}"
        )
        self.assertEqual(deleted.status_code, 204, deleted.text)
        remaining = self.client.get(
            f"/api/v1/nodes?project_id={self.project_id}"
        ).json()
        self.assertNotIn(node_a, {node["id"] for node in remaining})

    def test_panel_profile_groups_only_existing_ports_and_can_be_removed(self):
        node_id, ports = self.create_device_with_ports(
            "OLT-PROFILE",
            "OLT",
            ["PON 1", "PON 2"],
        )
        profile = {
            "profile_name": "Panel verificado",
            "source_reference": "Ficha técnica rev. 2",
            "sections": [{
                "label": "Tarjeta documentada",
                "port_keys": [ports[0]["port_key"]],
            }],
        }
        saved = self.client.put(
            f"/api/v1/nodes/{node_id}/panel-profile?project_id={self.project_id}",
            json=profile,
        )
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["meta"]["panel_profile"]["profile_name"], "Panel verificado")

        duplicate_assignment = self.client.put(
            f"/api/v1/nodes/{node_id}/panel-profile?project_id={self.project_id}",
            json={
                **profile,
                "sections": [
                    {"label": "Tarjeta A", "port_keys": [ports[0]["port_key"]]},
                    {"label": "Tarjeta B", "port_keys": [ports[0]["port_key"]]},
                ],
            },
        )
        self.assertEqual(duplicate_assignment.status_code, 422, duplicate_assignment.text)

        unknown_port = self.client.put(
            f"/api/v1/nodes/{node_id}/panel-profile?project_id={self.project_id}",
            json={
                **profile,
                "sections": [{"label": "Tarjeta", "port_keys": ["not-a-port"]}],
            },
        )
        self.assertEqual(unknown_port.status_code, 422, unknown_port.text)

        removed = self.client.delete(
            f"/api/v1/nodes/{node_id}/panel-profile?project_id={self.project_id}"
        )
        self.assertEqual(removed.status_code, 200, removed.text)
        self.assertNotIn("panel_profile", removed.json()["meta"])
        remaining_ports = self.client.get(
            f"/api/v1/nodes/{node_id}/ports?project_id={self.project_id}"
        ).json()
        self.assertEqual(len(remaining_ports), 2)

    def test_panel_profile_put_is_allowed_by_cors_preflight(self):
        response = self.client.options(
            "/api/v1/nodes/test-node/panel-profile",
            headers={
                "Origin": "http://127.0.0.1:5500",
                "Access-Control-Request-Method": "PUT",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("PUT", response.headers["access-control-allow-methods"])

    def test_internal_cross_connect_lifecycle_and_port_conflicts(self):
        node_a, ports_a = self.create_device_with_ports("OLT-TEST", "OLT", ["PON 1", "PON 2", "PON 3"])
        node_b, ports_b = self.create_device_with_ports("ODF-TEST", "ODF", ["Hilo 1"])
        created = self.client.post("/api/v1/internal-cross-connects", json={
            "project_id": self.project_id,
            "node_id": node_a,
            "from_port_key": ports_a[0]["port_key"],
            "to_port_key": ports_a[1]["port_key"],
            "label": "Jumper interno",
        })
        self.assertEqual(created.status_code, 201, created.text)
        cross_id = created.json()["id"]
        self.assertEqual(created.json()["status"], "pending")

        blocked_external = self.client.post("/api/v1/edges", json={
            "project_id": self.project_id,
            "from_node": node_a,
            "to_node": node_b,
            "from_port_key": ports_a[0]["port_key"],
            "to_port_key": ports_b[0]["port_key"],
        })
        self.assertEqual(blocked_external.status_code, 409, blocked_external.text)

        confirmed = self.client.patch(
            f"/api/v1/internal-cross-connects/{cross_id}?project_id={self.project_id}",
            json={"status": "confirmed"},
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        self.assertEqual(confirmed.json()["status"], "confirmed")
        deleted = self.client.delete(
            f"/api/v1/internal-cross-connects/{cross_id}?project_id={self.project_id}"
        )
        self.assertEqual(deleted.status_code, 204)

        external = self.client.post("/api/v1/edges", json={
            "project_id": self.project_id,
            "from_node": node_a,
            "to_node": node_b,
            "from_port_key": ports_a[2]["port_key"],
            "to_port_key": ports_b[0]["port_key"],
        })
        self.assertEqual(external.status_code, 201, external.text)
        blocked_internal = self.client.post("/api/v1/internal-cross-connects", json={
            "project_id": self.project_id,
            "node_id": node_a,
            "from_port_key": ports_a[2]["port_key"],
            "to_port_key": ports_a[1]["port_key"],
        })
        self.assertEqual(blocked_internal.status_code, 409, blocked_internal.text)

    def test_bulk_port_update_changes_only_selected_ports(self):
        node_response = self.client.post(
            "/api/v1/nodes",
            json={
                "project_id": self.project_id,
                "external_id": "ODF-BULK",
                "layer": "ODF",
            },
        )
        self.assertEqual(node_response.status_code, 201, node_response.text)
        node_id = node_response.json()["id"]
        first = self.client.post(
            f"/api/v1/nodes/{node_id}/ports?project_id={self.project_id}",
            json={"label": "Hilo 1"},
        ).json()
        second = self.client.post(
            f"/api/v1/nodes/{node_id}/ports?project_id={self.project_id}",
            json={"label": "Hilo 2"},
        ).json()
        third = self.client.post(
            f"/api/v1/nodes/{node_id}/ports?project_id={self.project_id}",
            json={"label": "Hilo 3"},
        ).json()

        response = self.client.patch(
            f"/api/v1/nodes/{node_id}/ports/bulk?project_id={self.project_id}",
            json={
                "port_keys": [first["port_key"], second["port_key"]],
                "status": "in_service",
                "alias_prefix": "FEEDER",
                "buffer": "MORA",
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        updated = {port["port_key"]: port for port in response.json()}
        self.assertEqual(updated[first["port_key"]]["alias"], "FEEDER 1")
        self.assertEqual(updated[second["port_key"]]["buffer"], "MORA")
        unchanged = self.client.get(
            f"/api/v1/nodes/{node_id}/ports?project_id={self.project_id}"
        ).json()
        third_port = next(port for port in unchanged if port["port_key"] == third["port_key"])
        self.assertEqual(third_port["status"], "unknown")
        self.assertIsNone(third_port["buffer"])


if __name__ == "__main__":
    unittest.main()
