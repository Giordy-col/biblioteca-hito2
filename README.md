# Biblioteca · Proyecto de Bases de Datos

Grupo: Juan Esteban Mina (2518466), Cristian Camilo Criollo (2517199), Giordy Santiago Arcila (2242797), Jairo A. Tegüé Gómez (2416227).

Base de datos de una biblioteca en PostgreSQL: catálogo de libros y ejemplares, lectores, préstamos y devoluciones.

## Cómo levantar la base

Desde la raíz de este repositorio, que trae su propio `docker-compose.yml`:

```bash
# Los scripts de postgres/init/ (01_esquema, 02_programacion, 03_vistas y
# 05_roles) solo se ejecutan la primera vez, cuando postgres/data está vacía.
docker compose up -d

# Carga de datos y pruebas
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-libros.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/carga-lectores.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/datos-prueba.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/reportes.sql
docker compose exec postgres psql -U curso -d curso -f /scripts/pruebas-programacion.sql

# Hito 5: permisos (correr datos-prueba.sql justo antes)
docker compose exec postgres psql -U curso -d curso -e -f /scripts/pruebas-permisos.sql
```

En una base que ya existía (sin volver a correr `init/`), los scripts del Hito 5 se corren a mano, en este orden: `vistas.sql` y luego `roles.sql`.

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
| `entregas/` | Entregas de los talleres (S16, S20, S22, S25), documento de normalización y matriz de permisos | 2 a 5 |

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
