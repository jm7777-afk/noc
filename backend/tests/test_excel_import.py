import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook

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
    chasis.append(["OUTPUT", "Salida 1"])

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
