import hashlib
import json
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from openpyxl.utils import get_column_letter


FEEDER_RE = re.compile(r"\b(SD\d{2}|VAL\d+|ISA\d{2}|CAST\d{2})\b", re.IGNORECASE)
OLT_RE = re.compile(r"OLT\s*[- ]?\s*(\d+)\s*SLOT\s*(\d+)\s*PON\s*(\d+)", re.IGNORECASE)
EDFA_COM_RE = re.compile(r"EDFA\s*(\d+)\s*COM\s*(\d+):(\d+)", re.IGNORECASE)
CHASIS_RE = re.compile(r"CHASIS\s*(\d+)", re.IGNORECASE)


def cell_address(column_number: int, row_number: int) -> str:
    return f"{get_column_letter(column_number)}{row_number}"


def row_number_from_cell(cell: str | None, fallback: int) -> int:
    match = re.search(r"(\d+)$", cell or "")
    return int(match.group(1)) if match else fallback


def text(value) -> str:
    return str(value).strip() if pd.notna(value) else ""


def feeders_in(value: str) -> list[str]:
    found = []
    for match in FEEDER_RE.finditer(value.upper()):
        code = match.group(1).upper()
        if code not in found:
            found.append(code)
    return found


def parse_enlaces(path: Path) -> list[dict]:
    df = pd.read_excel(path, sheet_name="Hoja1", header=2)
    df.columns = [str(column).strip().upper() for column in df.columns]
    feeder_column = next(index for index, name in enumerate(df.columns) if name == "FEEDER")
    out = []
    for row_index, row in df.iterrows():
        feeder = text(row.get("FEEDER"))
        if not feeder:
            continue
        out.append({
            "feeder": feeders_in(feeder)[0] if feeders_in(feeder) else feeder.upper(),
            "buffer": text(row.get("BUFFER")),
            "hilo": text(row.get("HILO")),
            "enlace": text(row.get("ENLACE")),
            "source_sheet": "Hoja1",
            "source_row": int(row_index) + 4,
            "source_cell": cell_address(feeder_column + 1, int(row_index) + 4),
        })
    return out


def parse_odf(path: Path) -> list[dict]:
    df = pd.read_excel(path, sheet_name="ODF", header=None)
    headers = []
    for row_index, row in df.iterrows():
        first = text(row.iloc[0]) if len(row) else ""
        if re.fullmatch(r"ODF(?:\s*\d+)?|ISA\d+|CAST\d+", first, re.IGNORECASE):
            odf_number = len(headers) + 1
            name = f"ODF {odf_number}" if first.upper().startswith("ODF") and not re.search(r"\d", first) else first
            headers.append((int(row_index), name, False))
    if len(df) and not text(df.iloc[0, 0]) and any(
        text(value) for value in df.iloc[0, 1:13]
    ):
        headers.insert(0, (0, "ODF 1", True))

    odfs = []
    for header_index, name, defaulted_name in headers:
        next_header = next(
            (index for index, _, _ in headers if index > header_index),
            len(df),
        )
        footer = next(
            (
                index
                for index in range(header_index + 1, next_header)
                if text(df.iloc[index, 0]).upper().startswith("CIUDAD-IDCABLE")
            ),
            next_header,
        )
        first_data_row = header_index + 1
        if first_data_row < footer:
            column_header = [
                text(value)
                for value in df.iloc[first_data_row, 1:13]
            ]
            if column_header == [str(number) for number in range(1, 13)]:
                first_data_row += 1

        rows = []
        row_cells = []
        row_buffers = []
        for buffer_number in range(1, 13):
            row_index = first_data_row + buffer_number - 1
            if row_index >= footer:
                rows.append([""] * 12)
                row_cells.append([""] * 12)
                row_buffers.append(buffer_number)
                continue
            row = df.iloc[row_index]
            rows.append([
                text(row.iloc[column_number - 1]) if column_number <= len(row) else ""
                for column_number in range(2, 14)
            ])
            row_cells.append([
                cell_address(column_number, row_index + 1)
                for column_number in range(2, 14)
            ])
            row_buffers.append(buffer_number)

        source_row = header_index + 1
        odfs.append({
            "id": name,
            "feeders": feeders_in(name),
            "rows": rows,
            "row_cells": row_cells,
            "row_buffers": row_buffers,
            "source_sheet": "ODF",
            "source_row": source_row,
            "source_cell": cell_address(1, source_row),
            "name_defaulted": defaulted_name,
        })
    return odfs


def parse_chasis(path: Path) -> list[dict]:
    df = pd.read_excel(path, sheet_name="CHASIS", header=None)
    chasis, current = [], None
    for row_index, row in df.iterrows():
        first = text(row.iloc[0])
        header = next(
            (
                (column_number, text(value))
                for column_number, value in enumerate(row, start=1)
                if re.match(r"CHASIS\s+\d+\s+SPLITTERS\b", text(value), re.IGNORECASE)
            ),
            None,
        )
        if header:
            header_column, header_text = header
            parts = header_text.split()
            current = {
                "id": " ".join(parts[:2]),
                "ratio": parts[-1],
                "inputs": [],
                "input_cells": [],
                "outputs": [],
                "output_cells": [],
                "source_sheet": "CHASIS",
                "source_row": int(row_index) + 1,
                "source_cell": cell_address(header_column, int(row_index) + 1),
            }
            chasis.append(current)
        elif current is not None:
            kind = first.upper()
            for column_number, value in enumerate(row.iloc[1:17], start=2):
                if pd.isna(value):
                    continue
                if kind.startswith("INPUT"):
                    current["inputs"].append(text(value))
                    current["input_cells"].append(cell_address(column_number, int(row_index) + 1))
                elif kind == "OUTPUT":
                    current["outputs"].append(text(value))
                    current["output_cells"].append(cell_address(column_number, int(row_index) + 1))
    return chasis


def parse_edfas(path: Path) -> list[dict]:
    df = pd.read_excel(path, sheet_name="EDFAS", header=None)
    edfas, current = [], None
    for row_index, row in df.iterrows():
        first = text(row.iloc[0])
        match = re.fullmatch(r"EDFA\s*(\d+)", first, re.IGNORECASE)
        if match:
            current = {
                "id": f"EDFA {match.group(1)}",
                "olts": [],
                "coms": [],
                "com_cells": [],
                "rows": [],
                "anomalies": [],
                "source_sheet": "EDFAS",
                "source_row": int(row_index) + 1,
                "source_cell": cell_address(1, int(row_index) + 1),
            }
            edfas.append(current)
            continue
        if current is None:
            continue
        cell_values = [
            (column_number, text(value))
            for column_number, value in enumerate(row, start=1)
            if pd.notna(value)
        ]
        values = [value for _, value in cell_values]
        raw = " ".join(values)
        row_segmented = any("SEGMENTADO" in value.upper() for value in values)
        current["rows"].append(values)
        for column_number, cell_value in cell_values:
            source_cell = cell_address(column_number, int(row_index) + 1)
            current["olts"].extend(
                {
                    "olt": f"OLT-{match.group(1)}",
                    "slot": int(match.group(2)),
                    "pon": int(match.group(3)),
                    "source_cell": source_cell,
                    "segmentado": row_segmented,
                }
                for match in OLT_RE.finditer(cell_value)
            )
            for match in EDFA_COM_RE.finditer(cell_value):
                if f"EDFA {match.group(1)}" != current["id"]:
                    continue
                current["coms"].append(f"COM {match.group(2)}:{match.group(3)}")
                current["com_cells"].append(source_cell)
        current["anomalies"].extend(
            value for value in values
            if any(word in value.upper() for word in ("DAÑADO", "VACIO", "VACÍO", "SEGMENTADO"))
        )
    for edfa in edfas:
        unique_olts = {}
        for item in edfa["olts"]:
            key = (item["olt"], item["slot"], item["pon"])
            previous = unique_olts.get(key, {})
            unique_olts[key] = {
                **previous,
                **item,
                "segmentado": previous.get("segmentado", False) or item.get("segmentado", False),
            }
        edfa["olts"] = list(unique_olts.values())
        unique_coms = {}
        for value, source_cell in zip(edfa["coms"], edfa["com_cells"]):
            unique_coms.setdefault(value, source_cell)
        edfa["coms"] = list(unique_coms)
        edfa["com_cells"] = list(unique_coms.values())
        edfa["anomalies"] = list(dict.fromkeys(edfa["anomalies"]))
    return edfas


def parse_olts(path: Path) -> list[dict]:
    df = pd.read_excel(path, sheet_name="OLT", header=None)
    if df.empty or not len(df.columns):
        return []
    headings = []
    for index, value in enumerate(df.iloc[:, 0]):
        match = re.fullmatch(r"OLT[- ](\d+)", text(value), re.IGNORECASE)
        if match:
            headings.append((index, f"OLT-{match.group(1)}"))

    olts = []
    for position, (start, olt_id) in enumerate(headings):
        end = headings[position + 1][0] if position + 1 < len(headings) else len(df)
        slots = [text(value) for value in df.iloc[start + 2, 1:]]
        ports = []
        anomalies = []
        for row_index in range(start + 3, end):
            for column_index, value in enumerate(df.iloc[row_index, 1:], start=1):
                raw = text(value)
                if not raw:
                    continue
                lines = [line.strip() for line in raw.splitlines() if line.strip()]
                port_match = re.match(r"(\d+):(\d+)", lines[0]) if lines else None
                if port_match:
                    feeder = feeders_in(" ".join(lines[1:]))
                    ports.append({
                        "slot": slots[column_index - 1] if column_index - 1 < len(slots) else "",
                        "pon": int(port_match.group(1)),
                        "port": int(port_match.group(2)),
                        "feeders": feeder,
                        "raw": raw,
                        "source_cell": cell_address(column_index + 1, int(row_index) + 1),
                    })
                else:
                    anomalies.append(raw)
        olts.append({
            "id": olt_id,
            "slots": list(dict.fromkeys(slot for slot in slots if slot)),
            "ports": ports,
            "anomalies": anomalies,
            "feeders": list(dict.fromkeys(
                feeder for port in ports for feeder in port["feeders"]
            )),
            "source_sheet": "OLT",
            "source_row": int(start) + 1,
            "source_cell": cell_address(1, int(start) + 1),
        })
    return olts


def validate_references(hub: dict) -> list[dict]:
    olt_by_id = {item["id"]: item for item in hub["olts"]}
    edfa_by_id = {item["id"]: item for item in hub["edfas"]}
    chasis_by_id = {item["id"]: item for item in hub["chasis"]}
    unresolved = []

    for edfa in hub["edfas"]:
        for source in edfa["olts"]:
            olt = olt_by_id.get(source["olt"])
            cell = source.get("source_cell") or edfa.get("source_cell")
            if olt is None:
                unresolved.append({
                    "sheet": edfa["source_sheet"],
                    "row": row_number_from_cell(cell, edfa["source_row"]),
                    "cell": cell,
                    "equipment": edfa["id"],
                    "reference": source["olt"],
                    "code": "missing_equipment",
                    "message": f"No existe el equipo {source['olt']}.",
                })
                continue
            matching_ports = [
                port for port in olt["ports"]
                if (re.search(r"\d+", str(port["slot"])) or [None])[0] == str(source["slot"])
                and str(port.get("port", "")) == str(source["pon"])
            ]
            if not matching_ports:
                unresolved.append({
                    "sheet": edfa["source_sheet"],
                    "row": row_number_from_cell(cell, edfa["source_row"]),
                    "cell": cell,
                    "equipment": edfa["id"],
                    "reference": f"{source['olt']} SLOT {source['slot']} PON {source['pon']}",
                    "code": "missing_port",
                    "message": "La referencia apunta a un puerto OLT que no existe.",
                })
    for chasis in hub["chasis"]:
        for index, value in enumerate(chasis["inputs"]):
            for match in EDFA_COM_RE.finditer(value):
                source_id = f"EDFA {match.group(1)}"
                source_edfa = edfa_by_id.get(source_id)
                cells = chasis.get("input_cells", [])
                cell = cells[index] if index < len(cells) else chasis.get("source_cell")
                reference = f"COM {match.group(2)}:{match.group(3)}"
                if source_edfa is None:
                    unresolved.append({
                        "sheet": chasis["source_sheet"],
                        "row": row_number_from_cell(cell, chasis["source_row"]),
                        "cell": cell,
                        "equipment": chasis["id"],
                        "reference": source_id,
                        "code": "missing_equipment",
                        "message": f"No existe el equipo {source_id}.",
                    })
                elif reference not in source_edfa["coms"]:
                    unresolved.append({
                        "sheet": chasis["source_sheet"],
                        "row": row_number_from_cell(cell, chasis["source_row"]),
                        "cell": cell,
                        "equipment": chasis["id"],
                        "reference": f"{source_id} {reference}",
                        "code": "missing_port",
                        "message": "La referencia apunta a un puerto COM que no existe.",
                    })
    for odf in hub["odfs"]:
        for row_index, row in enumerate(odf["rows"]):
            for column_index, value in enumerate(row):
                for match in CHASIS_RE.finditer(value):
                    source_id = f"CHASIS {match.group(1)}"
                    source_chasis = chasis_by_id.get(source_id)
                    reference_match = re.search(r"\b(S\d+:\d+)\b", value, re.IGNORECASE)
                    cells = odf.get("row_cells", [])
                    cell = (
                        cells[row_index][column_index]
                        if row_index < len(cells) and column_index < len(cells[row_index])
                        else odf.get("source_cell")
                    )
                    if source_chasis is None:
                        reference = source_id
                        message = f"No existe el equipo {source_id}."
                    elif reference_match and reference_match.group(1).upper() not in {
                        item.upper() for item in source_chasis["outputs"]
                    }:
                        reference = f"{source_id} {reference_match.group(1)}"
                        message = "La referencia apunta a una salida de chasis que no existe."
                    else:
                        continue
                    if source_chasis is None or reference_match:
                        unresolved.append({
                            "sheet": odf["source_sheet"],
                            "row": row_number_from_cell(cell, odf["source_row"]),
                            "cell": cell,
                            "equipment": odf["id"],
                            "reference": reference,
                            "code": "missing_equipment" if source_chasis is None else "missing_port",
                            "message": message,
                        })
    return unresolved


def build_quality_report(hub: dict) -> dict:
    issues = []
    unresolved = validate_references(hub)
    issues.extend(unresolved)

    def add_issue(code, message, sheet, row=None, cell=None, equipment=None, reference=None):
        issues.append({
            "code": code,
            "severity": "warning",
            "message": message,
            "sheet": sheet,
            "row": row,
            "cell": cell,
            "equipment": equipment,
            "reference": reference,
        })

    if any(odf.get("name_defaulted") for odf in hub["odfs"]):
        odf = next(odf for odf in hub["odfs"] if odf.get("name_defaulted"))
        add_issue(
            "odf_name_defaulted",
            "El encabezado A1 estaba vacío; se asignó el nombre ODF 1 para identificar el bloque.",
            "ODF",
            odf["source_row"],
            odf["source_cell"],
            odf["id"],
        )

    feeder_records = hub.get("enlaces_feeders", [])
    for feeder in feeder_records:
        if re.search(r"\bSDO\d+\b", feeder["feeder"], re.IGNORECASE):
            add_issue(
                "feeder_name_suspect",
                "El nombre contiene SDO; se conserva sin corregir. Verifica si debía ser SD.",
                "Hoja1",
                feeder.get("source_row"),
                feeder.get("source_cell"),
                reference=feeder["feeder"],
            )

    duplicate_odf_destinations = {}
    for odf in hub["odfs"]:
        for row_index, row in enumerate(odf["rows"]):
            for column_index, value in enumerate(row):
                references = list(CHASIS_RE.finditer(value))
                if "CHASIS" in value.upper() and not references:
                    source_cells = odf.get("row_cells", [])
                    cell = source_cells[row_index][column_index] if row_index < len(source_cells) else ""
                    add_issue(
                        "malformed_reference",
                        "Referencia CHASIS mal formada; revisa el contenido de la celda.",
                        "ODF",
                        row_number_from_cell(cell, odf["source_row"]),
                        cell,
                        odf["id"],
                        value,
                    )
                for match in references:
                    key = (match.group(1), re.search(r"\b(S\d+:\d+)\b", value, re.IGNORECASE))
                    if key[1]:
                        reference = f"CHASIS {key[0]} {key[1].group(1).upper()}"
                        duplicate_odf_destinations.setdefault(reference, []).append((odf, row_index, column_index))
    for reference, locations in duplicate_odf_destinations.items():
        if len(locations) < 2:
            continue
        odf, row_index, column_index = locations[-1]
        cell = odf["row_cells"][row_index][column_index]
        add_issue(
            "duplicate_reference",
            f"La referencia {reference} aparece en más de un puerto ODF.",
            "ODF",
            row_number_from_cell(cell, odf["source_row"]),
            cell,
            odf["id"],
            reference,
        )

    for edfa in hub["edfas"]:
        for row_index, row in enumerate(edfa.get("rows", [])):
            for value in row:
                lines = [line.strip() for line in value.splitlines() if line.strip()]
                if any("OLT" in line.upper() and not re.fullmatch(
                    r"OLT\s*[- ]?\s*\d+\s*SLOT\s*\d+\s*PON\s*\d+\s*(?:SEGMENTADO)?",
                    line,
                    re.IGNORECASE,
                ) for line in lines):
                    add_issue(
                        "malformed_reference",
                        "Referencia OLT mal formada; no se normalizó automáticamente.",
                        "EDFAS",
                        edfa["source_row"] + row_index + 1,
                        equipment=edfa["id"],
                        reference=value,
                    )
        for value in edfa.get("coms", []):
            if not re.fullmatch(r"COM\s*\d+\s*:\s*\d+", value, re.IGNORECASE):
                add_issue(
                    "malformed_reference",
                    "Referencia COM mal formada.",
                    "EDFAS",
                    edfa["source_row"],
                    equipment=edfa["id"],
                    reference=value,
                )
    for chasis in hub["chasis"]:
        for kind, values, cells in (
            ("INPUT", chasis["inputs"], chasis.get("input_cells", [])),
            ("OUTPUT", chasis["outputs"], chasis.get("output_cells", [])),
        ):
            for index, value in enumerate(values):
                cell = cells[index] if index < len(cells) else chasis.get("source_cell")
                if kind == "INPUT" and re.search(r"\bS\d+\s*:\s*\d+", value, re.IGNORECASE):
                    add_issue(
                        "misplaced_reference",
                        "Una referencia de salida de chasis aparece en una fila INPUT.",
                        "CHASIS",
                        row_number_from_cell(cell, chasis["source_row"]),
                        cell,
                        chasis["id"],
                        value,
                    )
                elif kind == "OUTPUT" and re.search(r"\bEDFA\b", value, re.IGNORECASE):
                    add_issue(
                        "misplaced_reference",
                        "Una referencia EDFA COM aparece en una fila OUTPUT.",
                        "CHASIS",
                        row_number_from_cell(cell, chasis["source_row"]),
                        cell,
                        chasis["id"],
                        value,
                    )
                elif kind == "OUTPUT" and not re.fullmatch(r"\s*S\d+\s*:\s*\d+\s*", value, re.IGNORECASE):
                    add_issue(
                        "malformed_reference",
                        "Referencia de salida CHASIS mal formada.",
                        "CHASIS",
                        row_number_from_cell(cell, chasis["source_row"]),
                        cell,
                        chasis["id"],
                        value,
                    )
    return {
        "counts": {
            "olts": len(hub["olts"]),
            "edfas": len(hub["edfas"]),
            "chasis": len(hub["chasis"]),
            "odfs": len(hub["odfs"]),
            "feeders": len({item["feeder"] for item in feeder_records}),
        },
        "unresolved_references": unresolved,
        "issues": issues,
    }


def parse_workbook(path: Path, file_name: str | None = None) -> dict:
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(f"No existe el archivo: {path}")
    expected_sheets = {"Hoja1", "ODF", "CHASIS", "EDFAS", "OLT"}
    with pd.ExcelFile(path, engine="openpyxl") as workbook:
        missing_sheets = sorted(expected_sheets - set(workbook.sheet_names))
    if missing_sheets:
        raise ValueError(f"Faltan las hojas requeridas: {', '.join(missing_sheets)}")
    feeder_sheet = pd.read_excel(path, sheet_name="Hoja1", header=2)
    if "FEEDER" not in {str(column).strip().upper() for column in feeder_sheet.columns}:
        raise ValueError("La hoja Hoja1 debe incluir la columna FEEDER en la fila 3")
    hub = {
        "hub_name": "HUB CASTILLITO",
        "enlaces_feeders": parse_enlaces(path),
        "odfs": parse_odf(path),
        "chasis": parse_chasis(path),
        "edfas": parse_edfas(path),
        "olts": parse_olts(path),
    }
    if not any(hub[key] for key in ("olts", "edfas", "chasis", "odfs")):
        raise ValueError("No se encontraron equipos para importar en el libro")
    equipment_ids = [
        item["id"]
        for layer in ("olts", "edfas", "chasis", "odfs")
        for item in hub[layer]
    ]
    duplicate_ids = sorted(
        equipment_id
        for equipment_id, count in Counter(equipment_ids).items()
        if count > 1
    )
    if duplicate_ids:
        raise ValueError(f"Hay identificadores de equipo repetidos: {', '.join(duplicate_ids)}")
    hub["source"] = {
        "file_name": Path(str(file_name or path.name).replace("\\", "/")).name,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    hub["quality_report"] = build_quality_report(hub)
    return hub


def main():
    default = (
        Path(__file__).resolve().parents[2]
        / "data"
        / "Diagrama de conectorizacion FTTH_Hub_Castillito-4-5.xlsx"
    )
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else default
    try:
        hub = parse_workbook(path)
    except (FileNotFoundError, ValueError) as error:
        raise SystemExit(str(error)) from error

    out = path.parent / "hub-data.json"
    with out.open("w", encoding="utf-8") as file:
        json.dump(hub, file, ensure_ascii=False, indent=2)

    print(f"OK -> {out}")
    for key in ("olts", "edfas", "chasis", "odfs", "enlaces_feeders"):
        print(f"   {key}: {len(hub[key])}")


if __name__ == "__main__":
    main()
