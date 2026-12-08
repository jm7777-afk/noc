from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models import Node, Edge, Project, Simulation


async def list_projects(db: AsyncSession):
    stmt = select(Project).order_by(Project.name, Project.hub_name)
    return (await db.execute(stmt)).scalars().all()


async def list_nodes(db: AsyncSession, project_id: str, layer=None, q=None, limit=1000):
    stmt = select(Node).where(Node.project_id == project_id)
    if layer: stmt = stmt.where(Node.layer == layer)
    if q:     stmt = stmt.where(Node.search_blob.like(f"%{q.lower()}%"))
    stmt = stmt.order_by(Node.layer, Node.external_id).limit(limit)
    return (await db.execute(stmt)).scalars().all()


async def list_edges(db: AsyncSession, project_id: str):
    stmt = select(Edge).where(Edge.project_id == project_id)
    return (await db.execute(stmt)).scalars().all()


async def get_node(db: AsyncSession, node_id: str):
    return await db.get(Node, node_id)


async def get_project_node(db: AsyncSession, project_id: str, node_id: str):
    stmt = select(Node).where(Node.project_id == project_id, Node.id == node_id)
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_project(db: AsyncSession, project_id: str):
    return await db.get(Project, project_id)


async def save_simulation(db: AsyncSession, payload) -> Simulation:
    sim = Simulation(**payload.model_dump())
    db.add(sim); await db.commit(); await db.refresh(sim)
    return sim


async def load_simulation(db: AsyncSession, sim_id: str):
    return await db.get(Simulation, sim_id)
