import asyncio
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def run_build():
    print(">>> Generando data/hub-data.json ...")
    subprocess.check_call([sys.executable, "scripts/build_hub_data.py"], cwd=ROOT)


async def run_load():
    print(">>> Cargando en SQLite ...")
    sys.path.insert(0, str(ROOT))
    from app.db import init_db
    from app.ingest import load_hub
    await init_db()
    pid = await load_hub()
    print(f"\nProject ID: {pid}")
    print("El perfil importado aparecerá en el selector de NOC.")


if __name__ == "__main__":
    run_build()
    asyncio.run(run_load())
