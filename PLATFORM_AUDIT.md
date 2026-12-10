# Auditoría técnica de la plataforma NOC FTTH

## Alcance y arquitectura observada

La aplicación es una consola local con frontend HTML/CSS/JavaScript modular y API FastAPI. El backend usa SQLAlchemy asíncrono y admite SQLite o PostgreSQL. La persistencia principal se organiza en `Project`, `Node`, `Edge`, `Simulation`, `ImportBatch` e `InternalCrossConnect`; los metadatos de los equipos y gran parte del inventario de puertos residen en `Node.meta` (JSON).

La interfaz contiene dos flujos visuales distintos:

- La topología y el inspector, con renderizadores SVG esquemáticos para OLT, EDFA, CHASIS y ODF en `frontend/js/hub-rack.js`.
- El Laboratorio FTTH, con plano de equipos, directorio y CRUD de conexiones en `frontend/js/cabling-workspace.js`.

El laboratorio ahora puede abrir el panel frontal del equipo seleccionado y preparar conexiones al seleccionar puertos directamente en ese panel. Los conteos de slots OLT y puertos COM EDFA se limitan a referencias presentes en los datos importados; no se presentan posiciones vacías como capacidad física confirmada.

## Matriz de brechas

| Área | Estado verificado | Brecha / consecuencia | Prioridad |
|---|---|---|---|
| Modelo de infraestructura | Proyectos y equipos por capa; metadatos variables en JSON. | No hay entidades persistentes para sitios, salas, racks, RU, modelos de hardware, slots/tarjetas o segmentos. No se puede validar una instalación física completa. | Alta |
| Perfiles de hardware | Perfil frontal explícito por equipo, con referencia verificada y grupos formados por puertos existentes en `Node.meta`. | No existe catálogo validado de fabricante/modelo ni gestión normalizada de tarjetas. El perfil organiza la visualización y no certifica el hardware. | Alta |
| Paneles frontales | Renderizadores SVG por capa; el perfil muestra grupos, puertos sin grupo y selección interactiva. Sin perfil o sin puertos cargados se usa el esquema original. | Son vistas esquemáticas, no planos de fabricante; la telemetría no está conectada. | Alta |
| CRUD de equipos | Alta, edición de identificador/etiqueta/feeders y baja desde el detalle; la API bloquea la baja si persisten enlaces o cruces. | La baja requiere resolver relaciones documentadas; los enlaces importados deben corregirse en su fuente. No hay auditoría integral del cambio. | Alta |
| CRUD de puertos | Se pueden listar, añadir y borrar puertos manuales; editar alias/estado/notas y atributos por lote. | Los puertos importados dependen de la sincronización de origen; las operaciones permitidas no equivalen a editar una tarjeta o perfil físico. | Media |
| Conexiones externas | Se listan conexiones importadas y se crean/eliminan enlaces manuales. La API valida existencia y ocupación manual de puertos. | No hay actualización general del enlace ni auditoría integral de cambios. Las referencias importadas son de solo lectura en el laboratorio. | Media |
| Cruces internos | CRUD de cruces, estado pendiente/confirmado y notas; validación de puertos y conflictos con enlaces manuales. | La confirmación es manual, no es una verificación de campo ni de continuidad óptica. | Media |
| Trazabilidad | Se pueden seguir rutas a partir de enlaces y cruces registrados; se indica cuando faltan relaciones documentadas. | No hay historial genérico e inmutable de quién cambió qué y cuándo, ni trazabilidad de activos por ubicación. | Alta |
| Seguridad | La API no implementa autenticación ni autorización. La documentación lo advierte. | No apto para exposición pública o datos operativos reales hasta añadir control de acceso y roles. | Bloqueante para producción |
| Esquema y migraciones | Inicialización con `Base.metadata.create_all` y compatibilidad/migraciones manuales en `backend/app/db.py`. Alembic figura en dependencias. | No se encontró una cadena activa de migraciones versionadas. Cambios futuros de esquema requieren un plan formal de migración. | Alta |
| Validación automatizada | 13 pruebas backend incluyen CRUD de equipos, restricciones de borrado, ciclo de perfiles explícitos y preflight CORS; hay verificación de sintaxis JavaScript. | La cobertura no verifica permisos, catálogo/perfiles físicos ni auditoría. | Alta |
| Exportación/entrega | Se puede empaquetar el proyecto localmente. | El ZIP es una entrega local, no un mecanismo de despliegue ni publicación autorizada. | Media |

## Organización modular existente

- `frontend/js/hub-api.js`: cliente de API.
- `frontend/js/hub-graph.js` y `hub-render.js`: modelo y visualización de topología.
- `frontend/js/hub-rack.js`: frontales SVG por capa y perfiles configurados.
- `frontend/js/device-panel-profile.js`: estado y CRUD del editor de perfiles frontales.
- `frontend/js/cabling-workspace.js`: plano de cableado y operaciones de conexión.
- `frontend/js/hub-ui.js`: orquestación de la vista principal.

## Arquitectura recomendada por etapas

1. **Catálogo de perfiles físicos:** si existe una fuente autorizada, vincular perfiles explícitos por fabricante/modelo a paneles, módulos y puertos; registrar procedencia y validación. No asignar una capacidad por defecto.
2. **Inventario y ubicaciones:** normalizar sitios, salas, racks, RU y equipos; mantener referencias fuente y permitir cambios visuales con validación de colisiones.
3. **CRUD gráfico:** conectar el plano y el panel frontal con operaciones de alta, edición y baja protegida; mantener puertos importados, manuales y conexiones con procedencia distinta.
4. **Auditoría y seguridad:** registrar actor, fecha, objeto, antes/después y origen de cada cambio; añadir autenticación, roles, autorización por NOC y migraciones Alembic antes de uso operativo.
5. **Calidad y entrega:** añadir pruebas por flujo, validar importaciones y perfiles, probar restauración de respaldo y generar un ZIP local con checksum.

## Límites de esta iteración

Esta iteración añade CRUD básico de equipos y perfiles frontales explícitos, integra los paneles SVG con el Laboratorio FTTH y evita representar como reales los slots o puertos COM que no aparecen en los datos. No implementa catálogo de perfiles físicos, ubicaciones normalizadas, auditoría de eventos, autenticación/roles ni migraciones Alembic; por tanto, no constituye una plataforma lista para producción.

## Fuentes de código inspeccionadas

- `backend/app/models.py`, `backend/app/ports.py`, `backend/app/main.py`, `backend/app/db.py`
- `frontend/js/hub-rack.js`, `frontend/js/hub-ui.js`, `frontend/js/cabling-workspace.js`
- `frontend/index.html`, `frontend/css/app.css`, `backend/tests/`
