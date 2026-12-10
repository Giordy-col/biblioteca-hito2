-- =====================================================================
-- Hito 5 · vistas.sql · Biblioteca
-- Lo que la base le muestra a cada perfil SIN darle acceso a las tablas:
--   * los 4 reportes del Hito 2 como vistas (copia exacta de reportes.sql,
--     sin los SELECT de prueba): el auditor lee las vistas, no las tablas
--   * catalogo: lo que ve el lector (libros activos con autores y
--     ejemplares disponibles), sin columnas internas
--   * prestamos_de(documento): el historial de UN lector
--   * cuenta_para_login(username): el hash y el perfil de una cuenta activa,
--     para que la API verifique la contraseña sin que ningún perfil pueda
--     leer la columna password_hash
-- Las dos funciones son SECURITY DEFINER: corren con los permisos de su
-- dueño, así que quien las llama no necesita SELECT sobre las tablas.
--
-- Uso:
--   docker compose exec postgres psql -U curso -d curso -f /scripts/vistas.sql
-- Se puede correr varias veces (CREATE OR REPLACE). Una copia idéntica está
-- en postgres/init/03_vistas.sql. Después de correrlo, volver a correr
-- roles.sql (CREATE OR REPLACE FUNCTION no conserva SECURITY DEFINER si se
-- cambia la definición).
-- =====================================================================

\set ON_ERROR_STOP on
SET search_path TO biblioteca, public;

-- ---------------------------------------------------------------------
-- Los 4 reportes (definición idéntica a reportes.sql; ver ahí las
-- decisiones de cada uno)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW reporte_top_libros AS
SELECT puesto, titulo, isbn, prestamos
FROM (
    SELECT l.titulo,
           l.isbn,
           count(p.id_prestamo)                              AS prestamos,
           rank() OVER (ORDER BY count(p.id_prestamo) DESC)  AS puesto
    FROM libros l
    LEFT JOIN ejemplares e ON e.libro_id    = l.id_libro
    LEFT JOIN prestamos  p ON p.ejemplar_id = e.id_ejemplar
    GROUP BY l.id_libro, l.titulo, l.isbn
) t
WHERE puesto <= 20
ORDER BY puesto, titulo;
CREATE OR REPLACE VIEW reporte_mas_lectores AS
WITH leidos AS (
    SELECT u.id_usuario, u.documento, u.nombre,
           count(DISTINCT e.libro_id) AS libros_leidos
    FROM usuarios u
    JOIN prestamos    p  ON p.lector_id    = u.id_usuario
    JOIN devoluciones dv ON dv.prestamo_id = p.id_prestamo
    JOIN ejemplares   e  ON e.id_ejemplar  = p.ejemplar_id
    GROUP BY u.id_usuario, u.documento, u.nombre
)
SELECT documento, nombre, libros_leidos
FROM leidos
WHERE libros_leidos = (SELECT max(libros_leidos) FROM leidos)
ORDER BY nombre;
CREATE OR REPLACE VIEW reporte_morosos AS
SELECT u.documento, u.nombre, u.correo, u.telefono,
       count(*) AS prestamos_en_mora
FROM usuarios u
JOIN prestamos p ON p.lector_id = u.id_usuario
WHERE p.fecha_esperada < CURRENT_DATE
  AND NOT EXISTS (SELECT 1 FROM devoluciones dv
                  WHERE dv.prestamo_id = p.id_prestamo)
GROUP BY u.id_usuario, u.documento, u.nombre, u.correo, u.telefono
ORDER BY u.nombre;
CREATE OR REPLACE VIEW reporte_prestamos_mora AS
SELECT p.id_prestamo,
       u.nombre                         AS lector,
       u.correo,
       u.telefono,
       l.titulo,
       e.codigo_inventario,
       p.fecha_prestamo,
       p.fecha_esperada,
       CURRENT_DATE - p.fecha_esperada  AS dias_mora
FROM prestamos p
JOIN usuarios   u ON u.id_usuario  = p.lector_id
JOIN ejemplares e ON e.id_ejemplar = p.ejemplar_id
JOIN libros     l ON l.id_libro    = e.libro_id
WHERE p.fecha_esperada < CURRENT_DATE
  AND NOT EXISTS (SELECT 1 FROM devoluciones dv
                  WHERE dv.prestamo_id = p.id_prestamo)
ORDER BY dias_mora DESC, u.nombre;

-- ---------------------------------------------------------------------
-- Catálogo para el lector: libros que no están de baja, con autores,
-- categoría y cuántos ejemplares hay disponibles. Sin estados internos.
-- "disponibles" usa ejemplares.estado, que mantienen los triggers (R5).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW catalogo AS
SELECT l.id_libro,
       l.titulo,
       l.isbn,
       l.anio_publicacion,
       l.editorial,
       c.nombre AS categoria,
       (SELECT string_agg(a.nombre, ', ' ORDER BY a.nombre)
        FROM   libro_autor la JOIN autores a ON a.id_autor = la.autor_id
        WHERE  la.libro_id = l.id_libro)                       AS autores,
       (SELECT count(*) FROM ejemplares e
        WHERE  e.libro_id = l.id_libro)::integer                AS ejemplares,
       (SELECT count(*) FROM ejemplares e
        WHERE  e.libro_id = l.id_libro
          AND  e.estado = 'disponible')::integer                AS disponibles
FROM   libros l
JOIN   categorias c ON c.id_categoria = l.categoria_id
WHERE  l.estado <> 'baja';

-- ---------------------------------------------------------------------
-- Historial de un lector. La API lo llama con el documento de la SESIÓN,
-- nunca con uno que venga en la URL: la base no sabe cuál lector está
-- conectado (todos usan el mismo rol).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prestamos_de(p_documento varchar)
RETURNS TABLE (id_prestamo integer, titulo varchar, codigo_inventario varchar,
               fecha_prestamo date, fecha_esperada date,
               fecha_devolucion date, en_mora boolean)
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = biblioteca, pg_temp
AS $$
    SELECT p.id_prestamo, l.titulo, e.codigo_inventario,
           p.fecha_prestamo, p.fecha_esperada, d.fecha_devolucion,
           d.prestamo_id IS NULL AND p.fecha_esperada < CURRENT_DATE
    FROM   prestamos p
    JOIN   usuarios   u ON u.id_usuario  = p.lector_id
    JOIN   ejemplares e ON e.id_ejemplar = p.ejemplar_id
    JOIN   libros     l ON l.id_libro    = e.libro_id
    LEFT JOIN devoluciones d ON d.prestamo_id = p.id_prestamo
    WHERE  u.documento = p_documento
    ORDER BY p.fecha_prestamo DESC, p.id_prestamo DESC;
$$;

-- ---------------------------------------------------------------------
-- Login: lo único que necesita la API para verificar una contraseña.
-- Solo cuentas activas. La comparación (bcrypt.compare) la hace la API;
-- el hash es bcrypt ($2a$, generado con pgcrypto), compatible con bcryptjs.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION cuenta_para_login(p_username varchar)
RETURNS TABLE (id_usuario integer, documento varchar,
               password_hash varchar, rol varchar)
LANGUAGE sql STABLE
SECURITY DEFINER SET search_path = biblioteca, pg_temp
AS $$
    SELECT u.id_usuario, u.documento, u.password_hash, u.rol
    FROM   usuarios u
    WHERE  u.username = p_username
      AND  u.estado = 'activo';
$$;

-- ---------------------------------------------------------------------
-- (S26) Registrar un lector desde la API. Es la ÚNICA forma en que el
-- bibliotecario crea usuarios: no tiene INSERT sobre usuarios, así que no
-- puede crear cuentas de bibliotecario ni de administrador. El rol queda
-- fijo en 'lector' y el username es el documento (igual que la carga CSV
-- del Hito 2). La contraseña llega ya convertida en hash bcrypt por la API;
-- la base solo comprueba que lo parezca.
-- p_id es INOUT: el CALL devuelve el id del usuario creado.
-- ---------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE registrar_lector(
    p_documento  varchar,
    p_nombre     varchar,
    p_correo     varchar,
    p_telefono   varchar,
    p_hash       varchar,
    INOUT p_id   integer DEFAULT NULL
)
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = biblioteca, pg_temp
AS $$
BEGIN
    IF p_hash IS NULL OR p_hash NOT LIKE '$2_$%' THEN
        RAISE EXCEPTION 'La contraseña debe llegar como hash bcrypt';
    END IF;
    INSERT INTO usuarios (documento, nombre, correo, telefono, username,
                          password_hash, rol, estado)
    VALUES (p_documento, p_nombre, lower(p_correo), p_telefono, p_documento,
            p_hash, 'lector', 'activo')
    RETURNING id_usuario INTO p_id;
END;
$$;
