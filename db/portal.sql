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
