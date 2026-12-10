-- =====================================================================
-- Hito 5 · cuentas-prueba.sql · Biblioteca
-- Cuentas de prueba de los perfiles que no traen las cargas del Hito 2,
-- para poder entrar a la API con los cuatro perfiles. Contraseñas de
-- DESARROLLO, guardadas con hash bcrypt (pgcrypto), nunca en claro.
--
--   perfil         usuario          contraseña
--   lector         1000000001 …     su documento (carga-lectores.sql)
--   bibliotecario  biblio_prueba    9000000001   (datos-prueba.sql)
--   administrador  admin_prueba     admin2026    (este script)
--   auditor        auditor_prueba   auditor2026  (este script)
--
-- Uso (después de datos-prueba.sql):
--   docker compose exec postgres psql -U curso -d curso -f /scripts/cuentas-prueba.sql
-- Se puede correr varias veces: deja las dos cuentas como al principio y
-- borra lo que haya creado una corrida anterior de api/probar-api.js (el
-- libro 9789580000099, la lectora 1000000099 y la cuenta de Pedro), para
-- que la batería de la API se pueda repetir.
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca, public;

INSERT INTO usuarios (documento, nombre, correo, telefono, username, password_hash, rol, estado)
VALUES ('9000000003', 'Administrador de Prueba', 'admin.prueba@correo-ejemplo.edu.co',
        '3009000003', 'admin_prueba', crypt('admin2026', gen_salt('bf')), 'administrador', 'activo'),
       ('9000000004', 'Auditora de Prueba', 'auditoria.prueba@correo-ejemplo.edu.co',
        '3009000004', 'auditor_prueba', crypt('auditor2026', gen_salt('bf')), 'auditor', 'activo')
ON CONFLICT (documento) DO UPDATE
   SET password_hash = EXCLUDED.password_hash, rol = EXCLUDED.rol, estado = 'activo';

-- Limpieza de lo que crea api/probar-api.js
DELETE FROM devoluciones WHERE prestamo_id IN (
    SELECT p.id_prestamo FROM prestamos p
    JOIN   ejemplares e ON e.id_ejemplar = p.ejemplar_id
    JOIN   libros     l ON l.id_libro    = e.libro_id
    JOIN   usuarios   u ON u.id_usuario  = p.lector_id
    WHERE  l.isbn IN ('9789580000099', '9789580000098')
       OR  u.documento IN ('1000000099', '1000000098', '9000000010'));
DELETE FROM prestamos WHERE id_prestamo IN (
    SELECT p.id_prestamo FROM prestamos p
    JOIN   ejemplares e ON e.id_ejemplar = p.ejemplar_id
    JOIN   libros     l ON l.id_libro    = e.libro_id
    JOIN   usuarios   u ON u.id_usuario  = p.lector_id
    WHERE  l.isbn IN ('9789580000099', '9789580000098')
       OR  u.documento IN ('1000000099', '1000000098', '9000000010'));
DELETE FROM ejemplares  WHERE libro_id IN (SELECT id_libro FROM libros WHERE isbn IN ('9789580000099', '9789580000098'));
DELETE FROM libro_autor WHERE libro_id IN (SELECT id_libro FROM libros WHERE isbn IN ('9789580000099', '9789580000098'));
DELETE FROM libros      WHERE isbn IN ('9789580000099', '9789580000098');
DELETE FROM usuarios    WHERE documento IN ('1000000099', '1000000098', '9000000010');

SELECT username, rol, estado FROM usuarios WHERE rol <> 'lector' ORDER BY rol, username;
