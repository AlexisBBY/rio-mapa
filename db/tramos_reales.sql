-- =====================================================================
-- Tramos reales del río de Santa María Quelites
-- Trazados sobre el cauce de OpenStreetMap (≈4.5 km divididos en 3 tramos iguales).
-- También mueve los 20 puntos de prueba (INC-0001 a INC-0020) para que queden
-- sobre el río real. Los puntos que registraste tú (INC-0021 en adelante) no se tocan.
-- Ejecutar UNA vez en Supabase > SQL Editor.
-- =====================================================================

BEGIN;

CREATE TEMP TABLE tramo_viejo ON COMMIT DROP AS SELECT id, geometria FROM tramo;

UPDATE tramo SET nombre = 'Tramo 1 · Norte', geometria = ST_GeomFromText('LINESTRING(-99.348401 19.869815, -99.348315 19.869533, -99.347564 19.868907, -99.34441 19.868988, -99.343788 19.868261, -99.343573 19.867232, -99.343573 19.866647, -99.343938 19.866324, -99.345268 19.86584, -99.346663 19.865537, -99.346985 19.865255, -99.347092 19.864568, -99.347628 19.862934, -99.347962 19.86235)', 4326) WHERE id = 1;
UPDATE tramo SET nombre = 'Tramo 2 · Centro', geometria = ST_GeomFromText('LINESTRING(-99.347962 19.86235, -99.348251 19.861844, -99.348272 19.861218, -99.347671 19.860391, -99.345161 19.858131, -99.343423 19.856395, -99.34162 19.856395, -99.340547 19.856536, -99.34029 19.856375, -99.339925 19.855789, -99.339925 19.854982, -99.340161 19.854619, -99.340642 19.854166)', 4326) WHERE id = 2;
UPDATE tramo SET nombre = 'Tramo 3 · Sur', geometria = ST_GeomFromText('LINESTRING(-99.340642 19.854166, -99.3428 19.852137, -99.342994 19.851672, -99.343015 19.848827, -99.343251 19.847091, -99.344946 19.845496, -99.34574 19.845113, -99.34647 19.844972, -99.346899 19.844568, -99.346985 19.844386, -99.346985 19.843761, -99.346792 19.843579)', 4326) WHERE id = 3;

-- Cada punto de prueba conserva su posición relativa dentro de su tramo
UPDATE incidencia i
SET longitud = round(ST_X(p.nuevo)::numeric, 6),
    latitud  = round(ST_Y(p.nuevo)::numeric, 6)
FROM (
    SELECT i2.folio,
           ST_Translate(
               ST_LineInterpolatePoint(t.geometria, ST_LineLocatePoint(v.geometria, pt.g)),
               ST_X(pt.g) - ST_X(ST_ClosestPoint(v.geometria, pt.g)),
               ST_Y(pt.g) - ST_Y(ST_ClosestPoint(v.geometria, pt.g))
           ) AS nuevo
    FROM incidencia i2
    JOIN tramo t ON t.id = i2.tramo
    JOIN tramo_viejo v ON v.id = i2.tramo
    CROSS JOIN LATERAL (SELECT ST_SetSRID(ST_MakePoint(i2.longitud::float8, i2.latitud::float8), 4326) AS g) pt
    WHERE i2.folio BETWEEN 'INC-0001' AND 'INC-0020'
) p
WHERE i.folio = p.folio;

-- Reasigna al tramo más cercano los puntos que hayas registrado tú
UPDATE incidencia i
SET tramo = (SELECT t.id FROM tramo t
             ORDER BY t.geometria::geography <-> ST_SetSRID(ST_MakePoint(i.longitud::float8, i.latitud::float8), 4326)::geography
             LIMIT 1)
WHERE i.folio > 'INC-0020';

COMMIT;
