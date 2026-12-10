# Informe de entrega — FTTH NOC Digital V3

## Alcance entregado

- Se conserva el proyecto V2 completo como base y se incorpora una copia de respaldo del ZIP original en `BACKUP/`.
- El laboratorio permite seleccionar puertos directamente en el plano; el primer clic define el origen y el segundo define el destino. El usuario debe guardar explícitamente para persistir la conexión. `Esc` cancela la selección pendiente.
- Se agregan estados visuales documentales para puertos libres, conexiones registradas y cruces internos pendientes.
- El inspector permite crear, editar, confirmar/marcar pendiente y eliminar cruces internos; permite eliminar enlaces externos manuales y protege los enlaces importados como solo lectura.
- La API valida la reutilización de puertos entre conexiones manuales externas y cruces internos; la simulación de rutas también comprueba conflictos con cruces internos.
- Se corrige la normalización de nombres de archivo Windows con separadores `\\` al registrar importaciones.
- Se añade `INICIAR_LOCAL.bat`; frontend y API quedan vinculados a `127.0.0.1` para pruebas locales.

## Verificaciones ejecutadas

| Verificación | Resultado |
|---|---|
| Sintaxis de todos los módulos JavaScript (`node --check`) | Correcta |
| Compilación estática Python (`compileall`) | Correcta |
| IDs HTML duplicados | Ninguno (172 IDs inspeccionados) |
| Pruebas del analizador/importador Excel | 4/4 correctas |
| Integridad del ZIP final | Se verifica al empaquetar |

## Verificaciones pendientes / límites

- La suite de API y flujos de base de datos no pudo ejecutarse en este entorno: falta el paquete `aiosqlite` y no fue posible instalarlo porque no hay acceso a PyPI desde el entorno de trabajo. El requisito `aiosqlite==0.20.0` sí está declarado en `backend/requirements.txt`; el script local instala todas las dependencias.
- No se ejecutó una prueba funcional completa en navegador ni se certificó la restauración de respaldos. Deben realizarse en la máquina local antes de introducir inventario operativo.
- El proyecto base no tiene autenticación/autorización ni migraciones Alembic versionadas activas. Por ello esta entrega es para pruebas locales y documentación, no para producción ni exposición pública.
- Las conexiones importadas se conservan como fuente documental y no se bloquean al sincronizar Excel; las validaciones nuevas aplican a las conexiones manuales. No se infiere conectividad física ni continuidad óptica.

## Aislamiento

No se ejecutaron despliegues, escrituras en nube, cambios de repositorio ni operaciones sobre producción. La base SQLite de pruebas se crea localmente al iniciar la aplicación.
