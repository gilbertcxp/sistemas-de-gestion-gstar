/* ============================================================
   Gestion · Reportes — exportación a Excel y PDF (historial,
   productividad por colaborador y expediente del cliente).
   PDF vectorial con jsPDF: texto seleccionable, encabezado de tabla
   repetido en cada página y numeración de páginas.
   ============================================================ */
(function (root) {
  'use strict';
  var Core = root.GestionCore, cfg = root.GestionConfig, G = root.Gestion, S = G.S;
  var fF = Core.fmtFecha, fFH = Core.fmtFechaHora, fN = Core.fmtNum;
  var hoyTxt = function () { return Core.hoyISO(); };

  /* ---------- descripción de filtros ---------- */
  function descFiltros() {
    var f = S.filtros, out = [];
    if (f.desde || f.hasta) out.push('Fechas: ' + (f.desde ? fF(f.desde) : 'inicio') + ' al ' + (f.hasta ? fF(f.hasta) : 'hoy'));
    if (f.cliente) { var c = G.catalogo().filter(function (x) { return x.clave === f.cliente; })[0]; out.push('Cliente: ' + (c ? c.nombre : f.cliente)); }
    if (f.colaborador) { var g = S.gestiones.filter(function (x) { return x.colaborador_id === f.colaborador; })[0]; out.push('Colaborador: ' + (g ? g.colaborador_nombre : f.colaborador)); }
    if (f.medio) out.push('Medio: ' + G.medioLabel(f.medio));
    if (f.estado) out.push('Estado: ' + Core.estadoInfo(f.estado).label);
    if (f.compromiso) out.push('Compromisos: ' + ({ con: 'con compromiso', sin: 'sin compromiso', vigente: 'vigentes / por vencer', vencido: 'vencidos (incumplidos)', cumplido: 'cumplidos' }[f.compromiso]));
    if (f.evidencia) out.push('Evidencias: ' + (f.evidencia === 'con' ? 'con evidencia' : 'sin evidencia'));
    if (f.q) out.push('Búsqueda: "' + f.q + '"');
    if (f.anuladas) out.push('Incluye gestiones anuladas');
    return out.length ? out : ['Sin filtros (todas las gestiones visibles para su usuario)'];
  }

  /* ---------- filas de datos ---------- */
  function filaGestion(g, ctx) {
    var ec = Core.estadoCompromiso(g, ctx);
    return {
      numero: g.numero, fecha: fFH(g.fecha_hora), cliente: g.cliente_nombre, colaborador: g.colaborador_nombre, persona: g.persona_contactada || '',
      medio: G.medioLabel(g.medio), motivo: G.motivoLabel(g.motivo), estado: Core.estadoInfo(g.estado).label, descripcion: g.descripcion, respuesta: g.respuesta_cliente || '',
      monto: ec ? ec.monto : null, fcomp: g.fecha_compromiso ? fF(g.fecha_compromiso) : '', estComp: ec ? Core.COMPROMISO_LABEL[ec.estado] : '', cobrado: ec && ec.conocido ? ec.cobrado : null,
      prox: g.proximo_seguimiento ? fF(g.proximo_seguimiento) : '', nEv: (g.evidencias || []).length, evs: (g.evidencias || []).map(function (e) { return e.nombre_archivo; }).join('; '),
      just: g.sin_evidencia_justificacion || '', facturas: (g.facturas || []).map(function (f) { return f.idDoc; }).join(', '), anulada: g.anulada ? 'Sí' : ''
    };
  }

  /* ============================== EXCEL ============================== */
  function formato(ws, filas, colsNum, z) {
    colsNum.forEach(function (c) { for (var r = 1; r <= filas; r++) { var a = XLSX.utils.encode_cell({ r: r, c: c }); if (ws[a] && typeof ws[a].v === 'number') ws[a].z = z || '#,##0.00'; } });
  }
  function libro(hojas, nombre) {
    var wb = XLSX.utils.book_new();
    hojas.forEach(function (h) {
      var ws = XLSX.utils.aoa_to_sheet(h.aoa);
      ws['!cols'] = h.anchos.map(function (w) { return { wch: w }; });
      if (h.filtro && h.aoa.length > 1) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ r: 0, c: 0 }, { r: h.aoa.length - 1, c: h.anchos.length - 1 }) };
      if (h.num) formato(ws, h.aoa.length - 1, h.num);
      XLSX.utils.book_append_sheet(wb, ws, h.nombre);
    });
    XLSX.writeFile(wb, nombre + '_' + hoyTxt() + '.xlsx');
  }

  function excelHistorial() {
    var ctx = G.ctx(), fil = G.filtradas(), k = Core.kpis(fil, ctx, S.gestiones, S.filtros);
    var enc = ['N° gestión', 'Fecha y hora', 'Cliente', 'Colaborador', 'Persona contactada', 'Medio', 'Motivo', 'Estado', 'Descripción', 'Respuesta del cliente', 'Monto comprometido', 'Fecha de compromiso', 'Estado del compromiso', 'Cobrado desde la gestión', 'Próximo seguimiento', 'N° evidencias', 'Evidencias (archivos)', 'Justificación sin evidencia', 'Facturas relacionadas', 'Anulada'];
    var filas = fil.map(function (g) { var r = filaGestion(g, ctx); return [r.numero, r.fecha, r.cliente, r.colaborador, r.persona, r.medio, r.motivo, r.estado, r.descripcion, r.respuesta, r.monto, r.fcomp, r.estComp, r.cobrado, r.prox, r.nEv, r.evs, r.just, r.facturas, r.anulada]; });
    var res = [['Gestión y Seguimiento de Clientes — ' + cfg.empresa.nombre], ['Generado: ' + fFH(new Date().toISOString()) + ' por ' + (S.user ? S.user.nombre : '')], [], ['FILTROS APLICADOS']]
      .concat(descFiltros().map(function (x) { return [x]; }))
      .concat([[], ['INDICADORES'], ['Total de gestiones', k.total], ['Clientes contactados', k.clientesContactados], ['Clientes pendientes de respuesta', k.pendientesRespuesta], ['Compromisos de pago', k.compromisos], ['Monto total de compromisos', k.montoCompromisos], ['Compromisos de pago vencidos', k.compromisosVencidos], ['Seguimientos pendientes', k.seguimientosPendientes], ['   de ellos vencidos', k.seguimientosVencidos], ['Clientes con balance sin gestión reciente (' + S.cfgAlertas.diasSinContacto + '+ días)', k.sinGestionReciente], [], ['GESTIONES POR COLABORADOR']])
      .concat(k.porColaborador.map(function (c) { return [c.nombre, c.n]; }));
    libro([{ nombre: 'Gestiones', aoa: [enc].concat(filas), anchos: [16, 17, 34, 22, 22, 18, 28, 20, 60, 40, 16, 14, 16, 16, 14, 10, 40, 36, 24, 8], filtro: true, num: [10, 13] },
      { nombre: 'Resumen', aoa: res, anchos: [62, 18] }], 'Gestiones_Clientes');
    G.toast('Excel descargado (' + fil.length + ' gestiones)');
  }

  function excelProductividad() {
    var pr = Core.productividad(G.filtradas(), G.ctx());
    var enc = ['Colaborador', 'Gestiones', 'Clientes gestionados', 'Clientes contactados', 'Gestiones con evidencia', '% con evidencia', 'Compromisos obtenidos', 'Monto comprometido', 'Compromisos cumplidos', 'Compromisos incumplidos', 'Compromisos vigentes', 'Monto cobrado', 'Efectividad (%)', 'Seguimientos pendientes', 'Seguimientos vencidos'];
    var filas = pr.map(function (p) { return [p.nombre, p.gestiones, p.clientes, p.contactados, p.conEvidencia, p.gestiones ? Math.round(p.conEvidencia * 1000 / p.gestiones) / 10 : 0, p.compromisos, p.montoComprometido, p.cumplidos, p.incumplidos, p.vigentes, p.montoCobrado, p.efectividad, p.seguimientosPendientes, p.seguimientosVencidos]; });
    libro([{ nombre: 'Productividad', aoa: [enc].concat(filas), anchos: [26, 11, 14, 14, 14, 12, 14, 18, 14, 14, 12, 18, 12, 14, 14], filtro: true, num: [7, 11] },
      { nombre: 'Filtros', aoa: [['Reporte de productividad por colaborador — ' + cfg.empresa.nombre], ['Generado: ' + fFH(new Date().toISOString())], []].concat(descFiltros().map(function (x) { return [x]; })), anchos: [90] }], 'Productividad_Colaboradores');
    G.toast('Excel descargado');
  }

  function excelExpediente() {
    var d = G.datosExpediente(S.expCliente); if (!d.gestiones.length && !d.cliente) { G.toast('Seleccione un cliente', true); return; }
    var c = d.cliente;
    var resumen = [['Expediente del cliente — ' + d.nombre], ['Generado: ' + fFH(new Date().toISOString()) + ' · ' + cfg.empresa.nombre], [],
      ['Balance pendiente', c ? c.total : 0], ['Monto vencido', c ? c.vencido : 0], ['Facturas vencidas', d.vencidas.length],
      ['Última comunicación', d.ultima ? fFH(d.ultima.fecha_hora) + ' · ' + G.medioLabel(d.ultima.medio) + ' · ' + d.ultima.colaborador_nombre : 'Ninguna'],
      ['Próximo seguimiento', d.seguimiento ? fF(d.seguimiento.fecha) : '—'], ['Cartera publicada', S.cartera.publicadoEn ? fFH(S.cartera.publicadoEn) : 'No disponible']];
    var gest = [['N° gestión', 'Fecha y hora', 'Colaborador', 'Persona contactada', 'Medio', 'Motivo', 'Estado', 'Descripción', 'Respuesta del cliente', 'Monto comprometido', 'Fecha de compromiso', 'Estado del compromiso', 'Próximo seguimiento', 'N° evidencias', 'Evidencias', 'Anulada']]
      .concat(d.gestiones.map(function (g) { var r = filaGestion(g, d.ctx); return [r.numero, r.fecha, r.colaborador, r.persona, r.medio, r.motivo, r.estado, r.descripcion, r.respuesta, r.monto, r.fcomp, r.estComp, r.prox, r.nEv, r.evs, r.anulada]; }));
    var comp = [['Gestión', 'Registrado', 'Fecha de pago', 'Comprometido', 'Cobrado', 'Pendiente', 'Estado']]
      .concat(d.compromisos.map(function (x) { return [x.g.numero, fFH(x.g.fecha_hora), fF(x.ec.fecha), x.ec.monto, x.ec.conocido ? x.ec.cobrado : null, x.ec.conocido ? x.ec.restante : null, Core.COMPROMISO_LABEL[x.ec.estado]]; }));
    var fv = [['Documento', 'Fecha', 'Vence', 'Días vencida', 'Pendiente']].concat(d.vencidas.map(function (f) { return [f.idDoc, fF(f.fecha), fF(f.vence), f.dias, f.pendiente]; }));
    libro([{ nombre: 'Resumen', aoa: resumen, anchos: [28, 70], num: [1] }, { nombre: 'Gestiones', aoa: gest, anchos: [16, 17, 22, 22, 18, 28, 20, 60, 40, 16, 14, 16, 14, 10, 40, 8], filtro: true, num: [9] },
      { nombre: 'Compromisos', aoa: comp, anchos: [16, 17, 14, 16, 16, 16, 14], num: [3, 4, 5] }, { nombre: 'Facturas vencidas', aoa: fv, anchos: [16, 12, 12, 12, 16], num: [4] }],
      'Expediente_' + Core.clave(d.nombre).replace(/[^a-z0-9]+/g, '_').slice(0, 40));
    G.toast('Excel del expediente descargado');
  }

  /* ============================== PDF ============================== */
  var LATIN = { '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '•': '-', ' ': ' ' };
  var limpio = function (s) { return String(s == null ? '' : s).replace(/[–—‘’“”…• ]/g, function (c) { return LATIN[c]; }).replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '?'); };
  var logoCache;
  function cargarLogo() {
    if (logoCache !== undefined) return Promise.resolve(logoCache);
    return fetch(cfg.empresa.logo).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(function (b) { return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { res(null); }; fr.readAsDataURL(b); }); }).then(function (u) { logoCache = u; return u; }).catch(function () { logoCache = null; return null; });
  }
  function nuevoDoc(orient) { var J = root.jspdf && root.jspdf.jsPDF; if (!J) throw new Error('No se cargó la librería de PDF. Revise su conexión a internet.'); return new J({ orientation: orient || 'landscape', unit: 'mm', format: 'a4' }); }

  function cabecera(doc, logo, titulo, lineas) {
    var W = doc.internal.pageSize.getWidth(), M = 10, y = 10;
    if (logo) { try { doc.addImage(logo, 'PNG', M, y - 2, 16, 16, undefined, 'FAST'); } catch (e) {} }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(27, 43, 75); doc.text(limpio(titulo), M + (logo ? 20 : 0), y + 4);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(100, 116, 139);
    doc.text(limpio(cfg.empresa.nombre + ' · Generado el ' + fFH(new Date().toISOString()) + ' por ' + (S.user ? S.user.nombre : '')), M + (logo ? 20 : 0), y + 9.5);
    y += 17;
    doc.setDrawColor(226, 232, 240); doc.line(M, y, W - M, y); y += 5;
    doc.setFontSize(8.5); doc.setTextColor(71, 85, 105);
    lineas.forEach(function (l) { var partes = doc.splitTextToSize(limpio(l), W - 2 * M); partes.forEach(function (p) { doc.text(p, M, y); y += 4.2; }); });
    return y + 2;
  }
  /** cols: [{h, w (peso relativo), a ('r' derecha)}], filas: arrays de texto */
  function tabla(doc, cols, filas, y, opt) {
    opt = opt || {};
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 10, util = W - 2 * M, fs = opt.fs || 7.5, lh = fs * 0.36 + 0.9, pad = 1.6;
    var total = cols.reduce(function (s, c) { return s + c.w; }, 0), ws = cols.map(function (c) { return c.w * util / total; });
    var dibujaEnc = function () {
      doc.setFillColor(31, 56, 100); doc.rect(M, y, util, 7, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(fs); doc.setTextColor(255, 255, 255);
      var x = M; cols.forEach(function (c, i) { if (c.a === 'r') doc.text(limpio(c.h), x + ws[i] - pad, y + 4.7, { align: 'right' }); else doc.text(limpio(c.h), x + pad, y + 4.7); x += ws[i]; });
      y += 7; doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 41, 59);
    };
    dibujaEnc();
    filas.forEach(function (f, idx) {
      doc.setFontSize(fs);
      var celdas = f.map(function (v, i) { return doc.splitTextToSize(limpio(v), ws[i] - 2 * pad); });
      var n = celdas.reduce(function (m, c) { return Math.max(m, c.length); }, 1), h = n * lh + 2 * pad - 1;
      if (y + h > H - 14) { doc.addPage(); y = 12; dibujaEnc(); doc.setFontSize(fs); }
      if (idx % 2) { doc.setFillColor(248, 250, 252); doc.rect(M, y, util, h, 'F'); }
      var x = M; celdas.forEach(function (lineas, i) { lineas.forEach(function (l, j) { var ty = y + pad + 2.3 + j * lh; if (cols[i].a === 'r') doc.text(l, x + ws[i] - pad, ty, { align: 'right' }); else doc.text(l, x + pad, ty); }); x += ws[i]; });
      doc.setDrawColor(241, 245, 249); doc.line(M, y + h, M + util, y + h); y += h;
    });
    if (!filas.length) { doc.setTextColor(148, 163, 184); doc.text('Sin registros para los filtros aplicados.', M + 2, y + 6); y += 10; }
    return y + 3;
  }
  function titulo(doc, y, txt) {
    var H = doc.internal.pageSize.getHeight(); if (y > H - 30) { doc.addPage(); y = 14; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(27, 43, 75); doc.text(limpio(txt), 10, y + 3); return y + 6;
  }
  function pies(doc) {
    var n = doc.internal.getNumberOfPages(), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    for (var i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(148, 163, 184); doc.text('Documento de uso interno · ' + limpio(cfg.empresa.nombre), 10, H - 6); doc.text('Página ' + i + ' de ' + n, W - 10, H - 6, { align: 'right' }); }
  }
  function kpiLinea(doc, y, items) {
    var W = doc.internal.pageSize.getWidth(), M = 10, bw = (W - 2 * M - (items.length - 1) * 3) / items.length;
    items.forEach(function (it, i) {
      var x = M + i * (bw + 3); doc.setFillColor(241, 245, 249); doc.roundedRect(x, y, bw, 13, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(100, 116, 139); doc.text(limpio(it[0]).toUpperCase(), x + 2.5, y + 4.2);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(15, 23, 42); doc.text(limpio(it[1]), x + 2.5, y + 10.2);
    });
    return y + 17;
  }

  async function pdfHistorial() {
    var ctx = G.ctx(), fil = G.filtradas(), k = Core.kpis(fil, ctx, S.gestiones, S.filtros), logo = await cargarLogo(), doc = nuevoDoc('landscape');
    var y = cabecera(doc, logo, 'Historial de Gestiones de Clientes', ['Filtros: ' + descFiltros().join(' · ')]);
    y = kpiLinea(doc, y, [['Gestiones', String(k.total)], ['Clientes contactados', String(k.clientesContactados)], ['Compromisos', String(k.compromisos)], ['Monto comprometido', Core.fmtMoneda(k.montoCompromisos)], ['Compromisos vencidos', String(k.compromisosVencidos)], ['Seguimientos pendientes', String(k.seguimientosPendientes)]]);
    var cols = [{ h: 'N° gestión', w: 15 }, { h: 'Fecha', w: 15 }, { h: 'Cliente', w: 33 }, { h: 'Colaborador', w: 19 }, { h: 'Medio', w: 17 }, { h: 'Motivo', w: 22 }, { h: 'Resultado', w: 17 }, { h: 'Monto comprometido', w: 17, a: 'r' }, { h: 'Próx. seguim.', w: 13 }, { h: 'Evid.', w: 7, a: 'r' }];
    y = tabla(doc, cols, fil.map(function (g) { var r = filaGestion(g, ctx); return [r.numero + (g.anulada ? ' (ANULADA)' : ''), r.fecha, r.cliente, r.colaborador, r.medio, r.motivo, r.estado, r.monto != null ? fN(r.monto) : '-', r.prox || '-', String(r.nEv)]; }), y);
    pies(doc); doc.save('Historial_Gestiones_' + hoyTxt() + '.pdf'); G.toast('PDF generado (' + fil.length + ' gestiones)');
  }
  async function pdfProductividad() {
    var pr = Core.productividad(G.filtradas(), G.ctx()), logo = await cargarLogo(), doc = nuevoDoc('landscape');
    var y = cabecera(doc, logo, 'Productividad por Colaborador — Gestión de Clientes', ['Filtros: ' + descFiltros().join(' · '), 'Cumplido: el cobro en cartera cubre el monto comprometido. Incumplido: venció la fecha sin cobro completo.']);
    var cols = [{ h: 'Colaborador', w: 24 }, { h: 'Gestiones', w: 10, a: 'r' }, { h: 'Clientes contactados', w: 12, a: 'r' }, { h: 'Con evidencia', w: 11, a: 'r' }, { h: 'Compromisos', w: 11, a: 'r' }, { h: 'Monto comprometido', w: 17, a: 'r' }, { h: 'Cumplidos', w: 10, a: 'r' }, { h: 'Incumplidos', w: 10, a: 'r' }, { h: 'Monto cobrado', w: 16, a: 'r' }, { h: 'Efectividad', w: 10, a: 'r' }, { h: 'Seguim. pendientes', w: 11, a: 'r' }, { h: 'Seguim. vencidos', w: 11, a: 'r' }];
    var filas = pr.map(function (p) { return [p.nombre, String(p.gestiones), String(p.contactados), p.conEvidencia + ' (' + (p.gestiones ? Math.round(p.conEvidencia * 100 / p.gestiones) : 0) + '%)', String(p.compromisos), fN(p.montoComprometido), String(p.cumplidos), String(p.incumplidos), fN(p.montoCobrado), p.efectividad == null ? '-' : p.efectividad + '%', String(p.seguimientosPendientes), String(p.seguimientosVencidos)]; });
    tabla(doc, cols, filas, y, { fs: 8 }); pies(doc); doc.save('Productividad_Colaboradores_' + hoyTxt() + '.pdf'); G.toast('PDF generado');
  }
  async function pdfExpediente() {
    var d = G.datosExpediente(S.expCliente), c = d.cliente, logo = await cargarLogo(), doc = nuevoDoc('landscape');
    var y = cabecera(doc, logo, 'Expediente del Cliente: ' + d.nombre, ['Cartera publicada: ' + (S.cartera.publicadoEn ? fFH(S.cartera.publicadoEn) : 'no disponible')]);
    y = kpiLinea(doc, y, [['Balance pendiente', Core.fmtMoneda(c ? c.total : 0)], ['Monto vencido', Core.fmtMoneda(c ? c.vencido : 0)], ['Facturas vencidas', String(d.vencidas.length)], ['Última comunicación', d.ultima ? fF(Core.fechaLocal(d.ultima.fecha_hora)) : 'Nunca'], ['Próximo seguimiento', d.seguimiento ? fF(d.seguimiento.fecha) : '-']]);
    y = titulo(doc, y, 'Facturas vencidas');
    y = tabla(doc, [{ h: 'Documento', w: 20 }, { h: 'Fecha', w: 14 }, { h: 'Vence', w: 14 }, { h: 'Días vencida', w: 12, a: 'r' }, { h: 'Pendiente', w: 18, a: 'r' }], d.vencidas.map(function (f) { return [f.idDoc, fF(f.fecha), fF(f.vence), String(f.dias), fN(f.pendiente)]; }), y);
    y = titulo(doc, y, 'Compromisos de pago');
    y = tabla(doc, [{ h: 'Gestión', w: 16 }, { h: 'Registrado', w: 16 }, { h: 'Fecha de pago', w: 14 }, { h: 'Comprometido', w: 16, a: 'r' }, { h: 'Cobrado', w: 16, a: 'r' }, { h: 'Pendiente', w: 16, a: 'r' }, { h: 'Estado', w: 14 }],
      d.compromisos.map(function (x) { return [x.g.numero, fF(Core.fechaLocal(x.g.fecha_hora)), fF(x.ec.fecha), fN(x.ec.monto), x.ec.conocido ? fN(x.ec.cobrado) : '-', x.ec.conocido ? fN(x.ec.restante) : '-', Core.COMPROMISO_LABEL[x.ec.estado]]; }), y);
    y = titulo(doc, y, 'Historial de comunicaciones (todos los colaboradores)');
    tabla(doc, [{ h: 'N° gestión', w: 13 }, { h: 'Fecha y hora', w: 14 }, { h: 'Colaborador', w: 16 }, { h: 'Medio', w: 14 }, { h: 'Estado', w: 15 }, { h: 'Descripción', w: 52 }, { h: 'Evidencias', w: 24 }, { h: 'Próx. seguim.', w: 12 }],
      d.gestiones.map(function (g) { return [g.numero + (g.anulada ? ' (ANULADA)' : ''), fFH(g.fecha_hora), g.colaborador_nombre, G.medioLabel(g.medio), Core.estadoInfo(g.estado).label, g.descripcion + (g.respuesta_cliente ? '\nRespuesta: ' + g.respuesta_cliente : ''), (g.evidencias || []).length ? g.evidencias.map(function (e) { return e.nombre_archivo; }).join(', ') : 'Sin evidencia', g.proximo_seguimiento ? fF(g.proximo_seguimiento) : '-']; }), y, { fs: 7 });
    pies(doc); doc.save('Expediente_' + Core.clave(d.nombre).replace(/[^a-z0-9]+/g, '_').slice(0, 40) + '_' + hoyTxt() + '.pdf'); G.toast('PDF del expediente generado');
  }

  /* ---------- puntos de entrada ---------- */
  function seguro(fn) { return function () { var a = arguments; try { var r = fn.apply(null, a); if (r && r.catch) r.catch(function (e) { G.toast('No se pudo generar el reporte: ' + G.error(e), true); console.error(e); }); } catch (e) { G.toast('No se pudo generar el reporte: ' + G.error(e), true); console.error(e); } }; }
  G.exportar = seguro(function (tipo) {
    if (!S.listo || !S.instal || !S.instal.ok) { G.toast('No hay datos para exportar.', true); return; }
    if (S.vista === 'productividad') return tipo === 'pdf' ? pdfProductividad() : excelProductividad();
    return tipo === 'pdf' ? pdfHistorial() : excelHistorial();
  });
  G.exportarExpediente = seguro(function (tipo) { if (!S.expCliente) { G.toast('Seleccione un cliente', true); return; } return tipo === 'pdf' ? pdfExpediente() : excelExpediente(); });
})(window);
