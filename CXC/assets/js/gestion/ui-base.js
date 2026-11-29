/* ============================================================
   Gestion (UI · núcleo) — estado, carga de datos, navegación,
   modales, filtros y campana de alertas.
   Las vistas viven en ui-vistas.js, el formulario en ui-form.js,
   el detalle/visor en ui-detalle.js y los reportes en reportes.js.
   ============================================================ */
(function (root) {
  'use strict';
  var Core = root.GestionCore, Repo = root.GestionRepo, cfg = root.GestionConfig;
  var G = root.Gestion = {};
  var esc = Core.esc;

  var VISTAS = [
    { id: 'dashboard',    label: 'Dashboard',        icono: 'bi-speedometer2' },
    { id: 'historial',    label: 'Historial',        icono: 'bi-clock-history' },
    { id: 'expediente',   label: 'Expediente',       icono: 'bi-folder2-open' },
    { id: 'alertas',      label: 'Alertas',          icono: 'bi-bell' },
    { id: 'productividad', label: 'Productividad',   icono: 'bi-bar-chart-line', soloGerencia: true },
    { id: 'config',       label: 'Configuración',    icono: 'bi-gear', soloGerencia: true }
  ];
  var filtrosVacios = function () { return { desde: '', hasta: '', cliente: '', colaborador: '', medio: '', estado: '', compromiso: '', evidencia: '', q: '', anuladas: false }; };

  var S = G.S = {
    listo: false, cargando: false, error: null, instal: null, user: null,
    cfgAlertas: JSON.parse(JSON.stringify(cfg.alertas)), rolesGerencia: cfg.rolesGerencia.slice(),
    gestiones: [], usuarios: [], asignaciones: [], autorizados: null, cartera: Core.armarCartera(null),
    vista: 'dashboard', filtros: filtrosVacios(), pagina: 1, expCliente: '', alertasAmbito: 'mias', ultimaCarga: 0, iniciado: false
  };
  G.VISTAS = VISTAS; G.filtrosVacios = filtrosVacios;

  /* ---------- utilidades compartidas ---------- */
  G.esc = esc;
  G.toast = function (msg, err) { if (root.CXC && root.CXC.toast) root.CXC.toast(msg, err); else console[err ? 'error' : 'log'](msg); };
  G.ctx = function () { return { cartera: S.cartera, hoy: Core.hoyISO(), cfg: S.cfgAlertas, autorizados: S.autorizados }; };
  G.el = function (id) { return document.getElementById(id); };
  G.puedeVer = function (v) { return !v.soloGerencia || (S.user && S.user.esGerencia); };
  G.puedeEditar = function (g) { return !!S.user && !g.anulada && (g.colaborador_id === S.user.id || S.user.esGerencia); };
  G.estadoChip = function (id) { var e = Core.estadoInfo(id); return '<span class="gx-chip ' + e.tono + '">' + esc(e.label) + '</span>'; };
  G.medioLabel = function (id) { return Core.medioInfo(cfg, id).label; };
  G.medioIcono = function (id) { return Core.medioInfo(cfg, id).icono || 'bi-chat'; };
  G.motivoLabel = function (id) { return Core.motivoLabel(cfg, id); };
  G.usuarioNombre = function (id) { var u = S.usuarios.filter(function (x) { return x.id === id; })[0]; return u ? (u.nombre || u.rol || id) : '—'; };
  G.error = function (e) { return (e && e.message) ? e.message : String(e || 'Error'); };

  /** Catálogo de clientes: cartera (autorizados) + clientes con historial que ya no tienen saldo */
  G.catalogo = function () {
    var m = new Map();
    (S.cartera.clientes || []).forEach(function (c) { if (!S.autorizados || S.autorizados.has(c.clave)) m.set(c.clave, { nombre: c.nombre, clave: c.clave, total: c.total, vencido: c.vencido, enCartera: true }); });
    S.gestiones.forEach(function (g) { if (!m.has(g.cliente_clave)) m.set(g.cliente_clave, { nombre: g.cliente_nombre, clave: g.cliente_clave, total: 0, vencido: 0, enCartera: false }); });
    return Array.from(m.values()).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  };
  G.filtradas = function () { return Core.aplicarFiltros(S.gestiones, S.filtros, G.ctx()); };
  G.gestionesCliente = function (clave) { return S.gestiones.filter(function (g) { return g.cliente_clave === clave; }); };

  /* ---------- modales ---------- */
  G.modal = function (o) {
    var rootEl = G.el('gxModalRoot'); if (!rootEl) return null;
    var prev = G.el(o.id); if (prev) prev.remove();
    var d = document.createElement('div');
    d.className = 'gx-overlay open' + (o.top ? ' top' : ''); d.id = o.id;
    d.innerHTML = '<div class="gx-modal ' + (o.tam || '') + '" role="dialog" aria-modal="true" aria-label="' + esc(o.titulo) + '">' +
      '<div class="gx-mh"><div><div class="t">' + (o.tituloHTML || esc(o.titulo)) + '</div>' + (o.subtitulo ? '<div class="s">' + esc(o.subtitulo) + '</div>' : '') + '</div>' +
      '<button class="gx-mx" aria-label="Cerrar" onclick="Gestion.cerrar(\'' + o.id + '\')"><i class="bi bi-x-lg"></i></button></div>' +
      '<div class="gx-mb" id="' + o.id + '_b">' + (o.cuerpo || '') + '</div>' +
      (o.pie ? '<div class="gx-mf" id="' + o.id + '_f">' + o.pie + '</div>' : '') + '</div>';
    d.addEventListener('mousedown', function (e) { if (e.target === d && o.cerrarFuera !== false) G.cerrar(o.id); });
    d._alCerrar = o.alCerrar || null;
    rootEl.appendChild(d);
    return d;
  };
  G.cerrar = function (id) { var d = G.el(id); if (!d) return; if (d._alCerrar) { try { if (d._alCerrar() === false) return; } catch (e) {} } d.remove(); };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var abiertos = document.querySelectorAll('#gxModalRoot .gx-overlay');
    if (abiertos.length) G.cerrar(abiertos[abiertos.length - 1].id);
  });

  G.confirmar = function (o) {
    return new Promise(function (res) {
      var hecho = false, fin = function (v) { if (hecho) return; hecho = true; G.cerrar('gxConf'); res(v); };
      G.modal({ id: 'gxConf', top: true, tam: 'sm', titulo: o.titulo || 'Confirmar', cerrarFuera: false, alCerrar: function () { if (!hecho) { hecho = true; res(false); } },
        cuerpo: '<div style="font-size:13.5px;line-height:1.5">' + (o.html || esc(o.mensaje || '')) + '</div>',
        pie: '<button class="gx-btn" id="gxConfNo">' + esc(o.cancelar || 'Cancelar') + '</button><button class="gx-btn ' + (o.peligro ? 'danger' : 'pri') + '" id="gxConfSi">' + esc(o.aceptar || 'Aceptar') + '</button>' });
      G.el('gxConfNo').onclick = function () { fin(false); }; G.el('gxConfSi').onclick = function () { fin(true); }; G.el('gxConfSi').focus();
    });
  };
  /** Pide un texto obligatorio (p. ej. motivo de anulación). Devuelve null si se cancela. */
  G.pedirTexto = function (o) {
    return new Promise(function (res) {
      var hecho = false, fin = function (v) { if (hecho) return; hecho = true; G.cerrar('gxTxt'); res(v); };
      G.modal({ id: 'gxTxt', top: true, tam: 'sm', titulo: o.titulo, cerrarFuera: false, alCerrar: function () { if (!hecho) { hecho = true; res(null); } },
        cuerpo: '<div class="gx-fld"><label>' + esc(o.etiqueta) + ' <span class="req">*</span></label><textarea class="gx-in" id="gxTxtV" rows="3" placeholder="' + esc(o.placeholder || '') + '"></textarea><div class="gx-err" id="gxTxtE"></div></div>',
        pie: '<button class="gx-btn" id="gxTxtNo">Cancelar</button><button class="gx-btn danger" id="gxTxtSi">' + esc(o.aceptar || 'Aceptar') + '</button>' });
      G.el('gxTxtNo').onclick = function () { fin(null); };
      G.el('gxTxtSi').onclick = function () {
        var v = G.el('gxTxtV').value.trim();
        if (v.length < (o.min || 5)) { G.el('gxTxtE').textContent = 'Escriba al menos ' + (o.min || 5) + ' caracteres.'; return; }
        fin(v);
      };
      G.el('gxTxtV').focus();
    });
  };

  /* ---------- carga de datos ---------- */
  G.cartera = function () {
    var raw = (root.CXC && root.CXC.getCartera) ? root.CXC.getCartera() : null;
    S.cartera = Core.armarCartera(raw);
    return S.cartera;
  };

  G.cargar = async function (silencioso) {
    if (S.cargando) return;
    S.cargando = true; S.error = null;
    if (!silencioso) G.render();
    try {
      S.user = Repo.usuarioActual();
      if (!S.user) throw new Repo.GestionError('No hay una sesión activa.', 'SESION');
      G.cartera();
      S.instal = await Repo.verificarInstalacion();
      if (!S.instal.ok) { S.gestiones = []; S.listo = true; return; }
      var r = await Promise.all([Repo.cargarConfig(), Repo.listarGestiones(), Repo.listarUsuarios(), Repo.listarAsignaciones().catch(function () { return []; })]);
      S.cfgAlertas = r[0].alertas; S.rolesGerencia = r[0].rolesGerencia;
      S.user.esGerencia = Core.esGerenciaRol(S.user.rol, S.rolesGerencia);
      S.gestiones = r[1]; S.usuarios = r[2]; S.asignaciones = r[3];
      var propias = S.asignaciones.filter(function (a) { return a.usuario_id === S.user.id; });
      S.autorizados = (!S.user.esGerencia && propias.length) ? new Set(propias.map(function (a) { return a.cliente_clave; })) : null;
      S.listo = true; S.ultimaCarga = Date.now();
    } catch (e) {
      S.error = G.error(e); console.error('Gestion.cargar:', e);
    } finally {
      S.cargando = false;
      G.render(); G.actualizarBadge(); G.pintarContadores();
    }
  };
  G.recargar = function () { return G.cargar(true); };

  /* ---------- navegación ---------- */
  G.iniciar = function () {
    if (S.iniciado) return; S.iniciado = true;
    G.cargar(true);
    root.addEventListener('cxc:cartera', function () { G.cartera(); if (S.listo) { G.render(); G.actualizarBadge(); } });
    root.addEventListener('focus', function () { if (S.listo && !S.cargando && Date.now() - S.ultimaCarga > 180000 && !document.querySelector('#gxModalRoot .gx-overlay')) G.recargar(); });
  };
  G.alMostrar = function () { if (!S.iniciado) G.iniciar(); G.cartera(); G.render(); if (S.listo && Date.now() - S.ultimaCarga > 60000 && !S.cargando) G.recargar(); };
  G.ir = function (vista, opc) {
    var v = VISTAS.filter(function (x) { return x.id === vista; })[0];
    if (!v || !G.puedeVer(v)) vista = 'dashboard';
    S.vista = vista; if (opc && opc.filtros) { S.filtros = Object.assign(filtrosVacios(), opc.filtros); S.pagina = 1; }
    if (root.CXC && root.CXC.navigate) root.CXC.navigate('gestion'); else G.render();
  };
  G.irA = function (vista, filtros) { G.ir(vista, filtros ? { filtros: filtros } : null); };

  /* ---------- filtros ---------- */
  G.setFiltro = function (k, v) { S.filtros[k] = v; S.pagina = 1; G.renderVista(); };
  var _deb;
  G.setBusqueda = function (v) { S.filtros.q = v; S.pagina = 1; clearTimeout(_deb); _deb = setTimeout(G.renderVista, 220); };
  G.limpiarFiltros = function () { S.filtros = filtrosVacios(); S.pagina = 1; G.renderCabecera(); G.renderVista(); };
  G.preset = function (tipo) {
    var h = new Date(), f = Core.hoyISO(h);
    if (tipo === 'hoy') { S.filtros.desde = f; S.filtros.hasta = f; }
    else if (tipo === '7') { S.filtros.desde = Core.sumaDias(f, -6); S.filtros.hasta = f; }
    else if (tipo === 'mes') { S.filtros.desde = f.slice(0, 8) + '01'; S.filtros.hasta = f; }
    else { S.filtros.desde = ''; S.filtros.hasta = ''; }
    S.pagina = 1; G.renderCabecera(); G.renderVista();
  };

  /* ---------- campana y contadores ---------- */
  G.alertasUsuario = function () {
    var soloMias = !S.user || !S.user.esGerencia || S.alertasAmbito === 'mias';
    return Core.alertas(S.gestiones, G.ctx(), { usuarioId: soloMias ? (S.user && S.user.id) : null });
  };
  G.actualizarBadge = function () {
    var b = G.el('gxBadge'); if (!b) return;
    var n = 0; try { if (S.listo && S.instal && S.instal.ok) { var s = S.alertasAmbito; S.alertasAmbito = (S.user && S.user.esGerencia) ? 'todas' : 'mias'; n = G.alertasUsuario().total; S.alertasAmbito = s; } } catch (e) {}
    b.textContent = n > 99 ? '99+' : String(n); b.hidden = !n;
    var bell = G.el('gxBell'); if (bell) bell.title = n ? n + ' alerta' + (n !== 1 ? 's' : '') + ' de gestión de clientes' : 'Sin alertas de gestión de clientes';
  };
  G.pintarContadores = function () {
    if (!S.listo) return;
    var cuenta = {}; S.gestiones.forEach(function (g) { if (!g.anulada) cuenta[g.cliente_clave] = (cuenta[g.cliente_clave] || 0) + 1; });
    document.querySelectorAll('[data-gx-count]').forEach(function (e) { var n = cuenta[e.getAttribute('data-gx-count')] || 0; e.textContent = n ? String(n) : ''; });
  };

  /* ---------- accesos directos (desde Antigüedad de Saldo / Estado de Cuenta) ---------- */
  G.abrirExpediente = function (nombre) { S.expCliente = Core.clave(nombre); G.ir('expediente'); };
  G.nueva = function (opc) { if (G.Form) G.Form.abrir(opc || {}); };
  G.detalle = function (id) { if (G.Detalle) G.Detalle.abrir(id); };

  /* ---------- render de la página ---------- */
  G.render = function () { G.renderCabecera(); G.renderVista(); G.marcarMenu(); };
  G.marcarMenu = function () {
    VISTAS.forEach(function (v) {
      var e = G.el('navGx_' + v.id); if (!e) return;
      e.classList.toggle('active', S.vista === v.id && G.el('pgGestion') && G.el('pgGestion').classList.contains('active'));
      e.style.display = G.puedeVer(v) ? '' : 'none';
    });
  };
  G.instalacionHTML = function () {
    var i = S.instal || { faltan: [], detalle: [] }, admin = S.user && S.user.esAdmin;
    return '<div class="gx-banner warn"><i class="bi bi-database-exclamation"></i><div><b>El módulo todavía no está instalado en esta base de datos.</b><br>' +
      (i.faltan.length ? 'Falta: ' + i.faltan.map(function (f) { return '<code>' + esc(f) + '</code>'; }).join(', ') + '.<br>' : '') +
      (i.detalle && i.detalle.length ? esc(i.detalle.join(' · ')) + '<br>' : '') +
      (admin ? 'Un administrador debe abrir <b>Supabase → SQL Editor</b>, pegar y ejecutar el archivo <code>CXC/sql/gestion_clientes.sql</code> (una sola vez) y luego recargar esta página.'
             : 'Pida a un administrador que ejecute el archivo <code>CXC/sql/gestion_clientes.sql</code> en Supabase.') + '</div></div>';
  };
  G.renderCabecera = function () {
    var r = G.el('gxRoot'); if (!r) return;
    var tabs = VISTAS.filter(G.puedeVer).map(function (v) {
      return '<button class="gx-tab ' + (S.vista === v.id ? 'on' : '') + '" onclick="Gestion.ir(\'' + v.id + '\')"><i class="bi ' + v.icono + '"></i> ' + v.label + '</button>';
    }).join('');
    var hayFiltros = (S.vista === 'dashboard' || S.vista === 'historial' || S.vista === 'productividad') && S.instal && S.instal.ok && S.listo;
    r.innerHTML =
      '<div class="gx-head"><div><div class="gx-title"><i class="bi bi-people"></i> Gestión y Seguimiento de Clientes</div>' +
      '<div class="gx-sub">Trazabilidad de las comunicaciones de cobro, envío de facturas, estados de cuenta, reclamaciones y compromisos de pago.</div></div>' +
      '</div>' +
      '<div class="gx-tabs no-print">' + tabs + '</div>' +
      (hayFiltros ? '<div id="gxFiltros">' + G.filtrosHTML() + '</div>' : '') +
      '<div id="gxVista"></div>';
  };
  G.renderVista = function () {
    var v = G.el('gxVista'); if (!v) return;
    if (S.cargando && !S.listo) { v.innerHTML = '<div class="gx-card"><div class="gx-empty"><i class="bi bi-hourglass-split"></i>Cargando gestiones…</div></div>'; return; }
    if (S.error) { v.innerHTML = '<div class="gx-banner err"><i class="bi bi-exclamation-octagon"></i><div><b>No se pudieron cargar las gestiones.</b><br>' + esc(S.error) + '<br><button class="gx-btn sm" style="margin-top:8px" onclick="Gestion.cargar()"><i class="bi bi-arrow-repeat"></i> Reintentar</button></div></div>'; return; }
    if (!S.listo) { v.innerHTML = ''; return; }
    if (S.instal && !S.instal.ok) {
      v.innerHTML = G.instalacionHTML() + (S.user && S.user.esAdmin ? '<button class="gx-btn" onclick="Gestion.cargar()"><i class="bi bi-arrow-repeat"></i> Volver a verificar</button>' : '');
      return;
    }
    var f = G.Vistas && G.Vistas[S.vista];
    v.innerHTML = ''; if (f) f(v);
  };

  /* ---------- filtros (HTML) ---------- */
  G.filtrosHTML = function () {
    var f = S.filtros, cat = G.catalogo();
    var colab = new Map(); S.gestiones.forEach(function (g) { colab.set(g.colaborador_id, g.colaborador_nombre); });
    var o = function (arr, sel, vacio) { return '<option value="">' + vacio + '</option>' + arr.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(sel) === String(x[0]) ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join(''); };
    return '<div class="gx-filtros no-print"><div class="gx-fgrid">' +
      '<div class="gx-f"><label>Desde</label><input type="date" class="gx-in" value="' + esc(f.desde) + '" onchange="Gestion.setFiltro(\'desde\',this.value)"></div>' +
      '<div class="gx-f"><label>Hasta</label><input type="date" class="gx-in" value="' + esc(f.hasta) + '" onchange="Gestion.setFiltro(\'hasta\',this.value)"></div>' +
      '<div class="gx-f"><label>Cliente</label><select class="gx-in" onchange="Gestion.setFiltro(\'cliente\',this.value)">' + o(cat.map(function (c) { return [c.clave, c.nombre]; }), f.cliente, 'Todos los clientes') + '</select></div>' +
      '<div class="gx-f"><label>Colaborador</label><select class="gx-in" onchange="Gestion.setFiltro(\'colaborador\',this.value)">' + o(Array.from(colab.entries()).sort(function (a, b) { return String(a[1]).localeCompare(String(b[1]), 'es'); }), f.colaborador, 'Todos') + '</select></div>' +
      '<div class="gx-f"><label>Medio</label><select class="gx-in" onchange="Gestion.setFiltro(\'medio\',this.value)">' + o(cfg.medios.map(function (m) { return [m.id, m.label]; }), f.medio, 'Todos') + '</select></div>' +
      '<div class="gx-f"><label>Estado de la gestión</label><select class="gx-in" onchange="Gestion.setFiltro(\'estado\',this.value)">' + o(Core.ESTADOS.map(function (e) { return [e.id, e.label]; }), f.estado, 'Todos') + '</select></div>' +
      '<div class="gx-f"><label>Compromisos de pago</label><select class="gx-in" onchange="Gestion.setFiltro(\'compromiso\',this.value)">' + o([['con', 'Con compromiso'], ['sin', 'Sin compromiso'], ['vigente', 'Vigentes / por vencer'], ['vencido', 'Vencidos (incumplidos)'], ['cumplido', 'Cumplidos']], f.compromiso, 'Todos') + '</select></div>' +
      '<div class="gx-f"><label>Evidencias</label><select class="gx-in" onchange="Gestion.setFiltro(\'evidencia\',this.value)">' + o([['con', 'Con evidencia'], ['sin', 'Sin evidencia']], f.evidencia, 'Todas') + '</select></div>' +
      (S.vista === 'historial' ? '<div class="gx-f" style="grid-column:span 2"><label>Buscar</label><input class="gx-in" placeholder="N° de gestión, cliente, descripción…" value="' + esc(f.q) + '" oninput="Gestion.setBusqueda(this.value)"></div>' : '') +
      '</div><div class="gx-fbar"><div class="gx-presets"><button class="gx-preset" onclick="Gestion.preset(\'hoy\')">Hoy</button><button class="gx-preset" onclick="Gestion.preset(\'7\')">Últimos 7 días</button><button class="gx-preset" onclick="Gestion.preset(\'mes\')">Este mes</button><button class="gx-preset" onclick="Gestion.preset(\'todo\')">Todo</button></div>' +
      (S.user && S.user.esGerencia ? '<label style="font-size:12px;display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" ' + (f.anuladas ? 'checked' : '') + ' onchange="Gestion.setFiltro(\'anuladas\',this.checked)"> Incluir anuladas</label>' : '') +
      '<span class="gx-sp"></span><button class="gx-btn sm" onclick="Gestion.limpiarFiltros()"><i class="bi bi-x-circle"></i> Limpiar</button>' +
      '<button class="gx-btn sm" onclick="Gestion.exportar(\'excel\')"><i class="bi bi-file-earmark-excel"></i> Excel</button>' +
      '<button class="gx-btn sm" onclick="Gestion.exportar(\'pdf\')"><i class="bi bi-file-earmark-pdf"></i> PDF</button></div></div>';
  };
})(window);
