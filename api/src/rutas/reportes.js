// Recurso /reportes: los cuatro reportes del Hito 2, solo para el auditor.
//
// Cada reporte es una VISTA (reportes.sql / vistas.sql). El auditor tiene
// SELECT sobre las vistas y sobre ninguna tabla: las vistas se consultan con
// los permisos de su dueño.
//
// El nombre de una vista no se puede pasar como parámetro $1 (los parámetros
// son valores, no nombres). Por eso sale de esta LISTA BLANCA: lo que manda el
// cliente solo sirve como llave para buscarlo, nunca llega al SQL.
import { Router } from 'express';
import { requiere } from '../auth.js';

export const rutasReportes = Router();

const reportes = {
  'top-libros':      'reporte_top_libros',      // los 20 libros más prestados
  'mas-lectores':    'reporte_mas_lectores',    // el o los lectores que más han leído
  'morosos':         'reporte_morosos',         // lectores en mora, una vez cada uno
  'prestamos-mora':  'reporte_prestamos_mora',  // préstamos en mora (notificación)
};

/**
 * @openapi
 * /reportes:
 *   get:
 *     tags: [Reportes]
 *     summary: Lista de reportes disponibles
 *     description: Solo auditor.
 *     responses:
 *       200:
 *         description: Nombres de los reportes
 *         content:
 *           application/json:
 *             schema: { type: array, items: { type: string } }
 */
rutasReportes.get('/reportes', requiere('auditor'), (req, res) => {
  res.json(Object.keys(reportes));
});

/**
 * @openapi
 * /reportes/{nombre}:
 *   get:
 *     tags: [Reportes]
 *     summary: Consultar un reporte
 *     description: >
 *       Solo auditor. top-libros (20 más prestados, con empates),
 *       mas-lectores (quienes más libros han devuelto), morosos (lectores con
 *       préstamos vencidos) y prestamos-mora (cada préstamo vencido, con
 *       correo y teléfono para notificar).
 *     parameters:
 *       - in: path
 *         name: nombre
 *         required: true
 *         schema:
 *           type: string
 *           enum: [top-libros, mas-lectores, morosos, prestamos-mora]
 *         example: morosos
 *     responses:
 *       200: { description: Filas del reporte }
 *       401: { $ref: '#/components/responses/NoAutenticado' }
 *       403: { $ref: '#/components/responses/Prohibido' }
 *       404: { $ref: '#/components/responses/NoEncontrado' }
 */
rutasReportes.get('/reportes/:nombre', requiere('auditor'), async (req, res) => {
  const vista = Object.hasOwn(reportes, req.params.nombre) ? reportes[req.params.nombre] : undefined;
  if (!vista) {
    return res.status(404).json({ error: `No existe el reporte ${req.params.nombre}` });
  }
  const { rows } = await req.db.query(`SELECT * FROM ${vista}`);
  res.json(rows);
});
