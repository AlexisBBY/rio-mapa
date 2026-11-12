-- Contadores agregados por día, sin datos personales.
CREATE TABLE IF NOT EXISTS visita_mapa (
    fecha DATE NOT NULL,
    tipo VARCHAR(8) NOT NULL CHECK (tipo IN ('publica', 'interna')),
    total INT NOT NULL DEFAULT 0,
    PRIMARY KEY (fecha, tipo)
);
ALTER TABLE visita_mapa ENABLE ROW LEVEL SECURITY;
