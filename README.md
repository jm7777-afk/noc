# FTTH NOC digital

Consola web para explorar topologías FTTH, gestionar perfiles NOC independientes,
inspeccionar frontales esquemáticos y registrar cambios manuales de puertos y enlaces.
El repositorio contiene el código de la aplicación, no inventarios operativos.

## Funciones

- Topología por capas con búsqueda, filtros, selección de equipos y zoom.
- Frontales SVG esquemáticos, con zoom independiente y desplazamiento para inspeccionar puertos.
- Edición persistente de estado, alias y notas por puerto; se conservan aparte de los datos importados.
- Asignación explícita de color de buffer por puerto ODF. La asociación no se deduce cuando la fuente no la acredita.
- Creación de puertos manuales y enlaces punto a punto, con eliminación protegida para enlaces importados.
- Varios NOC con inventario independiente.
- Importación de Excel desde la interfaz, con validación, resumen de equipos y referencias sin resolver antes de confirmar.
- API FastAPI y almacenamiento PostgreSQL o SQLite.

Los cambios de puertos y enlaces manuales sobreviven a la resincronización de la fuente. Las relaciones
importadas se mantienen diferenciadas de las manuales. Las vistas físicas son esquemáticas y no aportan
telemetría ni validan la instalación real.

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
