// Login y control de acceso por perfil.
//
// Sesión simple (el proyecto no exige JWT ni OAuth): al iniciar sesión se
// entrega un token al azar, que se guarda en memoria junto con el perfil.
// El cliente lo manda en cada petición: "Authorization: Bearer <token>".
// Si el servidor se reinicia, las sesiones se pierden y hay que volver a entrar.
//
// El login usa el pool del rol bib_autenticador, cuyo único permiso es
// ejecutar cuenta_para_login (SECURITY DEFINER): ningún perfil puede leer la
// columna password_hash, y la API la recibe solo para la cuenta que intenta entrar.
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { pools } from './db.js';

const sesiones = new Map();   // token → { id_usuario, usuario, perfil, documento }

export const rutasAuth = Router();

/**
 * @openapi
 * /login:
 *   post:
 *     tags: [Sesión]
 *     summary: Iniciar sesión
 *     description: >
 *       Verifica usuario y contraseña contra el hash bcrypt guardado y devuelve
 *       un token. Solo entran cuentas activas.
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [usuario, contrasena]
 *             properties:
 *               usuario: { type: string, example: biblio_prueba }
 *               contrasena: { type: string, example: '9000000001' }
 *     responses:
 *       200:
 *         description: Sesión iniciada
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 token: { type: string }
 *                 perfil: { type: string, enum: [lector, bibliotecario, administrador, auditor] }
 *                 documento: { type: string }
 *       400: { $ref: '#/components/responses/Invalido' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 */
rutasAuth.post('/login', async (req, res) => {
  const { usuario, contrasena } = req.body ?? {};
  if (typeof usuario !== 'string' || typeof contrasena !== 'string') {
    return res.status(400).json({ error: 'Se requieren usuario y contrasena' });
  }
  const { rows } = await pools.autenticador.query(
    'SELECT id_usuario, documento, password_hash, rol FROM cuenta_para_login($1)', [usuario]);

  // Mismo mensaje si el usuario no existe, está inactivo o la contraseña no
  // coincide: así no se le dice a un atacante qué usuarios existen.
  const cuenta = rows[0];
  if (!cuenta || !(await bcrypt.compare(contrasena, cuenta.password_hash))) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }

  const token = randomUUID();
  sesiones.set(token, {
    id_usuario: cuenta.id_usuario,
    usuario,
    perfil: cuenta.rol,
    documento: cuenta.documento,
  });
  res.json({ token, perfil: cuenta.rol, documento: cuenta.documento });
});

/**
 * @openapi
 * /logout:
 *   post:
 *     tags: [Sesión]
 *     summary: Cerrar sesión
 *     responses:
 *       204: { description: Sesión cerrada }
 */
rutasAuth.post('/logout', (req, res) => {
  sesiones.delete(tokenDe(req));
  res.status(204).end();
});

/**
 * @openapi
 * /sesion:
 *   get:
 *     tags: [Sesión]
 *     summary: Quién inició sesión
 *     description: Útil para la GUI (mostrar u ocultar botones según el perfil).
 *     responses:
 *       200: { description: 'Usuario, perfil y documento de la sesión' }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 */
rutasAuth.get('/sesion', (req, res) => {
  const sesion = sesiones.get(tokenDe(req));
  if (!sesion) {
    return res.status(401).json({ error: 'Debe iniciar sesión' });
  }
  res.json({ usuario: sesion.usuario, perfil: sesion.perfil, documento: sesion.documento });
});

function tokenDe(req) {
  const [tipo, token] = (req.get('Authorization') ?? '').split(' ');
  return tipo === 'Bearer' ? token : undefined;
}

// Middleware: deja pasar solo a los perfiles indicados, y deja en req.db el
// pool del perfil. Así cada consulta de la ruta corre con el rol de
// PostgreSQL de quien está conectado, y si la ruta se equivoca, la base dice
// "permission denied" (403) en vez de obedecer.
export function requiere(...perfiles) {
  return (req, res, next) => {
    const sesion = sesiones.get(tokenDe(req));
    if (!sesion) {
      return res.status(401).json({ error: 'Debe iniciar sesión' });
    }
    if (!perfiles.includes(sesion.perfil)) {
      return res.status(403).json({ error: `El perfil ${sesion.perfil} no puede hacer esta operación` });
    }
    req.sesion = sesion;
    req.db = pools[sesion.perfil];
    next();
  };
}
