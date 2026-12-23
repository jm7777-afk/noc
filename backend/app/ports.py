import re

FIBER_COLORS = (
    "Azul", "Naranja", "Verde", "Marrón", "Gris", "Blanco",
    "Rojo", "Negro", "Amarillo", "Mora", "Rosa", "Agua",
)


def _slug(value):
    return re.sub(r"[^a-z0-9-]+", "-", str(value).strip().lower()).strip("-") or "port"

def _manual_fiber_location(prefix, value):
    accent_map = str.maketrans("ÁÉÍÓÚ", "AEIOU")
    normalized = str(value or "").strip().upper().translate(accent_map)
    for number, color in enumerate(FIBER_COLORS, start=1):
        color_key = color.upper().translate(accent_map)
        if normalized == color_key:
            return f"{prefix}{number} {color}"
    return f"{prefix} {value.title()}" if normalized else ""


def canonical_port_key(port_key):
    match = re.fullmatch(r"odf-r(\d+)-c(\d+)", str(port_key or ""), re.IGNORECASE)
    if match:
        return f"odf-b{match.group(1)}-h{match.group(2)}"
    return port_key


def list_node_ports(node):
    meta = node.meta or {}
    definitions = []

    def add(key, label, source="", custom=False, **details):
        definitions.append({
            "port_key": key,
            "label": str(label),
            "source": str(source or ""),
            "is_custom": custom,
            **details,
        })

    if node.layer == "OLT":
        for index, port in enumerate(meta.get("ports", [])):
            slot = port.get("slot", "")
            pon = port.get("pon", "")
            number = port.get("port", index + 1)
            raw = str(port.get("raw", ""))
            reported = next((
                (token, label, state)
                for token, label, state in (
                    ("DAÑADO", "Dañado", "damaged"),
                    ("DANADO", "Dañado", "damaged"),
                    ("SEGMENTADO", "Segmentado", "segmented"),
                    ("RESERVADO", "Reservado", "reserved"),
                    ("OSCURO", "Oscuro", "dark"),
                    ("VACÍO", "Libre", "free"),
                    ("VACIO", "Libre", "free"),
                )
                if token in raw.upper()
            ), (None, "Sin estado en Excel", "unknown"))
            add(
                f"olt-{_slug(slot)}-{_slug(pon)}-{_slug(number)}",
                f"Slot {slot} · PON {pon}:{number}",
                port.get("source_cell"),
                source_status=reported[1],
                source_state=reported[2],
                feeders=port.get("feeders", []),
                location=f"{node.external_id} · Slot {slot} · PON {pon}:{number}",
            )
    elif node.layer == "EDFA":
        for item in meta.get("olts", []):
            slot = item.get("slot", "")
            pon = item.get("pon", "")
            add(
                f"pon-in-{_slug(item.get('olt'))}-{_slug(slot)}-{_slug(pon)}",
                f"Entrada PON · {item.get('olt', '')} · slot {slot} · PON {pon}",
                item.get("source_cell"),
                segmentado=bool(item.get("segmentado")),
                source_state="segmented" if item.get("segmentado") else "occupied",
                location=f"{node.external_id} · Entrada PON · {item.get('olt', '')} · Slot {slot} · PON {pon}",
            )
        for index, value in enumerate(meta.get("coms", [])):
            match = re.search(r"COM\s*(\d+)\s*:\s*(\d+)", str(value), re.IGNORECASE)
            key = f"com-{match.group(1)}-{match.group(2)}" if match else f"com-{index + 1}"
            cells = meta.get("com_cells", [])
            add(
                key,
                value,
                cells[index] if index < len(cells) else "",
                location=f"{node.external_id} · {value}",
            )
    elif node.layer == "CHASIS":
        for kind, values, cells in (
            ("input", meta.get("inputs", []), meta.get("input_cells", [])),
            ("output", meta.get("outputs", []), meta.get("output_cells", [])),
        ):
            for index, value in enumerate(values):
                source = cells[index] if index < len(cells) else ""
                add(
                    f"{kind[:2]}-{index + 1}",
                    f"{kind.title()} {index + 1} · {value}",
                    source,
                    source_state="occupied",
                    location=f"{node.external_id} · {kind.title()} {index + 1} · {value}",
                )
    elif node.layer == "ODF":
        rows = meta.get("rows") or [[""] * 12 for _ in range(12)]
        for row_index, row in enumerate(rows):
            source_cells = meta.get("row_cells", [])
            cells = source_cells[row_index] if row_index < len(source_cells) else []
            row_buffers = meta.get("row_buffers", [])
            buffer_number = row_buffers[row_index] if row_index < len(row_buffers) else row_index + 1
            for column_index in range(12):
                value = row[column_index] if column_index < len(row) else ""
                source = cells[column_index] if column_index < len(cells) else ""
                hilo_number = column_index + 1
                destination = str(value).strip()
                fiber_status = "dark" if destination.upper() == "OSCURO" else "occupied" if destination else "free"
                add(
                    f"odf-b{buffer_number}-h{hilo_number}",
                    f"Buffer {buffer_number} · Hilo {hilo_number} · {destination or 'Sin dato'}",
                    source,
                    source_sheet="ODF",
                    buffer=buffer_number,
                    buffer_color=FIBER_COLORS[buffer_number - 1] if 1 <= buffer_number <= 12 else "",
                    hilo=hilo_number,
                    hilo_color=FIBER_COLORS[hilo_number - 1],
                    destination=destination,
                    fiber_status=fiber_status,
                    source_state=fiber_status,
                    location=(
                        f"{node.external_id} · B{buffer_number} {FIBER_COLORS[buffer_number - 1]} "
                        f"· H{hilo_number} {FIBER_COLORS[hilo_number - 1]}"
                        if 1 <= buffer_number <= 12 else f"{node.external_id} · Buffer {buffer_number} · Hilo {hilo_number}"
                    ),
                )

    for port in meta.get("custom_ports", []):
        add(port["port_key"], port["label"], custom=True)

    overrides = {
        canonical_port_key(key): value
        for key, value in meta.get("port_overrides", {}).items()
    }
    results = []
    for port in definitions:
        override = overrides.get(port["port_key"], {})
        configured_state = override.get("status", "unknown")
        result = {
            **port,
            "status": configured_state,
            "state": configured_state if configured_state != "unknown" else port.get("source_state", "unknown"),
            "alias": override.get("alias", ""),
            "notes": override.get("notes", ""),
            "zona": override.get("zona", ""),
            "location": port.get("location") or f"{node.external_id} · {port['label']}",
        }
        if "buffer" not in result:
            result["buffer"] = override.get("buffer")
        elif override.get("buffer") is not None:
            result["manual_buffer"] = override["buffer"]
        if "hilo" not in result:
            result["hilo"] = override.get("hilo")
        elif override.get("hilo") is not None:
            result["manual_hilo"] = override["hilo"]
        if node.layer == "ODF" and port["is_custom"]:
            buffer_location = _manual_fiber_location("B", result["buffer"]) or "Buffer sin asignar"
            hilo_location = _manual_fiber_location("H", result["hilo"]) or "Hilo sin asignar"
            result["location"] = f"{node.external_id} · {buffer_location} · {hilo_location}"
        results.append(result)
    return results
