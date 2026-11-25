-- =====================================================================
-- Imágenes ILUSTRATIVAS de ejemplo (no son fotos reales del río).
-- Reemplaza las fotos de prueba (picsum) por ilustraciones por categoría:
--   antes-<categoria>.svg  → foto del punto y del historial "Detectado"
--   despues-<categoria>.svg → fotos de "Limpiado" y "Verificado"
-- y pone una imagen a cada publicación del feed según su tipo.
-- Requiere copiar la carpeta static/img/ejemplo/ al proyecto.
-- Cuando tengan fotos reales, se suben desde la app y reemplazan estas.
-- =====================================================================
BEGIN;

UPDATE incidencia
SET foto_url = '/static/img/ejemplo/antes-' || lower(categoria) || '.svg'
WHERE foto_url IS NULL OR foto_url LIKE '%picsum.photos%' OR foto_url LIKE '/static/img/ejemplo/%';

UPDATE historial_estado h
SET foto_url = '/static/img/ejemplo/' ||
               CASE WHEN h.estado = 'Detectado' THEN 'antes-' ELSE 'despues-' END ||
               lower(i.categoria) || '.svg'
FROM incidencia i
WHERE i.folio = h.folio_incidencia
  AND h.estado IN ('Detectado', 'Limpiado', 'Verificado')
  AND (h.foto_url IS NULL OR h.foto_url LIKE '%picsum.photos%' OR h.foto_url LIKE '/static/img/ejemplo/%');

UPDATE publicacion
SET foto_url = '/static/img/ejemplo/feed-' || lower(tipo) || '.svg'
WHERE foto_url IS NULL OR foto_url LIKE '/static/img/ejemplo/%';

COMMIT;
