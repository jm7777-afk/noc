import os
from sqlalchemy import event, inspect, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from app.models import Base

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./hub_castillito.db")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+asyncpg://", 1)
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)

engine = create_async_engine(DATABASE_URL, echo=False, future=True)

if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine.sync_engine, "connect")
    def _sqlite_pragmas(dbapi_conn, _):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL;")
        cur.execute("PRAGMA foreign_keys=ON;")
        cur.close()

SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_session():
    async with SessionLocal() as session:
        yield session


async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        def migrate_schema(sync_conn):
            project_columns = {column["name"] for column in inspect(sync_conn).get_columns("projects")}
            if "config" not in project_columns:
                sync_conn.execute(text("ALTER TABLE projects ADD COLUMN config JSON NOT NULL DEFAULT '{}'"))

            edge_columns = {column["name"] for column in inspect(sync_conn).get_columns("edges")}
            if "is_manual" not in edge_columns:
                sync_conn.execute(text("ALTER TABLE edges ADD COLUMN is_manual BOOLEAN NOT NULL DEFAULT FALSE"))
            if "from_port_key" not in edge_columns:
                sync_conn.execute(text("ALTER TABLE edges ADD COLUMN from_port_key VARCHAR(120)"))
            if "to_port_key" not in edge_columns:
                sync_conn.execute(text("ALTER TABLE edges ADD COLUMN to_port_key VARCHAR(120)"))

            import_columns = {
                column["name"] for column in inspect(sync_conn).get_columns("import_batches")
            }
            if "quality_report" not in import_columns:
                sync_conn.execute(
                    text("ALTER TABLE import_batches ADD COLUMN quality_report JSON NOT NULL DEFAULT '{}' ")
                )

        await conn.run_sync(migrate_schema)
