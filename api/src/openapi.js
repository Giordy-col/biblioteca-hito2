// Documentación OpenAPI 3: swagger-jsdoc arma el documento a partir de esta
// definición general y de los comentarios @openapi de cada ruta. Scalar
// (en app.js) lo muestra como una página interactiva en /docs.
import swaggerJSDoc from 'swagger-jsdoc';
import { fileURLToPath } from 'node:url';

const archivos = [
  fileURLToPath(new URL('./auth.js', import.meta.url)),
  fileURLToPath(new URL('./rutas/*.js', import.meta.url)),
];

function respuesta(descripcion) {
  return {
    description: descripcion,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  };
}

const fecha = { type: 'string', format: 'date' };

export const especificacion = swaggerJSDoc({
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'API del proyecto Biblioteca (Hito 5)',
      version: '1.0.0',
      description:
        'API REST sobre el esquema `biblioteca`. Cada perfil se conecta a PostgreSQL con su ' +
        'propio rol (`bib_lector`, `bib_bibliotecario`, `bib_administrador`, `bib_auditor`; ' +
        'el login usa `bib_autenticador`), y ninguno es superusuario.\n\n' +
        'Para probar: `POST /login` con una cuenta de prueba, copiar el token y usarlo como ' +
        'Bearer en las demás peticiones.\n\n' +
        '| Perfil | Usuario | Contraseña |\n|---|---|---|\n' +
        '| lector | `1000000001` (o cualquier documento de lector) | el mismo documento |\n' +
        '| bibliotecario | `biblio_prueba` | `9000000001` |\n' +
        '| administrador | `admin_prueba` | `admin2026` |\n' +
        '| auditor | `auditor_prueba` | `auditor2026` |',
    },
    servers: [{ url: '/' }],
    security: [{ token: [] }],
    tags: [
      { name: 'Sesión' }, { name: 'Libros' }, { name: 'Lectores' },
      { name: 'Préstamos' }, { name: 'Reportes' }, { name: 'Cuentas' },
    ],
    components: {
      securitySchemes: {
        token: { type: 'http', scheme: 'bearer' },
      },
      parameters: {
        Isbn: {
          in: 'path', name: 'isbn', required: true,
          schema: { type: 'string', pattern: '^[0-9]{13}$' }, example: '9780000000001',
        },
        Documento: {
          in: 'path', name: 'documento', required: true,
          schema: { type: 'string' }, example: '1000000001',
        },
        IdPrestamo: {
          in: 'path', name: 'id', required: true,
          schema: { type: 'integer' }, example: 17,
        },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: { error: { type: 'string' }, detalle: { type: 'string' } },
        },
        LibroCatalogo: {
          type: 'object',
          properties: {
            id_libro: { type: 'integer' },
            titulo: { type: 'string' },
            isbn: { type: 'string' },
            anio_publicacion: { type: 'integer', nullable: true },
            editorial: { type: 'string', nullable: true },
            categoria: { type: 'string' },
            autores: { type: 'string', description: 'Separados por coma' },
            ejemplares: { type: 'integer' },
            disponibles: { type: 'integer' },
          },
        },
        Libro: {
          allOf: [
            { $ref: '#/components/schemas/LibroCatalogo' },
            { type: 'object', properties: { estado: { type: 'string', enum: ['disponible', 'baja'] } } },
          ],
        },
        LibroCambios: {
          type: 'object',
          required: ['titulo', 'categoria'],
          properties: {
            titulo: { type: 'string', example: 'La vorágine' },
            anio_publicacion: { type: 'integer', nullable: true, example: 1924 },
            editorial: { type: 'string', nullable: true, example: 'Editorial Cromos' },
            categoria: { type: 'string', example: 'Novela' },
            autores: {
              type: 'array', items: { type: 'string' }, example: ['José Eustasio Rivera'],
              description: 'Opcional en PUT: si se envía, reemplaza la lista de autores',
            },
          },
        },
        LibroNuevo: {
          allOf: [
            { $ref: '#/components/schemas/LibroCambios' },
            {
              type: 'object',
              required: ['isbn', 'autores'],
              properties: {
                isbn: { type: 'string', pattern: '^[0-9]{13}$', example: '9789580000099' },
                ejemplares: { type: 'integer', minimum: 0, maximum: 100, default: 1, example: 2 },
              },
            },
          ],
        },
        Ejemplar: {
          type: 'object',
          properties: {
            id_ejemplar: { type: 'integer' },
            codigo_inventario: { type: 'string', example: '9780000000001-001' },
            estado: { type: 'string', enum: ['disponible', 'prestado', 'perdido', 'baja'] },
          },
        },
        Lector: {
          type: 'object',
          properties: {
            id_usuario: { type: 'integer' },
            documento: { type: 'string' },
            nombre: { type: 'string' },
            correo: { type: 'string' },
            telefono: { type: 'string', nullable: true },
            estado: { type: 'string', enum: ['activo', 'inactivo', 'suspendido'] },
            en_mora: { type: 'boolean' },
            prestamos_abiertos: { type: 'integer' },
          },
        },
        LectorCambios: {
          type: 'object',
          required: ['nombre', 'correo'],
          properties: {
            nombre: { type: 'string', example: 'Laura Ríos Castaño' },
            correo: { type: 'string', example: 'laura.rios@correo-ejemplo.edu.co' },
            telefono: { type: 'string', nullable: true, example: '3001000099' },
          },
        },
        LectorNuevo: {
          allOf: [
            { $ref: '#/components/schemas/LectorCambios' },
            {
              type: 'object',
              required: ['documento'],
              properties: {
                documento: { type: 'string', pattern: '^[0-9]{6,15}$', example: '1000000099' },
                contrasena: {
                  type: 'string', minLength: 8,
                  description: 'Opcional: si no se envía, la contraseña inicial es el documento',
                },
              },
            },
          ],
        },
        Prestamo: {
          type: 'object',
          properties: {
            id_prestamo: { type: 'integer' },
            fecha_prestamo: fecha,
            fecha_esperada: fecha,
            fecha_devolucion: { ...fecha, nullable: true },
            en_mora: { type: 'boolean' },
            codigo_inventario: { type: 'string' },
            titulo: { type: 'string' },
            isbn: { type: 'string' },
            documento_lector: { type: 'string' },
            lector: { type: 'string' },
            documento_bibliotecario: { type: 'string' },
          },
        },
        Historial: {
          type: 'object',
          properties: {
            id_prestamo: { type: 'integer' },
            titulo: { type: 'string' },
            codigo_inventario: { type: 'string' },
            fecha_prestamo: fecha,
            fecha_esperada: fecha,
            fecha_devolucion: { ...fecha, nullable: true },
            en_mora: { type: 'boolean' },
          },
        },
        Cuenta: {
          type: 'object',
          properties: {
            id_usuario: { type: 'integer' },
            documento: { type: 'string' },
            nombre: { type: 'string' },
            correo: { type: 'string' },
            telefono: { type: 'string', nullable: true },
            usuario: { type: 'string' },
            perfil: { type: 'string', enum: ['lector', 'bibliotecario', 'administrador', 'auditor'] },
            estado: { type: 'string', enum: ['activo', 'inactivo', 'suspendido'] },
          },
        },
        CuentaNueva: {
          type: 'object',
          required: ['documento', 'nombre', 'correo', 'usuario', 'contrasena', 'perfil'],
          properties: {
            documento: { type: 'string', example: '9000000010' },
            nombre: { type: 'string', example: 'Pedro Gómez' },
            correo: { type: 'string', example: 'pedro.gomez@correo-ejemplo.edu.co' },
            telefono: { type: 'string', nullable: true },
            usuario: { type: 'string', example: 'pedro' },
            contrasena: { type: 'string', minLength: 8, example: 'pedro-segura-1' },
            perfil: { type: 'string', enum: ['bibliotecario', 'auditor', 'administrador'] },
          },
        },
        CuentaCambios: {
          type: 'object',
          properties: {
            estado: { type: 'string', enum: ['activo', 'inactivo', 'suspendido'], example: 'inactivo' },
            perfil: { type: 'string', enum: ['lector', 'bibliotecario', 'administrador', 'auditor'] },
            contrasena: { type: 'string', minLength: 8 },
          },
        },
      },
      responses: {
        Invalido: respuesta('Datos inválidos (400)'),
        NoAutenticado: respuesta('Falta iniciar sesión o las credenciales no son válidas (401)'),
        Prohibido: respuesta('El perfil no puede hacer esta operación (403)'),
        NoEncontrado: respuesta('No existe (404)'),
        Conflicto: respuesta('Choca con datos existentes: clave repetida o en uso (409)'),
        ReglaNegocio: respuesta('Viola una regla de negocio de la base de datos (422)'),
      },
    },
  },
  apis: archivos,
});
