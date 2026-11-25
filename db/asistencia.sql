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
