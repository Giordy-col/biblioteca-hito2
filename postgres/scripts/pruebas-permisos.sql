-- =====================================================================
-- Hito 5 · pruebas-permisos.sql · Biblioteca
-- Batería de permisos: por cada rol, operaciones que DEBEN PASAR y que
-- DEBEN FALLAR, con el resultado esperado en el comentario.
--
-- Requiere la base completa: init (01, 02, 03, 05) o roles.sql, más
-- carga-libros.sql, carga-lectores.sql y datos-prueba.sql RECIÉN corrido
-- (las pruebas hacen un préstamo y una devolución; para repetirlas desde
-- cero, volver a correr datos-prueba.sql).
--
-- Uso (sin ON_ERROR_STOP: los "falla" tienen que fallar y seguir):
--   docker compose exec postgres psql -U curso -d curso -e -f /scripts/pruebas-permisos.sql
--
-- Todo "falla: permiso" debe fallar con "permission denied" (42501), no
-- con otro error. Los "falla: regla" fallan con el RAISE del Hito 4 (P0001).
-- =====================================================================

SET search_path TO biblioteca, public;

-- Limpieza de una corrida anterior (como curso): la cuenta que crea el
-- administrador en estas pruebas
DELETE FROM usuarios WHERE username LIKE 'prueba_%';

-- =====================================================================
-- LECTOR (bib_lector)
-- =====================================================================
SET ROLE bib_lector;
SELECT count(*) FROM catalogo;                                          -- pasa: 32
SELECT titulo, fecha_esperada, en_mora FROM prestamos_de('1000000007'); -- pasa: historial de Isabella (2 en mora)
SELECT * FROM libros;                                                   -- falla: permiso (table libros)
SELECT * FROM prestamos;                                                -- falla: permiso (table prestamos)
SELECT * FROM reporte_morosos;                                          -- falla: permiso (view reporte_morosos)
CALL registrar_prestamo('1000000001', '9780000000001-001', '9000000001'); -- falla: permiso (procedure)
RESET ROLE;

-- =====================================================================
-- BIBLIOTECARIO (bib_bibliotecario)
-- Aquí se disparan los triggers del Hito 4 en una sesión que NO es curso.
-- =====================================================================
SET ROLE bib_bibliotecario;

-- Préstamo por procedimiento: dispara prestamo_validar (BEFORE),
-- prestamo_estado y prestamo_auditar (AFTER).
CALL registrar_prestamo('1000000001', '9780000000001-001', '9000000001'); -- pasa: NOTICE Préstamo N registrado
SELECT estado FROM ejemplares WHERE codigo_inventario = '9780000000001-001'; -- pasa: prestado (lo cambió el trigger)
SELECT count(*) FROM ejemplares_descuadre;                              -- pasa: 0
-- El trigger prestamo_auditar escribió en prestamo_auditoria aunque el
-- bibliotecario NO puede ni leerla: el procedimiento es SECURITY DEFINER,
-- así que el INSERT de adentro, y los triggers que dispara, corren como el
-- dueño (curso), no como el bibliotecario.
SELECT * FROM prestamo_auditoria;                                       -- falla: permiso (table prestamo_auditoria)

-- Reglas del Hito 4 a través del procedimiento
CALL registrar_prestamo('1000000007', '9780000000001-002', '9000000001'); -- falla: regla (Isabella está en mora)
CALL registrar_prestamo('1000000003', '9780000000001-002', '9000000001'); -- falla: regla (Valentina ya tiene 5 abiertos)

-- Escribir préstamos directo: falla ANTES de llegar al trigger, porque los
-- permisos se revisan al empezar la sentencia
INSERT INTO prestamos (fecha_prestamo, fecha_esperada, ejemplar_id, lector_id, bibliotecario_id)
VALUES (CURRENT_DATE, CURRENT_DATE + 14, 2, 1, 21);                     -- falla: permiso (table prestamos)
DELETE FROM devoluciones;                                               -- falla: permiso (table devoluciones)

-- Devolución por procedimiento: dispara devolucion_estado (el ejemplar
-- vuelve a disponible) y devolucion_auditar
SELECT max(id_prestamo) AS ultimo FROM prestamos \gset
CALL registrar_devolucion(:ultimo);                                     -- pasa: NOTICE Devolución registrada
SELECT estado FROM ejemplares WHERE codigo_inventario = '9780000000001-001'; -- pasa: disponible (trigger)
SELECT count(*) FROM ejemplares_descuadre;                              -- pasa: 0

-- Catálogo: modificar sí, borrar no (la baja es estado = 'baja')
UPDATE libros SET editorial = 'Sudamericana' WHERE isbn = '9780000000001'; -- pasa: UPDATE 1
DELETE FROM libros WHERE isbn = '9780000000001';                        -- falla: permiso (table libros)

-- Usuarios: ve los datos, no los hashes; no crea cuentas
SELECT count(*) FROM usuarios WHERE rol = 'lector';                     -- pasa: 20
SELECT username, password_hash FROM usuarios;                           -- falla: permiso (columna password_hash)
INSERT INTO usuarios (documento, nombre, correo, username, password_hash, rol, estado)
VALUES ('9000000099', 'X', 'x@correo-ejemplo.edu.co', 'x', 'x', 'administrador', 'activo'); -- falla: permiso
RESET ROLE;

-- =====================================================================
-- ADMINISTRADOR (bib_administrador)
-- =====================================================================
SET ROLE bib_administrador;
SELECT username, rol, estado FROM usuarios WHERE rol = 'bibliotecario'; -- pasa: biblio_prueba
SELECT * FROM usuarios;                                                 -- falla: permiso (pide password_hash)
-- Crear una cuenta de auditor. En la API el hash lo calcula bcryptjs; aquí
-- se usa crypt() de pgcrypto (bcrypt también) para simularlo.
INSERT INTO usuarios (documento, nombre, correo, username, password_hash, rol, estado)
VALUES ('9000000002', 'Auditora de Prueba', 'auditora.prueba@correo-ejemplo.edu.co',
        'prueba_auditor', crypt('auditor123', gen_salt('bf')), 'auditor', 'activo'); -- pasa: INSERT 0 1
UPDATE usuarios SET nombre = 'Otro nombre' WHERE username = 'prueba_auditor'; -- falla: permiso (columna nombre)
DELETE FROM usuarios WHERE username = 'prueba_auditor';                 -- falla: permiso (sin DELETE)
SELECT * FROM libros;                                                   -- falla: permiso (table libros)
RESET ROLE;

-- =====================================================================
-- AUTENTICADOR (bib_autenticador): lo que hace la API en POST /login
-- =====================================================================
SET ROLE bib_autenticador;
SELECT rol, documento FROM cuenta_para_login('prueba_auditor');         -- pasa: auditor
-- bcrypt.compare(contraseña, hash) en la API; aquí, lo mismo con crypt()
SELECT password_hash = crypt('auditor123', password_hash) AS clave_ok
FROM   cuenta_para_login('prueba_auditor');                             -- pasa: t
SELECT password_hash = crypt('otra-clave', password_hash) AS clave_ok
FROM   cuenta_para_login('prueba_auditor');                             -- pasa: f (la API responde 401)
SELECT * FROM usuarios;                                                 -- falla: permiso (table usuarios)
SELECT * FROM prestamos_de('1000000001');                               -- falla: permiso (function prestamos_de)
RESET ROLE;

-- El administrador desactiva la cuenta y el login deja de encontrarla
SET ROLE bib_administrador;
UPDATE usuarios SET estado = 'inactivo' WHERE username = 'prueba_auditor'; -- pasa: UPDATE 1
RESET ROLE;
SET ROLE bib_autenticador;
SELECT count(*) FROM cuenta_para_login('prueba_auditor');               -- pasa: 0
RESET ROLE;

-- =====================================================================
-- AUDITOR (bib_auditor)
-- =====================================================================
SET ROLE bib_auditor;
SELECT * FROM reporte_morosos;                                          -- pasa: 2 filas (Isabella, Andrés Felipe)
SELECT count(*) FROM reporte_prestamos_mora;                            -- pasa: 3
SELECT accion, count(*) FROM prestamo_auditoria GROUP BY accion;        -- pasa: 1 prestamo, 1 devolucion
SELECT * FROM usuarios;                                                 -- falla: permiso (table usuarios)
SELECT * FROM prestamos;                                                -- falla: permiso (table prestamos)
CALL registrar_devolucion(1);                                           -- falla: permiso (procedure)
RESET ROLE;

-- =====================================================================
-- Ningún rol de la aplicación es superusuario ni dueño de tablas
-- =====================================================================
SELECT rolname, rolsuper, rolcanlogin FROM pg_roles
WHERE  rolname LIKE 'bib_%' ORDER BY rolname;                           -- pasa: 5 filas, rolsuper = f
SELECT count(*) AS tablas_de_roles_bib FROM pg_tables
WHERE  schemaname = 'biblioteca' AND tableowner LIKE 'bib_%';           -- pasa: 0
