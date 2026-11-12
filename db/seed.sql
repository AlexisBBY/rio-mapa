-- Datos de prueba para el módulo Mapa interactivo
-- Ejecutar después de schema.sql. Se puede volver a ejecutar: limpia y recarga.
TRUNCATE foto, historial_estado, incidencia, tramo, usuario RESTART IDENTITY CASCADE;

-- Contraseñas de prueba: Coord2026 / Brigada2026 / Admin2026 (cámbienlas antes de publicar)
INSERT INTO usuario (nombre, rol, telefono, correo, password_hash) VALUES
  ('Laura Méndez', 'Coordinador', '7730000001', 'coordinacion@rio.local', 'pbkdf2:sha256:600000$F8xlTTYO2Vq125lj$dedcae4c9a3d778551e1245ce7315849f8b1ea6fb4071de6d7e5671ad4a9babf'),
  ('Jorge Ramírez', 'Brigadista', '7730000002', 'brigada1@rio.local', 'pbkdf2:sha256:600000$XWZETUpCzWAcVO4D$f0948ac0443db12c1ec7ee609d220ebb3b09b24c8c1eca1242afc53e132a7497'),
  ('Admin Río', 'Administrador', NULL, 'admin@rio.local', 'pbkdf2:sha256:600000$V97YxxSzy0mg8NUg$21528ed9efb97466233e430e7e323c0e10b08ff0f3c441ff67b20b26af0bb244');

INSERT INTO tramo (nombre, geometria) VALUES
  ('Tramo 1 · Norte', ST_GeomFromText('LINESTRING(-99.348401 19.869815, -99.348315 19.869533, -99.347564 19.868907, -99.34441 19.868988, -99.343788 19.868261, -99.343573 19.867232, -99.343573 19.866647, -99.343938 19.866324, -99.345268 19.86584, -99.346663 19.865537, -99.346985 19.865255, -99.347092 19.864568, -99.347628 19.862934, -99.347962 19.86235)', 4326)),
  ('Tramo 2 · Centro', ST_GeomFromText('LINESTRING(-99.347962 19.86235, -99.348251 19.861844, -99.348272 19.861218, -99.347671 19.860391, -99.345161 19.858131, -99.343423 19.856395, -99.34162 19.856395, -99.340547 19.856536, -99.34029 19.856375, -99.339925 19.855789, -99.339925 19.854982, -99.340161 19.854619, -99.340642 19.854166)', 4326)),
  ('Tramo 3 · Sur', ST_GeomFromText('LINESTRING(-99.340642 19.854166, -99.3428 19.852137, -99.342994 19.851672, -99.343015 19.848827, -99.343251 19.847091, -99.344946 19.845496, -99.34574 19.845113, -99.34647 19.844972, -99.346899 19.844568, -99.346985 19.844386, -99.346985 19.843761, -99.346792 19.843579)', 4326));

INSERT INTO incidencia (folio,categoria,descripcion,foto_url,latitud,longitud,tramo,prioridad,estado,origen,registrado_por,fecha) VALUES
  ('INC-0001','BAS','Botellas acumuladas junto a las piedras.','https://picsum.photos/seed/INC-0001/600/400',19.856346,-99.341629,2,'Alta','Verificado','recorrido',1, now() - interval '95 days'),
  ('INC-0002','VOL','Llantas y escombro en la orilla, junto al puente.','https://picsum.photos/seed/INC-0002/600/400',19.856452,-99.341674,2,'Media','Limpiado','reporte',2, now() - interval '13 days'),
  ('INC-0003','DES','Tubo que vierte agua gris directo al río.','https://picsum.photos/seed/INC-0003/600/400',19.856402,-99.341598,2,'Alta','Programado','recorrido',1, now() - interval '27 days'),
  ('INC-0004','ERO','Raíces expuestas y tierra cayendo al agua.','https://picsum.photos/seed/INC-0004/600/400',19.856420,-99.341612,2,'Media','Verificado','reporte',2, now() - interval '24 days'),
  ('INC-0005','TIR','Tiradero de bolsas y cascajo junto al camino.','https://picsum.photos/seed/INC-0005/600/400',19.856371,-99.341585,2,'Media','Programado','recorrido',2, now() - interval '37 days'),
  ('INC-0006','OTR','Espuma blanca en la superficie del agua.','https://picsum.photos/seed/INC-0006/600/400',19.856423,-99.341645,2,'Alta','Detectado','recorrido',2, now() - interval '14 days'),
  ('INC-0007','BAS','Botellas acumuladas junto a las piedras.','https://picsum.photos/seed/INC-0007/600/400',19.866231,-99.344600,1,'Media','Verificado','reporte',2, now() - interval '35 days'),
  ('INC-0008','VOL','Colchón y muebles viejos dentro del cauce.','https://picsum.photos/seed/INC-0008/600/400',19.856319,-99.340312,2,'Media','Detectado','reporte',2, now() - interval '28 days'),
  ('INC-0009','DES','Tubo que vierte agua gris directo al río.','https://picsum.photos/seed/INC-0009/600/400',19.866179,-99.344412,1,'Alta','Limpiado','recorrido',2, now() - interval '12 days'),
  ('INC-0010','ERO','Raíces expuestas y tierra cayendo al agua.','https://picsum.photos/seed/INC-0010/600/400',19.852036,-99.342886,3,'Media','Detectado','reporte',2, now() - interval '30 days'),
  ('INC-0011','TIR','Tiradero de bolsas y cascajo junto al camino.','https://picsum.photos/seed/INC-0011/600/400',19.848487,-99.343115,3,'Media','Programado','recorrido',2, now() - interval '15 days'),
  ('INC-0012','OTR','Espuma blanca en la superficie del agua.','https://picsum.photos/seed/INC-0012/600/400',19.868910,-99.346227,1,'Media','Detectado','recorrido',2, now() - interval '39 days'),
  ('INC-0013','BAS','Bolsas y envases de plástico atorados en la orilla.','https://picsum.photos/seed/INC-0013/600/400',19.845053,-99.346052,3,'Media','Verificado','recorrido',1, now() - interval '32 days'),
  ('INC-0014','VOL','Colchón y muebles viejos dentro del cauce.','https://picsum.photos/seed/INC-0014/600/400',19.869449,-99.348410,1,'Media','Programado','recorrido',1, now() - interval '17 days'),
  ('INC-0015','DES','Canal con agua de color oscuro y mal olor.','https://picsum.photos/seed/INC-0015/600/400',19.856389,-99.342429,2,'Alta','Limpiado','reporte',2, now() - interval '34 days'),
  ('INC-0016','ERO','Raíces expuestas y tierra cayendo al agua.','https://picsum.photos/seed/INC-0016/600/400',19.869121,-99.347757,1,'Media','Detectado','recorrido',1, now() - interval '37 days'),
  ('INC-0017','TIR','Tiradero de bolsas y cascajo junto al camino.','https://picsum.photos/seed/INC-0017/600/400',19.863567,-99.347376,1,'Alta','Detectado','reporte',2, now() - interval '14 days'),
  ('INC-0018','OTR','Animal muerto en la orilla.','https://picsum.photos/seed/INC-0018/600/400',19.865677,-99.345991,1,'Media','Limpiado','recorrido',2, now() - interval '18 days'),
  ('INC-0019','BAS','Botellas acumuladas junto a las piedras.','https://picsum.photos/seed/INC-0019/600/400',19.854493,-99.340228,2,'Media','Detectado','recorrido',2, now() - interval '32 days'),
  ('INC-0020','VOL','Colchón y muebles viejos dentro del cauce.','https://picsum.photos/seed/INC-0020/600/400',19.856300,-99.343285,2,'Media','Programado','recorrido',2, now() - interval '4 days');

INSERT INTO historial_estado (folio_incidencia,estado,fecha,usuario,comentario,foto_url) VALUES
  ('INC-0001','Detectado', now() - interval '95 days',1,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0001/600/400'),
  ('INC-0001','Programado', now() - interval '90 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0001','Limpiado', now() - interval '85 days',1,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0001-Limpiado/600/400'),
  ('INC-0001','Verificado', now() - interval '80 days',1,'El coordinador confirmó que sigue limpio.','https://picsum.photos/seed/INC-0001-Verificado/600/400'),
  ('INC-0002','Detectado', now() - interval '13 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0002/600/400'),
  ('INC-0002','Programado', now() - interval '6 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0002','Limpiado', now() - interval '1 days',2,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0002-Limpiado/600/400'),
  ('INC-0003','Detectado', now() - interval '27 days',1,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0003/600/400'),
  ('INC-0003','Programado', now() - interval '20 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0004','Detectado', now() - interval '24 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0004/600/400'),
  ('INC-0004','Programado', now() - interval '17 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0004','Limpiado', now() - interval '11 days',2,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0004-Limpiado/600/400'),
  ('INC-0004','Verificado', now() - interval '6 days',1,'El coordinador confirmó que sigue limpio.','https://picsum.photos/seed/INC-0004-Verificado/600/400'),
  ('INC-0005','Detectado', now() - interval '37 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0005/600/400'),
  ('INC-0005','Programado', now() - interval '32 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0006','Detectado', now() - interval '14 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0006/600/400'),
  ('INC-0007','Detectado', now() - interval '35 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0007/600/400'),
  ('INC-0007','Programado', now() - interval '29 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0007','Limpiado', now() - interval '26 days',2,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0007-Limpiado/600/400'),
  ('INC-0007','Verificado', now() - interval '23 days',1,'El coordinador confirmó que sigue limpio.','https://picsum.photos/seed/INC-0007-Verificado/600/400'),
  ('INC-0008','Detectado', now() - interval '28 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0008/600/400'),
  ('INC-0009','Detectado', now() - interval '12 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0009/600/400'),
  ('INC-0009','Programado', now() - interval '6 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0009','Limpiado', now() - interval '0 days',2,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0009-Limpiado/600/400'),
  ('INC-0010','Detectado', now() - interval '30 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0010/600/400'),
  ('INC-0011','Detectado', now() - interval '15 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0011/600/400'),
  ('INC-0011','Programado', now() - interval '10 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0012','Detectado', now() - interval '39 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0012/600/400'),
  ('INC-0013','Detectado', now() - interval '32 days',1,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0013/600/400'),
  ('INC-0013','Programado', now() - interval '29 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0013','Limpiado', now() - interval '24 days',1,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0013-Limpiado/600/400'),
  ('INC-0013','Verificado', now() - interval '17 days',1,'El coordinador confirmó que sigue limpio.','https://picsum.photos/seed/INC-0013-Verificado/600/400'),
  ('INC-0014','Detectado', now() - interval '17 days',1,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0014/600/400'),
  ('INC-0014','Programado', now() - interval '13 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0015','Detectado', now() - interval '34 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0015/600/400'),
  ('INC-0015','Programado', now() - interval '29 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0015','Limpiado', now() - interval '26 days',2,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0015-Limpiado/600/400'),
  ('INC-0016','Detectado', now() - interval '37 days',1,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0016/600/400'),
  ('INC-0017','Detectado', now() - interval '14 days',2,'Reporte ciudadano validado.','https://picsum.photos/seed/INC-0017/600/400'),
  ('INC-0018','Detectado', now() - interval '18 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0018/600/400'),
  ('INC-0018','Programado', now() - interval '11 days',1,'Asignado a la próxima jornada de limpieza.',NULL),
  ('INC-0018','Limpiado', now() - interval '5 days',2,'La brigada retiró los residuos.','https://picsum.photos/seed/INC-0018-Limpiado/600/400'),
  ('INC-0019','Detectado', now() - interval '32 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0019/600/400'),
  ('INC-0020','Detectado', now() - interval '4 days',2,'Punto registrado en recorrido.','https://picsum.photos/seed/INC-0020/600/400'),
  ('INC-0020','Programado', now() - interval '0 days',1,'Asignado a la próxima jornada de limpieza.',NULL);
