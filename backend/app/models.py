import uuid
from datetime import datetime, timezone
from sqlalchemy import Boolean, String, Text, DateTime, ForeignKey, JSON
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = "projects"
    id:         Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name:       Mapped[str] = mapped_column(String(120), nullable=False)
    hub_name:   Mapped[str] = mapped_column(String(120), nullable=False)
    config:     Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    nodes: Mapped[list["Node"]] = relationship(back_populates="project", cascade="all, delete-orphan")


class Node(Base):
    __tablename__ = "nodes"
    id:          Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id:  Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    external_id: Mapped[str] = mapped_column(String(120), nullable=False)
    layer:       Mapped[str] = mapped_column(String(16), nullable=False)
    label:       Mapped[str] = mapped_column(String(120), nullable=False)
    feeders:     Mapped[list] = mapped_column(JSON, default=list)
    anomalies:   Mapped[dict] = mapped_column(JSON, default=dict)
    meta:        Mapped[dict] = mapped_column(JSON, default=dict)
    search_blob: Mapped[str] = mapped_column(Text, nullable=False)
    project:     Mapped[Project] = relationship(back_populates="nodes")


class Edge(Base):
    __tablename__ = "edges"
    id:         Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    from_node:  Mapped[str] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    to_node:    Mapped[str] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    label:      Mapped[str | None] = mapped_column(String(200))
    is_manual:  Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    from_port_key: Mapped[str | None] = mapped_column(String(120))
    to_port_key:   Mapped[str | None] = mapped_column(String(120))


class Simulation(Base):
    __tablename__ = "simulations"
    id:         Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    name:       Mapped[str] = mapped_column(String(120), nullable=False)
    state:      Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)


class ImportBatch(Base):
    __tablename__ = "import_batches"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    source_file: Mapped[str] = mapped_column(String(255), nullable=False)
    source_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    counts: Mapped[dict] = mapped_column(JSON, nullable=False)
    unresolved_references: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    quality_report: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)


class InternalCrossConnect(Base):
    __tablename__ = "internal_cross_connects"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    node_id: Mapped[str] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), nullable=False)
    from_port_key: Mapped[str] = mapped_column(String(120), nullable=False)
    to_port_key: Mapped[str] = mapped_column(String(120), nullable=False)
    label: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow)


class PortChange(Base):
    __tablename__ = "port_changes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    node_id: Mapped[str | None] = mapped_column(ForeignKey("nodes.id", ondelete="SET NULL"))
    node_external_id: Mapped[str] = mapped_column(String(120), nullable=False)
    port_key: Mapped[str] = mapped_column(String(120), nullable=False)
    actor: Mapped[str] = mapped_column(String(120), nullable=False)
    before: Mapped[dict] = mapped_column(JSON, nullable=False)
    after: Mapped[dict] = mapped_column(JSON, nullable=False)
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class TraceabilityRoute(Base):
    __tablename__ = "traceability_routes"
    id:         Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    port_key:   Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    olt:        Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    edfa:       Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    chasis:     Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    odf:        Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    status:     Mapped[str] = mapped_column(String(24), default="vacio", nullable=False)
    notes:      Mapped[str] = mapped_column(Text, default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

