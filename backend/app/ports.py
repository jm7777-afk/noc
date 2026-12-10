import re


def _slug(value):
    return re.sub(r"[^a-z0-9-]+", "-", str(value).strip().lower()).strip("-") or "port"


def _is_header(row):
    return bool(row) and all(str(value).strip() == str(index + 1) for index, value in enumerate(row))


def list_node_ports(node):
    meta = node.meta or {}
    definitions = []

    def add(key, label, source="", custom=False):
        definitions.append({
            "port_key": key,
            "label": str(label),
            "source": str(source or ""),
            "is_custom": custom,
        })

    if node.layer == "OLT":
        for index, port in enumerate(meta.get("ports", [])):
            slot = port.get("slot", "")
            pon = port.get("pon", "")
            number = port.get("port", index + 1)
            add(
                f"olt-{_slug(slot)}-{_slug(pon)}-{_slug(number)}",
                f"Slot {slot} · PON {pon}:{number}",
                port.get("source_cell"),
            )
    elif node.layer == "EDFA":
        for index, value in enumerate(meta.get("coms", [])):
            match = re.search(r"COM\s*(\d+)\s*:\s*(\d+)", str(value), re.IGNORECASE)
            key = f"com-{match.group(1)}-{match.group(2)}" if match else f"com-{index + 1}"
            add(key, value)
    elif node.layer == "CHASIS":
        for kind, values, cells in (
            ("input", meta.get("inputs", []), meta.get("input_cells", [])),
            ("output", meta.get("outputs", []), meta.get("output_cells", [])),
        ):
            for index, value in enumerate(values):
                source = cells[index] if index < len(cells) else ""
                add(f"{kind[:2]}-{index + 1}", f"{kind.title()} {index + 1} · {value}", source)
    elif node.layer == "ODF":
        for row_index, row in enumerate(meta.get("rows", [])):
            if _is_header(row):
                continue
            source_cells = meta.get("row_cells", [])
            cells = source_cells[row_index] if row_index < len(source_cells) else []
            for column_index, value in enumerate(row):
                source = cells[column_index] if column_index < len(cells) else ""
                add(
                    f"odf-r{row_index + 1}-c{column_index + 1}",
                    f"Fila {row_index + 1} · Puerto {column_index + 1} · {value or 'Sin dato'}",
                    source,
                )

    for port in meta.get("custom_ports", []):
        add(port["port_key"], port["label"], custom=True)

    overrides = meta.get("port_overrides", {})
    return [
        {
            **port,
            **{
                key: overrides.get(port["port_key"], {}).get(key, default)
                for key, default in (
                    ("status", "unknown"),
                    ("alias", ""),
                    ("notes", ""),
                    ("buffer", None),
                )
            },
        }
        for port in definitions
    ]
