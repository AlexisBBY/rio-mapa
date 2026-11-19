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
