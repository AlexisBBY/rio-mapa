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
