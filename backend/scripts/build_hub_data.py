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
    normalized = re.sub(r"\bSDO(?=\d{2})", "SD", value.upper())
    for match in FEEDER_RE.finditer(normalized):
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
    odfs, current = [], None
    for row_index, row in df.iterrows():
        first = text(row.iloc[0])
        if first.upper().startswith(("ODF", "ISA", "CAST")):
            current = {
                "id": first,
                "feeders": feeders_in(first),
                "rows": [],
                "row_cells": [],
                "source_sheet": "ODF",
                "source_row": int(row_index) + 1,
                "source_cell": cell_address(1, int(row_index) + 1),
            }
            odfs.append(current)
        elif current is not None:
            values, cells = [], []
            for column_number, value in enumerate(row.iloc[1:13], start=2):
                if pd.notna(value):
                    values.append(text(value))
                    cells.append(cell_address(column_number, int(row_index) + 1))
            if values:
                current["rows"].append(values)
                current["row_cells"].append(cells)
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
        current["rows"].append(values)
        for column_number, cell_value in cell_values:
            source_cell = cell_address(column_number, int(row_index) + 1)
            current["olts"].extend(
                {
                    "olt": f"OLT-{match.group(1)}",
                    "slot": int(match.group(2)),
                    "pon": int(match.group(3)),
                    "source_cell": source_cell,
                }
                for match in OLT_RE.finditer(cell_value)
            )
            current["coms"].extend(
                f"COM {match.group(2)}:{match.group(3)}"
                for match in EDFA_COM_RE.finditer(cell_value)
                if f"EDFA {match.group(1)}" == current["id"]
            )
        current["anomalies"].extend(
            value for value in values
            if any(word in value.upper() for word in ("DAÑADO", "VACIO", "VACÍO", "SEGMENTADO"))
        )
    for edfa in edfas:
        edfa["olts"] = list({
            (item["olt"], item["slot"], item["pon"]): item
            for item in edfa["olts"]
        }.values())
        edfa["coms"] = list(dict.fromkeys(edfa["coms"]))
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
    known_olts = {item["id"] for item in hub["olts"]}
    known_edfas = {item["id"] for item in hub["edfas"]}
    known_chasis = {item["id"] for item in hub["chasis"]}
    unresolved = []

    for edfa in hub["edfas"]:
        for source in edfa["olts"]:
            if source["olt"] not in known_olts:
                cell = source.get("source_cell")
                unresolved.append({
                    "sheet": edfa["source_sheet"],
                    "row": row_number_from_cell(cell, edfa["source_row"]),
                    "cell": cell,
                    "equipment": edfa["id"],
                    "reference": source["olt"],
                })
    for chasis in hub["chasis"]:
        for index, value in enumerate(chasis["inputs"]):
            for match in EDFA_COM_RE.finditer(value):
                source_id = f"EDFA {match.group(1)}"
                if source_id not in known_edfas:
                    cells = chasis.get("input_cells", [])
                    cell = cells[index] if index < len(cells) else chasis.get("source_cell")
                    unresolved.append({
                        "sheet": chasis["source_sheet"],
                        "row": row_number_from_cell(cell, chasis["source_row"]),
                        "cell": cell,
                        "equipment": chasis["id"],
                        "reference": source_id,
                    })
    for odf in hub["odfs"]:
        for row_index, row in enumerate(odf["rows"]):
            for column_index, value in enumerate(row):
                for match in CHASIS_RE.finditer(value):
                    source_id = f"CHASIS {match.group(1)}"
                    if source_id not in known_chasis:
                        row_cells = odf.get("row_cells", [])
                        cell = (
                            row_cells[row_index][column_index]
                            if row_index < len(row_cells) and column_index < len(row_cells[row_index])
                            else odf.get("source_cell")
                        )
                        unresolved.append({
                            "sheet": odf["source_sheet"],
                            "row": row_number_from_cell(cell, odf["source_row"]),
                            "cell": cell,
                            "equipment": odf["id"],
                            "reference": source_id,
                        })
    return unresolved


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
    hub["quality_report"] = {
        "counts": {
            "olts": len(hub["olts"]),
            "edfas": len(hub["edfas"]),
            "chasis": len(hub["chasis"]),
            "odfs": len(hub["odfs"]),
            "feeders": len(hub["enlaces_feeders"]),
        },
        "unresolved_references": validate_references(hub),
    }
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
