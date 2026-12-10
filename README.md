# FTTH NOC digital

Consola web para explorar topologías FTTH, gestionar perfiles NOC independientes,
inspeccionar frontales esquemáticos y registrar cambios manuales de puertos y enlaces.
El repositorio contiene el código de la aplicación, no inventarios operativos.

## Funciones

- Topología por capas con búsqueda, filtros, selección de equipos y zoom.
- Menú de funciones agrupado para exploración, datos/auditoría y administración del NOC.
- Los resultados de búsqueda resaltan equipos y enlaces del trazado completo; un recorrido numerado permite seleccionar cada equipo, avanzar o retroceder y revisar sus detalles.
- Frontales SVG esquemáticos, con zoom independiente y desplazamiento para inspeccionar puertos.
- Los conectores de los frontales son seleccionables en ambos sentidos: el sistema identifica entrada y salida por puerto en cada equipo, sigue únicamente enlaces registrados, resalta los tramos recorridos y solicita elegir cuando hay varias conexiones. Si la fuente no documenta el cruce interno entre interfaces de un equipo, se indica explícitamente; el ODF marca el límite si no hay circuitos de cliente.
- La navegación de ruta incorpora migas de pan por equipo/puerto y controles atrás/adelante; un doble clic en un equipo de la topología abre su frontal ampliado.
- Los selectores de enlaces manuales se pueden filtrar escribiendo y requieren elegir explícitamente ambos equipos y puertos antes de simular un cambio.
- Edición persistente de estado, alias y notas por puerto; se conservan aparte de los datos importados.
- Asignación explícita de color de buffer por puerto ODF. La asociación no se deduce cuando la fuente no la acredita.
- Creación de puertos manuales y enlaces punto a punto, con eliminación protegida para enlaces importados.
- Edición del identificador, etiqueta y feeders de los equipos; la baja se bloquea cuando quedan enlaces o cruces documentados.
- Perfiles frontales configurables por operador, con referencia verificada y grupos formados únicamente por puertos existentes. Los puertos no agrupados permanecen visibles y el frontal esquemático original se conserva como alternativa.
- Varios NOC con inventario independiente.
- Importación de Excel desde la interfaz, con validación, resumen de equipos y referencias sin resolver antes de confirmar.
- Búsqueda de rutas bidireccional por OLT/slot/PON, EDFA/COM, chasis/splitter, ODF, feeder, buffer e hilo.
- Una búsqueda como `OLT 3 slot 15 pon 13` selecciona el OLT y resalta el puerto coincidente en el diagrama, el frontal SVG y su fila editable.
- El buscador libre también interpreta EDFA/COM, chasis/slot/splitter, ODF/feeder, buffer e hilo. La guía ODF presenta buffers como columnas y hilos como filas, con el orden Azul, Naranja, Verde, Marrón, Gris, Blanco, Rojo, Negro, Amarillo, Mora, Rosa y Agua.
- Simulación de mudanzas punto a punto con vista antes/después, confirmación y auditoría; las rutas aprobadas sobreviven a la resincronización del Excel.
- Edición en lote del estado, prefijo de alias y color de buffer de los puertos visibles.
- Búsqueda de equipos y feeders en la vista de racks lógicos.
- API FastAPI y almacenamiento PostgreSQL o SQLite.

Los cambios de puertos y enlaces manuales sobreviven a la resincronización de la fuente. Las relaciones
importadas se mantienen diferenciadas de las manuales. Las vistas físicas son esquemáticas y no aportan
telemetría ni validan la instalación real.

La búsqueda de ruta resuelve componentes conectados en ambos sentidos y resalta los equipos y enlaces
visibles. Al iniciar, el servicio restaura enlaces importados faltantes desde las referencias ya guardadas,
sin recrear los que fueron suprimidos explícitamente. El recorrido ordenado por capa permite seleccionar cada equipo y abrir su inspector. Los colores
de buffer se buscan solo cuando están asignados explícitamente al puerto o aparecen
en la tabla de feeders; no se infiere una correspondencia física desde filas ambiguas. Una mudanza
reemplaza el enlace seleccionado solo después de confirmar el antes/después. Las posiciones de rack
siguen siendo lógicas hasta que se registren rack y RU verificados.

## Ejecución local en Windows

Requiere Python 3.11 o posterior. En una terminal:

```powershell
cd C:\ruta\al\proyecto\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

En otra terminal, sirve `frontend` en el puerto 5500:

```powershell
cd C:\ruta\al\proyecto\frontend
python serve.py
```

Abre <http://localhost:5500>. La API está en <http://127.0.0.1:8000/docs>.
Sin un inventario inicial, la API crea un perfil NOC vacío para comenzar.

Para importar desde la web, selecciona **Importar Excel**, analiza el archivo y confirma la sincronización
en el NOC activo. Se admiten libros `.xlsx` de hasta 20 MB con las hojas `Hoja1`, `OLT`, `EDFAS`,
`CHASIS` y `ODF`; `Hoja1` debe incluir `FEEDER` en su tercera fila. La vista previa muestra los equipos
nuevos, los que se actualizarán y las referencias no resueltas. Al aplicar, se reemplaza el inventario
importado de ese NOC y se conservan las ediciones técnicas, puertos y enlaces manuales. El archivo temporal
se elimina al finalizar el análisis y el Excel no se guarda en Git.

Como alternativa local para cargar el libro fuente predeterminado en el perfil `Hub Castillito`, ejecuta
`python scripts\seed.py` desde `backend`.

## Despliegue en Render

El `render.yaml` y el `Dockerfile` configuran un único servicio web que sirve API e interfaz en
el mismo origen. Antes de desplegar:

1. Crea una base PostgreSQL administrada y configura `DATABASE_URL` con su URL interna.
   El servicio convierte `postgresql://` al dialecto asíncrono requerido.
2. Despliega el Blueprint desde el repositorio y verifica `/health`.
3. Configura autenticación y acceso restringido antes de introducir datos reales.

**Seguridad:** esta versión no implementa autenticación ni autorización. No expongas una instancia
con inventario real a Internet hasta colocarla detrás de un control de acceso adecuado. No cargues
contraseñas, secretos, direcciones de gestión ni topología operativa en este repositorio público.

## Datos y publicación

`.gitignore` y `.dockerignore` excluyen libros Excel, JSON normalizado, bases de datos, entornos locales
y archivos `.env`. El perfil que se crea en una instalación limpia es genérico y vacío; carga los datos
de cada sitio en su instancia protegida.

Antes de producción, añade autenticación SSO/MFA y roles, auditoría de cambios, migraciones formales,
copias de seguridad con restauración probada y una fuente autorizada de telemetría.

## Laboratorio visual de cableado FTTH

La interfaz incorpora el espacio **Laboratorio FTTH**, accesible desde la navegación principal. Permite explorar equipos por directorios, visualizar enlaces externos existentes y documentar cruces internos de puertos. El panel frontal esquemático se abre desde el inspector o con doble clic en un equipo; sus puertos documentados se pueden seleccionar para preparar la conexión en el laboratorio.

Los paneles OLT y EDFA muestran slots y puertos COM referenciados por los datos importados, no capacidad física supuesta. Las vistas siguen siendo esquemáticas y no sustituyen un perfil validado por fabricante/modelo.

- **Enlace externo:** conecta un puerto de un equipo con un puerto de otro equipo y reutiliza el recurso de enlaces existente (`edges`).
- **Cruce interno:** relaciona dos puertos distintos del mismo equipo mediante el recurso `internal_cross_connects`.
- **Verificación:** cada cruce interno se registra como `pending` o `confirmed`. La confirmación es manual y no representa telemetría ni una medición de la planta física.
- **Validación:** ambos puertos deben existir en el equipo; no se permite unir un puerto consigo mismo ni reutilizar puertos entre conexiones manuales externas y cruces internos.

La tabla `internal_cross_connects` se crea mediante el mecanismo de inicialización `Base.metadata.create_all`, por lo que las bases existentes reciben la nueva tabla sin modificar ni borrar las tablas actuales. Los enlaces externos importados y las simulaciones existentes se conservan.

### API de cruces internos

- `GET /api/v1/internal-cross-connects?project_id=...`
- `POST /api/v1/internal-cross-connects`
- `PATCH /api/v1/internal-cross-connects/{id}?project_id=...`
- `DELETE /api/v1/internal-cross-connects/{id}?project_id=...`

El laboratorio es una herramienta de documentación y simulación visual; no sustituye la comprobación de continuidad óptica ni la validación de campo.


### Mejoras del laboratorio visual (V3 local)

- Los puertos visibles en las tarjetas del plano se pueden seleccionar directamente con ratón o teclado. El primer puerto fija el origen y el segundo define si se trata de un cruce interno (mismo equipo) o de un enlace externo (otro equipo). La conexión no se guarda hasta pulsar **Guardar conexión**. `Esc` cancela la selección pendiente.
- El plano permite mover equipos, arrastrar el fondo para desplazarse, acercar o alejar entre 55 % y 170 %, ajustar el contenido al área visible y usar `Ctrl`/`⌘` + rueda sobre el plano para cambiar el zoom alrededor del cursor.
- El color del indicador distingue puerto sin conexión documentada, conexión registrada y cruce interno pendiente. La información emergente indica el nombre del puerto y su estado documental. En equipos con más de seis puertos, el resto se selecciona desde el inspector y el directorio.
- El inspector permite editar, confirmar/marcar pendiente y eliminar cruces internos; también permite eliminar enlaces externos manuales. Los enlaces importados se mantienen como solo lectura y no se borran desde el laboratorio.
- La API impide reutilizar puertos en dos conexiones manuales externas o en una combinación de enlace manual externo y cruce interno. Los enlaces importados no se alteran ni se bloquean durante la carga; deben revisarse como fuente documental y cualquier discrepancia se valida antes de intervenir físicamente.

### Límites de seguridad y validación

Esta entrega está preparada para pruebas locales y documentación controlada, no para exposición pública ni operación productiva. El proyecto base no implementa autenticación/autorización; por tanto, no se deben introducir datos operativos reales ni publicar el servicio en Internet. No hay una suite de migraciones Alembic activa: el esquema se inicializa con SQLAlchemy y conserva el mecanismo de compatibilidad existente. Antes de producción se requieren autenticación con roles, auditoría integral, migraciones versionadas y pruebas de restauración de respaldos.

La distribución del plano se guarda en el navegador del equipo mediante `localStorage`; no se sincroniza entre usuarios ni navegadores. La selección de puerto desde el plano es una ayuda de documentación, no una prueba de continuidad óptica.

La matriz de brechas y la arquitectura recomendada están documentadas en [PLATFORM_AUDIT.md](./PLATFORM_AUDIT.md). Esta iteración no añade autenticación, catálogo de perfiles físicos ni auditoría integral y no habilita uso productivo.

## Estructura modular del frontend

- `hub-api.js`: acceso HTTP y operaciones de persistencia.
- `hub-graph.js` y `hub-render.js`: construcción de topología, recorridos y representación del grafo.
- `hub-rack.js`: componentes SVG esquemáticos y renderizado de perfiles frontales configurados.
- `device-panel-profile.js`: estado, edición y validación del perfil frontal.
- `cabling-workspace.js`: plano interactivo y flujos de cableado.
- `hub-ui.js`: coordinación de la pantalla principal y conexión entre módulos.

Los perfiles frontales son configuración por equipo, no un catálogo de fabricante. La referencia guardada identifica la procedencia que verificó el operador; no convierte el diagrama en un plano físico certificado.

## Inicio local rápido en Windows

Ejecuta `INICIAR_LOCAL.bat` desde el Explorador de archivos. El script crea `backend\\.venv` si no existe, instala los requisitos y abre dos terminales: API en `127.0.0.1:8000` y frontend en `127.0.0.1:5500`. La base SQLite se crea localmente dentro de `backend`. El servidor del frontend queda limitado a loopback para no exponerlo en la red local. Para detenerlo, cierra las dos ventanas de terminal.

El primer inicio requiere conexión a Internet para instalar dependencias. El contenido de la base de datos y las posiciones del plano quedan en el equipo local.
