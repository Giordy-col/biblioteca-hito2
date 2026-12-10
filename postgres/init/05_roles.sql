-- =====================================================================
-- Hito 5 · roles.sql · Biblioteca
-- Un rol de PostgreSQL por perfil de la aplicación, más uno para el login,
-- con el mínimo privilegio. Implementa la matriz de
-- entregas/S25/matriz-permisos.md (cada bloque dice qué fila).
--
-- Requiere: 01_esquema.sql, 02_programacion.sql y 03_vistas.sql (vistas.sql).
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/roles.sql
-- Se puede correr cuantas veces se quiera, y en varias bases del mismo
-- servidor: crea los roles bib_* si no existen, les quita todo permiso en
-- esta base y los vuelve a dar. Una copia idéntica está en
-- postgres/init/05_roles.sql.
--
-- OJO: hay que volver a correrlo después de 01_esquema.sql (recrea el
-- esquema y se pierden los permisos) y después de programacion.sql o
-- vistas.sql (CREATE OR REPLACE vuelve las rutinas SECURITY INVOKER).
--
-- Contraseñas de DESARROLLO (solo para el curso; en S26 la API las lee de
-- variables de entorno con estos valores por defecto):
--   bib_lector / lector2026              bib_bibliotecario / bibliotecario2026
--   bib_administrador / admin2026        bib_auditor / auditor2026
--   bib_autenticador / login2026
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca, public;

-- ---------------------------------------------------------------------
-- 0 y 1. Los roles (con LOGIN, ninguno superusuario ni dueño de nada).
--    Los roles son del SERVIDOR, no de una base: si ya existen pueden tener
--    permisos en otra base (por ejemplo la base aparte donde se prueba
--    init/), y entonces DROP ROLE fallaría. Por eso, si el rol ya existe,
--    DROP OWNED BY le quita todos sus permisos EN ESTA BASE (se vuelven a
--    dar abajo) y no se borra; si no existe, se crea. En los dos casos se
--    le fija LOGIN, NOSUPERUSER y la contraseña de desarrollo.
-- ---------------------------------------------------------------------
DO $$
DECLARE
    r  record;
BEGIN
    FOR r IN SELECT * FROM (VALUES ('bib_lector',        'lector2026'),
                                   ('bib_bibliotecario', 'bibliotecario2026'),
                                   ('bib_administrador', 'admin2026'),
                                   ('bib_auditor',       'auditor2026'),
                                   ('bib_autenticador',  'login2026')) AS v (rol, clave)
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.rol) THEN
            EXECUTE format('DROP OWNED BY %I', r.rol);
        ELSE
            EXECUTE format('CREATE ROLE %I', r.rol);
        END IF;
        EXECUTE format('ALTER ROLE %I LOGIN NOSUPERUSER PASSWORD %L', r.rol, r.clave);
    END LOOP;
END;
$$;

-- ---------------------------------------------------------------------
-- 2. Segunda puerta: USAGE en el esquema (la primera, CONNECT, la da
--    PUBLIC por defecto; la tercera es el privilegio de cada objeto)
-- ---------------------------------------------------------------------
GRANT USAGE ON SCHEMA biblioteca
    TO bib_lector, bib_bibliotecario, bib_administrador, bib_auditor, bib_autenticador;

-- ---------------------------------------------------------------------
-- 3. Toda rutina nace ejecutable por PUBLIC. Se quita y se da una por una.
-- ---------------------------------------------------------------------
REVOKE EXECUTE ON ALL ROUTINES IN SCHEMA biblioteca FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 4. Procedimientos del Hito 4 como ÚNICA puerta a prestamos y
--    devoluciones: SECURITY DEFINER (corren como su dueño) con search_path
--    fijo (nadie los engaña con una tabla homónima en otro esquema).
--    Los triggers que disparan sus INSERT corren también como el dueño.
--    (prestamos_de y cuenta_para_login ya nacen SECURITY DEFINER en
--    vistas.sql; se repite aquí por si alguien las recreó sin él.)
-- ---------------------------------------------------------------------
ALTER PROCEDURE registrar_prestamo(varchar, varchar, varchar, integer)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;
ALTER PROCEDURE registrar_devolucion(integer, date)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;
ALTER FUNCTION  prestamos_de(varchar)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;
ALTER FUNCTION  cuenta_para_login(varchar)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;
ALTER PROCEDURE registrar_lector(varchar, varchar, varchar, varchar, varchar, integer)
    SECURITY DEFINER SET search_path = biblioteca, pg_temp;

-- ---------------------------------------------------------------------
-- 5. Fila "lector": ve el catálogo y su propio historial. Nada más.
--    No ve tablas, ni otros lectores, ni puede prestar.
-- ---------------------------------------------------------------------
GRANT SELECT  ON catalogo TO bib_lector;
GRANT EXECUTE ON FUNCTION prestamos_de(varchar) TO bib_lector;

-- ---------------------------------------------------------------------
-- 6. Fila "bibliotecario": gestiona el catálogo (sin DELETE: la baja es
--    libros.estado = 'baja'), consulta préstamos y devoluciones, y presta
--    y recibe SOLO con los procedimientos (no tiene INSERT en prestamos
--    ni devoluciones). Ve a los usuarios sin el hash y edita sus datos de
--    contacto y su estado (activar, suspender). Registra lectores SOLO con
--    el procedimiento registrar_lector (no tiene INSERT sobre usuarios:
--    no puede crear cuentas de otros perfiles).
-- ---------------------------------------------------------------------
GRANT SELECT, INSERT ON categorias, autores TO bib_bibliotecario;
GRANT UPDATE (nombre)  ON categorias, autores TO bib_bibliotecario;

GRANT SELECT, INSERT ON libros TO bib_bibliotecario;
GRANT UPDATE (titulo, isbn, anio_publicacion, editorial, estado, categoria_id)
    ON libros TO bib_bibliotecario;

-- libro_autor es una tabla de enlace: corregir el autor de un libro es
-- borrar un enlace y crear otro (no borra libros ni autores).
GRANT SELECT, INSERT, DELETE ON libro_autor TO bib_bibliotecario;

-- Ejemplares: dar de alta copias y marcarlas perdidas o de baja.
-- (Podría poner 'prestado' a mano; la vista ejemplares_descuadre lo detecta.)
GRANT SELECT, INSERT ON ejemplares TO bib_bibliotecario;
GRANT UPDATE (codigo_inventario, estado) ON ejemplares TO bib_bibliotecario;

GRANT SELECT ON prestamos, devoluciones, catalogo, ejemplares_descuadre
    TO bib_bibliotecario;

GRANT SELECT (id_usuario, documento, nombre, correo, telefono, username, rol, estado)
    ON usuarios TO bib_bibliotecario;
GRANT UPDATE (nombre, correo, telefono, estado) ON usuarios TO bib_bibliotecario;

GRANT EXECUTE ON PROCEDURE registrar_prestamo(varchar, varchar, varchar, integer),
                           registrar_devolucion(integer, date),
                           registrar_lector(varchar, varchar, varchar, varchar, varchar, integer)
    TO bib_bibliotecario;
GRANT EXECUTE ON FUNCTION prestamos_de(varchar),
                          lector_en_mora(integer),
                          prestamos_abiertos(integer),
                          ejemplar_disponible(integer)
    TO bib_bibliotecario;

-- ---------------------------------------------------------------------
-- 7. Fila "administrador": crea cuentas de CUALQUIER perfil (alguien
--    tiene que crear la del bibliotecario), cambia contraseñas, perfil y
--    estado. Permisos por columna: escribe un hash nuevo, pero no puede
--    LEER los existentes. No toca libros, préstamos ni reportes.
-- ---------------------------------------------------------------------
GRANT SELECT (id_usuario, documento, nombre, correo, telefono, username, rol, estado)
    ON usuarios TO bib_administrador;
GRANT INSERT (documento, nombre, correo, telefono, username, password_hash, rol, estado)
    ON usuarios TO bib_administrador;
GRANT UPDATE (password_hash, rol, estado)
    ON usuarios TO bib_administrador;

-- ---------------------------------------------------------------------
-- 8. Fila "auditor": solo los 4 reportes (vistas: se consultan con los
--    permisos de su dueño) y la bitácora de préstamos, que no tiene datos
--    de personas. No lee ninguna tabla del modelo ni modifica nada.
-- ---------------------------------------------------------------------
GRANT SELECT ON reporte_top_libros, reporte_mas_lectores,
                reporte_morosos, reporte_prestamos_mora,
                prestamo_auditoria
    TO bib_auditor;

-- ---------------------------------------------------------------------
-- 9. Fila "autenticador" (no es un perfil: es el rol con el que la API
--    verifica el login antes de saber quién es la persona).
-- ---------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION cuenta_para_login(varchar) TO bib_autenticador;

-- ---------------------------------------------------------------------
-- Resumen: qué puede hacer cada rol sobre cada tabla o vista
-- (los permisos por columna salen en information_schema.column_privileges)
-- ---------------------------------------------------------------------
SELECT grantee AS rol, table_name AS objeto,
       string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privilegios
FROM   information_schema.role_table_grants
WHERE  table_schema = 'biblioteca' AND grantee LIKE 'bib_%'
GROUP BY grantee, table_name
ORDER BY grantee, table_name;
