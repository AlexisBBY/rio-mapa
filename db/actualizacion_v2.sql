-- =====================================================================
-- Actualización v2: login, fotos y cambios de estado
-- Úsalo SOLO si ya habías ejecutado la versión anterior de schema.sql.
-- No borra datos. Se puede ejecutar más de una vez.
-- =====================================================================

ALTER TABLE usuario ADD COLUMN IF NOT EXISTS password_hash TEXT;

CREATE TABLE IF NOT EXISTS foto (
    id      SERIAL PRIMARY KEY,
    tipo    VARCHAR(20) NOT NULL,
    datos   BYTEA NOT NULL,
    subida_por INT REFERENCES usuario(id),
    fecha   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE foto ENABLE ROW LEVEL SECURITY;

-- Contraseñas de prueba: Coord2026 / Brigada2026 / Admin2026
UPDATE usuario SET password_hash = 'pbkdf2:sha256:600000$F8xlTTYO2Vq125lj$dedcae4c9a3d778551e1245ce7315849f8b1ea6fb4071de6d7e5671ad4a9babf' WHERE correo = 'coordinacion@rio.local';
UPDATE usuario SET password_hash = 'pbkdf2:sha256:600000$XWZETUpCzWAcVO4D$f0948ac0443db12c1ec7ee609d220ebb3b09b24c8c1eca1242afc53e132a7497' WHERE correo = 'brigada1@rio.local';
UPDATE usuario SET password_hash = 'pbkdf2:sha256:600000$V97YxxSzy0mg8NUg$21528ed9efb97466233e430e7e323c0e10b08ff0f3c441ff67b20b26af0bb244' WHERE correo = 'admin@rio.local';
