const app = document.querySelector('#app');
const toastRegion = document.querySelector('#toast-region');
const TOKEN_KEY = 'biblioteca_token';
const PROFILE_LABELS = { lector: 'Lector', bibliotecario: 'Bibliotecario', administrador: 'Administrador', auditor: 'Auditor' };
const PAGES = {
  lector: [{ id: 'catalogo', label: 'Explorar catálogo', icon: '⌕' }, { id: 'historial', label: 'Mis préstamos', icon: '◷' }],
  bibliotecario: [{ id: 'catalogo', label: 'Catálogo', icon: '⌕' }, { id: 'prestamos', label: 'Préstamos', icon: '↔' }, { id: 'lectores', label: 'Lectores', icon: '♙' }],
  administrador: [{ id: 'cuentas', label: 'Cuentas del sistema', icon: '♧' }],
  auditor: [{ id: 'reportes', label: 'Reportes', icon: '▤' }],
};
const REPORTS = {
  'top-libros': ['Libros más prestados', 'Los títulos con mayor circulación'],
  'mas-lectores': ['Lectores destacados', 'Lectores con más libros devueltos'],
  morosos: ['Lectores en mora', 'Personas con préstamos vencidos'],
  'prestamos-mora': ['Préstamos vencidos', 'Detalle de los préstamos pendientes'],
};
const state = { token: sessionStorage.getItem(TOKEN_KEY), profile: null, document: null, page: null, query: '', report: 'top-libros', bookForm: false, editBook: null, readerForm: false, accountForm: false, loading: false };

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function titleCase(value = '') { return String(value).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function toast(message, error = false) {
  const item = document.createElement('div'); item.className = `toast${error ? ' error' : ''}`; item.textContent = message;
  toastRegion.append(item); setTimeout(() => item.remove(), 3900);
}
async function api(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...options.headers };
  let response;
  try { response = await fetch(path, { ...options, headers }); }
  catch { throw new Error('No se pudo conectar con la API. Comprueba que el servidor esté activo.'); }
  if (response.status === 401 && path !== '/login') { signOut(false); throw new Error('La sesión venció. Inicia sesión nuevamente.'); }
  if (!response.ok) {
    let message = `La solicitud falló (${response.status})`;
    try { const body = await response.json(); message = body.error || message; } catch { /* respuesta sin JSON */ }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}
function busyButton(button, busy) { if (!button) return; button.disabled = busy; button.dataset.original ??= button.textContent; button.textContent = busy ? 'Guardando…' : button.dataset.original; }
function statusPill(status, extra = false) {
  let style = ['activo', 'disponible', 'devuelto'].includes(String(status).toLowerCase()) ? 'ok' : '';
  if (['suspendido', 'prestado', 'en mora'].includes(String(status).toLowerCase())) style = 'warn';
  if (['inactivo', 'baja', 'perdido', 'vencido'].includes(String(status).toLowerCase())) style = 'bad';
  if (extra) style = 'bad';
  return `<span class="status ${style}">${escapeHtml(status || '—')}</span>`;
}
function tableMarkup(rows, columns, actions = null) {
  if (!rows.length) return '<div class="empty-state"><div class="empty-icon">⌕</div><strong>No hay resultados</strong><span>Cuando existan registros, aparecerán aquí.</span></div>';
  return `<div class="panel table-wrap"><table class="data-table"><thead><tr>${columns.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('')}${actions ? '<th>Acciones</th>' : ''}</tr></thead><tbody>${rows.map((row) => `<tr>${columns.map(([key]) => {
    const value = row[key];
    if (key === 'estado' || key === 'perfil') return `<td>${statusPill(value)}</td>`;
    if (key === 'en_mora') return `<td>${value ? statusPill('En mora', true) : statusPill('Al día')}</td>`;
    if (key === 'fecha_devolucion') return `<td>${value ? escapeHtml(value) : statusPill('Abierto', true)}</td>`;
    if (key === 'disponibles') return `<td><strong>${escapeHtml(value ?? 0)}</strong></td>`;
    return `<td>${escapeHtml(value ?? '—')}</td>`;
  }).join('')}${actions ? `<td>${actions(row)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}
function pageHeader(kicker, title, description, actions = '') {
  return `<header class="page-head"><div><div class="page-kicker">${escapeHtml(kicker)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div><div class="head-actions">${actions}</div></header>`;
}
function loadingMarkup() { return '<div class="panel loading"><div class="spinner"></div>Consultando la base de datos…</div>'; }
function showError(container, error) { container.innerHTML = `<div class="panel error-panel"><strong>No se pudo completar la operación.</strong><br>${escapeHtml(error.message)}<br><a class="subtle-link" href="/docs" target="_blank" rel="noreferrer">Abrir documentación de la API</a></div>`; }

function renderLogin(errorText = '') {
  app.innerHTML = `<div class="login-layout"><section class="login-art"><div class="login-brand"><span class="brand-mark">B</span> Biblioteca</div><div class="art-copy"><div class="eyebrow">Gestión bibliotecaria</div><h1>Un mundo de historias, organizado.</h1><p>Consulta el catálogo, administra préstamos y mantén cada ejemplar en su lugar.</p></div><div class="art-footer">Sistema de gestión · PostgreSQL conectado en tiempo real</div></section><section class="login-panel"><form class="login-card" id="login-form"><div class="page-kicker">Acceso al sistema</div><h2>Bienvenido</h2><p>Ingresa con la cuenta asignada a tu perfil.</p>${errorText ? `<div class="error-panel" style="margin-bottom:18px">${escapeHtml(errorText)}</div>` : ''}<div class="field"><label for="username">Usuario</label><input class="input" id="username" name="usuario" autocomplete="username" placeholder="Tu nombre de usuario" required></div><div class="field"><label for="password">Contraseña</label><input class="input" id="password" name="contrasena" type="password" autocomplete="current-password" placeholder="Tu contraseña" required></div><button class="button" style="width:100%;margin-top:5px">Ingresar a la biblioteca</button></form></section></div>`;
}
function renderShell() {
  const pages = PAGES[state.profile] || [];
  if (!pages.some((page) => page.id === state.page)) state.page = pages[0]?.id;
  app.innerHTML = `<div class="shell"><aside class="sidebar" id="sidebar"><div class="side-brand"><span class="brand-mark">B</span><span>Biblioteca<br><small style="font:500 10px 'DM Sans';color:#aebdc3">Sistema de gestión</small></span></div><div class="nav-caption">Espacio de trabajo</div><nav class="nav-list" aria-label="Navegación">${pages.map((page) => `<button class="nav-link ${page.id === state.page ? 'active' : ''}" data-page="${page.id}"><span class="nav-icon">${page.icon}</span>${escapeHtml(page.label)}</button>`).join('')}</nav><div class="side-bottom"><div class="user-line"><span class="avatar">${escapeHtml((state.profile || 'U').slice(0, 1).toUpperCase())}</span><div class="user-meta"><strong>${escapeHtml(state.document || 'Usuario')}</strong><span>${escapeHtml(PROFILE_LABELS[state.profile] || state.profile)}</span></div></div><button class="logout" data-action="logout">↪ &nbsp; Cerrar sesión</button></div></aside><section class="main-area"><div class="topbar"><div style="display:flex;align-items:center;gap:12px"><button class="mobile-menu" data-action="menu" aria-label="Abrir menú">☰</button><span class="breadcrumb">Biblioteca <span style="color:#c3cbd2">/</span> ${escapeHtml(titleCase(state.page))}</span></div><div class="top-right"><span><i class="connection-dot"></i><span class="connection-label">Base de datos conectada</span></span><a class="subtle-link" href="/docs" target="_blank" rel="noreferrer">API docs ↗</a></div></div><div class="workspace" id="workspace"></div></section></div>`;
  loadPage();
}
function setWorkspace(html) { const workspace = document.querySelector('#workspace'); if (workspace) workspace.innerHTML = html; return workspace; }

async function loadPage() {
  if (!state.profile) return;
  if (state.page === 'catalogo') return loadCatalog();
  if (state.page === 'prestamos') return loadLoans();
  if (state.page === 'lectores') return loadReaders();
  if (state.page === 'historial') return loadHistory();
  if (state.page === 'reportes') return loadReports();
  if (state.page === 'cuentas') return loadAccounts();
}
async function loadCatalog() {
  const librarian = state.profile === 'bibliotecario';
  const actions = librarian ? `<button class="button" data-action="new-book">＋ Registrar libro</button>` : '';
  const workspace = setWorkspace(`${pageHeader(librarian ? 'Colección' : 'Descubre', 'Catálogo de libros', librarian ? 'Consulta y administra los títulos y ejemplares de la biblioteca.' : 'Encuentra tu próxima lectura entre los títulos disponibles.', actions)}<div id="catalog-content">${loadingMarkup()}</div>`);
  try {
    const query = encodeURIComponent(state.query || '');
    const rows = await api(`/libros?q=${query}`);
    if (!document.querySelector('#catalog-content')) return;
    const stats = `<div class="stats-grid"><div class="panel stat-card"><div class="stat-label">Títulos en catálogo</div><div class="stat-value">${rows.length}</div><div class="stat-foot">Resultados actuales</div></div><div class="panel stat-card"><div class="stat-label">Ejemplares disponibles</div><div class="stat-value">${rows.reduce((sum, book) => sum + Number(book.disponibles || 0), 0)}</div><div class="stat-foot">Listos para préstamo</div></div><div class="panel stat-card"><div class="stat-label">Categorías representadas</div><div class="stat-value">${new Set(rows.map((book) => book.categoria)).size}</div><div class="stat-foot">En esta búsqueda</div></div></div>`;
    const cards = rows.length ? `<div class="book-grid">${rows.map((book) => `<article class="panel book-card"><div class="book-top"><span class="book-category">${escapeHtml(book.categoria || 'General')}</span>${book.isbn ? `<span class="hint">ISBN ${escapeHtml(book.isbn)}</span>` : ''}</div><h3>${escapeHtml(book.titulo)}</h3><div class="book-author">${escapeHtml(book.autores || 'Autor no registrado')}</div><div class="book-meta"><span>${escapeHtml(book.anio_publicacion || 'Año no indicado')} · ${escapeHtml(book.editorial || 'Editorial no indicada')}</span><span class="availability ${Number(book.disponibles) ? '' : 'none'}">${Number(book.disponibles) ? `${escapeHtml(book.disponibles)} disponibles` : 'Sin disponibilidad'}</span></div>${librarian ? `<div class="card-actions"><button class="button secondary small" data-action="edit-book" data-isbn="${escapeHtml(book.isbn)}">Editar</button><button class="button danger small" data-action="retire-book" data-isbn="${escapeHtml(book.isbn)}">Dar de baja</button></div>` : ''}</article>`).join('')}</div>` : '<div class="panel empty-state"><div class="empty-icon">▤</div><strong>No encontramos títulos</strong><span>Prueba con otro término de búsqueda.</span></div>';
    const content = document.querySelector('#catalog-content');
    if (content) {
      content.innerHTML = `${stats}<div class="toolbar"><form id="catalog-search" class="search-form"><input class="input" name="q" value="${escapeHtml(state.query)}" placeholder="Buscar por título, autor o ISBN…"><button class="button secondary">Buscar</button></form><span class="hint">${rows.length} título${rows.length === 1 ? '' : 's'}</span></div>${state.bookForm ? '' : cards}`;
      if (librarian && state.bookForm) renderBookForm(content, state.editBook);
    }
  } catch (error) { const content = document.querySelector('#catalog-content'); if (content) showError(content, error); }
}
function renderBookForm(container, book = state.editBook) {
  if (!container) return;
  container.insertAdjacentHTML('afterbegin', `<form class="panel form-panel" id="book-form"><h2>${book ? 'Editar información del libro' : 'Registrar un título'}</h2><div class="form-grid"><div class="field"><label>ISBN · 13 dígitos</label><input class="input" name="isbn" value="${escapeHtml(book?.isbn || '')}" ${book ? 'readonly' : ''} required pattern="[0-9]{13}" placeholder="9780000000000"></div><div class="field"><label>Título</label><input class="input" name="titulo" value="${escapeHtml(book?.titulo || '')}" required maxlength="200"></div><div class="field"><label>Autores</label><input class="input" name="autores" value="${escapeHtml(book?.autores || '')}" required placeholder="Separa varios autores con coma"></div><div class="field"><label>Categoría</label><input class="input" name="categoria" value="${escapeHtml(book?.categoria || '')}" required placeholder="Novela, historia…"></div><div class="field"><label>Año de publicación</label><input class="input" name="anio_publicacion" type="number" min="1450" max="2100" value="${escapeHtml(book?.anio_publicacion || '')}"></div><div class="field"><label>Editorial</label><input class="input" name="editorial" value="${escapeHtml(book?.editorial || '')}"></div>${book ? '' : '<div class="field"><label>Ejemplares iniciales</label><input class="input" name="ejemplares" type="number" min="0" max="100" value="1"></div>'}</div><div class="head-actions"><button class="button">${book ? 'Guardar cambios' : 'Crear libro'}</button><button type="button" class="button secondary" data-action="cancel-book">Cancelar</button></div></form>`);
}
async function loadLoans() {
  const workspace = setWorkspace(`${pageHeader('Circulación', 'Préstamos y devoluciones', 'Registra movimientos y consulta los préstamos abiertos.', '<button class="button" data-action="new-loan">＋ Registrar préstamo</button>')}<div id="loan-form-slot"></div><div id="loans-content">${loadingMarkup()}</div>`);
  if (state.loanForm) renderLoanForm(workspace.querySelector('#loan-form-slot'));
  try {
    const rows = await api('/prestamos');
    const content = document.querySelector('#loans-content'); if (!content) return;
    const open = rows.filter((row) => !row.fecha_devolucion);
    const overdue = rows.filter((row) => row.en_mora);
    content.innerHTML = `<div class="stats-grid"><div class="panel stat-card"><div class="stat-label">Préstamos registrados</div><div class="stat-value">${rows.length}</div><div class="stat-foot">Historial completo</div></div><div class="panel stat-card"><div class="stat-label">Préstamos abiertos</div><div class="stat-value">${open.length}</div><div class="stat-foot">Pendientes de devolución</div></div><div class="panel stat-card"><div class="stat-label">En mora</div><div class="stat-value">${overdue.length}</div><div class="stat-foot">Fecha de entrega vencida</div></div></div>${tableMarkup(rows, [['titulo', 'Libro'], ['lector', 'Lector'], ['documento_lector', 'Documento'], ['correo_lector', 'Correo'], ['telefono_lector', 'Teléfono'], ['codigo_inventario', 'Ejemplar'], ['fecha_prestamo', 'Préstamo'], ['fecha_esperada', 'Fecha esperada'], ['fecha_devolucion', 'Devolución'], ['en_mora', 'Mora']], (row) => `${row.en_mora ? `<button class="row-action" data-action="notify-overdue" data-reader="${escapeHtml(row.lector)}">Enviar notificación</button>` : ''}${!row.fecha_devolucion ? `<button class="row-action" data-action="return-loan" data-id="${escapeHtml(row.id_prestamo)}">Registrar devolución</button>` : statusPill('Cerrado')}`)}`;
  } catch (error) { const content = document.querySelector('#loans-content'); if (content) showError(content, error); }
}
function renderLoanForm(slot) {
  if (!slot) return;
  slot.innerHTML = `<form class="panel form-panel" id="loan-form"><h2>Nuevo préstamo</h2><div class="form-grid"><div class="field"><label>Documento del lector</label><input class="input" name="documento" required inputmode="numeric" placeholder="Documento de identidad"></div><div class="field"><label>Código del ejemplar</label><input class="input" name="codigo_inventario" required placeholder="9780000000000-001"></div><div class="field"><label>Plazo del préstamo</label><div class="input" aria-readonly="true" style="background:#f8f9fb;color:#657481">14 días · plazo fijo</div></div></div><div class="head-actions"><button class="button">Confirmar préstamo</button><button type="button" class="button secondary" data-action="cancel-loan">Cancelar</button></div></form>`;
}
async function loadReaders() {
  const workspace = setWorkspace(`${pageHeader('Personas', 'Directorio de lectores', 'Consulta el estado de cada lector y sus préstamos abiertos.', '<button class="button" data-action="new-reader">＋ Registrar lector</button>')}<div id="reader-form-slot"></div><div id="readers-content">${loadingMarkup()}</div>`);
  if (state.readerForm) renderReaderForm(workspace.querySelector('#reader-form-slot'));
  try {
    const rows = await api(`/lectores?q=${encodeURIComponent(state.query)}`);
    const content = document.querySelector('#readers-content'); if (!content) return;
    content.innerHTML = `<div class="toolbar"><form id="reader-search" class="search-form"><input class="input" name="q" value="${escapeHtml(state.query)}" placeholder="Buscar por nombre o documento…"><button class="button secondary">Buscar</button></form><span class="hint">${rows.length} lectores</span></div>${tableMarkup(rows, [['nombre', 'Nombre'], ['documento', 'Documento'], ['correo', 'Correo'], ['telefono', 'Teléfono'], ['prestamos_abiertos', 'Préstamos abiertos'], ['en_mora', 'Estado de mora'], ['estado', 'Cuenta']], (row) => `<button class="row-action" data-action="reader-status" data-document="${escapeHtml(row.documento)}" data-status="${escapeHtml(row.estado)}">${row.estado === 'activo' ? 'Suspender' : 'Activar'}</button>`)}`;
  } catch (error) { const content = document.querySelector('#readers-content'); if (content) showError(content, error); }
}
function renderReaderForm(slot) {
  if (!slot) return;
  slot.innerHTML = `<form class="panel form-panel" id="reader-form"><h2>Crear cuenta de lector</h2><div class="form-grid"><div class="field"><label>Documento</label><input class="input" name="documento" required pattern="[0-9]{6,15}" placeholder="6 a 15 dígitos"></div><div class="field"><label>Nombre completo</label><input class="input" name="nombre" required maxlength="100"></div><div class="field"><label>Correo electrónico</label><input class="input" name="correo" type="email" required></div><div class="field"><label>Teléfono</label><input class="input" name="telefono"></div><div class="field"><label>Contraseña inicial</label><input class="input" name="contrasena" type="password" minlength="8" placeholder="Vacío: se usa el documento"></div></div><div class="head-actions"><button class="button">Registrar lector</button><button type="button" class="button secondary" data-action="cancel-reader">Cancelar</button></div></form>`;
}
async function loadHistory() {
  const workspace = setWorkspace(`${pageHeader('Tu actividad', 'Mis préstamos', 'Revisa tus préstamos activos y el historial de devoluciones.')}<div id="history-content">${loadingMarkup()}</div>`);
  try {
    const rows = await api('/mis-prestamos'); const content = document.querySelector('#history-content'); if (!content) return;
    const active = rows.filter((row) => !row.fecha_devolucion).length;
    content.innerHTML = `<div class="stats-grid"><div class="panel stat-card"><div class="stat-label">Préstamos en tu historial</div><div class="stat-value">${rows.length}</div><div class="stat-foot">Actividad registrada</div></div><div class="panel stat-card"><div class="stat-label">Actualmente contigo</div><div class="stat-value">${active}</div><div class="stat-foot">Devuelve a tiempo para evitar mora</div></div></div>${tableMarkup(rows, [['titulo', 'Libro'], ['codigo_inventario', 'Ejemplar'], ['fecha_prestamo', 'Fecha de préstamo'], ['fecha_esperada', 'Fecha esperada'], ['fecha_devolucion', 'Fecha de devolución'], ['en_mora', 'Estado']])}`;
  } catch (error) { const content = document.querySelector('#history-content'); if (content) showError(content, error); }
}
async function loadReports() {
  const workspace = setWorkspace(`${pageHeader('Análisis', 'Reportes de biblioteca', 'Indicadores de circulación y actividad de los lectores.')}<div class="report-grid">${Object.entries(REPORTS).map(([key, [name, desc]]) => `<button class="report-choice ${state.report === key ? 'active' : ''}" data-action="choose-report" data-report="${key}"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(desc)}</span></button>`).join('')}</div><div id="report-content">${loadingMarkup()}</div>`);
  try {
    const rows = await api(`/reportes/${state.report}`); const content = document.querySelector('#report-content'); if (!content) return;
    const columns = rows[0] ? Object.keys(rows[0]).map((key) => [key, titleCase(key)]) : [];
    content.innerHTML = `<div class="toolbar"><span class="hint">${escapeHtml(REPORTS[state.report][0])}</span><span class="hint">${rows.length} registros</span></div>${tableMarkup(rows, columns)}`;
  } catch (error) { const content = document.querySelector('#report-content'); if (content) showError(content, error); }
}
async function loadAccounts() {
  const workspace = setWorkspace(`${pageHeader('Administración', 'Cuentas del sistema', 'Administra los perfiles y el acceso del equipo.', '<button class="button" data-action="new-account">＋ Crear cuenta</button>')}<div id="account-form-slot"></div><div id="accounts-content">${loadingMarkup()}</div>`);
  if (state.accountForm) renderAccountForm(workspace.querySelector('#account-form-slot'));
  try {
    const rows = await api('/cuentas'); const content = document.querySelector('#accounts-content'); if (!content) return;
    content.innerHTML = `<div class="toolbar"><span class="hint">Cuentas personales y lectores</span><span class="hint">${rows.length} cuentas</span></div>${tableMarkup(rows, [['usuario', 'Usuario'], ['nombre', 'Nombre'], ['correo', 'Correo'], ['perfil', 'Perfil'], ['estado', 'Estado']], (row) => `<button class="row-action" data-action="account-status" data-id="${escapeHtml(row.id_usuario)}" data-status="${escapeHtml(row.estado)}">${row.estado === 'activo' ? 'Desactivar' : 'Activar'}</button>`)}`;
  } catch (error) { const content = document.querySelector('#accounts-content'); if (content) showError(content, error); }
}
function renderAccountForm(slot) {
  if (!slot) return;
  slot.innerHTML = `<form class="panel form-panel" id="account-form"><h2>Crear cuenta de personal</h2><div class="form-grid"><div class="field"><label>Usuario de acceso</label><input class="input" name="usuario" required></div><div class="field"><label>Perfil</label><select class="select" name="perfil"><option value="bibliotecario">Bibliotecario</option><option value="auditor">Auditor</option><option value="administrador">Administrador</option></select></div><div class="field"><label>Documento</label><input class="input" name="documento" required></div><div class="field"><label>Nombre completo</label><input class="input" name="nombre" required></div><div class="field"><label>Correo</label><input class="input" name="correo" type="email" required></div><div class="field"><label>Teléfono</label><input class="input" name="telefono"></div><div class="field"><label>Contraseña inicial · mínimo 8 caracteres</label><input class="input" name="contrasena" type="password" minlength="8" required></div></div><div class="head-actions"><button class="button">Crear cuenta</button><button type="button" class="button secondary" data-action="cancel-account">Cancelar</button></div></form>`;
}

function signOut(notify = true) {
  if (state.token) fetch('/logout', { method: 'POST', headers: { Authorization: `Bearer ${state.token}` } }).catch(() => {});
  sessionStorage.removeItem(TOKEN_KEY); state.token = null; state.profile = null; state.document = null;
  if (notify) toast('Sesión cerrada.'); renderLogin();
}
function formObject(form) { return Object.fromEntries(new FormData(form).entries()); }
function closeMobileNav() { document.querySelector('#sidebar')?.classList.remove('open'); }

app.addEventListener('click', async (event) => {
  const pageButton = event.target.closest('[data-page]');
  if (pageButton) { state.page = pageButton.dataset.page; state.query = ''; state.bookForm = false; state.editBook = null; state.loanForm = false; state.readerForm = false; state.accountForm = false; closeMobileNav(); renderShell(); return; }
  const button = event.target.closest('[data-action]'); if (!button) return;
  const { action } = button.dataset;
  if (action === 'logout') return signOut();
  if (action === 'menu') return document.querySelector('#sidebar')?.classList.toggle('open');
  if (action === 'new-book') { state.bookForm = true; state.editBook = null; return loadCatalog(); }
  if (action === 'cancel-book') { state.bookForm = false; state.editBook = null; return loadCatalog(); }
  if (action === 'edit-book') {
    try { const book = await api(`/libros/${encodeURIComponent(button.dataset.isbn)}`); state.bookForm = true; state.editBook = book; await loadCatalog(); }
    catch (error) { toast(error.message, true); }
    return;
  }
  if (action === 'retire-book' && confirm('¿Dar de baja este libro? Se conservará el historial de préstamos.')) {
    try { await api(`/libros/${encodeURIComponent(button.dataset.isbn)}`, { method: 'DELETE' }); toast('Libro dado de baja.'); loadCatalog(); } catch (error) { toast(error.message, true); }
    return;
  }
  if (action === 'new-loan') { state.loanForm = true; return loadLoans(); }
  if (action === 'cancel-loan') { state.loanForm = false; return loadLoans(); }
  if (action === 'return-loan' && confirm('¿Confirmar la devolución de este ejemplar?')) {
    try { await api(`/prestamos/${encodeURIComponent(button.dataset.id)}/devolucion`, { method: 'POST', body: JSON.stringify({}) }); toast('Devolución registrada. El ejemplar vuelve a estar disponible.'); loadLoans(); }
    catch (error) { toast(error.message, true); }
    return;
  }
  if (action === 'notify-overdue') { toast(`Acción de demostración para ${button.dataset.reader}: el envío de correos no está implementado.`); return; }
  if (action === 'new-reader') { state.readerForm = true; return loadReaders(); }
  if (action === 'cancel-reader') { state.readerForm = false; return loadReaders(); }
  if (action === 'reader-status') {
    const next = button.dataset.status === 'activo' ? 'suspendido' : 'activo';
    try { await api(`/lectores/${encodeURIComponent(button.dataset.document)}`, { method: 'PATCH', body: JSON.stringify({ estado: next }) }); toast(`Lector ${next === 'activo' ? 'activado' : 'suspendido'}.`); loadReaders(); }
    catch (error) { toast(error.message, true); }
    return;
  }
  if (action === 'choose-report') { state.report = button.dataset.report; loadReports(); return; }
  if (action === 'new-account') { state.accountForm = true; return loadAccounts(); }
  if (action === 'cancel-account') { state.accountForm = false; return loadAccounts(); }
  if (action === 'account-status') {
    const next = button.dataset.status === 'activo' ? 'inactivo' : 'activo';
    try { await api(`/cuentas/${encodeURIComponent(button.dataset.id)}`, { method: 'PATCH', body: JSON.stringify({ estado: next }) }); toast(`Cuenta ${next === 'activo' ? 'activada' : 'desactivada'}.`); loadAccounts(); }
    catch (error) { toast(error.message, true); }
  }
});

app.addEventListener('submit', async (event) => {
  event.preventDefault(); const form = event.target; const submit = form.querySelector('button[type="submit"],button:not([type])'); busyButton(submit, true);
  try {
    if (form.id === 'login-form') {
      const credentials = formObject(form);
      const result = await api('/login', { method: 'POST', body: JSON.stringify(credentials) });
      state.token = result.token; state.profile = result.perfil; state.document = result.documento; sessionStorage.setItem(TOKEN_KEY, result.token);
      state.page = PAGES[state.profile]?.[0]?.id || null; toast(`Sesión iniciada como ${PROFILE_LABELS[state.profile] || state.profile}.`); renderShell(); return;
    }
    if (form.id === 'catalog-search') { state.query = formObject(form).q.trim(); return loadCatalog(); }
    if (form.id === 'reader-search') { state.query = formObject(form).q.trim(); return loadReaders(); }
    if (form.id === 'book-form') {
      const fields = formObject(form); const book = { isbn: fields.isbn.trim(), titulo: fields.titulo.trim(), categoria: fields.categoria.trim(), autores: fields.autores.split(',').map((name) => name.trim()).filter(Boolean), anio_publicacion: fields.anio_publicacion ? Number(fields.anio_publicacion) : null, editorial: fields.editorial.trim() || null };
      if (state.editBook) { await api(`/libros/${encodeURIComponent(state.editBook.isbn)}`, { method: 'PUT', body: JSON.stringify(book) }); toast('Libro actualizado.'); }
      else { book.ejemplares = Number(fields.ejemplares); await api('/libros', { method: 'POST', body: JSON.stringify(book) }); toast('Libro registrado en el catálogo.'); }
      state.bookForm = false; state.editBook = null; await loadCatalog(); return;
    }
    if (form.id === 'loan-form') {
      const fields = formObject(form); await api('/prestamos', { method: 'POST', body: JSON.stringify({ documento: fields.documento.trim(), codigo_inventario: fields.codigo_inventario.trim() }) });
      state.loanForm = false; toast('Préstamo registrado.'); await loadLoans(); return;
    }
    if (form.id === 'reader-form') {
      const fields = formObject(form); const reader = { documento: fields.documento.trim(), nombre: fields.nombre.trim(), correo: fields.correo.trim(), telefono: fields.telefono.trim() || null };
      if (fields.contrasena) reader.contrasena = fields.contrasena;
      await api('/lectores', { method: 'POST', body: JSON.stringify(reader) }); state.readerForm = false; toast('Lector registrado.'); await loadReaders(); return;
    }
    if (form.id === 'account-form') {
      const fields = formObject(form); fields.documento = fields.documento.trim(); fields.nombre = fields.nombre.trim(); fields.correo = fields.correo.trim(); fields.telefono = fields.telefono.trim() || null;
      await api('/cuentas', { method: 'POST', body: JSON.stringify(fields) }); state.accountForm = false; toast('Cuenta creada.'); await loadAccounts(); return;
    }
  } catch (error) { toast(error.message, true); }
  finally { if (submit?.isConnected) busyButton(submit, false); }
});

async function initialize() {
  if (!state.token) { renderLogin(); return; }
  try {
    const session = await api('/sesion'); state.profile = session.perfil; state.document = session.documento;
    state.page = PAGES[state.profile]?.[0]?.id || null; renderShell();
  } catch { sessionStorage.removeItem(TOKEN_KEY); state.token = null; renderLogin(); }
}
initialize();
