// Recurso /cuentas: cuentas del personal (administrador).
//
// El administrador crea cuentas de bibliotecario, auditor y administrador
// (los lectores los registra el bibliotecario en /lectores). Su rol de la
// base tiene permisos por columna sobre usuarios: puede ESCRIBIR un hash
// nuevo, pero no LEER los existentes. Por eso ninguna consulta de este
// archivo nombra password_hash fuera de un INSERT o un SET.
//
// La contraseña llega en claro por HTTP (en producción, sobre HTTPS), se
// convierte en hash bcrypt aquí y solo el hash llega a la base.
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasCuentas = Router();

const PERFILES_PERSONAL = ['bibliotecario', 'auditor', 'administrador'];
const COLUMNAS = 'id_usuario, documento, nombre, correo, telefono, username AS usuario, rol AS perfil, estado';

/**
 * @openapi
 * /cuentas:
 *   get:
 *     tags: [Cuentas]
 *     summary: Listar cuentas (sin hashes)
 *     description: Solo administrador.
 *     parameters:
 *       - in: query
 *         name: perfil
 *         schema: { type: string, enum: [lector, bibliotecario, administrador, auditor] }
 *     responses:
 *       200:
 *         description: Lista de cuentas
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items: { $ref: '#/components/schemas/Cuenta' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 */
rutasCuentas.get('/cuentas', requiere('administrador'), async (req, res) => {
  const perfil = req.query.perfil ?? null;
  const { rows } = await req.db.query(
    `SELECT ${COLUMNAS} FROM usuarios
     WHERE  $1::varchar IS NULL OR rol = $1
     ORDER BY rol, username`,
    [perfil]);
  res.json(rows);
});

/**
 * @openapi
 * /cuentas:
 *   post:
 *     tags: [Cuentas]
 *     summary: Crear una cuenta de bibliotecario, auditor o administrador
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CuentaNueva' }
 *     responses:
 *       201:
 *         description: Cuenta creada (la respuesta no incluye el hash)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Cuenta' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasCuentas.post('/cuentas', requiere('administrador'), async (req, res) => {
  const { documento, nombre, correo, telefono, usuario, contrasena, perfil } = req.body ?? {};
  if (!PERFILES_PERSONAL.includes(perfil)) {
    return res.status(400).json({
      error: 'perfil debe ser bibliotecario, auditor o administrador (los lectores se registran en /lectores)',
    });
  }
  if (typeof contrasena !== 'string' || contrasena.length < 8) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  }
  const hash = await bcrypt.hash(contrasena, 10);   // 10 = costo; el salt va dentro del hash
  const { rows } = await req.db.query(
    `INSERT INTO usuarios (documento, nombre, correo, telefono, username, password_hash, rol, estado)
     VALUES ($1, $2, lower($3), $4, $5, $6, $7, 'activo')
     RETURNING ${COLUMNAS}`,
    [documento, nombre, correo, telefono ?? null, usuario, hash, perfil]);
  res.status(201).location(`/cuentas/${rows[0].id_usuario}`).json(rows[0]);
});

/**
 * @openapi
 * /cuentas/{id}:
 *   patch:
 *     tags: [Cuentas]
 *     summary: Cambiar estado, perfil o contraseña de una cuenta
 *     description: >
 *       Se envía solo lo que cambia. Desactivar una cuenta (estado inactivo)
 *       impide el login; no se borra. El administrador no puede desactivar ni
 *       cambiarle el perfil a su propia cuenta (409).
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer }, example: 21 }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CuentaCambios' }
 *     responses:
 *       200:
 *         description: Cuenta actualizada
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Cuenta' }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 *       409: { $ref: '#/components/responses/Conflicto' }
 */
rutasCuentas.patch('/cuentas/:id', requiere('administrador'), async (req, res) => {
  const { estado, perfil, contrasena } = req.body ?? {};
  // Solo columnas de esta lista llegan al SET; los valores van como parámetros
  const cambios = [];
  const valores = [req.params.id];
  if (estado !== undefined) {
    if (!['activo', 'inactivo', 'suspendido'].includes(estado)) {
      return res.status(400).json({ error: 'estado debe ser activo, suspendido o inactivo' });
    }
    valores.push(estado); cambios.push(`estado = $${valores.length}`);
  }
  if (perfil !== undefined) {
    if (!['lector', ...PERFILES_PERSONAL].includes(perfil)) {
      return res.status(400).json({ error: 'perfil no válido' });
    }
    valores.push(perfil); cambios.push(`rol = $${valores.length}`);
  }
  if (contrasena !== undefined) {
    if (typeof contrasena !== 'string' || contrasena.length < 8) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
    }
    valores.push(await bcrypt.hash(contrasena, 10)); cambios.push(`password_hash = $${valores.length}`);
  }
  if (cambios.length === 0) {
    return res.status(400).json({ error: 'Envíe al menos uno de: estado, perfil, contrasena' });
  }
  if (Number(req.params.id) === req.sesion.id_usuario &&
      ((estado && estado !== 'activo') || (perfil && perfil !== 'administrador'))) {
    return res.status(409).json({ error: 'No puede desactivar ni cambiar el perfil de su propia cuenta' });
  }
  const { rows } = await req.db.query(
    `UPDATE usuarios SET ${cambios.join(', ')} WHERE id_usuario = $1 RETURNING ${COLUMNAS}`,
    valores);
  if (rows.length === 0) return res.status(404).json({ error: 'No existe una cuenta con ese id' });
  res.json(rows[0]);
});
