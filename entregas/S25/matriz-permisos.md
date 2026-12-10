# Hito 5 · Matriz de permisos (S25, parte B)

Esquema `biblioteca`. Cinco roles de PostgreSQL: uno por perfil de la aplicación y uno para el login. Ninguno es superusuario ni dueño de objetos; el dueño de todo es `curso`, que solo se usa para administrar. Lo implementa `postgres/scripts/roles.sql` (copia en `postgres/init/05_roles.sql`) y lo prueba `postgres/scripts/pruebas-permisos.sql` (salida en `salida-pruebas-permisos.txt`).

Los cinco roles tienen `USAGE` en el esquema. A `PUBLIC` se le quitó el `EXECUTE` de todas las rutinas del esquema.

## Tablas

`—` = ningún privilegio, **por decisión** (ver abajo). `UPDATE (…)` = permiso por columna.

| Tabla | `bib_lector` | `bib_bibliotecario` | `bib_administrador` | `bib_auditor` | `bib_autenticador` |
|---|---|---|---|---|---|
| `libros` | — | `SELECT`, `INSERT`, `UPDATE (titulo, isbn, anio_publicacion, editorial, estado, categoria_id)` | — | — | — |
| `ejemplares` | — | `SELECT`, `INSERT`, `UPDATE (codigo_inventario, estado)` | — | — | — |
| `categorias`, `autores` | — | `SELECT`, `INSERT`, `UPDATE (nombre)` | — | — | — |
| `libro_autor` | — | `SELECT`, `INSERT`, `DELETE` | — | — | — |
| `usuarios` | — | `SELECT` (todo menos `password_hash`), `UPDATE (nombre, correo, telefono, estado)` | `SELECT` (todo menos `password_hash`), `INSERT` (todas), `UPDATE (password_hash, rol, estado)` | — | — |
| `prestamos` | — | `SELECT` | — | — | — |
| `devoluciones` | — | `SELECT` | — | — | — |
| `prestamo_auditoria` | — | — | — | `SELECT` | — |
| `rechazo_carga`, `stg_*` | — | — | — | — | — |

## Vistas

| Vista | `bib_lector` | `bib_bibliotecario` | `bib_administrador` | `bib_auditor` | `bib_autenticador` |
|---|---|---|---|---|---|
| `catalogo` (nueva) | `SELECT` | `SELECT` | — | — | — |
| `reporte_top_libros`, `reporte_mas_lectores`, `reporte_morosos`, `reporte_prestamos_mora` | — | — | — | `SELECT` | — |
| `ejemplares_descuadre` | — | `SELECT` | — | — | — |

## Procedimientos y funciones

| Rutina | `SECURITY` | `bib_lector` | `bib_bibliotecario` | `bib_administrador` | `bib_auditor` | `bib_autenticador` |
|---|---|---|---|---|---|---|
| `registrar_prestamo(varchar, varchar, varchar, integer)` | DEFINER | — | `EXECUTE` | — | — | — |
| `registrar_devolucion(integer, date)` | DEFINER | — | `EXECUTE` | — | — | — |
| `prestamos_de(varchar)` (nueva) | DEFINER | `EXECUTE` | `EXECUTE` | — | — | — |
| `cuenta_para_login(varchar)` (nueva) | DEFINER | — | — | — | — | `EXECUTE` |
| `registrar_lector(varchar, varchar, varchar, varchar, varchar, integer)` (nueva, S26) | DEFINER | — | `EXECUTE` | — | — | — |
| `lector_en_mora`, `prestamos_abiertos`, `ejemplar_disponible` | INVOKER | — | `EXECUTE` | — | — | — |
| Funciones de trigger (`validar_prestamo`, `mantener_estado_ejemplar`, `auditar_prestamo`) | INVOKER | — | — | — | — | — |

Todas las `SECURITY DEFINER` tienen `SET search_path = biblioteca, pg_temp`.

## Decisiones (las preguntas de la parte B)

**1. ¿Qué escribe el bibliotecario directamente y qué solo con procedimientos?**
- **Directo:** el catálogo (`libros`, `ejemplares`, `autores`, `categorias`, `libro_autor`). Ninguna de esas tablas tiene reglas del Hito 4.
- **Solo con `CALL`:** `prestamos` y `devoluciones`. No tiene `INSERT` sobre ellas, así que no se puede saltar R1–R4. R3 (máximo 3) solo vive en el procedimiento; con un `INSERT` directo se la saltaría.
- **Sin `DELETE` en ninguna tabla del modelo:** la baja de un libro es `estado = 'baja'` y la de una persona, `estado = 'inactivo'`, así no se pierde el historial. La única excepción es `libro_autor`, que solo enlaza un libro con un autor: corregir el autor de un libro es borrar un enlace y crear otro.
- **Riesgo aceptado:** con `UPDATE (estado)` sobre `ejemplares`, el bibliotecario podría poner `'prestado'` a mano. La vista `ejemplares_descuadre`, que él puede consultar, lo detecta.

**2. ¿Los cuatro reportes son vistas?** Sí, desde S16 (`reportes.sql`). Ahora también se crean en `03_vistas.sql`, para que existan antes de dar los permisos. Una vista se consulta con los permisos de su dueño, así que el auditor ve los reportes sin tener `SELECT` sobre `usuarios` ni `prestamos`. Por ejemplo, ve el correo de los morosos pero no el de los demás lectores.

**3. ¿Cómo ve el lector su historial sin ver el de los demás?** Con `prestamos_de(documento)`, que es `SECURITY DEFINER`. El lector no tiene `SELECT` sobre ninguna tabla. La base **no sabe** qué lector está conectado, porque todos usan `bib_lector`. Por eso la API la llama con el documento **de la sesión**, nunca con uno que venga en la URL (`GET /mis-prestamos`). La regla queda en dos capas: la API elige el documento y la base no deja leer nada más.

**4. ¿Cómo lee la API el hash en el login sin que ningún perfil pueda leerlo?** Con el rol `bib_autenticador`, cuyo único permiso es `EXECUTE` sobre `cuenta_para_login(username)` (`SECURITY DEFINER`). La función devuelve el hash y el perfil de una cuenta **activa**, y la API los compara con `bcrypt.compare`. Ningún perfil tiene `SELECT` sobre `password_hash`. El administrador y el bibliotecario leen `usuarios` columna por columna, sin esa. Los hashes los genera `pgcrypto` (`$2a$`) y se comprobó que `bcryptjs` los verifica.

**5. ¿El administrador crea cuentas de cualquier perfil?** Sí. Alguien tiene que crear las cuentas de bibliotecario, auditor y de otros administradores, y es la tarea del administrador. Para eso se amplió el `CHECK` de `usuarios.rol` en `01_esquema.sql` a los cuatro perfiles. El administrador escribe hashes nuevos (cambiar una contraseña) pero no lee los existentes, y no tiene `DELETE`: una cuenta se desactiva con `estado = 'inactivo'`. El bibliotecario **no** tiene `INSERT` sobre `usuarios`. Registra lectores solo con el procedimiento `registrar_lector` (`SECURITY DEFINER`, agregado en S26 para la API), que fija `rol = 'lector'`, así que no puede crear cuentas de otros perfiles. Además puede editar los datos de contacto y el estado de un lector (activarlo o suspenderlo).

**6. Triggers del Hito 4 con un rol distinto de `curso`.** La batería presta y devuelve como `bib_bibliotecario`. Los triggers `prestamo_estado` y `devolucion_estado` cambian `ejemplares.estado`, y `prestamo_auditar` y `devolucion_auditar` escriben en `prestamo_auditoria`, aunque el bibliotecario **no puede ni leer** esa tabla. Funciona porque los procedimientos son `SECURITY DEFINER`: el `INSERT` de adentro, y los triggers que dispara, corren como el dueño. Un trigger corre con los permisos de quien ejecuta la sentencia que lo dispara. Sin `SECURITY DEFINER`, el bibliotecario necesitaría `INSERT` en `prestamos`, `UPDATE` en `ejemplares` e `INSERT` en `prestamo_auditoria`. El `INSERT` directo del bibliotecario falla con `permission denied` **antes** de que corra el trigger.

**Celdas vacías a propósito:**
- Ningún perfil toca las tablas de carga (`rechazo_carga`, `stg_*`): las cargas CSV las corre `curso`.
- El auditor no ve `ejemplares_descuadre`: es una verificación de operación, no un reporte.
- Las funciones de apoyo no se le dan al lector, que no las necesita para nada.
