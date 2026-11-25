-- =====================================================================
-- Río Inteligente · Esquema común (tablas que usa el módulo Mapa)
-- Ejecutar una sola vez en la base de datos (Supabase > SQL Editor).
-- Si otro módulo ya creó alguna tabla, el IF NOT EXISTS la respeta.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS usuario (
    id        SERIAL PRIMARY KEY,
    nombre    VARCHAR(120) NOT NULL,
    rol       VARCHAR(20)  NOT NULL CHECK (rol IN ('Brigadista','Coordinador','Administrador')),
    telefono  VARCHAR(20),
    correo    VARCHAR(120) UNIQUE,
    activo    BOOLEAN NOT NULL DEFAULT TRUE,
    password_hash TEXT                               -- cifrada (PBKDF2), nunca en texto plano
);

-- Tabla que crea este módulo: tramos del río como líneas
CREATE TABLE IF NOT EXISTS tramo (
    id         SERIAL PRIMARY KEY,
    nombre     VARCHAR(80) NOT NULL,
    geometria  geometry(LineString, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tramo_geom ON tramo USING GIST (geometria);

CREATE TABLE IF NOT EXISTS incidencia (
    folio          VARCHAR(10) PRIMARY KEY,          -- INC-0001
    categoria      VARCHAR(3)  NOT NULL CHECK (categoria IN ('BAS','VOL','DES','ERO','TIR','OTR')),
    descripcion    TEXT,
    foto_url       TEXT,
    latitud        NUMERIC(9,6) NOT NULL,
    longitud       NUMERIC(9,6) NOT NULL,
    tramo          INT REFERENCES tramo(id),
    prioridad      VARCHAR(5)  NOT NULL CHECK (prioridad IN ('Alta','Media','Baja')),
    estado         VARCHAR(12) NOT NULL DEFAULT 'Detectado'
                   CHECK (estado IN ('Detectado','Programado','Limpiado','Verificado')),
    origen         VARCHAR(10) NOT NULL DEFAULT 'recorrido' CHECK (origen IN ('recorrido','reporte')),
    registrado_por INT REFERENCES usuario(id),
    fecha          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_incidencia_estado ON incidencia (estado);
CREATE INDEX IF NOT EXISTS idx_incidencia_tramo  ON incidencia (tramo);
CREATE INDEX IF NOT EXISTS idx_incidencia_fecha  ON incidencia (fecha);

CREATE TABLE IF NOT EXISTS historial_estado (
    id               SERIAL PRIMARY KEY,
    folio_incidencia VARCHAR(10) NOT NULL REFERENCES incidencia(folio) ON DELETE CASCADE,
    estado           VARCHAR(12) NOT NULL
                     CHECK (estado IN ('Detectado','Programado','Limpiado','Verificado')),
    fecha            TIMESTAMPTZ NOT NULL DEFAULT now(),
    usuario          INT REFERENCES usuario(id),
    comentario       TEXT,
    foto_url         TEXT
);
CREATE INDEX IF NOT EXISTS idx_historial_folio ON historial_estado (folio_incidencia, fecha);

-- Fotos comprimidas (≤ 300 KB) guardadas en la propia base de datos
CREATE TABLE IF NOT EXISTS foto (
    id      SERIAL PRIMARY KEY,
    tipo    VARCHAR(20) NOT NULL,            -- image/jpeg, image/png, image/webp
    datos   BYTEA NOT NULL,
    subida_por INT REFERENCES usuario(id),
    fecha   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Row Level Security: cierra las tablas a las llaves públicas de Supabase.
-- Flask se conecta como dueño (postgres), así que no le afecta.
ALTER TABLE usuario          ENABLE ROW LEVEL SECURITY;
ALTER TABLE tramo            ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidencia       ENABLE ROW LEVEL SECURITY;
ALTER TABLE historial_estado ENABLE ROW LEVEL SECURITY;
ALTER TABLE foto             ENABLE ROW LEVEL SECURITY;

-- Contadores agregados por día, sin datos personales.
CREATE TABLE IF NOT EXISTS visita_mapa (
    fecha DATE NOT NULL,
    tipo VARCHAR(8) NOT NULL CHECK (tipo IN ('publica', 'interna')),
    total INT NOT NULL DEFAULT 0,
    PRIMARY KEY (fecha, tipo)
);
ALTER TABLE visita_mapa ENABLE ROW LEVEL SECURITY;
-- Capa de cauces y asignación de incidencias existentes.
CREATE TABLE IF NOT EXISTS cauce (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(80) NOT NULL,
    tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('Río','Arroyo','Canal','Dren')),
    geometria geometry(LineString, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cauce_geom ON cauce USING GIST (geometria);
ALTER TABLE cauce ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidencia ADD COLUMN IF NOT EXISTS cauce INT REFERENCES cauce(id);
CREATE INDEX IF NOT EXISTS idx_incidencia_cauce ON incidencia (cauce);

-- Si todavía no hay tramos, se podrá volver a ejecutar después de cargarlos.
INSERT INTO cauce (nombre, tipo, geometria)
SELECT 'Río principal', 'Río',
       CASE WHEN ST_GeometryType(geom) = 'ST_MultiLineString'
            THEN ST_GeometryN(geom, 1) ELSE geom END
FROM (SELECT ST_LineMerge(ST_Union(geometria)) AS geom FROM tramo) unido
WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
  AND NOT EXISTS (SELECT 1 FROM cauce WHERE tipo = 'Río');

UPDATE incidencia i
SET cauce = (
    SELECT c.id FROM cauce c
    WHERE ST_DWithin(c.geometria::geography,
                     ST_SetSRID(ST_MakePoint(i.longitud, i.latitud), 4326)::geography, 150)
    ORDER BY c.geometria::geography <-> ST_SetSRID(ST_MakePoint(i.longitud, i.latitud), 4326)::geography, c.id
    LIMIT 1
);
-- Portal comunitario. Ejecutar después del esquema del mapa.
CREATE TABLE IF NOT EXISTS publicacion (
 id SERIAL PRIMARY KEY, tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('Aviso','Jornada','Logro','Noticia')),
 titulo VARCHAR(120) NOT NULL, contenido TEXT NOT NULL, foto_url TEXT,
 fecha_evento TIMESTAMPTZ, lugar VARCHAR(120), fijada BOOLEAN DEFAULT false,
 autor INT REFERENCES usuario(id), fecha TIMESTAMPTZ DEFAULT now(), activa BOOLEAN DEFAULT true
);
CREATE TABLE IF NOT EXISTS queja (
 id SERIAL PRIMARY KEY, folio VARCHAR(10) UNIQUE NOT NULL,
 categoria VARCHAR(3) NOT NULL CHECK (categoria IN ('BAS','VOL','DES','ERO','TIR','OTR')),
 descripcion TEXT NOT NULL, latitud NUMERIC(9,6), longitud NUMERIC(9,6),
 foto_url TEXT, nombre VARCHAR(80), contacto VARCHAR(120),
 estado VARCHAR(12) NOT NULL DEFAULT 'Recibida' CHECK (estado IN ('Recibida','En revisión','Atendida','Descartada')),
 respuesta TEXT, folio_incidencia VARCHAR(10) REFERENCES incidencia(folio), fecha TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE publicacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE queja ENABLE ROW LEVEL SECURITY;
INSERT INTO publicacion (tipo,titulo,contenido,fecha_evento,lugar,fijada)
SELECT v.tipo,v.titulo,v.contenido,v.fecha_evento,v.lugar,v.fijada
FROM (VALUES
 ('Jornada','Jornada de limpieza comunitaria','Acompáñanos a limpiar la ribera. Trae guantes y agua.', ((current_date + (6 - extract(dow from current_date)::int + 7) % 7 + CASE WHEN extract(dow from current_date) = 6 THEN 7 ELSE 0 END) + time '09:00') AT TIME ZONE 'America/Mexico_City','Puente de San Mateo Buenavista',true),
 ('Logro','Un tramo más limpio','Gracias a las vecinas y vecinos que retiraron residuos de la ribera.',NULL,NULL,false),
 ('Aviso','Cuidemos las orillas','Evitemos tirar basura cerca del cauce y reportemos los puntos afectados.',NULL,NULL,false),
 ('Noticia','Un río que nos une','La comunidad sigue trabajando por un río más limpio para todos.',NULL,NULL,false)
) AS v(tipo,titulo,contenido,fecha_evento,lugar,fijada)
WHERE NOT EXISTS (SELECT 1 FROM publicacion);
-- Ejecutar después de db/portal.sql o del esquema completo.
CREATE TABLE IF NOT EXISTS asistencia (
    id SERIAL PRIMARY KEY,
    publicacion_id INT NOT NULL REFERENCES publicacion(id) ON DELETE CASCADE,
    nombre VARCHAR(60),
    huella VARCHAR(64) NOT NULL,
    fecha TIMESTAMPTZ DEFAULT now(),
    UNIQUE (publicacion_id, huella)
);
ALTER TABLE asistencia ENABLE ROW LEVEL SECURITY;

UPDATE cauce SET nombre = 'Río Tepeji' WHERE tipo = 'Río';
