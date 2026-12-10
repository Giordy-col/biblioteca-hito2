// Recurso /lectores: gestión de lectores (bibliotecario).
//
// En este proyecto los lectores son filas de "usuarios" con rol = 'lector'.
// El bibliotecario NO tiene INSERT sobre usuarios: registra lectores solo con
// el procedimiento registrar_lector (SECURITY DEFINER), que deja el rol fijo
// en 'lector'. Así no puede crear cuentas de bibliotecario ni de administrador.
// Tampoco puede leer password_hash: las consultas nombran las columnas.
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasLectores = Router();

const DOCUMENTO = /^[0-9]{6,15}$/;
const COLUMNAS = `id_usuario, documento, nombre, correo, telefono, estado,
                  lector_en_mora(id_usuario) AS en_mora,
                  prestamos_abiertos(id_usuario) AS prestamos_abiertos`;

/**
 * @openapi
 * /lectores:
 *   get:
 *     tags: [Lectores]
 *     summary: Listar lectores, con mora y préstamos abiertos
 *     description: Solo bibliotecario.
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Texto a buscar en el nombre o el documento
 *     responses:
 *       200:
 *         description: Lista de lectores
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Lector' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasLectores.get('/lectores', requiere('bibliotecario'), async (req, res) => {
  const q = req.query.q ?? '';
  const { rows } = await req.db.query(
    `SELECT ${COLUMNAS} FROM usuarios
     WHERE  rol = 'lector' AND (nombre ILIKE '%' || $1 || '%' OR documento LIKE $1 || '%')
     ORDER BY nombre`,
    [q]);
  res.json(rows);
});

/**
 * @openapi
 * /lectores/{documento}:
 *   get:
 *     tags: [Lectores]
 *     summary: Consultar un lector
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     responses:
 *       200:
 *         description: El lector
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Lector' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLectores.get('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query(
    `SELECT ${COLUMNAS} FROM usuarios WHERE rol = 'lector' AND documento = $1`,
    [req.params.documento]);
  if (rows.length === 0) return res.status(404).json({ error: 'No existe un lector con ese documento' });
  res.json(rows[0]);
});

/**
 * @openapi
 * /lectores:
 *   post:
 *     tags: [Lectores]
 *     summary: Registrar un lector
 *     description: >
 *       Crea la cuenta del lector con el procedimiento registrar_lector. Su
 *       usuario para el login es el documento. La contraseña se convierte en
 *       hash bcrypt aquí, en la API: a la base solo llega el hash. Si no se
 *       envía contraseña, la inicial es el documento (igual que la carga CSV
 *       del Hito 2). Solo bibliotecario.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LectorNuevo' }
 *     responses:
 *       201:
 *         description: Lector creado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Lector' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasLectores.post('/lectores', requiere('bibliotecario'), async (req, res) => {
  const { documento, nombre, correo, telefono, contrasena } = req.body ?? {};
  if (typeof documento !== 'string' || !DOCUMENTO.test(documento)) {
    return res.status(400).json({ error: 'El documento debe tener entre 6 y 15 dígitos' });
  }
  if (contrasena !== undefined && (typeof contrasena !== 'string' || contrasena.length < 8)) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  }
  const hash = await bcrypt.hash(contrasena ?? documento, 10);   // el salt va dentro del hash
  await req.db.query('CALL registrar_lector($1, $2, $3, $4, $5)',
    [documento, nombre, correo, telefono ?? null, hash]);
  const { rows } = await req.db.query(
    `SELECT ${COLUMNAS} FROM usuarios WHERE documento = $1`, [documento]);
  res.status(201).location(`/lectores/${documento}`).json(rows[0]);
});

/**
 * @openapi
 * /lectores/{documento}:
 *   put:
 *     tags: [Lectores]
 *     summary: Modificar los datos de un lector
 *     description: Reemplaza nombre, correo y teléfono. Solo bibliotecario.
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LectorCambios' }
 *     responses:
 *       200:
 *         description: Lector modificado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Lector' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 *   patch:
 *     tags: [Lectores]
 *     summary: Cambiar el estado de un lector (activar, suspender, inactivar)
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [estado]
 *             properties:
 *               estado: { type: string, enum: [activo, suspendido, inactivo], example: suspendido }
 *     responses:
 *       200:
 *         description: Estado cambiado
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Lector' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *   delete:
 *     tags: [Lectores]
 *     summary: Dar de baja un lector
 *     description: >
 *       No borra la fila (se perdería su historial): pone estado = 'inactivo'.
 *       Un lector inactivo no puede entrar ni recibir préstamos.
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     responses:
 *       204: { description: Lector dado de baja }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasLectores.put('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { nombre, correo, telefono } = req.body ?? {};
  const { rows } = await req.db.query(
    `UPDATE usuarios SET nombre = $2, correo = lower($3), telefono = $4
     WHERE  documento = $1 AND rol = 'lector'
     RETURNING ${COLUMNAS}`,
    [req.params.documento, nombre, correo, telefono ?? null]);
  if (rows.length === 0) return res.status(404).json({ error: 'No existe un lector con ese documento' });
  res.json(rows[0]);
});

rutasLectores.patch('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { estado } = req.body ?? {};
  if (!['activo', 'suspendido', 'inactivo'].includes(estado)) {
    return res.status(400).json({ error: 'estado debe ser activo, suspendido o inactivo' });
  }
  const { rows } = await req.db.query(
    `UPDATE usuarios SET estado = $2 WHERE documento = $1 AND rol = 'lector'
     RETURNING ${COLUMNAS}`,
    [req.params.documento, estado]);
  if (rows.length === 0) return res.status(404).json({ error: 'No existe un lector con ese documento' });
  res.json(rows[0]);
});

rutasLectores.delete('/lectores/:documento', requiere('bibliotecario'), async (req, res) => {
  const { rowCount } = await req.db.query(
    `UPDATE usuarios SET estado = 'inactivo'
     WHERE  documento = $1 AND rol = 'lector' AND estado <> 'inactivo'`,
    [req.params.documento]);
  if (rowCount === 0) return res.status(404).json({ error: 'No existe un lector activo con ese documento' });
  res.status(204).end();
});

/**
 * @openapi
 * /lectores/{documento}/prestamos:
 *   get:
 *     tags: [Lectores]
 *     summary: Historial de préstamos de un lector
 *     description: >
 *       Solo bibliotecario. El lector ve el suyo en GET /mis-prestamos, sin
 *       pasar el documento en la URL.
 *     parameters:
 *       - $ref: '#/components/parameters/Documento'
 *     responses:
 *       200:
 *         description: Préstamos del lector, del más reciente al más antiguo
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Historial' }
 */
rutasLectores.get('/lectores/:documento/prestamos', requiere('bibliotecario'), async (req, res) => {
  const { rows } = await req.db.query('SELECT * FROM prestamos_de($1)', [req.params.documento]);
  res.json(rows);
});
