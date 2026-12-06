# Río Inteligente · Módulo Mapa interactivo

Mapa web que muestra los puntos con problemas del río de Santa María Quelites, con un color por estado, filtros, búsqueda por folio, tramos del río y una vista pública para vecinos.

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

## Estructura

```
rio-mapa/
├── app.py                 API Flask
├── requirements.txt
├── .env.example
├── db/
│   ├── schema.sql         tablas (usuario, tramo, incidencia, historial_estado)
│   └── seed.sql           datos de prueba (20 puntos, 3 tramos)
└── static/
    ├── index.html
    ├── css/styles.css
    ├── js/mapa.js
    └── vendor/            Leaflet y MarkerCluster locales (no dependen de un CDN)
```

## 1. Base de datos (Supabase)

1. Crea un proyecto gratis en https://supabase.com y guarda la contraseña.
2. Abre **SQL Editor**, pega y ejecuta `db/schema.sql`. Después haz lo mismo con `db/seed.sql`.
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
| Coordinador | http://localhost:5050/?rol=coordinador |
| Brigadista | http://localhost:5050/?rol=brigadista |
| Pública (vecinos) | http://localhost:5050/?publico=1 |
| Abrir un punto directo (para QR) | http://localhost:5050/?folio=INC-0012 |

> Se usa el puerto 5050 porque en Mac el 5000 lo ocupa AirPlay.

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/mapa/incidencias` | GeoJSON de puntos. Filtros: `estado`, `categoria`, `prioridad`, `tramo`, `desde`, `hasta` (AAAA-MM-DD), `publico=1` |
| GET | `/api/mapa/incidencias/<folio>` | Detalle e historial. Con `publico=1` no incluye nombres |
| GET | `/api/mapa/tramos` | GeoJSON de tramos con `pendientes` |
| GET | `/api/salud` | Revisa la conexión con la base de datos |

Ejemplo: `GET /api/mapa/incidencias?estado=Detectado&tramo=2`

## Pruebas del documento

| Prueba | Cómo hacerla |
|---|---|
| Incidencia nueva aparece en rojo | Inserta en `incidencia` con estado `Detectado` y recarga el mapa |
| Cambiar a Limpiado → azul | `UPDATE incidencia SET estado='Limpiado' WHERE folio='INC-0012';` y recarga |
| Filtrar "Descarga de agua residual" | Filtros → Categoría → Ver puntos |
| Buscar INC-0012 | Escribe `12` en el buscador |
| Vista pública sin nombres | Abre `?publico=1` y una ficha: no aparece "Registró" |
| Carga en menos de 3 s con 4G | DevTools → Network → "Fast 4G" |

## Publicarlo (Render, gratis)

1. Sube el repositorio a GitHub.
2. En https://render.com crea un **Web Service** conectado al repositorio.
3. Build command: `pip install -r requirements.txt`
4. Start command: `gunicorn app:app`
5. En **Environment**, agrega `DATABASE_URL` con tu cadena de Supabase.

## Integración con los demás módulos

- El módulo **solo lee** las tablas `incidencia`, `historial_estado` y `tramo`. Cuando Registro de incidencias cambia un estado, el color se actualiza al recargar el mapa.
- El botón **Abrir en Registro de incidencias** lleva a `/incidencias/<folio>`. Ajusten esa ruta cuando exista ese módulo.
- El Portal comunitario puede insertar el mapa público con:
  `<iframe src="https://TU-DOMINIO/?publico=1" width="100%" height="500" loading="lazy"></iframe>`
- Los tramos de `seed.sql` son de ejemplo. Para el trazo real, dibújenlo en https://geojson.io sobre el río y guárdenlo con:
  ```sql
  INSERT INTO tramo (nombre, geometria)
  VALUES ('Tramo 1', ST_SetSRID(ST_GeomFromGeoJSON('{"type":"LineString","coordinates":[[...]]}'), 4326));
  ```
- El rol se simula con `?rol=` mientras no exista el inicio de sesión común. Cuando exista, basta con leer el rol de la sesión en `mapa.js`.
