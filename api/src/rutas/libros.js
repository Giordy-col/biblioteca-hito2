// Recurso /libros (y sus ejemplares): catálogo para lector y bibliotecario,
// gestión solo para el bibliotecario.
//
// Regla de oro: los datos que llegan del cliente NUNCA se pegan dentro del
// texto del SQL. Van como parámetros ($1, $2, ...) en el segundo argumento de
// query(); PostgreSQL los trata siempre como valores, nunca como código.
import { Router } from 'express';
import { requiere } from '../auth.js';
import { enTransaccion } from '../db.js';

export const rutasLibros = Router();

const ISBN = /^[0-9]{13}$/;

// El libro completo, tal como lo ve el bibliotecario (incluye los dados de baja)
const SQL_LIBRO = `
  SELECT l.id_libro, l.isbn, l.titulo, l.anio_publicacion, l.editorial, l.estado,
         c.nombre AS categoria,
         (SELECT string_agg(a.nombre, ', ' ORDER BY a.nombre)
          FROM libro_autor la JOIN autores a ON a.id_autor = la.autor_id
          WHERE la.libro_id = l.id_libro) AS autores,
         (SELECT count(*) FROM ejemplares e WHERE e.libro_id = l.id_libro) AS ejemplares,
         (SELECT count(*) FROM ejemplares e
          WHERE e.libro_id = l.id_libro AND e.estado = 'disponible') AS disponibles
  FROM   libros l JOIN categorias c ON c.id_categoria = l.categoria_id
  WHERE  l.isbn = $1`;

// Busca la categoría por nombre y la crea si no existe; devuelve su id
async function idCategoria(db, nombre) {
  await db.query('INSERT INTO categorias (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING', [nombre]);
  const { rows } = await db.query('SELECT id_categoria FROM categorias WHERE nombre = $1', [nombre]);
  return rows[0].id_categoria;
}

// Enlaza el libro con sus autores (crea los autores que no existan)
async function enlazarAutores(db, idLibro, autores) {
  for (const nombre of autores) {
    await db.query('INSERT INTO autores (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING', [nombre]);
    await db.query(
      `INSERT INTO libro_autor (libro_id, autor_id)
       SELECT $1, id_autor FROM autores WHERE nombre = $2`, [idLibro, nombre]);
  }
}

function validarLibro(body, { conIsbn }) {
  const { isbn, titulo, categoria, autores } = body ?? {};
  if (conIsbn && (typeof isbn !== 'string' || !ISBN.test(isbn))) {
    return 'El ISBN debe tener 13 dígitos';
  }
  if (typeof titulo !== 'string' || titulo.trim() === '') return 'Falta el título';
  if (typeof categoria !== 'string' || categoria.trim() === '') return 'Falta la categoría';
  if (autores !== undefined &&
      (!Array.isArray(autores) || autores.length === 0 ||
       autores.some((a) => typeof a !== 'string' || a.trim() === ''))) {
    return 'autores debe ser una lista con al menos un nombre';
  }
  return null;
}

/**
 * @openapi
 * /libros:
 *   get:
 *     tags: [Libros]
 *     summary: Consultar el catálogo
 *     description: >
 *       Libros que no están de baja, con autores, ejemplares y disponibles
 *       (vista catalogo). Perfiles lector y bibliotecario.
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Texto a buscar en el título, los autores o el ISBN
 *         example: márquez
 *     responses:
 *       200:
 *         description: Lista de libros
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/LibroCatalogo' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasLibros.get('/libros', requiere('lector', 'bibliotecario'), async (req, res) => {
  const q = req.query.q ?? '';
  const { rows } = await req.db.query(
    `SELECT * FROM catalogo
     WHERE  titulo ILIKE '%' || $1 || '%' OR autores ILIKE '%' || $1 || '%' OR isbn = $1
     ORDER BY titulo`,
    [q]);
  res.json(rows);
});

/**
 * @openapi
 * /libros/{isbn}:
 *   get:
 *     tags: [Libros]
 *     summary: Consultar un libro del catálogo
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     responses:
 *       200:
 *         description: El libro
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LibroCatalogo' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.get('/libros/:isbn', requiere('lector', 'bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM catalogo WHERE isbn = $1', [req.params.isbn]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No existe un libro activo con ese ISBN' });
  }
  res.json(rows[0]);
});

/**
 * @openapi
 * /libros:
 *   post:
 *     tags: [Libros]
 *     summary: Registrar un libro con sus ejemplares
 *     description: >
 *       Crea el libro, su categoría y sus autores si no existen, y n ejemplares
 *       con código ISBN-001, ISBN-002, ... Todo en una transacción: si algo
 *       falla, no queda nada a medias. Solo bibliotecario.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LibroNuevo' }
 *     responses:
 *       201:
 *         description: Libro creado
 *         headers:
 *           Location: { schema: { type: string }, description: URL del libro creado }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Libro' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLibros.post('/libros', requiere('bibliotecario'), async (req, res) => {
  const problema = validarLibro(req.body, { conIsbn: true });
  if (problema) return res.status(400).json({ error: problema });
  const { isbn, titulo, anio_publicacion, editorial, categoria, autores, ejemplares = 1 } = req.body;
  if (!autores) return res.status(400).json({ error: 'Falta la lista de autores' });
  if (!Number.isInteger(ejemplares) || ejemplares < 0 || ejemplares > 100) {
    return res.status(400).json({ error: 'ejemplares debe ser un entero entre 0 y 100' });
  }

  const libro = await enTransaccion(req.db, async (db) => {
    const categoriaId = await idCategoria(db, categoria.trim());
    const { rows: [{ id_libro }] } = await db.query(
      `INSERT INTO libros (titulo, isbn, anio_publicacion, editorial, estado, categoria_id)
       VALUES ($1, $2, $3, $4, 'disponible', $5)
       RETURNING id_libro`,
      [titulo.trim(), isbn, anio_publicacion ?? null, editorial ?? null, categoriaId]);
    await enlazarAutores(db, id_libro, autores.map((a) => a.trim()));
    await db.query(
      `INSERT INTO ejemplares (codigo_inventario, estado, libro_id)
       SELECT $1 || '-' || lpad(n::text, 3, '0'), 'disponible', $2
       FROM   generate_series(1, $3::integer) AS n`,
      [isbn, id_libro, ejemplares]);
    const { rows } = await db.query(SQL_LIBRO, [isbn]);
    return rows[0];
  });
  res.status(201).location(`/libros/${isbn}`).json(libro);
});

/**
 * @openapi
 * /libros/{isbn}:
 *   put:
 *     tags: [Libros]
 *     summary: Modificar un libro
 *     description: >
 *       Reemplaza título, año, editorial y categoría. Si se envía autores,
 *       reemplaza también la lista de autores. Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LibroCambios' }
 *     responses:
 *       200:
 *         description: Libro modificado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Libro' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.put('/libros/:isbn', requiere('bibliotecario'), async (req, res) => {
  const problema = validarLibro(req.body, { conIsbn: false });
  if (problema) return res.status(400).json({ error: problema });
  const { titulo, anio_publicacion, editorial, categoria, autores } = req.body;

  const libro = await enTransaccion(req.db, async (db) => {
    const categoriaId = await idCategoria(db, categoria.trim());
    const { rows } = await db.query(
      `UPDATE libros SET titulo = $2, anio_publicacion = $3, editorial = $4, categoria_id = $5
       WHERE  isbn = $1
       RETURNING id_libro`,
      [req.params.isbn, titulo.trim(), anio_publicacion ?? null, editorial ?? null, categoriaId]);
    if (rows.length === 0) return null;
    if (autores) {
      await db.query('DELETE FROM libro_autor WHERE libro_id = $1', [rows[0].id_libro]);
      await enlazarAutores(db, rows[0].id_libro, autores.map((a) => a.trim()));
    }
    return (await db.query(SQL_LIBRO, [req.params.isbn])).rows[0];
  });
  if (!libro) return res.status(404).json({ error: 'No existe un libro con ese ISBN' });
  res.json(libro);
});

/**
 * @openapi
 * /libros/{isbn}:
 *   delete:
 *     tags: [Libros]
 *     summary: Dar de baja un libro
 *     description: >
 *       No borra la fila: pone estado = 'baja', para conservar el historial de
 *       préstamos. El rol del bibliotecario ni siquiera tiene DELETE sobre la tabla.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     responses:
 *       204: { description: Libro dado de baja }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLibros.delete('/libros/:isbn', requiere('bibliotecario'), async (req, res) => {
  const { rowCount } = await req.db.query(
    `UPDATE libros SET estado = 'baja' WHERE isbn = $1 AND estado <> 'baja'`, [req.params.isbn]);
  if (rowCount === 0) {
    return res.status(404).json({ error: 'No existe un libro activo con ese ISBN' });
  }
  res.status(204).end();
});

/**
 * @openapi
 * /libros/{isbn}/ejemplares:
 *   get:
 *     tags: [Libros]
 *     summary: Ejemplares de un libro
 *     description: Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     responses:
 *       200:
 *         description: Lista de ejemplares
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Ejemplar' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *   post:
 *     tags: [Libros]
 *     summary: Agregar ejemplares a un libro
 *     description: Crea n copias nuevas, numeradas después de las que ya hay. Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Isbn'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [cantidad]
 *             properties:
 *               cantidad: { type: integer, minimum: 1, maximum: 100, example: 2 }
 *     responses:
 *       201:
 *         description: Ejemplares creados
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Ejemplar' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLibros.get('/libros/:isbn/ejemplares', requiere('bibliotecario'), async (req, res) => {
  const { rows: libro } = await req.db.query('SELECT id_libro FROM libros WHERE isbn = $1', [req.params.isbn]);
  if (libro.length === 0) return res.status(404).json({ error: 'No existe un libro con ese ISBN' });
  const { rows } = await req.db.query(
    `SELECT id_ejemplar, codigo_inventario, estado FROM ejemplares
     WHERE libro_id = $1 ORDER BY codigo_inventario`, [libro[0].id_libro]);
  res.json(rows);
});

rutasLibros.post('/libros/:isbn/ejemplares', requiere('bibliotecario'), async (req, res) => {
  const { cantidad } = req.body ?? {};
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100) {
    return res.status(400).json({ error: 'cantidad debe ser un entero entre 1 y 100' });
  }
  const { rows: libro } = await req.db.query(
    `SELECT id_libro FROM libros WHERE isbn = $1 AND estado <> 'baja'`, [req.params.isbn]);
  if (libro.length === 0) return res.status(404).json({ error: 'No existe un libro activo con ese ISBN' });
  const { rows } = await req.db.query(
    `INSERT INTO ejemplares (codigo_inventario, estado, libro_id)
     SELECT $1 || '-' || lpad((base.n + s)::text, 3, '0'), 'disponible', $2
     FROM   (SELECT count(*) AS n FROM ejemplares WHERE libro_id = $2) AS base,
            generate_series(1, $3::integer) AS s
     RETURNING id_ejemplar, codigo_inventario, estado`,
    [req.params.isbn, libro[0].id_libro, cantidad]);
  res.status(201).json(rows);
});

/**
 * @openapi
 * /ejemplares/{codigo}:
 *   patch:
 *     tags: [Libros]
 *     summary: Marcar un ejemplar como perdido, de baja o disponible
 *     description: >
 *       El estado 'prestado' no se pone a mano: lo mantienen los triggers del
 *       Hito 4 al prestar y devolver. Un ejemplar prestado no se puede cambiar
 *       aquí (409). Solo bibliotecario.
 *     parameters:
 *       - { in: path, name: codigo, required: true, schema: { type: string }, example: 9780000000001-003 }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [estado]
 *             properties:
 *               estado: { type: string, enum: [disponible, perdido, baja], example: perdido }
 *     responses:
 *       200:
 *         description: Ejemplar actualizado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Ejemplar' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLibros.patch('/ejemplares/:codigo', requiere('bibliotecario'), async (req, res) => {
  const { estado } = req.body ?? {};
  if (!['disponible', 'perdido', 'baja'].includes(estado)) {
    return res.status(400).json({ error: 'estado debe ser disponible, perdido o baja' });
  }
  const { rows } = await req.db.query(
    `UPDATE ejemplares SET estado = $2
     WHERE  codigo_inventario = $1 AND estado <> 'prestado'
     RETURNING id_ejemplar, codigo_inventario, estado`,
    [req.params.codigo, estado]);
  if (rows.length > 0) return res.json(rows[0]);
  const { rows: existe } = await req.db.query(
    'SELECT estado FROM ejemplares WHERE codigo_inventario = $1', [req.params.codigo]);
  if (existe.length === 0) return res.status(404).json({ error: 'No existe un ejemplar con ese código' });
  res.status(409).json({ error: 'El ejemplar está prestado: primero hay que registrar la devolución' });
});
