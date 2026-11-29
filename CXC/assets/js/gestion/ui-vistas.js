/* ============================================================
   Gestion · Vistas — Dashboard, Historial, Expediente, Alertas,
   Productividad y Configuración.
   ============================================================ */
(function (root) {
  'use strict';
  var Core = root.GestionCore, Repo = root.GestionRepo, cfg = root.GestionConfig, G = root.Gestion, S = G.S, esc = Core.esc;
  var V = G.Vistas = {};
  var PAGINA = 25;
  var COLORES = { azul: '#2563eb', gris: '#94a3b8', ambar: '#f59e0b', verde: '#22c55e', rojo: '#ef4444', morado: '#8b5cf6', turquesa: '#14b8a6', verde2: '#15803d', oscuro: '#1e293b' };

  /* ---------- helpers de HTML ---------- */
  function kpi(tono, ico, lbl, val, hint, click, sm) {
    var tag = click ? 'button' : 'div';
    return '<' + tag + ' class="gx-kpi ' + tono + '"' + (click ? ' onclick="' + click + '"' : '') + '><div class="ico"><i class="bi ' + ico + '"></i></div><div><div class="lbl">' + lbl + '</div><div class="val' + (sm ? ' sm' : '') + '">' + val + '</div>' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div></' + tag + '>';
  }
  function vacio(ico, msg) { return '<div class="gx-empty"><i class="bi ' + ico + '"></i>' + msg + '</div>'; }
  function cli(nombre) { return '<button class="gx-link" data-n="' + esc(nombre) + '" onclick="Gestion.abrirExpediente(this.dataset.n)">' + esc(nombre) + '</button>'; }
  var fF = Core.fmtFecha, fFH = Core.fmtFechaHora, fM = Core.fmtMoneda, fN = Core.fmtNum;
  function chipSeg(tipo, dias) {
    if (tipo === 'vencido') return '<span class="gx-chip rojo">Vencido hace ' + dias + ' d</span>';
    if (tipo === 'hoy') return '<span class="gx-chip azul">Hoy</span>';
    return '<span class="gx-chip gris">Programado</span>';
  }
  function chipCompromiso(ec) {
    if (!ec) return '';
    var t = { cumplido: 'verde', vigente: 'azul', por_vencer: 'ambar', vencido: 'rojo' }[ec.estado];
    return '<span class="gx-chip ' + t + '">' + Core.COMPROMISO_LABEL[ec.estado] + (ec.parcial && ec.estado !== 'cumplido' ? ' · parcial' : '') + '</span>';
  }
  G.chipCompromiso = chipCompromiso;
  function evidenciaTxt(g) { var n = (g.evidencias || []).length; return n ? '<span class="gx-ev"><i class="bi bi-paperclip"></i>' + n + '</span>' : '<span class="gx-ev no">Sin evidencia</span>'; }
  var charts = {};
  function grafico(id, conf) {
    var c = G.el(id); if (!c || !root.Chart) return;
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
    charts[id] = new root.Chart(c.getContext('2d'), conf);
  }
  function destruirGraficos() { Object.keys(charts).forEach(function (k) { try { charts[k].destroy(); } catch (e) {} delete charts[k]; }); }

  /* =============================== DASHBOARD =============================== */
  V.dashboard = function (el) {
    destruirGraficos();
    var ctx = G.ctx(), fil = G.filtradas(), k = Core.kpis(fil, ctx, S.gestiones, S.filtros), dias = S.cfgAlertas.diasSinContacto;
    S.kpis = k;
    var segsTop = k.segs.slice(0, 8), sinTop = k.sinGestionLista.slice(0, 8);
    el.innerHTML =
      '<div class="gx-kpis">' +
      kpi('azul', 'bi-chat-left-text', 'Total de gestiones realizadas', k.total, 'Según los filtros aplicados', "Gestion.irA('historial')") +
      kpi('verde', 'bi-person-check', 'Clientes contactados', k.clientesContactados, 'de ' + k.clientesGestionados + ' gestionados · con respuesta', "Gestion.irA('historial')") +
      kpi('gris', 'bi-hourglass-split', 'Clientes pendientes de respuesta', k.pendientesRespuesta, 'Última gestión: sin respuesta', "Gestion.irA('historial',{estado:'sin_respuesta'})") +
      kpi('verde', 'bi-cash-coin', 'Compromisos de pago', k.compromisos, k.compromisosCumplidos + ' cumplidos', "Gestion.irA('historial',{compromiso:'con'})") +
      kpi('azul', 'bi-currency-dollar', 'Monto total de compromisos', fM(k.montoCompromisos), 'Suma de montos comprometidos', "Gestion.irA('historial',{compromiso:'con'})", true) +
      kpi('rojo', 'bi-exclamation-octagon', 'Compromisos de pago vencidos', k.compromisosVencidos, 'Fecha vencida sin cobro completo', "Gestion.irA('historial',{compromiso:'vencido'})") +
      kpi('ambar', 'bi-calendar-check', 'Seguimientos pendientes', k.seguimientosPendientes, k.seguimientosVencidos + ' vencidos · ' + k.seguimientosHoy + ' para hoy', "Gestion.irA('alertas')") +
      kpi('rojo', 'bi-person-exclamation', 'Clientes con balance sin gestión reciente', k.sinGestionReciente, 'Sin gestionar en ' + dias + '+ días · no depende de las fechas', "Gestion.irA('alertas')") +
      '</div>' +
      '<div class="gx-grid2"><div class="gx-card"><h3><i class="bi bi-people"></i> Gestiones por colaborador</h3><div class="gx-chart">' + (k.porColaborador.length ? '<canvas id="gxChColab"></canvas>' : vacio('bi-bar-chart', 'Sin datos para los filtros aplicados')) + '</div></div>' +
      '<div class="gx-card"><h3><i class="bi bi-pie-chart"></i> Gestiones por estado</h3><div class="gx-chart">' + (k.total ? '<canvas id="gxChEstado"></canvas>' : vacio('bi-pie-chart', 'Sin datos para los filtros aplicados')) + '</div></div></div>' +
      '<div class="gx-grid2">' +
      '<div class="gx-card"><h3><i class="bi bi-calendar-check"></i> Seguimientos pendientes <span class="gx-n">' + k.seguimientosPendientes + '</span></h3>' +
      (segsTop.length ? '<div class="gx-ts"><table class="gx-t"><thead><tr><th>Cliente</th><th>Seguimiento</th><th>Estado</th><th>Responsable</th><th></th></tr></thead><tbody>' +
        segsTop.map(function (s) { return '<tr><td>' + cli(s.g.cliente_nombre) + '</td><td class="nw">' + fF(s.fecha) + '</td><td>' + chipSeg(s.tipo, s.dias) + '</td><td class="nw">' + esc(s.g.colaborador_nombre) + '</td><td><button class="gx-btn sm" data-c="' + esc(s.g.cliente_clave) + '" onclick="Gestion.nueva({clave:this.dataset.c})">Gestionar</button></td></tr>'; }).join('') + '</tbody></table></div>' : vacio('bi-calendar2-check', 'No hay seguimientos pendientes.')) + '</div>' +
      '<div class="gx-card"><h3><i class="bi bi-person-exclamation"></i> Con balance pendiente y sin gestión reciente <span class="gx-n">' + k.sinGestionReciente + '</span></h3>' +
      (sinTop.length ? '<div class="gx-ts"><table class="gx-t"><thead><tr><th>Cliente</th><th class="r">Balance</th><th>Última gestión</th><th></th></tr></thead><tbody>' +
        sinTop.map(function (x) { return '<tr><td>' + cli(x.cliente.nombre) + '</td><td class="num r">' + fN(x.cliente.total) + '</td><td class="nw">' + (x.ultima ? fF(x.ultima) + ' <span style="color:var(--ink-3)">(hace ' + x.diasSin + ' d)</span>' : '<span style="color:var(--red);font-weight:600">Nunca</span>') + '</td><td><button class="gx-btn sm" data-c="' + esc(x.cliente.clave) + '" onclick="Gestion.nueva({clave:this.dataset.c})">Gestionar</button></td></tr>'; }).join('') + '</tbody></table></div>' +
        (k.sinGestionReciente > 8 ? '<div class="gx-pie"><span>y ' + (k.sinGestionReciente - 8) + ' más</span><button class="gx-link" onclick="Gestion.irA(\'alertas\')">Ver todos</button></div>' : '') : vacio('bi-check2-circle', S.cartera.disponible ? 'Todos los clientes con balance fueron gestionados recientemente.' : 'No hay cartera publicada en CXC.')) + '</div></div>';
    if (k.porColaborador.length) grafico('gxChColab', { type: 'bar', data: { labels: k.porColaborador.map(function (c) { return c.nombre; }), datasets: [{ label: 'Gestiones', data: k.porColaborador.map(function (c) { return c.n; }), backgroundColor: '#2563eb', borderRadius: 4 }] }, options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
    if (k.total) {
      var est = k.porEstado.filter(function (e) { return e.n > 0; });
      grafico('gxChEstado', { type: 'doughnut', data: { labels: est.map(function (e) { return e.label; }), datasets: [{ data: est.map(function (e) { return e.n; }), backgroundColor: est.map(function (e) { return COLORES[Core.estadoInfo(e.id).tono]; }), borderWidth: 2, borderColor: '#fff' }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { font: { size: 11 }, boxWidth: 12 } } } } });
    }
  };

  /* =============================== HISTORIAL =============================== */
  V.historial = function (el) {
    var ctx = G.ctx(), fil = G.filtradas(), total = fil.length, paginas = Math.max(1, Math.ceil(total / PAGINA));
    if (S.pagina > paginas) S.pagina = paginas;
    var pag = fil.slice((S.pagina - 1) * PAGINA, S.pagina * PAGINA);
    var filas = pag.map(function (g) {
      var ec = Core.estadoCompromiso(g, ctx), seg = g.proximo_seguimiento ? seguimientoVencido(g) : '';
      var acc = '<div class="gx-acc"><button class="gx-ic" title="Ver detalle" onclick="event.stopPropagation();Gestion.detalle(\'' + g.id + '\')"><i class="bi bi-eye"></i></button>' +
        '<button class="gx-ic" title="Expediente del cliente" data-n="' + esc(g.cliente_nombre) + '" onclick="event.stopPropagation();Gestion.abrirExpediente(this.dataset.n)"><i class="bi bi-folder2-open"></i></button>' +
        (G.puedeEditar(g) ? '<button class="gx-ic" title="Editar / agregar evidencias" onclick="event.stopPropagation();Gestion.Form.abrir({editar:\'' + g.id + '\'})"><i class="bi bi-pencil"></i></button>' : '') + '</div>';
      return '<tr class="clic' + (g.anulada ? ' anulada' : '') + '" ondblclick="Gestion.detalle(\'' + g.id + '\')" title="Doble clic para ver el detalle">' +
        '<td class="nw"><b>' + esc(g.numero) + '</b>' + (g.anulada ? ' <span class="gx-chip oscuro">ANULADA</span>' : '') + '</td><td class="nw">' + fFH(g.fecha_hora) + '</td><td>' + esc(g.cliente_nombre) + '</td><td class="nw">' + esc(g.colaborador_nombre) + '</td>' +
        '<td class="nw"><i class="bi ' + G.medioIcono(g.medio) + '"></i> ' + esc(G.medioLabel(g.medio)) + '</td><td>' + esc(G.motivoLabel(g.motivo)) + '</td><td>' + G.estadoChip(g.estado) + '</td>' +
        '<td class="num r">' + (ec ? fN(ec.monto) + '<br>' + chipCompromiso(ec) : '—') + '</td><td class="nw">' + (g.proximo_seguimiento ? fF(g.proximo_seguimiento) + seg : '—') + '</td><td>' + evidenciaTxt(g) + '</td><td>' + acc + '</td></tr>';
    }).join('');
    el.innerHTML = '<div class="gx-tw"><div class="gx-ts"><table class="gx-t"><thead><tr><th>N° gestión</th><th>Fecha</th><th>Cliente</th><th>Colaborador</th><th>Medio</th><th>Motivo</th><th>Resultado</th><th class="r">Monto comprometido</th><th>Próx. seguimiento</th><th>Evidencias</th><th>Acciones</th></tr></thead><tbody>' +
      (filas || '<tr><td colspan="11">' + vacio('bi-inbox', S.gestiones.length ? 'No hay gestiones con los filtros aplicados.' : 'Aún no hay gestiones registradas. Use <b>Nueva gestión</b> para registrar la primera.') + '</td></tr>') + '</tbody></table></div>' +
      '<div class="gx-pie"><span>' + total + ' gestión' + (total !== 1 ? 'es' : '') + (total !== S.gestiones.length ? ' (de ' + S.gestiones.length + ')' : '') + ' · doble clic en una fila para ver el detalle</span>' +
      '<div class="gx-pag"><button class="gx-btn sm" ' + (S.pagina <= 1 ? 'disabled' : '') + ' onclick="Gestion.pagina(-1)"><i class="bi bi-chevron-left"></i></button><span>Página ' + S.pagina + ' de ' + paginas + '</span><button class="gx-btn sm" ' + (S.pagina >= paginas ? 'disabled' : '') + ' onclick="Gestion.pagina(1)"><i class="bi bi-chevron-right"></i></button></div></div></div>';
  };
  function seguimientoVencido(g) {
    if (!Core.estadoInfo(g.estado).abierto || g.anulada) return '';
    var ult = Core.ultimaPorCliente(S.gestiones).get(g.cliente_clave);
    if (!ult || ult.id !== g.id) return '';
    var d = Core.diffDias(g.proximo_seguimiento, Core.hoyISO());
    return d > 0 ? ' <span class="gx-chip rojo">vencido</span>' : d === 0 ? ' <span class="gx-chip azul">hoy</span>' : '';
  }
  G.pagina = function (d) { S.pagina += d; G.renderVista(); };

  /* =============================== EXPEDIENTE =============================== */
  V.expediente = function (el) {
    var cat = G.catalogo();
    var sel = cat.filter(function (c) { return c.clave === S.expCliente; })[0];
    var cabecera = '<div class="gx-filtros no-print" style="margin-top:12px"><div class="gx-fbar" style="margin:0"><div class="gx-f" style="flex:1;min-width:260px"><label>Cliente</label>' +
      '<input class="gx-in" id="gxExpInput" list="gxExpLista" autocomplete="off" placeholder="Buscar cliente…" value="' + esc(sel ? sel.nombre : '') + '" onchange="Gestion.setExpediente(this.value)"><datalist id="gxExpLista">' + cat.map(function (c) { return '<option value="' + esc(c.nombre) + '">'; }).join('') + '</datalist></div>' +
      (sel ? '<button class="gx-btn pri" data-c="' + esc(sel.clave) + '" onclick="Gestion.nueva({clave:this.dataset.c})"><i class="bi bi-plus-lg"></i> Nueva gestión</button><button class="gx-btn" onclick="Gestion.exportarExpediente(\'excel\')"><i class="bi bi-file-earmark-excel"></i> Excel</button><button class="gx-btn" onclick="Gestion.exportarExpediente(\'pdf\')"><i class="bi bi-file-earmark-pdf"></i> PDF</button>' : '') + '</div></div>';
    if (!sel) { el.innerHTML = cabecera + '<div class="gx-card">' + vacio('bi-folder2-open', 'Seleccione un cliente para ver su expediente: balance, facturas vencidas, compromisos, evidencias e historial completo de comunicaciones.') + '</div>'; return; }
    el.innerHTML = cabecera + expedienteHTML(sel);
  };
  G.setExpediente = function (nombre) {
    var c = G.catalogo().filter(function (x) { return x.nombre === nombre; })[0];
    S.expCliente = c ? c.clave : ''; if (!c && nombre) G.toast('No se encontró ningún cliente con ese nombre', true);
    G.renderVista();
  };
  G.datosExpediente = function (clave) {
    var ctx = G.ctx(), c = S.cartera.porClave.get(clave) || null;
    var gs = G.gestionesCliente(clave).slice().sort(Core.porFechaDesc), act = gs.filter(function (g) { return !g.anulada; });
    var comps = act.filter(Core.esCompromiso).map(function (g) { return { g: g, ec: Core.estadoCompromiso(g, ctx) }; });
    var ult = act[0] || null, seg = Core.seguimientos(act, ctx)[0] || null;
    var vencidas = c ? c.facturas.filter(function (f) { return f.dias > 0 && f.pendiente > 0; }).sort(function (a, b) { return b.dias - a.dias; }) : [];
    return { ctx: ctx, cliente: c, gestiones: gs, activas: act, compromisos: comps, ultima: ult, seguimiento: seg, vencidas: vencidas, nombre: (c && c.nombre) || (gs[0] && gs[0].cliente_nombre) || clave };
  };
  function expedienteHTML(sel) {
    var d = G.datosExpediente(sel.clave), c = d.cliente, sinCartera = !S.cartera.disponible;
    var vigente = d.compromisos.filter(function (x) { return x.ec.estado === 'vigente' || x.ec.estado === 'por_vencer'; })[0] || d.compromisos[0];
    var cards = '<div class="gx-kpis" style="margin-top:14px">' +
      kpi('azul', 'bi-wallet2', 'Balance pendiente actualizado', c ? fM(c.total) : fM(0), sinCartera ? 'No hay cartera publicada' : (c ? 'Cartera al ' + (S.cartera.publicadoEn ? fFH(S.cartera.publicadoEn) : 'cargada') : 'Sin saldo pendiente en la cartera'), null, true) +
      kpi('rojo', 'bi-exclamation-triangle', 'Facturas vencidas', d.vencidas.length, c ? fM(c.vencido) + ' vencido' : '—', null) +
      kpi('verde', 'bi-chat-left-text', 'Última comunicación', d.ultima ? fF(Core.fechaLocal(d.ultima.fecha_hora)) : 'Nunca', d.ultima ? esc(G.medioLabel(d.ultima.medio)) + ' · ' + esc(d.ultima.colaborador_nombre) : 'Sin gestiones registradas', null, true) +
      kpi('ambar', 'bi-calendar-check', 'Próximo seguimiento', d.seguimiento ? fF(d.seguimiento.fecha) : '—', d.seguimiento ? (d.seguimiento.tipo === 'vencido' ? 'Vencido hace ' + d.seguimiento.dias + ' días' : d.seguimiento.tipo === 'hoy' ? 'Es hoy' : 'Programado') + ' · ' + esc(d.seguimiento.g.colaborador_nombre) : 'Sin seguimiento programado', null, true) +
      kpi('morado', 'bi-cash-coin', 'Compromiso de pago', vigente ? fM(vigente.ec.monto) : '—', vigente ? fF(vigente.ec.fecha) + ' · ' + Core.COMPROMISO_LABEL[vigente.ec.estado] : 'Sin compromisos', null, true) + '</div>';
    var facts = d.vencidas.length ? '<div class="gx-tw"><div class="gx-ts"><table class="gx-t"><thead><tr><th>Doc.</th><th>Fecha</th><th>Vence</th><th class="r">Días vencida</th><th class="r">Pendiente</th></tr></thead><tbody>' +
      d.vencidas.map(function (f) { return '<tr><td><b>' + esc(f.idDoc) + '</b></td><td class="nw">' + fF(f.fecha) + '</td><td class="nw">' + fF(f.vence) + '</td><td class="num r">' + f.dias + '</td><td class="num r">' + fN(f.pendiente) + '</td></tr>'; }).join('') +
      '</tbody><tfoot><tr><td colspan="4" style="padding:9px 12px;font-weight:700">TOTAL VENCIDO</td><td class="num r" style="padding:9px 12px;font-weight:800">' + fN(c.vencido) + '</td></tr></tfoot></table></div></div>' : '<div class="gx-card">' + vacio('bi-check2-circle', 'El cliente no tiene facturas vencidas.') + '</div>';
    var comps = d.compromisos.length ? '<div class="gx-tw"><div class="gx-ts"><table class="gx-t"><thead><tr><th>Gestión</th><th>Registrado</th><th>Fecha de pago</th><th class="r">Comprometido</th><th class="r">Cobrado</th><th class="r">Pendiente</th><th>Estado</th></tr></thead><tbody>' +
      d.compromisos.map(function (x) { return '<tr class="clic" onclick="Gestion.detalle(\'' + x.g.id + '\')"><td><b>' + esc(x.g.numero) + '</b></td><td class="nw">' + fF(Core.fechaLocal(x.g.fecha_hora)) + '</td><td class="nw">' + fF(x.ec.fecha) + '</td><td class="num r">' + fN(x.ec.monto) + '</td><td class="num r">' + (x.ec.conocido ? fN(x.ec.cobrado) : '—') + '</td><td class="num r">' + (x.ec.conocido ? fN(x.ec.restante) : '—') + '</td><td>' + chipCompromiso(x.ec) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '<div class="gx-card">' + vacio('bi-cash', 'Sin compromisos de pago registrados.') + '</div>';
    var tl = d.gestiones.length ? '<div class="gx-tl">' + d.gestiones.map(function (g) {
      var evs = (g.evidencias || []).map(function (e) { return '<span class="gx-evchip" title="' + esc(e.nombre_archivo) + '" onclick="Gestion.Detalle.verPorId(\'' + g.id + '\',\'' + e.id + '\')"><i class="bi ' + iconoArchivo(e.tipo_mime) + '"></i>' + esc(e.nombre_archivo.length > 26 ? e.nombre_archivo.slice(0, 24) + '…' : e.nombre_archivo) + '</span>'; }).join('');
      return '<div class="gx-tli' + (g.anulada ? ' anulada' : '') + '"><div class="box"><div class="top"><b>' + fFH(g.fecha_hora) + '</b>' + G.estadoChip(g.estado) + (g.anulada ? '<span class="gx-chip oscuro">ANULADA</span>' : '') +
        '<span><i class="bi ' + G.medioIcono(g.medio) + '"></i> ' + esc(G.medioLabel(g.medio)) + '</span><span>· ' + esc(G.motivoLabel(g.motivo)) + '</span><span>· ' + esc(g.colaborador_nombre) + '</span><button class="gx-link" style="margin-left:auto" onclick="Gestion.detalle(\'' + g.id + '\')">' + esc(g.numero) + ' · ver detalle</button></div>' +
        '<p>' + esc(g.descripcion) + '</p>' + (g.respuesta_cliente ? '<p style="color:var(--ink-2)"><b>Respuesta del cliente:</b> ' + esc(g.respuesta_cliente) + '</p>' : '') +
        (Core.esCompromiso(g) ? '<p><b>Compromiso:</b> ' + fM(g.monto_comprometido) + ' para el ' + fF(g.fecha_compromiso) + ' ' + chipCompromiso(Core.estadoCompromiso(g, d.ctx)) + '</p>' : '') +
        (g.proximo_seguimiento ? '<p style="color:var(--ink-2)"><i class="bi bi-calendar-event"></i> Próximo seguimiento: ' + fF(g.proximo_seguimiento) + '</p>' : '') +
        (evs ? '<div class="evs">' + evs + '</div>' : '<div class="evs"><span class="gx-ev no"><i class="bi bi-paperclip"></i> Sin evidencia adjunta</span></div>') + '</div></div>';
    }).join('') + '</div>' : '<div class="gx-card">' + vacio('bi-chat-left', 'Este cliente aún no tiene gestiones registradas.') + '</div>';
    return cards +
      '<div class="gx-card" style="margin-bottom:16px"><h3><i class="bi bi-exclamation-triangle"></i> Facturas vencidas <span class="gx-n">' + d.vencidas.length + '</span></h3>' + facts.replace('class="gx-tw"', 'class="gx-tw" style="border:none;box-shadow:none;margin:0"') + '</div>' +
      '<div class="gx-card" style="margin-bottom:16px"><h3><i class="bi bi-cash-coin"></i> Compromisos de pago <span class="gx-n">' + d.compromisos.length + '</span></h3>' + comps.replace('class="gx-tw"', 'class="gx-tw" style="border:none;box-shadow:none;margin:0"') + '</div>' +
      '<div class="gx-card"><h3><i class="bi bi-clock-history"></i> Historial de comunicaciones (todos los colaboradores) <span class="gx-n">' + d.gestiones.length + '</span></h3>' + tl + '</div>';
  }
  function iconoArchivo(mime) { return mime === 'application/pdf' ? 'bi-file-earmark-pdf' : mime === 'message/rfc822' ? 'bi-envelope-paper' : 'bi-image'; }
  G.iconoArchivo = iconoArchivo;

  /* =============================== ALERTAS =============================== */
  V.alertas = function (el) {
    var gerencia = S.user && S.user.esGerencia;
    if (!gerencia) S.alertasAmbito = 'mias';
    var al = G.alertasUsuario();
    var toggle = gerencia ? '<div class="gx-filtros no-print" style="margin-top:12px"><div class="gx-fbar" style="margin:0"><div class="gx-f"><label>Ver alertas</label><select class="gx-in" onchange="Gestion.setAmbito(this.value)"><option value="mias"' + (S.alertasAmbito === 'mias' ? ' selected' : '') + '>Solo las mías</option><option value="todas"' + (S.alertasAmbito === 'todas' ? ' selected' : '') + '>De todos los colaboradores</option></select></div><span class="gx-sp"></span><span style="font-size:12px;color:var(--ink-2)">Plazos: ' + S.cfgAlertas.diasSinContacto + ' días sin contacto · aviso de compromisos ' + S.cfgAlertas.diasAvisoCompromiso + ' días</span></div></div>' : '';
    var secciones = Core.ALERTAS_DEF.map(function (def) {
      var items = al[def.id];
      var filas = items.slice(0, 60).map(function (a) { return alertaFila(a); }).join('');
      return '<div class="gx-ag"><div class="hd ' + def.tono + '"><i class="bi ' + def.icono + '"></i>' + def.label + '<span class="gx-n">' + items.length + '</span></div><div class="bd">' + (filas || '<div class="vacio"><i class="bi bi-check2-circle"></i> Sin alertas en esta categoría.</div>') + (items.length > 60 ? '<div class="vacio">y ' + (items.length - 60) + ' más…</div>' : '') + '</div></div>';
    }).join('');
    el.innerHTML = toggle + '<div style="margin-top:14px">' + secciones + '</div>';
  };
  function alertaFila(a) {
    var btnG = function (clave) { return '<button class="gx-btn sm pri" data-c="' + esc(clave) + '" onclick="Gestion.nueva({clave:this.dataset.c})">Gestionar</button>'; };
    if (a.tipo === 'sin_contacto') {
      var c = a.cliente;
      return '<div class="it"><div class="w"><b>' + cli(c.nombre) + '</b><span>' + c.nVencidas + ' factura' + (c.nVencidas !== 1 ? 's' : '') + ' vencida' + (c.nVencidas !== 1 ? 's' : '') + ' · ' + fM(c.vencido) + ' vencido · balance ' + fM(c.total) + '</span></div><div><span class="gx-chip ' + (a.ultima ? 'ambar' : 'rojo') + '">' + (a.ultima ? 'Último contacto hace ' + a.dias + ' días' : 'Nunca contactado') + '</span></div>' + btnG(c.clave) + '</div>';
    }
    var g = a.g, extra = '';
    if (a.tipo === 'seguimiento_hoy' || a.tipo === 'seguimiento_vencido') extra = 'Seguimiento: ' + fF(a.fecha) + (a.dias > 0 ? ' · vencido hace ' + a.dias + ' día' + (a.dias !== 1 ? 's' : '') : '') + ' · ' + esc(G.estadoLabel(g.estado));
    else extra = 'Compromiso de ' + fM(a.ec.monto) + ' para el ' + fF(a.fecha) + (a.tipo === 'compromiso_incumplido' ? ' · incumplido hace ' + a.dias + ' día' + (a.dias !== 1 ? 's' : '') : (a.dias === 0 ? ' · vence hoy' : ' · vence en ' + a.dias + ' día' + (a.dias !== 1 ? 's' : ''))) + (a.ec.cobrado ? ' · cobrado ' + fM(a.ec.cobrado) : '');
    return '<div class="it"><div class="w"><b>' + cli(g.cliente_nombre) + '</b><span>' + extra + ' · ' + esc(g.numero) + ' · ' + esc(g.colaborador_nombre) + '</span></div><div class="gx-acc"><button class="gx-btn sm" onclick="Gestion.detalle(\'' + g.id + '\')">Ver</button>' + btnG(g.cliente_clave) + '</div></div>';
  }
  G.estadoLabel = function (id) { return Core.estadoInfo(id).label; };
  G.setAmbito = function (v) { S.alertasAmbito = v; G.renderVista(); };

  /* =============================== PRODUCTIVIDAD =============================== */
  V.productividad = function (el) {
    destruirGraficos();
    var fil = G.filtradas(), pr = Core.productividad(fil, G.ctx());
    G.prod = pr;
    var contactadosUnicos = Core.kpis(fil, G.ctx(), S.gestiones, S.filtros).clientesContactados;   // un cliente atendido por 2 personas cuenta 1 vez
    var tot = pr.reduce(function (t, p) { ['gestiones', 'conEvidencia', 'compromisos', 'cumplidos', 'incumplidos', 'seguimientosPendientes', 'seguimientosVencidos'].forEach(function (k) { t[k] = (t[k] || 0) + p[k]; }); t.montoComprometido = Core.r2((t.montoComprometido || 0) + p.montoComprometido); t.montoCobrado = Core.r2((t.montoCobrado || 0) + p.montoCobrado); return t; }, {});
    tot.contactados = contactadosUnicos;
    var pct =function (a, b) { return b ? Math.round(a * 100 / b) + '%' : '—'; };
    el.innerHTML = '<div class="gx-banner info"><i class="bi bi-info-circle"></i><div>Reporte para la gerencia. Respeta los filtros de fecha, cliente, medio, estado, compromisos y evidencias. <b>Cumplido</b> = el cobro registrado en la cartera cubre el monto comprometido; <b>incumplido</b> = venció la fecha sin cobro completo. Los seguimientos pendientes se cuentan por el responsable de la última gestión de cada cliente.</div></div>' +
      '<div class="gx-tw"><div class="gx-ts"><table class="gx-t"><thead><tr><th>Colaborador</th><th class="r">Gestiones</th><th class="r">Clientes contactados</th><th class="r">Con evidencia</th><th class="r">Compromisos</th><th class="r">Monto comprometido</th><th class="r">Cumplidos</th><th class="r">Incumplidos</th><th class="r">Monto cobrado</th><th class="r">Efectividad</th><th class="r">Seguim. pendientes</th><th class="r">Seguim. vencidos</th></tr></thead><tbody>' +
      (pr.map(function (p) { return '<tr><td><b>' + esc(p.nombre) + '</b></td><td class="num r">' + p.gestiones + '</td><td class="num r">' + p.contactados + '</td><td class="num r">' + p.conEvidencia + ' <span style="color:var(--ink-3);font-weight:400">(' + pct(p.conEvidencia, p.gestiones) + ')</span></td><td class="num r">' + p.compromisos + '</td><td class="num r">' + fN(p.montoComprometido) + '</td><td class="num r" style="color:var(--green)">' + p.cumplidos + '</td><td class="num r" style="color:var(--red)">' + p.incumplidos + '</td><td class="num r">' + fN(p.montoCobrado) + '</td><td class="num r">' + (p.efectividad == null ? '—' : p.efectividad + '%') + '</td><td class="num r">' + p.seguimientosPendientes + '</td><td class="num r" style="color:' + (p.seguimientosVencidos ? 'var(--red)' : 'inherit') + '">' + p.seguimientosVencidos + '</td></tr>'; }).join('') || '<tr><td colspan="12">' + vacio('bi-bar-chart-line', 'Sin gestiones para los filtros aplicados.') + '</td></tr>') +
      '</tbody>' + (pr.length ? '<tfoot><tr style="background:#f1f5f9;font-weight:800"><td style="padding:10px 12px">TOTAL</td><td class="num r" style="padding:10px 12px">' + tot.gestiones + '</td><td class="num r" style="padding:10px 12px">' + tot.contactados + '</td><td class="num r" style="padding:10px 12px">' + tot.conEvidencia + '</td><td class="num r" style="padding:10px 12px">' + tot.compromisos + '</td><td class="num r" style="padding:10px 12px">' + fN(tot.montoComprometido) + '</td><td class="num r" style="padding:10px 12px">' + tot.cumplidos + '</td><td class="num r" style="padding:10px 12px">' + tot.incumplidos + '</td><td class="num r" style="padding:10px 12px">' + fN(tot.montoCobrado) + '</td><td class="num r" style="padding:10px 12px">' + ((tot.cumplidos + tot.incumplidos) ? Math.round(tot.cumplidos * 1000 / (tot.cumplidos + tot.incumplidos)) / 10 + '%' : '—') + '</td><td class="num r" style="padding:10px 12px">' + tot.seguimientosPendientes + '</td><td class="num r" style="padding:10px 12px">' + tot.seguimientosVencidos + '</td></tr></tfoot>' : '') + '</table></div></div>' +
      (pr.length ? '<div class="gx-grid2"><div class="gx-card"><h3><i class="bi bi-chat-left-text"></i> Gestiones y clientes contactados</h3><div class="gx-chart"><canvas id="gxChP1"></canvas></div></div><div class="gx-card"><h3><i class="bi bi-cash-coin"></i> Montos comprometidos vs. cobrados</h3><div class="gx-chart"><canvas id="gxChP2"></canvas></div></div></div>' : '');
    if (pr.length) {
      var nombres = pr.map(function (p) { return p.nombre; });
      grafico('gxChP1', { type: 'bar', data: { labels: nombres, datasets: [{ label: 'Gestiones', data: pr.map(function (p) { return p.gestiones; }), backgroundColor: '#2563eb', borderRadius: 4 }, { label: 'Clientes contactados', data: pr.map(function (p) { return p.contactados; }), backgroundColor: '#22c55e', borderRadius: 4 }] }, options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
      grafico('gxChP2', { type: 'bar', data: { labels: nombres, datasets: [{ label: 'Comprometido', data: pr.map(function (p) { return p.montoComprometido; }), backgroundColor: '#f59e0b', borderRadius: 4 }, { label: 'Cobrado', data: pr.map(function (p) { return p.montoCobrado; }), backgroundColor: '#15803d', borderRadius: 4 }] }, options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } }, plugins: { tooltip: { callbacks: { label: function (c) { return ' ' + c.dataset.label + ': ' + fM(c.parsed.y); } } } } } });
    }
  };

  /* =============================== CONFIGURACIÓN =============================== */
  var asigSel = null, asigUser = '', auditoria = null;
  V.config = function (el) {
    var admin = S.user && S.user.esAdmin, a = S.cfgAlertas, i = S.instal || { tablas: {}, bucket: null };
    var ok = function (b) { return b === true ? '<span class="ok"><i class="bi bi-check-circle-fill"></i></span>' : b === 'sin_permiso' ? '<span style="color:var(--gold)"><i class="bi bi-lock-fill"></i></span>' : '<span class="no"><i class="bi bi-x-circle-fill"></i></span>'; };
    var usuarios = S.usuarios.slice().sort(function (x, y) { return String(x.nombre || '').localeCompare(String(y.nombre || ''), 'es'); });
    el.innerHTML = '<div class="gx-cfg" style="margin-top:14px">' +
      '<div class="gx-card"><h3><i class="bi bi-bell"></i> Plazos de las alertas</h3>' +
      '<div class="gx-fld" style="margin-bottom:10px"><label>Días sin contactar a un cliente con facturas vencidas</label><input type="number" min="0" max="365" class="gx-in" id="cfgSin" value="' + a.diasSinContacto + '" ' + (admin ? '' : 'disabled') + '></div>' +
      '<div class="gx-fld" style="margin-bottom:10px"><label>Días de anticipación para avisar un compromiso de pago por vencer</label><input type="number" min="0" max="60" class="gx-in" id="cfgAviso" value="' + a.diasAvisoCompromiso + '" ' + (admin ? '' : 'disabled') + '></div>' +
      '<div class="gx-fld" style="margin-bottom:10px"><label>Días de gracia antes de considerar incumplido un compromiso</label><input type="number" min="0" max="30" class="gx-in" id="cfgGracia" value="' + a.diasGraciaCompromiso + '" ' + (admin ? '' : 'disabled') + '></div>' +
      '<div class="gx-fld" style="margin-bottom:12px"><label>Roles de gerencia (palabras separadas por coma)</label><input class="gx-in" id="cfgRoles" value="' + esc(S.rolesGerencia.join(', ')) + '" ' + (admin ? '' : 'disabled') + '><div class="gx-help">Cualquier usuario cuyo rol contenga una de estas palabras puede ver todas las gestiones y evidencias. El administrador siempre es gerencia.</div></div>' +
      (admin ? '<button class="gx-btn pri" onclick="Gestion.guardarConfig()"><i class="bi bi-save"></i> Guardar plazos</button>' : '<div class="gx-help"><i class="bi bi-lock"></i> Solo un administrador puede modificar estos valores.</div>') + '</div>' +
      '<div class="gx-card"><h3><i class="bi bi-database-check"></i> Estado de la instalación</h3><div class="gx-inst">' +
      ['gestiones', 'evidencias', 'auditoria', 'config', 'asignaciones'].map(function (k) { return '<div class="r">' + ok(i.tablas[k]) + ' Tabla <code class="gx-code">' + esc(cfg.tablas[k]) + '</code></div>'; }).join('') +
      '<div class="r">' + ok(i.bucket) + ' Bucket privado <code class="gx-code">' + esc(cfg.bucket) + '</code></div></div>' +
      '<div class="gx-help" style="margin-top:12px">Script de instalación: <code class="gx-code">CXC/sql/gestion_clientes.sql</code> (ejecutar una vez en cada base de datos).</div>' +
      '<button class="gx-btn sm" style="margin-top:10px" onclick="Gestion.cargar()"><i class="bi bi-arrow-repeat"></i> Verificar de nuevo</button></div></div>' +
      '<div class="gx-card" style="margin-bottom:16px"><h3><i class="bi bi-person-lock"></i> Clientes autorizados por colaborador</h3>' +
      '<div class="gx-help" style="margin:-6px 0 12px">Un colaborador <b>sin clientes asignados puede trabajar con todos</b>. Al asignarle clientes queda limitado a ellos (registrar, consultar gestiones y ver evidencias). La gerencia siempre ve todo.</div>' +
      '<div class="gx-fgrid" style="margin-bottom:12px"><div class="gx-f" style="grid-column:span 2"><label>Colaborador</label><select class="gx-in" id="asigUser" onchange="Gestion.Vistas.asigCargar(this.value)"><option value="">Seleccione un colaborador…</option>' +
      usuarios.map(function (u) { var n = S.asignaciones.filter(function (x) { return x.usuario_id === u.id; }).length; return '<option value="' + esc(u.id) + '"' + (asigUser === u.id ? ' selected' : '') + '>' + esc(u.nombre || '(sin nombre)') + ' — ' + esc(u.rol || '') + (n ? ' · ' + n + ' cliente' + (n !== 1 ? 's' : '') : ' · todos') + '</option>'; }).join('') + '</select></div></div>' +
      '<div id="asigPanel">' + asigPanelHTML() + '</div></div>' +
      '<div class="gx-card"><h3><i class="bi bi-journal-text"></i> Bitácora de auditoría</h3><div class="gx-help" style="margin:-6px 0 12px">Toda creación y modificación de gestiones, evidencias, parámetros y autorizaciones queda registrada automáticamente por la base de datos (no se puede alterar desde la aplicación).</div>' +
      '<button class="gx-btn" onclick="Gestion.Vistas.cargarAuditoria()"><i class="bi bi-arrow-repeat"></i> ' + (auditoria ? 'Actualizar' : 'Cargar') + ' últimos 200 movimientos</button><div id="audPanel" style="margin-top:12px">' + (auditoria ? G.auditoriaHTML(auditoria, true) : '') + '</div></div>';
  };
  function asigPanelHTML() {
    if (!asigUser) return '<div class="gx-empty" style="padding:18px"><i class="bi bi-person-lock"></i>Seleccione un colaborador para ver o cambiar sus clientes autorizados.</div>';
    var u = S.usuarios.filter(function (x) { return x.id === asigUser; })[0];
    if (u && Core.esGerenciaRol(u.rol, S.rolesGerencia)) return '<div class="gx-banner info"><i class="bi bi-info-circle"></i><div>Este usuario pertenece a la gerencia y siempre tiene acceso a todos los clientes.</div></div>';
    var cat = G.catalogoCompleto();
    return '<div class="gx-fbar" style="margin:0 0 8px"><input class="gx-in" placeholder="Filtrar clientes…" style="flex:1;min-width:200px" oninput="Gestion.Vistas.asigFiltrar(this.value)"><button class="gx-btn sm" onclick="Gestion.Vistas.asigTodos(true)">Marcar visibles</button><button class="gx-btn sm" onclick="Gestion.Vistas.asigTodos(false)">Desmarcar visibles</button><span id="asigCnt" style="font-size:12px;color:var(--ink-2)"></span></div>' +
      '<div class="gx-cl" id="asigLista">' + cat.map(function (c) { return '<label data-n="' + esc(Core.clave(c.nombre)) + '"><input type="checkbox" value="' + esc(c.clave) + '" data-nom="' + esc(c.nombre) + '" ' + (asigSel.has(c.clave) ? 'checked' : '') + ' onchange="Gestion.Vistas.asigMarcar(this)"> ' + esc(c.nombre) + '</label>'; }).join('') + '</div>' +
      '<div class="gx-fbar"><button class="gx-btn pri" onclick="Gestion.Vistas.asigGuardar()"><i class="bi bi-save"></i> Guardar clientes autorizados</button><button class="gx-btn" onclick="Gestion.Vistas.asigQuitar()">Quitar restricciones (todos los clientes)</button></div>';
  }
  G.catalogoCompleto = function () {
    var m = new Map(); (S.cartera.clientes || []).forEach(function (c) { m.set(c.clave, { nombre: c.nombre, clave: c.clave }); });
    S.gestiones.forEach(function (g) { if (!m.has(g.cliente_clave)) m.set(g.cliente_clave, { nombre: g.cliente_nombre, clave: g.cliente_clave }); });
    S.asignaciones.forEach(function (a) { if (!m.has(a.cliente_clave)) m.set(a.cliente_clave, { nombre: a.cliente_nombre, clave: a.cliente_clave }); });
    return Array.from(m.values()).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  };
  function asigActualizarContador() { var e = G.el('asigCnt'); if (e) e.textContent = asigSel.size + ' cliente' + (asigSel.size !== 1 ? 's' : '') + ' seleccionado' + (asigSel.size !== 1 ? 's' : ''); }
  V.asigCargar = function (uid) {
    asigUser = uid; asigSel = new Set(S.asignaciones.filter(function (a) { return a.usuario_id === uid; }).map(function (a) { return a.cliente_clave; }));
    var p = G.el('asigPanel'); if (p) { p.innerHTML = asigPanelHTML(); asigActualizarContador(); }
  };
  V.asigMarcar = function (cb) { if (cb.checked) asigSel.add(cb.value); else asigSel.delete(cb.value); asigActualizarContador(); };
  V.asigFiltrar = function (t) { var q = Core.clave(t); document.querySelectorAll('#asigLista label').forEach(function (l) { l.style.display = !q || l.getAttribute('data-n').indexOf(q) >= 0 ? '' : 'none'; }); };
  V.asigTodos = function (on) { document.querySelectorAll('#asigLista label').forEach(function (l) { if (l.style.display === 'none') return; var cb = l.querySelector('input'); cb.checked = on; V.asigMarcar(cb); }); };
  async function asigAplicar(lista) {
    try {
      await Repo.guardarAsignaciones(asigUser, lista);
      S.asignaciones = await Repo.listarAsignaciones();
      G.toast(lista.length ? 'Clientes autorizados guardados (' + lista.length + ')' : 'Restricciones eliminadas: el colaborador puede trabajar con todos los clientes');
      G.renderVista();
    } catch (e) { G.toast('No se pudo guardar: ' + G.error(e), true); }
  }
  V.asigGuardar = function () {
    var lista = Array.from(document.querySelectorAll('#asigLista input:checked')).map(function (cb) { return { clave: cb.value, nombre: cb.getAttribute('data-nom') }; });
    if (!lista.length) { G.toast('Marque al menos un cliente, o use "Quitar restricciones".', true); return; }
    asigAplicar(lista);
  };
  V.asigQuitar = async function () {
    if (await G.confirmar({ titulo: 'Quitar restricciones', mensaje: 'El colaborador podrá registrar y consultar gestiones de TODOS los clientes. ¿Continuar?', aceptar: 'Quitar restricciones' })) asigAplicar([]);
  };
  G.guardarConfig = async function () {
    var n = function (id) { return parseInt(G.el(id).value, 10); };
    var v = { diasSinContacto: n('cfgSin'), diasAvisoCompromiso: n('cfgAviso'), diasGraciaCompromiso: n('cfgGracia'), rolesGerencia: G.el('cfgRoles').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).join(',') };
    if ([v.diasSinContacto, v.diasAvisoCompromiso, v.diasGraciaCompromiso].some(function (x) { return !isFinite(x) || x < 0; })) { G.toast('Los plazos deben ser números enteros iguales o mayores que 0.', true); return; }
    if (!v.rolesGerencia) { G.toast('Indique al menos un rol de gerencia.', true); return; }
    try { await Repo.guardarConfig(v); S.cfgAlertas = { diasSinContacto: v.diasSinContacto, diasAvisoCompromiso: v.diasAvisoCompromiso, diasGraciaCompromiso: v.diasGraciaCompromiso }; S.rolesGerencia = v.rolesGerencia.split(','); G.toast('Plazos de alertas guardados'); G.actualizarBadge(); }
    catch (e) { G.toast('No se pudo guardar: ' + G.error(e), true); }
  };
  V.cargarAuditoria = async function () {
    try { auditoria = await Repo.listarAuditoria({ limite: 200 }); var p = G.el('audPanel'); if (p) p.innerHTML = G.auditoriaHTML(auditoria, true); }
    catch (e) { G.toast('No se pudo leer la bitácora: ' + G.error(e), true); }
  };
  var NOMBRE_CAMPO = { estado: 'Estado', descripcion: 'Descripción', respuesta_cliente: 'Respuesta del cliente', persona_contactada: 'Persona contactada', medio: 'Medio', motivo: 'Motivo', monto_comprometido: 'Monto comprometido', fecha_compromiso: 'Fecha de compromiso', proximo_seguimiento: 'Próximo seguimiento', sin_evidencia_justificacion: 'Justificación sin evidencia', anulada: 'Anulada', anulada_motivo: 'Motivo de anulación', verificacion_pago: 'Verificación de pago', valor: 'Valor' };
  var corto = function (v) { var s = v === null || v === undefined ? '(vacío)' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); return s.length > 70 ? s.slice(0, 68) + '…' : s; };
  G.auditoriaHTML = function (rows, conTabla) {
    if (!rows.length) return '<div class="gx-empty" style="padding:16px">Sin movimientos registrados.</div>';
    var ACC = { INSERT: 'Creó', UPDATE: 'Modificó', DELETE: 'Eliminó' };
    var TAB = { cxc_gest_gestiones: 'Gestión', cxc_gest_evidencias: 'Evidencia', cxc_gest_config: 'Parámetro', cxc_gest_asignaciones: 'Autorización de cliente' };
    return '<div class="gx-tw" style="margin:0"><div class="gx-ts"><table class="gx-t"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th>' + (conTabla ? '<th>Objeto</th>' : '') + '<th>Detalle</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var det = '';
        if (r.accion === 'UPDATE' && r.cambios) det = Object.keys(r.cambios).map(function (k) { var c = r.cambios[k] || {}; return '<div><b>' + esc(NOMBRE_CAMPO[k] || k) + ':</b> <span class="a">' + esc(corto(c.antes)) + '</span> → <span class="d">' + esc(corto(c.despues)) + '</span></div>'; }).join('');
        else if (r.cambios) det = esc(r.tabla === 'cxc_gest_evidencias' ? (r.cambios.nombre_archivo || '') : r.tabla === 'cxc_gest_gestiones' ? (r.cambios.numero || '') + ' · ' + (r.cambios.cliente_nombre || '') : r.tabla === 'cxc_gest_asignaciones' ? (r.cambios.cliente_nombre || '') : (r.cambios.clave || ''));
        return '<tr><td class="nw">' + fFH(r.fecha) + '</td><td class="nw">' + esc(r.usuario_nombre || '—') + '</td><td>' + (ACC[r.accion] || r.accion) + '</td>' + (conTabla ? '<td>' + esc(TAB[r.tabla] || r.tabla) + '</td>' : '') + '<td class="gx-diff wrap" style="white-space:normal">' + (det || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  };
  var _vistaConfig = V.config;
  V.config = function (el) { if (!asigSel) asigSel = new Set(); _vistaConfig(el); asigActualizarContador(); };
})(window);
