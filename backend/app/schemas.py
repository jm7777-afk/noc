from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    hub_name: str
    config: dict = Field(default_factory=dict)
    created_at: datetime


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    hub_name: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=160)
    timezone: str = Field(default="America/Caracas", max_length=80)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    hub_name: str | None = Field(default=None, min_length=1, max_length=120)
    location: str | None = Field(default=None, max_length=160)
    timezone: str | None = Field(default=None, max_length=80)


class NodeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    external_id: str
    layer: str
    label: str
    feeders: list
    anomalies: dict
    meta: dict


class NodeTechnicalUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    manufacturer: str | None = Field(default=None, max_length=120)
    model: str | None = Field(default=None, max_length=120)
    serial_number: str | None = Field(default=None, max_length=120)
    rack: str | None = Field(default=None, max_length=120)
    ru: str | None = Field(default=None, max_length=40)
    management_ip: str | None = Field(default=None, max_length=64)
    notes: str | None = Field(default=None, max_length=1000)


class NodeCreate(BaseModel):
    project_id: str
    external_id: str = Field(min_length=1, max_length=120)
    layer: Literal["OLT", "EDFA", "CHASIS", "ODF"]
    label: str | None = Field(default=None, max_length=120)
    feeders: list[str] = Field(default_factory=list)
    technical: NodeTechnicalUpdate = Field(default_factory=NodeTechnicalUpdate)


class NodeUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    external_id: str | None = Field(default=None, min_length=1, max_length=120)
    label: str | None = Field(default=None, max_length=120)
    feeders: list[str] | None = Field(default=None, max_length=100)


class PanelProfileSection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(min_length=1, max_length=80)
    port_keys: list[str] = Field(min_length=1, max_length=256)


class NodePanelProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile_name: str = Field(min_length=1, max_length=120)
    source_reference: str = Field(min_length=1, max_length=300)
    sections: list[PanelProfileSection] = Field(min_length=1, max_length=32)


class EdgeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    from_node: str
    to_node: str
    label: str | None
    is_manual: bool = False
    from_port_key: str | None = None
    to_port_key: str | None = None
    from_port_label: str | None = None
    to_port_label: str | None = None


class NodePortUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal[
        "unknown", "free", "occupied", "damaged", "reserved", "segmented",
        "dark", "in_service", "out_of_service",
    ] = "unknown"
    alias: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=500)
    zona: str = Field(default="", max_length=120)
    buffer: Literal[
        "AZUL", "NARANJA", "VERDE", "MARRON", "MORA", "GRIS", "BLANCO",
        "ROJO", "NEGRO", "AMARILLO", "VIOLETA", "ROSA", "AGUA",
    ] | None = None
    hilo: Literal[
        "AZUL", "NARANJA", "VERDE", "MARRON", "MORA", "GRIS", "BLANCO",
        "ROJO", "NEGRO", "AMARILLO", "VIOLETA", "ROSA", "AGUA",
    ] | None = None


class NodePortCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str = Field(min_length=1, max_length=120)


class NodePortsBulkUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    port_keys: list[str] = Field(min_length=1, max_length=500)
    status: Literal[
        "unknown", "free", "occupied", "damaged", "reserved", "segmented",
        "dark", "in_service", "out_of_service",
    ] | None = None
    alias_prefix: str | None = Field(default=None, max_length=80)
    zona: str | None = Field(default=None, max_length=120)
    buffer: Literal[
        "AZUL", "NARANJA", "VERDE", "MARRON", "MORA", "GRIS", "BLANCO",
        "ROJO", "NEGRO", "AMARILLO", "VIOLETA", "ROSA", "AGUA",
    ] | None = None
    hilo: Literal[
        "AZUL", "NARANJA", "VERDE", "MARRON", "MORA", "GRIS", "BLANCO",
        "ROJO", "NEGRO", "AMARILLO", "VIOLETA", "ROSA", "AGUA",
    ] | None = None


class ManualEdgeCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_id: str
    from_node: str
    to_node: str
    from_port_key: str = Field(min_length=1, max_length=120)
    to_port_key: str = Field(min_length=1, max_length=120)
    label: str | None = Field(default=None, max_length=200)


class RouteSimulationApply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_id: str
    name: str = Field(min_length=1, max_length=120)
    from_node: str
    to_node: str
    from_port_key: str = Field(min_length=1, max_length=120)
    to_port_key: str = Field(min_length=1, max_length=120)
    label: str | None = Field(default=None, max_length=200)
    replace_edge_id: str | None = None


class SimulationIn(BaseModel):
    project_id: str
    name: str
    state: dict


class SimulationOut(SimulationIn):
    model_config = ConfigDict(from_attributes=True)
    id: str
    created_at: datetime


class InternalCrossConnectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project_id: str
    node_id: str
    from_port_key: str = Field(min_length=1, max_length=120)
    to_port_key: str = Field(min_length=1, max_length=120)
    label: str | None = Field(default=None, max_length=200)
    status: Literal["pending", "confirmed"] = "pending"
    notes: str = Field(default="", max_length=1000)


class InternalCrossConnectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str | None = Field(default=None, max_length=200)
    status: Literal["pending", "confirmed"] | None = None
    notes: str | None = Field(default=None, max_length=1000)


class TraceabilityRouteIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    olt: dict = Field(default_factory=dict)
    edfa: dict = Field(default_factory=dict)
    chasis: dict = Field(default_factory=dict)
    odf: dict = Field(default_factory=dict)
    status: str | None = Field(default=None, max_length=24)
    notes: str = Field(default="", max_length=2000)


class TraceabilityRouteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    port_key: str
    olt: dict
    edfa: dict
    chasis: dict
    odf: dict
    status: str
    notes: str
    updated_at: datetime


class TraceabilityBulkIn(BaseModel):
    replace: bool = False
    records: dict[str, TraceabilityRouteIn] = Field(default_factory=dict)


class EquipmentCalibrationUpdate(BaseModel):
    calibration: dict = Field(default_factory=dict)

