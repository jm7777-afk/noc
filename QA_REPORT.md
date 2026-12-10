# Informe de entrega — FTTH NOC Digital V3

## Estado de entrega: funciones por puerto (Fase 3)

- El parser mantiene la matriz ODF 12 × 12 con coordenadas de origen y genera claves `odf-bN-hN`.
- La reimportación conserva los datos manuales y ahora migra claves antiguas ODF de alias, perfiles, cruces y enlaces.
- La vista previa e historial muestran el reporte de calidad; equipos ausentes quedan obsoletos, no eliminados.
- Los colores de buffer/hilo de los puertos ODF importados se derivan de la posición física; la edición manual queda disponible solo para puertos ODF manuales sin posición.
- El Excel original no está en el workspace. Los conteos de producción, las 144 posiciones reales de ODF 1 y las referencias reales no se pueden certificar con los fixtures sintéticos.

La Fase 3 añade filtro de estado, copia de ubicación, enlaces compartibles, colores manuales ODF,
exportación SVG, modo campo, historial de cambios por puerto y diálogos propios sin `alert/confirm/prompt`.
La identidad local del operador se registra como texto declarado y no es autenticación.

## Alcance entregado

- Se conserva la estructura del proyecto existente y se continúa el trabajo directamente sobre sus fuentes; esta iteración no genera ni usa ZIP.
- El laboratorio permite seleccionar puertos directamente en el plano; el primer clic define el origen y el segundo define el destino. El usuario debe guardar explícitamente para persistir la conexión. `Esc` cancela la selección pendiente.
- Se agregan estados visuales documentales para puertos libres, conexiones registradas y cruces internos pendientes.
- El inspector permite crear, editar, confirmar/marcar pendiente y eliminar cruces internos; permite eliminar enlaces externos manuales y protege los enlaces importados como solo lectura.
- La API valida la reutilización de puertos entre conexiones manuales externas y cruces internos; la simulación de rutas también comprueba conflictos con cruces internos.
- Se corrige la normalización de nombres de archivo Windows con separadores `\\` al registrar importaciones.
- Se añade `INICIAR_LOCAL.bat`; frontend y API quedan vinculados a `127.0.0.1` para pruebas locales.
- El plano del laboratorio incorpora controles de zoom, ajuste del diagrama al área visible y zoom con `Ctrl`/`⌘` + rueda.
- El laboratorio permite abrir el frontal SVG del equipo seleccionado y elegir puertos documentados desde ese panel para preparar conexiones internas o externas.
- Los frontales OLT y EDFA presentan solo slots y salidas COM documentados; el panel amplía su altura cuando los COM requieren varias filas y no crea conectores vacíos para completar bancos.
- Se documentó la matriz de brechas y la arquitectura por etapas en `PLATFORM_AUDIT.md`.
- Se implementó `port_changes` con snapshots anterior/nuevo y fecha UTC; incluye edición, lote, creación y baja de puertos manuales.
- Los colores de buffer/hilo manuales de puertos ODF sin posición importada actualizan también su ubicación textual.
- Los enlaces compartibles abren el frontal en el puerto solicitado; la ruta puede exportarse como SVG.
- El modo campo adapta la pantalla a búsqueda y pasos de ruta; las confirmaciones y entradas usan un diálogo accesible propio.

## Verificaciones ejecutadas

| Verificación | Resultado |
|---|---|
| Sintaxis de todos los módulos JavaScript (`node --check`) | Correcta |
| Compilación estática Python (`compileall`) | Correcta |
| IDs HTML duplicados | Ninguno (180 IDs inspeccionados) |
| Suite backend (`python -m pytest -q`) | 21 pruebas aprobadas; dos avisos deprecados de FastAPI. |
| Flujo visual en navegador con SQLite temporal | Correcto: directorio, selección de puertos, alta y confirmación de cruce, enlace externo y trazado |
| Mover, desplazar y zoom del plano | Correcto: arrastre de equipos y fondo; rango 55–170 %; acercar, ajustar, restablecer y `Ctrl` + rueda con un diagrama ficticio |
| Reutilización de puertos ocupados | Rechazada por la API con HTTP 409 |
| Selección del destino tras guardar un enlace externo | Corregida y verificada en navegador |
| Abrir/cerrar el panel frontal del laboratorio y seleccionar puertos desde el SVG | Correcto; Escape y botón de cierre comprobados |
| Slot OLT y puerto COM EDFA con datos de prueba aislados | Solo se representa el slot 4 y COM 4:7; sin posiciones COM vacías |
| Guardar cruce iniciado desde el panel frontal | Persistido como `pending` en SQLite temporal y visible en el inspector |
| CRUD y perfiles frontales | Pruebas API para editar/eliminar equipos con protección por enlaces/cruces; ciclo de guardar/quitar perfil y rechazo de puertos inexistentes o duplicados |
| Historial de puerto | Pruebas API para actor UTF-8, valores antes/después, fecha UTC, actualización en lote y colores manuales; cambio de color en posición ODF física rechazado. |
| UI Fase 3 con SQLite aislada | Enlace compartido abrió el frontal; cambio de estado/color persistió y apareció en el historial; exportación confirmó SVG y modo campo conservó la búsqueda. Sin errores JS en consola durante el smoke. |
| Diálogos | No se encontraron llamadas a `alert`, `confirm` o `prompt` en los módulos JS; eliminación abre un diálogo propio con impacto y cancelación. |
| Editor de perfiles en navegador | Guardado y eliminación verificados con SQLite temporal; se mostraron grupos, puertos sin grupo y selección clicable, y se comprobó el fallback esquemático |

## Verificaciones pendientes / límites

- Hacer smoke test de las cinco consultas de búsqueda sobre una topología real y confirmar resultados en menos de un segundo.
- Cargar el Excel original y comprobar conteos, celdas, calidad, reimportación repetida y cruces antes de considerar aceptada la Fase 1.
- No se certificó la restauración de respaldos; debe probarse con una copia local antes de introducir inventario operativo.
- El proyecto base no tiene autenticación/autorización ni migraciones Alembic versionadas activas. El encabezado `X-Operator` puede falsificarse y no es identidad verificada. Por ello esta entrega es para pruebas locales y documentación, no para producción ni exposición pública.
- Las conexiones importadas se conservan como fuente documental y no se bloquean al sincronizar Excel; las validaciones nuevas aplican a las conexiones manuales. No se infiere conectividad física ni continuidad óptica.
- La prueba de navegador utilizó únicamente equipos y puertos ficticios en una base SQLite temporal. No se probó telemetría ni hardware.

## Aislamiento

No se ejecutaron despliegues ni operaciones sobre producción. No se pudo validar el Excel original; los criterios de aceptación que dependen del inventario real quedan pendientes de esa fuente.
