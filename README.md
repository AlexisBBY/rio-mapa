# Río Inteligente · Portal comunitario

Mapa web que muestra los puntos con problemas del río de Santa María Quelites, con un color por estado, filtros, búsqueda por folio, tramos del río y una vista pública para vecinos. Con sesión iniciada, brigadistas y coordinadores pueden **registrar puntos nuevos** y **cambiar su estado** desde el mismo mapa.

**Stack:** Flask (API REST) · PostgreSQL + PostGIS · Leaflet + MarkerCluster · OpenStreetMap

## Requisitos cubiertos

| Clave | Qué hace | Dónde |
|---|---|---|
| RF-M01 | Mapa centrado en Santa María Quelites con todas las incidencias | `static/js/mapa.js` |
| RF-M02 | Color por estado: rojo, naranja, azul y verde | `.marcador.*` en `styles.css` |
| RF-M03 | Ficha con folio, categoría, foto, descripción, prioridad, estado y fecha | `htmlFicha()` |
| RF-M04 | Filtros por estado, categoría, prioridad, tramo y rango de fechas | panel **Filtros** y `GET /api/mapa/incidencias` |
| RF-M05 | Búsqueda por folio (`INC-0012` o solo `12`) | buscador de la barra |
| RF-M06 | Tramos del río con número de puntos pendientes | `GET /api/mapa/tramos` |
| RF-M07 | Ubicación del usuario | botón **Yo** |
| RF-M08 | Historial de estados con fotos de antes y después | ficha → **Historial** |
| RF-M09 | Vista pública sin nombres (`?publico=1`) | API y frontend |
| RF-M10 | Agrupamiento de marcadores cercanos | MarkerCluster |
| Regla | Los puntos Verificados se muestran 60 días y después se ocultan | `app.py` |
| RNF-02 | Fotos comprimidas en el celular a máximo 300 KB | `comprimirFoto()` |
| RNF-05 | Solo brigadistas, coordinadores y administradores inician sesión; contraseñas cifradas (PBKDF2) | `/api/auth/*` |

## Modo demo

Solo para presentaciones, agrega `MODO_DEMO=1` al archivo `.env` y reinicia la aplicación. Al elegir un rol se inicia sesión sin contraseña con el primer usuario activo de ese rol. El inicio de sesión normal sigue disponible mediante **Usar otro correo**. Cualquier visitante puede entrar con cualquier rol, incluido administrador: no lo habilites en un entorno público o de producción. Al terminar, elimina la variable o cambia su valor a `0` y reinicia la aplicación.

## Usuarios de prueba

| Rol | Correo | Contraseña |
|---|---|---|
| Coordinador | coordinacion@rio.local | Coord2026 |
| Brigadista | brigada1@rio.local | Brigada2026 |
| Administrador | admin@rio.local | Admin2026 |

> Cámbienlas antes de publicar. Para generar un hash nuevo:
> `python3 -c "from werkzeug.security import generate_password_hash as g; print(g('NuevaClave', method='pbkdf2:sha256:600000'))"`
> y guárdalo con `UPDATE usuario SET password_hash='...' WHERE correo='...';`

## Quién puede hacer qué

| Acción | Vecino (sin sesión) | Brigadista | Coordinador / Admin |
|---|---|---|---|
| Ver mapa, filtros y fichas | ✅ (sin nombres) | ✅ | ✅ |
| Registrar punto nuevo (con foto) | — | ✅ | ✅ |
| Detectado / Programado → **Limpiado** (foto obligatoria) | — | ✅ | ✅ |
| Detectado → **Programado** | — | — | ✅ |
| Limpiado → **Verificado** | — | — | ✅ |
| Regresar a **Detectado** (con comentario) | — | — | ✅ |

Cada cambio queda en `historial_estado` con fecha, usuario, comentario y foto. El folio se genera solo (`INC-0021`, …) y el punto se asigna al tramo más cercano (máx. 400 m).

## Estructura

```
rio-mapa/
├── app.py                 API Flask
├── requirements.txt
├── .env.example
├── db/
│   ├── schema.sql         tablas (usuario, tramo, incidencia, historial_estado, foto, visita_mapa)
│   ├── seed.sql           datos de prueba (20 puntos, 3 tramos, 3 usuarios)
│   ├── actualizacion_v2.sql  solo si ya tenías la versión anterior
│   ├── visitas.sql        contador de visitas para bases existentes
│   ├── cauces.sql         cauces y asignación de incidencias
│   └── tramos_reales.sql  pasa los tramos y los puntos de prueba al cauce real del río
└── static/
    ├── index.html
    ├── css/styles.css
    ├── js/mapa.js
    └── vendor/            Leaflet y MarkerCluster locales (no dependen de un CDN)
```

## 1. Base de datos (Supabase)

1. Crea un proyecto gratis en https://supabase.com y guarda la contraseña.
2. Abre **SQL Editor**, pega y ejecuta `db/schema.sql`. Después haz lo mismo con `db/seed.sql` y finalmente `db/cauces.sql` para crear el río y asignar los puntos cargados. En una base existente ejecuta `db/portal.sql` después de las migraciones del mapa; crea las tablas del portal, activa RLS e inserta ejemplos si no hay publicaciones. El esquema nuevo ya incluye ese SQL.
   - ¿Ya tenías la versión anterior instalada? Ejecuta `db/actualizacion_v2.sql` y `db/visitas.sql` (no borran datos). Si ya tienes la versión v2, ejecuta `db/visitas.sql`. En ambos casos ejecuta también `db/cauces.sql`.
3. Ve a **Connect**, copia la cadena **Session pooler** y cambia `[YOUR-PASSWORD]` por tu contraseña.

> `seed.sql` borra y vuelve a cargar los datos de prueba. **No** lo ejecutes cuando ya tengan datos reales.

## 2. Correrlo en tu computadora

**Mac / Linux**
```bash
cp .env.example .env          # pega tu DATABASE_URL dentro
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python app.py
```

**Windows (PowerShell)**
```powershell
copy .env.example .env
py -m venv venv
venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

Abre en el navegador:

| Vista | URL |
|---|---|
| Inicio y feed | http://localhost:5050/ |
| Mapa (público hasta iniciar sesión) | http://localhost:5050/mapa |
| Quejas y consulta de reportes | http://localhost:5050/quejas |
| Donar o ayudar | http://localhost:5050/donar |
| Nosotros | http://localhost:5050/nosotros |
| Forzar vista pública aunque tengas sesión | http://localhost:5050/mapa?publico=1 |
| Abrir un punto directo (QR; el enlace antiguo redirige) | http://localhost:5050/?folio=INC-0012 |

### Publicar en el feed

En **Inicio**, entra como Coordinador o Administrador, pulsa **Nueva publicación** y completa el formulario. Las jornadas pueden incluir fecha y lugar; se puede fijar una publicación, editarla u ocultarla. Las fotos se comprimen antes del envío. Los visitantes solo ven el rol del autor.

El formulario público permite consultar el folio de una queja sin mostrar datos de contacto. El panel de coordinación permite responderla, cambiar su estado y convertirla en punto del mapa si tiene ubicación. El límite en memoria de cinco intentos por IP y hora es por proceso y se reinicia al reiniciar el servidor; para varios procesos o protección robusta utiliza un limitador compartido.

> Se usa el puerto 5050 porque en Mac el 5000 lo ocupa AirPlay.

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/portal/resumen` | Indicadores públicos y próxima jornada |
| GET | `/api/feed?pagina=1&tipo=Jornada` | Publicaciones activas, diez por página; tipo opcional |
| POST | `/api/feed` | Crear publicación; coordinador o administrador |
| PUT, DELETE | `/api/feed/<id>` | Editar u ocultar publicación; coordinador o administrador |
| POST | `/api/quejas` | Registrar reporte público |
| GET | `/api/quejas/<folio>` | Consultar estado y respuesta sin datos personales |
| GET | `/api/quejas?estado=` | Lista completa; coordinador o administrador |
| PATCH | `/api/quejas/<folio>` | Actualizar estado y respuesta; coordinador o administrador |
| POST | `/api/quejas/<folio>/convertir` | Crear incidencia desde queja con ubicación; coordinador o administrador |
| GET | `/api/mapa/incidencias` | GeoJSON de puntos. Filtros: `estado`, `categoria`, `prioridad`, `tramo`, `cauce`, `desde`, `hasta` (AAAA-MM-DD), `publico=1` |
| GET | `/api/mapa/incidencias/<folio>` | Detalle e historial. Con `publico=1` no incluye nombres |
| GET | `/api/mapa/tramos` | GeoJSON de tramos con `pendientes` |
| GET | `/api/mapa/cauces` | GeoJSON de cauces con `puntos_pendientes` |
| POST | `/api/mapa/visitas` | Registra una visita pública o interna; admite `publico=1` |
| GET | `/api/mapa/visitas` | Totales mensuales de los últimos 12 meses; coordinador o administrador |
| GET | `/api/mapa/exportar` | Descarga pública KML o GeoJSON con `formato=kml|geojson` y los filtros de incidencias |
| GET | `/reporte` | Página imprimible del reporte |
| GET | `/api/mapa/reporte` | Indicadores con filtros de incidencias; coordinador o administrador |
| GET | `/api/mapa/reporte.csv` | Incidencias filtradas en CSV; coordinador o administrador |
| GET | `/api/fotos/<id>` | Devuelve una foto guardada |
| POST | `/api/auth/login` | `{correo, password}` → inicia sesión |
| POST | `/api/auth/logout` | Cierra sesión |
| GET | `/api/auth/yo` | Usuario con sesión o `null` |
| POST | `/api/mapa/incidencias` | Registra punto: `{categoria, prioridad, descripcion, latitud, longitud, foto}` (foto en base64) |
| POST | `/api/mapa/incidencias/<folio>/estado` | Cambia estado: `{estado, comentario, foto}` |
| GET | `/api/salud` | Revisa la conexión con la base de datos |

Ejemplo: `GET /api/mapa/incidencias?estado=Detectado&tramo=2`

## Cauces

Los puntos se asignan al cauce más cercano dentro de 150 m. Para agregar un arroyo, dibuja una línea en https://geojson.io, copia su geometría GeoJSON y ejecútala en Supabase:

```sql
INSERT INTO cauce(nombre,tipo,geometria)
VALUES ('Arroyo X','Arroyo', ST_SetSRID(ST_GeomFromGeoJSON('{"type":"LineString","coordinates":[[-99.35,19.85],[-99.34,19.86]]}'),4326));
```

Sustituye las coordenadas por las de tu dibujo. Ejecuta de nuevo `db/cauces.sql` para reasignar las incidencias existentes al cauce más cercano. Si los tramos no forman una sola línea, se usa el primer componente.

## Indicadores: visitas

El mapa registra una visita por pestaña y sesión del navegador, separada en pública o interna. Solo se guardan fecha, tipo y total, sin datos personales. Coordinadores y administradores pueden consultar los últimos 12 meses con el botón 📊; las fechas usan la zona horaria de Ciudad de México.

## Reportes

Inicia sesión como coordinador o administrador, selecciona los filtros en el mapa y pulsa **📄 Reporte**. El reporte usa los mismos filtros y la misma regla de visibilidad del mapa (los verificados antiguos se ocultan). Las fechas filtran la detección; el indicador de limpiados cuenta incidencias filtradas con una transición a Limpiado dentro del rango. Sin límites de fecha considera todo el historial. El promedio utiliza las primeras fechas Detectado y Limpiado del historial de cada incidencia.

Pulsa **Imprimir / Guardar PDF** y elige guardar como PDF en el diálogo de impresión. Para abrir los datos en Excel, pulsa **Descargar CSV** y abre el archivo descargado; incluye BOM UTF-8 para conservar los acentos y no contiene nombres de personas.

## Prototipo en Google My Maps

1. En **Filtros**, elige los filtros deseados y pulsa **Descargar KML**.
2. Abre https://mymaps.google.com y selecciona **Crear mapa**.
3. Pulsa **Importar** y elige el archivo `.kml` descargado.

La exportación incluye incidencias visibles, tramos y cauces, sin nombres de usuarios. En GeoJSON los cauces llevan `grupo: "Cauces"`; KML los agrupa en una carpeta. Las fotos requieren una URL accesible desde internet.

## Pruebas del documento

| Prueba | Cómo hacerla |
|---|---|
| Incidencia nueva aparece en rojo | Entra como brigadista → **＋ Agregar** → toca el mapa → foto, categoría, descripción → Guardar |
| Cambiar a Limpiado → azul | Abre la ficha → **Marcar como limpiado** → foto → Guardar |
| Filtrar "Descarga de agua residual" | Filtros → Categoría → Ver puntos |
| Buscar INC-0012 | Escribe `12` en el buscador |
| Vista pública sin nombres | Abre `?publico=1` y una ficha: no aparece "Registró" |
| Carga en menos de 3 s con 4G | DevTools → Network → "Fast 4G" |

## Publicarlo (Render, gratis)

1. Sube el repositorio a GitHub.
2. En https://render.com crea un **Web Service** conectado al repositorio.
3. Build command: `pip install -r requirements.txt`
4. Start command: `gunicorn app:app`
5. En **Environment**, agrega `DATABASE_URL`, `SECRET_KEY` y `PRODUCCION=1`.

## Integración con los demás módulos

- Todo se guarda en las tablas comunes (`incidencia`, `historial_estado`, `foto`), así que Registro de incidencias, Jornadas e Indicadores ven los mismos datos.
- Si el módulo Registro de incidencias tiene su propia pantalla de edición, pueden convivir: ambos escriben en las mismas tablas.
- El Portal comunitario puede insertar el mapa público con:
  `<iframe src="https://TU-DOMINIO/?publico=1" width="100%" height="500" loading="lazy"></iframe>`
- Los tramos siguen el cauce real del río según OpenStreetMap (≈4.5 km en 3 tramos de ≈1.5 km). Si el comité define otros límites, pueden redibujarlos en https://geojson.io y guardarlos con:
  ```sql
  INSERT INTO tramo (nombre, geometria)
  VALUES ('Tramo 1', ST_SetSRID(ST_GeomFromGeoJSON('{"type":"LineString","coordinates":[[...]]}'), 4326));
  ```
- Las cuentas viven en la tabla común `usuario`; si otro módulo crea usuarios, deben guardar `password_hash` con el mismo formato (werkzeug PBKDF2).
