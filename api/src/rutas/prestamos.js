// Recurso /prestamos: el mostrador (bibliotecario) y el historial del lector.
//
// El préstamo y la devolución NO se registran con un INSERT desde aquí: se
// llama a los procedimientos del Hito 4 (registrar_prestamo,
// registrar_devolucion), que validan las reglas R1 a R4 dentro de la base y
// son la única puerta a esas tablas (el rol del bibliotecario no tiene INSERT).
// Si una regla falla, el procedimiento lanza RAISE EXCEPTION y errores.js lo
// convierte en un 422 con su mensaje. La API no repite esas reglas.
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasPrestamos = Router();

// Un préstamo con los datos que la GUI necesita para mostrarlo
const SQL_PRESTAMO = `
  SELECT p.id_prestamo, p.fecha_prestamo, p.fecha_esperada, d.fecha_devolucion,
         (d.prestamo_id IS NULL AND p.fecha_esperada < CURRENT_DATE) AS en_mora,
         e.codigo_inventario, l.titulo, l.isbn,
         u.documento AS documento_lector, u.nombre AS lector,
         b.documento AS documento_bibliotecario
  FROM   prestamos p
  JOIN   ejemplares e ON e.id_ejemplar = p.ejemplar_id
  JOIN   libros     l ON l.id_libro    = e.libro_id
  JOIN   usuarios   u ON u.id_usuario  = p.lector_id
  JOIN   usuarios   b ON b.id_usuario  = p.bibliotecario_id
  LEFT JOIN devoluciones d ON d.prestamo_id = p.id_prestamo`;

/**
 * @openapi
 * /prestamos:
 *   get:
 *     tags: [Préstamos]
 *     summary: Listar préstamos
 *     description: Solo bibliotecario.
 *     parameters:
 *       - in: query
 *         name: abiertos
 *         schema: { type: boolean }
 *         description: Si es true, solo los préstamos sin devolver
 *       - in: query
 *         name: documento
 *         schema: { type: string }
 *         description: Solo los de este lector
 *     responses:
 *       200:
 *         description: Lista de préstamos, del más reciente al más antiguo
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Prestamo' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasPrestamos.get('/prestamos', requiere('bibliotecario'), async (req, res) => {
  const soloAbiertos = req.query.abiertos === 'true';
  const documento = req.query.documento ?? null;
  const { rows } = await req.db.query(
    `${SQL_PRESTAMO}
     WHERE  (NOT $1 OR d.prestamo_id IS NULL)
       AND  ($2::varchar IS NULL OR u.documento = $2)
     ORDER BY p.id_prestamo DESC`,
    [soloAbiertos, documento]);
  res.json(rows);
});

/**
 * @openapi
 * /prestamos/{id}:
 *   get:
 *     tags: [Préstamos]
 *     summary: Consultar un préstamo
 *     parameters:
 *       - $ref: '#/components/parameters/IdPrestamo'
 *     responses:
 *       200:
 *         description: El préstamo
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasPrestamos.get('/prestamos/:id', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query(`${SQL_PRESTAMO} WHERE p.id_prestamo = $1`, [req.params.id]);
  if (rows.length === 0) return res.status(404).json({ error: 'No existe un préstamo con ese id' });
  res.json(rows[0]);
});

/**
 * @openapi
 * /prestamos:
 *   post:
 *     tags: [Préstamos]
 *     summary: Registrar un préstamo
 *     description: >
 *       Llama al procedimiento registrar_prestamo con el documento del lector,
 *       el código del ejemplar y el documento del bibliotecario que inició
 *       sesión (sale de la sesión, no del cuerpo). Responde 422 si se viola una
 *       regla: lector inexistente, inactivo o en mora (R1, R2), ya tiene 3
 *       préstamos abiertos (R3), ejemplar no disponible (R4). Solo bibliotecario.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [documento, codigo_inventario]
 *             properties:
 *               documento: { type: string, example: '1000000001' }
 *               codigo_inventario: { type: string, example: 9780000000001-001 }
 *               dias: { type: integer, default: 14, example: 14 }
 *     responses:
 *       201:
 *         description: Préstamo registrado
 *         headers:
 *           Location: { schema: { type: string }, description: URL del préstamo }
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       422: { $ref: '#/components/responses/ReglaNegocio' }
 */
rutasPrestamos.post('/prestamos', requiere('bibliotecario'), async (req, res) => {
  const { documento, codigo_inventario, dias = 14 } = req.body ?? {};
  if (typeof documento !== 'string' || typeof codigo_inventario !== 'string') {
    return res.status(400).json({ error: 'Se requieren documento y codigo_inventario' });
  }
  await req.db.query('CALL registrar_prestamo($1, $2, $3, $4)',
    [documento, codigo_inventario, req.sesion.documento, dias]);
  // El procedimiento no devuelve el id: es el préstamo abierto de ese ejemplar
  const { rows } = await req.db.query(
    `${SQL_PRESTAMO}
     WHERE  e.codigo_inventario = $1 AND d.prestamo_id IS NULL
     ORDER BY p.id_prestamo DESC LIMIT 1`,
    [codigo_inventario]);
  res.status(201).location(`/prestamos/${rows[0].id_prestamo}`).json(rows[0]);
});

/**
 * @openapi
 * /prestamos/{id}/devolucion:
 *   post:
 *     tags: [Préstamos]
 *     summary: Registrar la devolución de un préstamo
 *     description: >
 *       Llama al procedimiento registrar_devolucion; el trigger del Hito 4
 *       vuelve el ejemplar a 'disponible'. Es una acción sobre el préstamo
 *       (POST a una sub-ruta), no un PUT ni un DELETE: el préstamo es historia
 *       y no se reemplaza ni se borra. Repetirla da 422. Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/IdPrestamo'
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               fecha: { type: string, format: date, description: 'Por defecto, hoy' }
 *     responses:
 *       200:
 *         description: Préstamo devuelto
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Prestamo' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       422: { $ref: '#/components/responses/ReglaNegocio' }
 */
rutasPrestamos.post('/prestamos/:id/devolucion', requiere('bibliotecario'), async (req, res) => {
  const { fecha } = req.body ?? {};
  if (fecha === undefined) {
    await req.db.query('CALL registrar_devolucion($1)', [req.params.id]);
  } else {
    await req.db.query('CALL registrar_devolucion($1, $2)', [req.params.id, fecha]);
  }
  const { rows } = await req.db.query(`${SQL_PRESTAMO} WHERE p.id_prestamo = $1`, [req.params.id]);
  res.json(rows[0]);
});

/**
 * @openapi
 * /mis-prestamos:
 *   get:
 *     tags: [Préstamos]
 *     summary: Historial del lector que inició sesión
 *     description: >
 *       Solo lector. Usa la función prestamos_de con el documento DE LA SESIÓN,
 *       nunca uno que venga en la URL: todos los lectores usan el mismo rol de
 *       la base, así que si el documento viniera del cliente, un lector podría
 *       ver el historial de otro cambiando un número.
 *     responses:
 *       200:
 *         description: Préstamos del lector, del más reciente al más antiguo
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Historial' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasPrestamos.get('/mis-prestamos', requiere('lector'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM prestamos_de($1)', [req.sesion.documento]);
  res.json(rows);
});
