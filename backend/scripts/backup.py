import argparse
import hashlib
import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from shutil import copy2

from sqlalchemy.engine import make_url


BACKEND_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_ROOT.parent
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./hub_castillito.db")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def resolve_database_path(database_url: str) -> Path:
    url = make_url(database_url)
    if not url.drivername.startswith("sqlite") or not url.database or url.database == ":memory:":
        raise ValueError("El respaldo solo admite una base SQLite en disco.")
    path = Path(url.database)
    return path if path.is_absolute() else (BACKEND_ROOT / path).resolve()


def create_backup(output_dir: Path, database_url: str = DATABASE_URL) -> Path:
    database_path = resolve_database_path(database_url)
    source_files = [
        database_path,
        PROJECT_ROOT / "data" / "Diagrama de conectorizacion FTTH_Hub_Castillito-4-5.xlsx",
        PROJECT_ROOT / "data" / "hub-data.json",
    ]
    missing = [path for path in source_files if not path.is_file()]
    if missing:
        raise FileNotFoundError("No se encontraron fuentes para respaldar: " + ", ".join(str(path) for path in missing))

    timestamp = datetime.now(timezone.utc)
    destination = output_dir / timestamp.strftime("%Y%m%dT%H%M%S.%fZ")
    destination.mkdir(parents=True, exist_ok=False)

    backup_database = destination / database_path.name
    with closing(sqlite3.connect(str(database_path))) as source:
        with closing(sqlite3.connect(str(backup_database))) as backup:
            source.backup(backup)
            integrity = backup.execute("PRAGMA integrity_check").fetchone()[0]
    if integrity != "ok":
        raise RuntimeError(f"La copia SQLite no superó integrity_check: {integrity}")

    file_records = [{
        "file": backup_database.name,
        "sha256": sha256(backup_database),
    }]
    for source_path in source_files[1:]:
        copied_path = destination / source_path.name
        copy2(source_path, copied_path)
        file_records.append({
            "file": copied_path.name,
            "sha256": sha256(copied_path),
        })

    manifest = {
        "created_at": timestamp.isoformat(timespec="seconds"),
        "database_integrity_check": integrity,
        "files": file_records,
    }
    (destination / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return destination


def main():
    parser = argparse.ArgumentParser(description="Crea y verifica una copia local del hub y sus fuentes.")
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=BACKEND_ROOT / "backups",
        help="Directorio de destino (por defecto: backend/backups).",
    )
    args = parser.parse_args()
    destination = create_backup(args.output_dir)
    print(f"Respaldo verificado: {destination}")
    print(f"Manifiesto: {destination / 'manifest.json'}")


if __name__ == "__main__":
    main()
