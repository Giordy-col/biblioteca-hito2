// Conexión a PostgreSQL: un pool por perfil, cada uno con su propio rol.
//
// El contenedor "node" del entorno del curso trae PGUSER=curso, que es
// SUPERUSUARIO: sirve para administrar, no para que la aplicación se conecte.
// Por eso aquí se pasan usuario y contraseña explícitos a cada pool, y de las
// variables de entorno solo se toman el servidor, el puerto y la base.
//
// Los valores por defecto son los roles bib_* que crea postgres/scripts/roles.sql
// (contraseñas de DESARROLLO, documentadas en el README). Se pueden cambiar
// con las variables DB_USUARIO_<PERFIL> y DB_CLAVE_<PERFIL>.
import pg from 'pg';

// Las columnas DATE se dejan como el texto 'AAAA-MM-DD' que manda PostgreSQL
// (si no, llegan como Date de JavaScript y en JSON se corren de día).
pg.types.setTypeParser(1082, (valor) => valor);
// count(*) es bigint (código 20) y pg lo entrega como texto; los conteos de
// esta API son pequeños, así que se convierten a número.
pg.types.setTypeParser(20, (valor) => Number(valor));

const comun = {
  host: process.env.PGHOST ?? 'localhost',
  port: Number(process.env.PGPORT ?? 5432),
  database: process.env.PGDATABASE ?? 'curso',
  max: 5,
  // Todo el proyecto vive en el esquema "biblioteca"
  options: '-c search_path=biblioteca',
};

function pool(perfil, usuario, clave) {
  const p = new pg.Pool({
    ...comun,
    user: process.env[`DB_USUARIO_${perfil}`] ?? usuario,
    password: process.env[`DB_CLAVE_${perfil}`] ?? clave,
  });
  // Un error en una conexión ociosa no debe tumbar el servidor
  p.on('error', (err) => console.error(`[pool ${perfil}]`, err.message));
  return p;
}

export const pools = {
  autenticador:  pool('AUTENTICADOR',  'bib_autenticador',  'login2026'),
  lector:        pool('LECTOR',        'bib_lector',        'lector2026'),
  bibliotecario: pool('BIBLIOTECARIO', 'bib_bibliotecario', 'bibliotecario2026'),
  administrador: pool('ADMINISTRADOR', 'bib_administrador', 'admin2026'),
  auditor:       pool('AUDITOR',       'bib_auditor',       'auditor2026'),
};

// Al arrancar: comprobar que cada rol entra y que ninguno es superusuario
export async function verificarConexiones() {
  for (const [perfil, p] of Object.entries(pools)) {
    const { rows } = await p.query(
      'SELECT current_user AS rol, rolsuper FROM pg_roles WHERE rolname = current_user');
    const { rol, rolsuper } = rows[0];
    if (rolsuper) {
      throw new Error(`El perfil ${perfil} se conecta como ${rol}, que es superusuario`);
    }
    console.log(`  ${perfil.padEnd(13)} → rol ${rol} (superusuario: no)`);
  }
}

// Varias sentencias que deben pasar todas o ninguna (S24, sección 8.3): se
// toma UNA conexión del pool del perfil y se maneja la transacción a mano.
export async function enTransaccion(db, trabajo) {
  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabajo(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    await cliente.query('ROLLBACK');
    throw err;
  } finally {
    cliente.release();
  }
}
