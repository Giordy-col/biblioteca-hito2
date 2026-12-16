# Biblioteca · Proyecto de Bases de Datos

Grupo: Juan Esteban Mina (2518466), Cristian Camilo Criollo (2517199), Giordy Santiago Arcila (2242797), Jairo A. Tegüé Gómez (2416227).

Base de datos de una biblioteca en PostgreSQL: catálogo de libros y ejemplares, lectores, préstamos y devoluciones.

## Cómo levantar la base

Desde la raíz de este repositorio, que trae su propio `docker-compose.yml`:

```bash
# Los scripts de postgres/init/ (01_esquema, 02_programacion, 03_vistas y
# 05_roles) solo se ejecutan la primera vez, cuando postgres/data está vacía.
# Se levanta solo el servicio postgres: node y pgadmin necesitan archivos del
# entorno del curso (node/docker-entrypoint.sh, pgadmin/servers.json) que no
# están en este repositorio.
docker compose up -d postgres

# Carga de datos y pruebas
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-libros.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-lectores.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/datos-prueba.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/reportes.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/pruebas-programacion.sql

# Hito 5: permisos (correr datos-prueba.sql justo antes)
docker compose exec postgres psql -U curso -d curso -e -f /scripts/pruebas-permisos.sql

# Hito 5: cuentas de prueba para los 4 perfiles (después de datos-prueba.sql)
docker compose exec postgres psql -U curso -d curso -f /scripts/cuentas-prueba.sql
```

En una base que ya existía (sin volver a correr `init/`), los scripts del Hito 5 se corren a mano, en este orden: `vistas.sql` y luego `roles.sql`.

## Cómo ver la interfaz en localhost (Hito 6)

La interfaz web (`api/public/`) la sirve la misma API, así que basta con levantar la base en Docker y correr la API con Node en el computador. Al final queda en **http://localhost:3000**.

**Requisitos:** Docker Desktop abierto y Node.js 20 o superior (`node -v` para comprobarlo).

**1. Levantar solo PostgreSQL** (desde la raíz del repositorio)

```bash
docker compose up -d postgres
docker compose ps        # curso_postgres debe aparecer como "healthy"
```

La primera vez (con `postgres/data` vacía) se ejecutan solos los scripts de `postgres/init/`: esquema, programación, vistas y roles `bib_*`.

**2. Importar los datos semilla y las cuentas de prueba** (solo la primera vez, o cuando se quiera dejar la base como al principio)

`carga-libros.sql` y `carga-lectores.sql` importan los CSV semilla de `postgres/scripts/datos/` (`libros_semilla.csv` y `lectores_semilla.csv`); `datos-prueba.sql` agrega préstamos y devoluciones de ejemplo, y `cuentas-prueba.sql` las cuentas de administrador y auditor.

```bash
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-libros.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-lectores.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/datos-prueba.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/cuentas-prueba.sql
```

**3. Instalar y arrancar la API**

```bash
cd api
npm install       # solo la primera vez
npm run dev       # o "npm start" si no se quiere recarga automática
```

Hay que correrla **desde la carpeta `api/`**, porque de ahí toma la carpeta `public/` con la interfaz. La API se conecta a `localhost:5432` por defecto. En la terminal debe aparecer:

```
Verificando las conexiones a PostgreSQL...
  autenticador  → rol bib_autenticador (superusuario: no)
  ...
API en http://localhost:3000  ·  documentación en http://localhost:3000/docs
```

**4. Abrir la interfaz**

- Interfaz: **http://localhost:3000**
- Documentación de la API: http://localhost:3000/docs

Se entra con cualquiera de las [cuentas de prueba](#cuentas-de-prueba), por ejemplo `1000000001` / `1000000001` (lector), `biblio_prueba` / `9000000001` (bibliotecario), `admin_prueba` / `admin2026` (administrador) o `auditor_prueba` / `auditor2026` (auditor).

**Para apagar:** `Ctrl + C` en la terminal de la API y luego `docker compose stop postgres`. Los datos quedan guardados en `postgres/data`; la próxima vez solo hacen falta los pasos 1, 3 y 4.

**Si algo falla:**

| Mensaje | Causa y solución |
|---|---|
| `password authentication failed for user "bib_…"` | Faltan los roles: `docker compose exec postgres psql -U curso -d curso -f /scripts/roles.sql` |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL no está arriba: revisar `docker compose ps` y que Docker Desktop esté abierto |
| `port is already allocated` (5432) | Hay otro PostgreSQL en el equipo. Crear `.env` con `POSTGRES_PORT=5433`, volver a hacer `docker compose up -d postgres` y arrancar la API con `PGPORT=5433` (en PowerShell: `$env:PGPORT=5433; npm run dev`) |
| `EADDRINUSE :::3000` | El puerto 3000 está ocupado: arrancar con `PORT=3001` (en PowerShell: `$env:PORT=3001; npm run dev`) y abrir http://localhost:3001 |
| La página dice "No se pudo conectar con la API" | La terminal de la API se cerró o se detuvo: volver al paso 3 |

> Si en cambio usan el contenedor `node` del entorno del curso, sigan la sección [API › Cómo levantarla](#cómo-levantarla): la interfaz queda en la misma dirección, http://localhost:3000.

## Estructura

| Carpeta / archivo | Qué es | Hito |
|---|---|---|
| `postgres/init/01_esquema.sql` | Esquema `biblioteca` (en FNBC) y la vista `ejemplares_descuadre` | 2 y 3 |
| `postgres/init/02_programacion.sql` | Funciones, procedimientos y triggers (copia de `programacion.sql`) | 4 |
| `postgres/scripts/carga-*.sql`, `datos/` | Carga de libros y lectores desde CSV, con bitácora de rechazos | 2 |
| `postgres/scripts/datos-prueba.sql`, `reportes.sql` | Datos de prueba y los 4 reportes | 2 |
| `postgres/scripts/programacion.sql`, `pruebas-programacion.sql` | Lógica en la base de datos y su batería de pruebas | 4 |
| `postgres/init/03_vistas.sql` | Los 4 reportes como vistas, `catalogo`, `prestamos_de` y `cuenta_para_login` (copia de `vistas.sql`) | 5 |
| `postgres/init/05_roles.sql` | Roles por perfil y sus permisos (copia de `roles.sql`) | 5 |
| `postgres/scripts/pruebas-permisos.sql` | Batería de permisos: lo que cada rol debe poder y no poder hacer | 5 |
| `postgres/scripts/cuentas-prueba.sql` | Cuentas de prueba de administrador y auditor (y limpieza de la batería de la API) | 5 |
| `api/` | API REST en Node.js (Express) con documentación OpenAPI (ver sección "API") | 5 |
| `api/public/` | Interfaz web (HTML, CSS y JS) que sirve la misma API en `http://localhost:3000` | 6 |
| `presentacion_final.pptx` | Presentación final del proyecto | 6 |
| `entregas/` | Entregas de los talleres (S16, S20, S22, S25, S26), documento de normalización y matriz de permisos | 2 a 6 |

## Lógica en la base de datos

Reglas del proyecto que implementa la base:

- **R1.** Solo presta un usuario con rol `lector` y estado `activo`.
- **R2.** Un lector en mora (préstamo abierto con `fecha_esperada < hoy`) no puede tomar préstamos.
- **R3.** Un lector tiene como máximo 3 préstamos abiertos.
- **R4.** Solo se presta un ejemplar `disponible` y sin préstamo abierto.
- **R5.** `ejemplares.estado = 'prestado'` se mantiene al día (desnormalización del Hito 3).

| Objeto | Tipo | Tabla | Evento | Regla que implementa |
|---|---|---|---|---|
| `lector_en_mora(integer)` | función | — | — | R2: mora = préstamo abierto con `fecha_esperada < hoy` |
| `prestamos_abiertos(integer)` | función | — | — | R3: cuenta los préstamos sin devolución |
| `ejemplar_disponible(integer)` | función | — | — | R4: ejemplar `disponible` y sin préstamo abierto |
| `registrar_prestamo(...)` | procedimiento | `prestamos` | — | Caso de uso "prestar": R1 a R4 con mensajes claros |
| `registrar_devolucion(...)` | procedimiento | `devoluciones` | — | Caso de uso "devolver": préstamo existente, abierto y fecha válida |
| `prestamo_validar` → `validar_prestamo()` | trigger | `prestamos` | BEFORE INSERT | Impide saltarse R1, R2 y R4 con un `INSERT` directo |
| `prestamo_estado` → `mantener_estado_ejemplar()` | trigger | `prestamos` | AFTER INSERT | R5: el ejemplar pasa a `prestado` |
| `devolucion_estado` → `mantener_estado_ejemplar()` | trigger | `devoluciones` | AFTER INSERT | R5: el ejemplar vuelve a `disponible` |
| `prestamo_auditar`, `devolucion_auditar` → `auditar_prestamo()` | trigger | `prestamos`, `devoluciones` | AFTER INSERT | Bitácora en `prestamo_auditoria` |

**Decisiones:**

- R3 queda solo en el procedimiento y no en el trigger: es una política de atención al lector, y un bibliotecario o una carga administrativa pueden necesitar registrar préstamos por fuera de ella.
- El trigger de validación es solo `BEFORE INSERT`: renovar un préstamo abierto (un `UPDATE` de `fecha_esperada`) no debe exigir que el ejemplar esté disponible.
- `datos-prueba.sql` desactiva los triggers mientras carga su historial (inserta los préstamos viejos antes que sus devoluciones) y calcula `ejemplares.estado` por su cuenta.
- Ningún trigger reacciona al paso del tiempo: la mora se calcula al consultar, con `lector_en_mora`.

**Verificación de la desnormalización:** `SELECT * FROM ejemplares_descuadre;` debe devolver **0 filas**. Las pruebas la consultan antes y después de prestar y devolver.

## Roles y permisos (Hito 5)

Cada perfil de la aplicación se conecta con su propio rol de PostgreSQL. Ninguno es superusuario: `curso` es solo para administrar, y la API nunca se conecta con él. La matriz completa y las decisiones están en [`entregas/S25/matriz-permisos.md`](entregas/S25/matriz-permisos.md).

| Rol | Perfil | Contraseña **de desarrollo** |
|---|---|---|
| `bib_lector` | Lector: catálogo y su propio historial | `lector2026` |
| `bib_bibliotecario` | Bibliotecario: catálogo, préstamos y devoluciones (solo con procedimientos) | `bibliotecario2026` |
| `bib_administrador` | Administrador: cuentas (sin leer los hashes) | `admin2026` |
| `bib_auditor` | Auditor: los 4 reportes | `auditor2026` |
| `bib_autenticador` | La API, para verificar el login (`cuenta_para_login`) | `login2026` |

Estas contraseñas son solo para el entorno del curso. En S26 la API las lee de variables de entorno, con estos valores por defecto.

**Cuándo volver a correr `roles.sql`:**
- Después de `01_esquema.sql`, que recrea el esquema y con él se pierden los permisos.
- Después de `programacion.sql` o `vistas.sql`, porque `CREATE OR REPLACE` vuelve las rutinas `SECURITY INVOKER`.

## Respaldo

Respaldo del esquema en formato propio. El archivo `.dump` no se sube al repositorio (`.gitignore`).

```bash
docker compose exec -T postgres pg_dump -U curso -d curso -n biblioteca -Fc > biblioteca.dump
docker compose exec -T postgres pg_restore -l < biblioteca.dump      # contenido, con las líneas ACL (permisos)

# Comprobarlo restaurándolo en otra base
docker compose exec -T postgres psql -U curso -d curso -c "CREATE DATABASE copia;"
docker compose exec -T postgres psql -U curso -d copia -c "CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA public;"
docker compose exec -T postgres pg_restore -U curso -d copia < biblioteca.dump
docker compose exec -T postgres psql -U curso -d copia -c "SELECT count(*) FROM biblioteca.prestamos;"
docker compose exec -T postgres psql -U curso -d curso -c "DROP DATABASE copia;"
```

El respaldo trae tablas, datos, rutinas, triggers y `GRANT`, pero **no los roles**, porque son del servidor. En otro servidor hay que crearlos primero con `roles.sql`, o respaldarlos con `pg_dumpall --roles-only`. Tampoco trae `pgcrypto`, que vive en `public`. Comprobado: con los datos de prueba, `copia` queda con los mismos conteos (32 libros, 94 ejemplares, 21 usuarios, 26 préstamos, 17 devoluciones) y los mismos permisos.

## API

API REST en Node.js (Express 5 + `pg`) en la carpeta [`api/`](api/). La GUI nunca se conecta a la base: todo pasa por la API, que se conecta a PostgreSQL con **un pool por perfil**, cada uno con su rol `bib_*`. Al arrancar comprueba que ningún rol sea superusuario. Las reglas de negocio no se repiten en JavaScript: la API llama a los procedimientos del Hito 4 y traduce los errores de la base a códigos HTTP (`src/errores.js`). Por ejemplo, `P0001` pasa a 422 con el mensaje del procedimiento, `23505` a 409 y `42501` a 403.

### Cómo levantarla

La forma más sencilla, con este repositorio solo, es la de [Cómo ver la interfaz en localhost](#cómo-ver-la-interfaz-en-localhost-hito-6): PostgreSQL en Docker y la API con Node en el computador.

Con el entorno Docker completo del curso (que sí trae `node/docker-entrypoint.sh` y la carpeta `node/proyecto/`):

```bash
# 1. La base, en este orden (si se recrea el esquema, se pierden los permisos).
#    Para empezar de cero: docker compose down, vaciar postgres/data y
#    docker compose up -d postgres (init/ vuelve a crear esquema, vistas y roles).
docker compose exec postgres psql -U curso -d curso -f /scripts/programacion.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/vistas.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-libros.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-lectores.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/datos-prueba.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/cuentas-prueba.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/roles.sql

# 2. El código: copiar el CONTENIDO de api/ en node/proyecto/
#    (package.json debe quedar en node/proyecto/package.json)
cp -R api/. node/proyecto/

# 3. Arrancar (o reiniciar) el contenedor: hace npm install y npm run dev
docker compose restart node
docker compose logs -f node
```

En los logs debe aparecer:

```
Verificando las conexiones a PostgreSQL...
  autenticador  → rol bib_autenticador (superusuario: no)
  lector        → rol bib_lector (superusuario: no)
  bibliotecario → rol bib_bibliotecario (superusuario: no)
  administrador → rol bib_administrador (superusuario: no)
  auditor       → rol bib_auditor (superusuario: no)
API en http://localhost:3000  ·  documentación en http://localhost:3000/docs
```

Si aparece `password authentication failed for user "bib_…"`, falta correr `roles.sql`.

### Documentación y pruebas

- **Documentación interactiva (OpenAPI + Scalar):** `http://localhost:3000/docs`. El documento OpenAPI está en `http://localhost:3000/openapi.json`. Para probar una ruta: `POST /login`, copiar el token y pegarlo como *Bearer*.
- **Batería automática:** [`api/probar-api.js`](api/probar-api.js) tiene 73 casos. Para cada perfil prueba peticiones que deben pasar y otras que deben fallar con 401, 403, 404, 409 y 422, y compara el código de cada respuesta con el esperado. Antes de correrla hay que recargar `datos-prueba.sql` y `cuentas-prueba.sql`. Con la API corriendo, se corre con `npm run probar` desde `api/` (o con `docker compose exec node node probar-api.js` en el entorno del curso). La última línea debe ser `73 pasaron, 0 fallaron`.
- **Colección manual:** [`api/pruebas.http`](api/pruebas.http), para VS Code con la extensión REST Client.

### Cuentas de prueba

| Perfil | Usuario | Contraseña | Viene de |
|---|---|---|---|
| lector | `1000000001` (o el documento de cualquier lector) | el mismo documento | `carga-lectores.sql` |
| lector en mora | `1000000007` (Isabella) | `1000000007` | `carga-lectores.sql` + `datos-prueba.sql` |
| bibliotecario | `biblio_prueba` | `9000000001` | `datos-prueba.sql` |
| administrador | `admin_prueba` | `admin2026` | `cuentas-prueba.sql` |
| auditor | `auditor_prueba` | `auditor2026` | `cuentas-prueba.sql` |

Todas se guardan como hash bcrypt (`$2a$` con `pgcrypto`, o `$2b$` las que crea la API con `bcryptjs`), nunca en claro. Son contraseñas de desarrollo.

### Endpoints

| Método | Ruta | Perfil | Qué hace en la base |
|---|---|---|---|
| `POST` | `/login` | cualquiera | `cuenta_para_login(usuario)` con `bib_autenticador`, y `bcrypt.compare` |
| `POST` | `/logout` | con sesión | Borra la sesión |
| `GET` | `/sesion` | con sesión | Usuario, perfil y documento de la sesión |
| `GET` | `/libros?q=` | lector, bibliotecario | `SELECT` en la vista `catalogo` |
| `GET` | `/libros/{isbn}` | lector, bibliotecario | `SELECT` en `catalogo` |
| `POST` | `/libros` | bibliotecario | Transacción: categoría, `INSERT INTO libros`, autores, `libro_autor` y n ejemplares |
| `PUT` | `/libros/{isbn}` | bibliotecario | `UPDATE libros` (y reemplaza autores si se envían) |
| `DELETE` | `/libros/{isbn}` | bibliotecario | `UPDATE libros SET estado = 'baja'` (no borra) |
| `GET`, `POST` | `/libros/{isbn}/ejemplares` | bibliotecario | Lista ejemplares / `INSERT INTO ejemplares` |
| `PATCH` | `/ejemplares/{codigo}` | bibliotecario | Marca un ejemplar disponible, perdido o de baja (no uno prestado) |
| `GET` | `/lectores?q=` | bibliotecario | `usuarios` con `rol = 'lector'`, más `lector_en_mora` y `prestamos_abiertos` |
| `GET` | `/lectores/{documento}` | bibliotecario | Un lector |
| `POST` | `/lectores` | bibliotecario | `CALL registrar_lector(…)` con el hash bcrypt calculado en la API |
| `PUT` | `/lectores/{documento}` | bibliotecario | `UPDATE usuarios` (nombre, correo, teléfono) |
| `PATCH` | `/lectores/{documento}` | bibliotecario | Cambia el estado (activo, suspendido, inactivo) |
| `DELETE` | `/lectores/{documento}` | bibliotecario | `UPDATE usuarios SET estado = 'inactivo'` (no borra) |
| `GET` | `/lectores/{documento}/prestamos` | bibliotecario | `prestamos_de(documento)` |
| `GET` | `/prestamos?abiertos=&documento=` | bibliotecario | `SELECT` en `prestamos` y `devoluciones` |
| `GET` | `/prestamos/{id}` | bibliotecario | Un préstamo |
| `POST` | `/prestamos` | bibliotecario | `CALL registrar_prestamo(lector, ejemplar, bibliotecario de la sesión, días)` |
| `POST` | `/prestamos/{id}/devolucion` | bibliotecario | `CALL registrar_devolucion(id, fecha)` |
| `GET` | `/mis-prestamos` | lector | `prestamos_de(documento de la sesión)` |
| `GET` | `/reportes` | auditor | Nombres de los 4 reportes |
| `GET` | `/reportes/{nombre}` | auditor | `SELECT` en la vista del reporte (`top-libros`, `mas-lectores`, `morosos`, `prestamos-mora`), con el nombre sacado de una lista blanca |
| `GET` | `/cuentas?perfil=` | administrador | `usuarios` sin `password_hash` |
| `POST` | `/cuentas` | administrador | `INSERT INTO usuarios` (bibliotecario, auditor o administrador) con el hash bcrypt |
| `PATCH` | `/cuentas/{id}` | administrador | Cambia estado, perfil o contraseña |

**Carga masiva por CSV:** no está expuesta en la API. Se hace con los scripts SQL del Hito 2 (`carga-libros.sql` y `carga-lectores.sql`), como permite la guía de S26.

**Dos capas de control:** la API decide qué perfil puede usar cada ruta (`requiere(...)`), y la base decide qué puede hacer cada rol. Si una ruta se programara mal, la base respondería `permission denied` (403) y el error no pasaría.
