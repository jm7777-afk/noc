import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook, load_workbook

from scripts.build_hub_data import parse_workbook


def create_workbook(
    path: Path,
    duplicate_olt: bool = False,
    include_odf: bool = True,
) -> None:
    workbook = Workbook()
    feeders = workbook.active
    feeders.title = "Hoja1"
    feeders.append([])
    feeders.append([])
    feeders.append(["FEEDER", "BUFFER", "HILO", "ENLACE"])
    feeders.append(["SD01", "AZUL", "1", "OLT-1"])

    odf = workbook.create_sheet("ODF")
    if include_odf:
        odf.append(["ODF 1"])
        odf.append(["Fila", "CHASIS 1 S1:1"])
    else:
        odf.append(["Sin registros ODF"])

    chasis = workbook.create_sheet("CHASIS")
    chasis.append(["CHASIS 1 SPLITTERS 1:8"])
    chasis.append(["INPUT", "EDFA 1 COM 1:1"])
    chasis.append(["OUTPUT", "S1:1"])

    edfas = workbook.create_sheet("EDFAS")
    edfas.append(["EDFA 1"])
    edfas.append(["OLT-1 SLOT 1 PON 1", "EDFA 1 COM 1:1"])

    olt = workbook.create_sheet("OLT")
    olt.append(["OLT-1"])
    olt.append([])
    olt.append(["", "SLOT 1"])
    olt.append(["", "1:1\nSD01"])
    if duplicate_olt:
        for _ in range(5):
            olt.append([])
        olt.append(["OLT-1"])
        olt.append([])
        olt.append(["", "SLOT 1"])
        olt.append(["", "2:1\nSD01"])

    workbook.save(path)
    workbook.close()


class ParseWorkbookTests(unittest.TestCase):
    def test_parses_supported_workbook_and_reports_resolved_references(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "hub.xlsx"
            create_workbook(path)

            hub = parse_workbook(path, file_name=r"C:\uploads\hub.xlsx")

        self.assertEqual(hub["source"]["file_name"], "hub.xlsx")
        self.assertEqual(hub["quality_report"]["counts"], {
            "olts": 1,
            "edfas": 1,
            "chasis": 1,
            "odfs": 1,
            "feeders": 1,
        })
        self.assertEqual(hub["quality_report"]["unresolved_references"], [])
        self.assertEqual(len(hub["source"]["sha256"]), 64)
        self.assertEqual(len(hub["odfs"][0]["rows"]), 12)
        self.assertTrue(all(len(row) == 12 for row in hub["odfs"][0]["rows"]))
        self.assertEqual(hub["quality_report"]["counts"]["feeders"], 1)

    def test_imports_unnamed_first_odf_as_odf_one_with_exact_12_by_12_grid(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "unnamed-odf.xlsx"
            create_workbook(path)
            workbook = load_workbook(path)
            odf = workbook["ODF"]
            odf.delete_rows(1, odf.max_row)
            odf.append(["", *range(1, 13)])
            for buffer in range(1, 13):
                row = [f"BUFFER {buffer}"] + [""] * 12
                if buffer == 11:
                    row[1] = "CHASIS 1 S1:1"
                odf.append(row)
            odf.append(["CIUDAD-IDCABLE (TIPO DE FO SM)"])
            workbook.save(path)
            workbook.close()

            hub = parse_workbook(path)

        self.assertEqual(len(hub["odfs"]), 1)
        odf_data = hub["odfs"][0]
        self.assertEqual(odf_data["id"], "ODF 1")
        self.assertTrue(odf_data["name_defaulted"])
        self.assertEqual(len(odf_data["rows"]), 12)
        self.assertTrue(all(len(row) == 12 for row in odf_data["rows"]))
        self.assertEqual(odf_data["rows"][10][0], "CHASIS 1 S1:1")
        self.assertEqual(odf_data["row_cells"][10][0], "B12")
        self.assertTrue(any(
            issue["code"] == "odf_name_defaulted"
            for issue in hub["quality_report"]["issues"]
        ))

    def test_quality_report_does_not_silently_correct_suspect_feeder_or_malformed_reference(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "quality.xlsx"
            create_workbook(path)
            workbook = load_workbook(path)
            workbook["Hoja1"]["A4"] = "SDO03"
            workbook["EDFAS"]["A2"] = "OLT 12 SLOT 5 PON 16 1"
            workbook.save(path)
            workbook.close()

            hub = parse_workbook(path)

        issue_codes = {issue["code"] for issue in hub["quality_report"]["issues"]}
        self.assertIn("feeder_name_suspect", issue_codes)
        self.assertIn("malformed_reference", issue_codes)
        self.assertEqual(hub["enlaces_feeders"][0]["feeder"], "SDO03")

    def test_edfa_retains_segmented_pon_and_com_source_cells(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "edfa-details.xlsx"
            create_workbook(path)
            workbook = load_workbook(path)
            workbook["EDFAS"]["A2"] = "OLT-1 SLOT 1 PON 1\nSEGMENTADO"
            workbook.save(path)
            workbook.close()

            hub = parse_workbook(path)

        edfa = hub["edfas"][0]
        self.assertEqual(edfa["olts"][0]["source_cell"], "A2")
        self.assertTrue(edfa["olts"][0]["segmentado"])
        self.assertEqual(edfa["coms"], ["COM 1:1"])
        self.assertEqual(edfa["com_cells"], ["B2"])

    def test_rejects_repeated_equipment_ids(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "duplicates.xlsx"
            create_workbook(path, duplicate_olt=True)

            with self.assertRaisesRegex(ValueError, "identificadores.*repetidos"):
                parse_workbook(path)

    def test_rejects_workbooks_missing_required_sheets(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "incomplete.xlsx"
            workbook = Workbook()
            workbook.active.title = "Hoja1"
            workbook.save(path)
            workbook.close()

            with self.assertRaisesRegex(ValueError, "hojas requeridas"):
                parse_workbook(path)

    def test_rejects_empty_inventory(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "empty.xlsx"
            workbook = Workbook()
            feeders = workbook.active
            feeders.title = "Hoja1"
            feeders.append([])
            feeders.append([])
            feeders.append(["FEEDER", "BUFFER", "HILO", "ENLACE"])
            workbook.create_sheet("ODF").append([""])
            workbook.create_sheet("CHASIS").append([""])
            workbook.create_sheet("EDFAS").append([""])
            workbook.create_sheet("OLT")
            workbook.save(path)
            workbook.close()

            with self.assertRaisesRegex(ValueError, "No se encontraron equipos"):
                parse_workbook(path)


if __name__ == "__main__":
    unittest.main()
