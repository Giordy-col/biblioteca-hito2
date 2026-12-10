// Batería de pruebas de la API (evidencia del Hito 5).
//
// Por cada perfil: peticiones que deben pasar y peticiones que deben fallar
// con 401, 403, 404, 409 o 422. Compara el código HTTP de cada respuesta con
// el esperado y al final dice cuántas pasaron.
//
// Antes de correrla, base con los datos de prueba recién cargados (en este
// orden): datos-prueba.sql y cuentas-prueba.sql (este último borra lo que
// una corrida anterior de esta batería haya creado).
//
// Uso, con la API corriendo:
//   docker compose exec node node probar-api.js
//   (o, desde otra máquina: API=http://localhost:3000 node probar-api.js)
const API = process.env.API ?? `http://localhost:${process.env.PORT ?? 3000}`;

const tokens = {};
let pasaron = 0;
let fallaron = 0;

async function pedir(metodo, ruta, { como, cuerpo } = {}) {
  const headers = {};
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (como) headers.Authorization = `Bearer ${tokens[como]}`;
  const r = await fetch(API + ruta, {
    method: metodo, headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  let datos;
  try { datos = texto ? JSON.parse(texto) : null; } catch { datos = texto; }
  return { estado: r.status, datos };
}

// Una prueba: petición, código esperado y, opcionalmente, una comprobación del cuerpo
async function caso(descripcion, esperado, metodo, ruta, opciones = {}, comprobar) {
  const { estado, datos } = await pedir(metodo, ruta, opciones);
  let ok = estado === esperado;
  let nota = '';
  if (ok && comprobar) {
    const r = comprobar(datos);
    if (r !== true) { ok = false; nota = ` (${r})`; }
  }
  const detalle = datos && datos.error ? ` · ${datos.error}` : '';
  console.log(`  ${ok ? '✔' : '✘'} ${String(estado).padEnd(3)} ${metodo.padEnd(6)} ${ruta}  ${descripcion}` +
              (ok ? detalle : ` · ESPERADO ${esperado}${nota}${detalle}`));
  ok ? pasaron++ : fallaron++;
  return datos;
}

async function entrar(nombre, usuario, contrasena) {
  const { estado, datos } = await pedir('POST', '/login', { cuerpo: { usuario, contrasena } });
  if (estado !== 200) throw new Error(`No se pudo entrar como ${usuario}: ${estado} ${datos?.error}`);
  tokens[nombre] = datos.token;
}

console.log(`Probando ${API}\n`);

console.log('Sesión');
await caso('bibliotecario entra', 200, 'POST', '/login',
  { cuerpo: { usuario: 'biblio_prueba', contrasena: '9000000001' } }, (d) => d.perfil === 'bibliotecario' || d.perfil);
await caso('contraseña equivocada', 401, 'POST', '/login',
  { cuerpo: { usuario: 'biblio_prueba', contrasena: 'otra-clave' } });
await caso('usuario que no existe: mismo 401', 401, 'POST', '/login',
  { cuerpo: { usuario: 'nadie', contrasena: 'otra-clave' } });
await caso('sin datos', 400, 'POST', '/login', { cuerpo: {} });
await caso('catálogo sin sesión', 401, 'GET', '/libros');
await caso('ruta que no existe', 404, 'GET', '/no-existe');

await entrar('bibliotecario', 'biblio_prueba', '9000000001');
await entrar('lector', '1000000001', '1000000001');          // Mariana: sin mora
await entrar('moroso', '1000000007', '1000000007');          // Isabella: en mora
await entrar('administrador', 'admin_prueba', 'admin2026');
await entrar('auditor', 'auditor_prueba', 'auditor2026');

console.log('\nLector');
await caso('buscar en el catálogo', 200, 'GET', '/libros?q=soledad', { como: 'lector' },
  (d) => d.length >= 1 || 'esperaba al menos un libro');
await caso('un libro', 200, 'GET', '/libros/9780000000001', { como: 'lector' });
await caso('un libro que no existe', 404, 'GET', '/libros/9780000000999', { como: 'lector' });
await caso('su historial (Isabella, 2 en mora)', 200, 'GET', '/mis-prestamos', { como: 'moroso' },
  (d) => d.filter((p) => p.en_mora).length === 2 || 'esperaba 2 préstamos en mora');
await caso('quién soy', 200, 'GET', '/sesion', { como: 'lector' }, (d) => d.documento === '1000000001' || d.documento);
await caso('listar lectores', 403, 'GET', '/lectores', { como: 'lector' });
await caso('prestarse un libro', 403, 'POST', '/prestamos',
  { como: 'lector', cuerpo: { documento: '1000000001', codigo_inventario: '9780000000001-001' } });
await caso('ver un reporte', 403, 'GET', '/reportes/morosos', { como: 'lector' });
await caso('crear un libro', 403, 'POST', '/libros', { como: 'lector', cuerpo: {} });

console.log('\nBibliotecario: libros');
const nuevo = {
  isbn: '9789580000099', titulo: 'La vorágine', anio_publicacion: 1924, editorial: 'Editorial Cromos',
  categoria: 'Novela', autores: ['José Eustasio Rivera'], ejemplares: 2,
};
await caso('registrar un libro con 2 ejemplares', 201, 'POST', '/libros',
  { como: 'bibliotecario', cuerpo: nuevo }, (d) => d.ejemplares === 2 || `ejemplares=${d.ejemplares}`);
await caso('el mismo ISBN otra vez', 409, 'POST', '/libros', { como: 'bibliotecario', cuerpo: nuevo });
await caso('ISBN mal formado', 400, 'POST', '/libros',
  { como: 'bibliotecario', cuerpo: { ...nuevo, isbn: '123' } });
await caso('año fuera de rango (CHECK de la tabla)', 400, 'POST', '/libros',
  { como: 'bibliotecario', cuerpo: { ...nuevo, isbn: '9789580000098', anio_publicacion: 1200 } });
await caso('modificar el libro', 200, 'PUT', '/libros/9789580000099',
  { como: 'bibliotecario', cuerpo: { ...nuevo, editorial: 'Panamericana' } },
  (d) => d.editorial === 'Panamericana' || d.editorial);
await caso('modificar un libro que no existe', 404, 'PUT', '/libros/9780000000999',
  { como: 'bibliotecario', cuerpo: nuevo });
await caso('agregar 1 ejemplar', 201, 'POST', '/libros/9789580000099/ejemplares',
  { como: 'bibliotecario', cuerpo: { cantidad: 1 } },
  (d) => d[0]?.codigo_inventario === '9789580000099-003' || d[0]?.codigo_inventario);
await caso('listar sus ejemplares', 200, 'GET', '/libros/9789580000099/ejemplares',
  { como: 'bibliotecario' }, (d) => d.length === 3 || `${d.length} ejemplares`);
await caso('marcar un ejemplar como perdido', 200, 'PATCH', '/ejemplares/9789580000099-002',
  { como: 'bibliotecario', cuerpo: { estado: 'perdido' } });
await caso('estado de ejemplar no válido', 400, 'PATCH', '/ejemplares/9789580000099-002',
  { como: 'bibliotecario', cuerpo: { estado: 'prestado' } });

console.log('\nBibliotecario: lectores');
const laura = {
  documento: '1000000099', nombre: 'Laura Ríos Castaño',
  correo: 'laura.rios@correo-ejemplo.edu.co', telefono: '3001000099',
};
await caso('registrar a Laura', 201, 'POST', '/lectores', { como: 'bibliotecario', cuerpo: laura },
  (d) => (d.estado === 'activo' && !('password_hash' in d)) || 'debe quedar activa y sin hash');
await caso('otro lector con el mismo correo', 409, 'POST', '/lectores',
  { como: 'bibliotecario', cuerpo: { ...laura, documento: '1000000098' } });
await caso('documento no numérico', 400, 'POST', '/lectores',
  { como: 'bibliotecario', cuerpo: { ...laura, documento: 'abc' } });
await caso('buscar a Laura', 200, 'GET', '/lectores?q=1000000099', { como: 'bibliotecario' },
  (d) => d.length === 1 || `${d.length} filas`);
await caso('modificar su teléfono', 200, 'PUT', '/lectores/1000000099',
  { como: 'bibliotecario', cuerpo: { ...laura, telefono: '3009999999' } });
await caso('un lector que no existe', 404, 'GET', '/lectores/1999999999', { como: 'bibliotecario' });
await entrar('laura', '1000000099', '1000000099');
await caso('Laura entra con su documento como contraseña', 200, 'GET', '/mis-prestamos', { como: 'laura' });

console.log('\nBibliotecario: préstamos (reglas del Hito 4)');
const prestamo = await caso('prestarle a Laura un ejemplar', 201, 'POST', '/prestamos',
  { como: 'bibliotecario', cuerpo: { documento: '1000000099', codigo_inventario: '9789580000099-001' } },
  (d) => d.documento_bibliotecario === '9000000001' || 'el bibliotecario debe salir de la sesión');
await caso('el mismo ejemplar a otro lector (R4)', 422, 'POST', '/prestamos',
  { como: 'bibliotecario', cuerpo: { documento: '1000000001', codigo_inventario: '9789580000099-001' } });
await caso('lector en mora (R2)', 422, 'POST', '/prestamos',
  { como: 'bibliotecario', cuerpo: { documento: '1000000007', codigo_inventario: '9789580000099-003' } });
await caso('lector con 5 abiertos (R3)', 422, 'POST', '/prestamos',
  { como: 'bibliotecario', cuerpo: { documento: '1000000003', codigo_inventario: '9789580000099-003' } });
await caso('ejemplar perdido', 422, 'POST', '/prestamos',
  { como: 'bibliotecario', cuerpo: { documento: '1000000001', codigo_inventario: '9789580000099-002' } });
await caso('ejemplar prestado no se marca perdido', 409, 'PATCH', '/ejemplares/9789580000099-001',
  { como: 'bibliotecario', cuerpo: { estado: 'perdido' } });
await caso('préstamos abiertos', 200, 'GET', '/prestamos?abiertos=true', { como: 'bibliotecario' },
  (d) => d.some((p) => p.id_prestamo === prestamo?.id_prestamo) || 'falta el préstamo nuevo');
const id = prestamo?.id_prestamo;
await caso('el historial de Laura (bibliotecario)', 200, 'GET', '/lectores/1000000099/prestamos',
  { como: 'bibliotecario' }, (d) => d.length === 1 || `${d.length} filas`);
await caso('registrar la devolución', 200, 'POST', `/prestamos/${id}/devolucion`,
  { como: 'bibliotecario' }, (d) => d.fecha_devolucion !== null || 'sin fecha de devolución');
await caso('devolver otra vez', 422, 'POST', `/prestamos/${id}/devolucion`, { como: 'bibliotecario' });
await caso('id de préstamo no numérico', 400, 'POST', '/prestamos/abc/devolucion', { como: 'bibliotecario' });
await caso('dar de baja a Laura', 204, 'DELETE', '/lectores/1000000099', { como: 'bibliotecario' });
await caso('prestarle a una lectora inactiva (R1)', 422, 'POST', '/prestamos',
  { como: 'bibliotecario', cuerpo: { documento: '1000000099', codigo_inventario: '9789580000099-001' } });
await caso('Laura inactiva ya no entra', 401, 'POST', '/login',
  { cuerpo: { usuario: '1000000099', contrasena: '1000000099' } });
await caso('dar de baja el libro', 204, 'DELETE', '/libros/9789580000099', { como: 'bibliotecario' });
await caso('darlo de baja otra vez', 404, 'DELETE', '/libros/9789580000099', { como: 'bibliotecario' });
await caso('el lector ya no lo ve en el catálogo', 404, 'GET', '/libros/9789580000099', { como: 'lector' });
await caso('ver un reporte', 403, 'GET', '/reportes/morosos', { como: 'bibliotecario' });
await caso('listar cuentas', 403, 'GET', '/cuentas', { como: 'bibliotecario' });

console.log('\nAdministrador');
await caso('listar bibliotecarios', 200, 'GET', '/cuentas?perfil=bibliotecario', { como: 'administrador' },
  (d) => d.every((c) => !('password_hash' in c)) || 'no debe devolver hashes');
const pedro = {
  documento: '9000000010', nombre: 'Pedro Gómez', correo: 'pedro.gomez@correo-ejemplo.edu.co',
  usuario: 'pedro', contrasena: 'pedro-segura-1', perfil: 'bibliotecario',
};
await caso('contraseña corta', 400, 'POST', '/cuentas',
  { como: 'administrador', cuerpo: { ...pedro, contrasena: 'corta' } });
await caso('crear un lector por aquí', 400, 'POST', '/cuentas',
  { como: 'administrador', cuerpo: { ...pedro, perfil: 'lector' } });
const cuenta = await caso('crear la cuenta de Pedro', 201, 'POST', '/cuentas',
  { como: 'administrador', cuerpo: pedro }, (d) => !('password_hash' in d) || 'no debe devolver el hash');
await caso('el mismo usuario otra vez', 409, 'POST', '/cuentas', { como: 'administrador', cuerpo: pedro });
await caso('Pedro entra', 200, 'POST', '/login',
  { cuerpo: { usuario: 'pedro', contrasena: 'pedro-segura-1' } }, (d) => d.perfil === 'bibliotecario' || d.perfil);
await caso('desactivar a Pedro', 200, 'PATCH', `/cuentas/${cuenta?.id_usuario}`,
  { como: 'administrador', cuerpo: { estado: 'inactivo' } });
await caso('Pedro ya no entra', 401, 'POST', '/login',
  { cuerpo: { usuario: 'pedro', contrasena: 'pedro-segura-1' } });
await caso('cambio vacío', 400, 'PATCH', `/cuentas/${cuenta?.id_usuario}`, { como: 'administrador', cuerpo: {} });
await caso('una cuenta que no existe', 404, 'PATCH', '/cuentas/999999',
  { como: 'administrador', cuerpo: { estado: 'activo' } });
const { datos: yo } = await pedir('GET', '/cuentas?perfil=administrador', { como: 'administrador' });
await caso('desactivar su propia cuenta', 409, 'PATCH', `/cuentas/${yo?.[0]?.id_usuario}`,
  { como: 'administrador', cuerpo: { estado: 'inactivo' } });
await caso('consultar el catálogo', 403, 'GET', '/libros', { como: 'administrador' });

console.log('\nAuditor');
await caso('lista de reportes', 200, 'GET', '/reportes', { como: 'auditor' });
await caso('los 20 libros más prestados', 200, 'GET', '/reportes/top-libros', { como: 'auditor' });
await caso('los que más leen (2 empatados)', 200, 'GET', '/reportes/mas-lectores', { como: 'auditor' },
  (d) => d.length === 2 || `${d.length} filas`);
await caso('lectores morosos (2)', 200, 'GET', '/reportes/morosos', { como: 'auditor' },
  (d) => d.length === 2 || `${d.length} filas`);
await caso('préstamos en mora (3)', 200, 'GET', '/reportes/prestamos-mora', { como: 'auditor' },
  (d) => d.length === 3 || `${d.length} filas`);
await caso('un reporte que no existe', 404, 'GET', '/reportes/usuarios', { como: 'auditor' });
await caso('listar lectores', 403, 'GET', '/lectores', { como: 'auditor' });
await caso('registrar un préstamo', 403, 'POST', '/prestamos', { como: 'auditor', cuerpo: {} });

console.log('\nCerrar sesión');
await caso('cerrar la sesión del auditor', 204, 'POST', '/logout', { como: 'auditor' });
await caso('el token ya no sirve', 401, 'GET', '/reportes', { como: 'auditor' });

console.log(`\n${pasaron} pasaron, ${fallaron} fallaron`);
process.exit(fallaron === 0 ? 0 : 1);
