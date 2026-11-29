/* ============================================================
   Gestion · Detalle — ventana con todos los datos de una gestión,
   sus evidencias (visor + descarga por URL firmada de corta duración),
   anulación y bitácora de cambios.
   ============================================================ */
(function (root) {
  'use strict';
  var Core = root.GestionCore, Repo = root.GestionRepo, cfg = root.GestionConfig, G = root.Gestion, S = G.S, esc = Core.esc;
  var D = G.Detalle = {};
  var fF = Core.fmtFecha, fFH = Core.fmtFechaHora, fM = Core.fmtMoneda, fN = Core.fmtNum;
  var $ = function (id) { return document.getElementById(id); };
  var actual = null;

  function buscar(id) { return S.gestiones.filter(function (g) { return g.id === id; })[0] || null; }
  function reemplazar(g) { var i = S.gestiones.findIndex(function (x) { return x.id === g.id; }); if (i >= 0) S.gestiones[i] = g; else S.gestiones.unshift(g); }

  D.abrir = async function (id) {
    var g = buscar(id);
    if (!g) { G.toast('La gestión no se encontró en la lista cargada.', true); return; }
    actual = g; pintar(g);
    try { var fresca = await Repo.obtenerGestion(id); if (fresca) { reemplazar(fresca); actual = fresca; if ($('gxDet')) pintar(fresca); } } catch (e) { /* se muestra la copia local */ }
  };
  D.verPorId = async function (gid, eid) {
    var g = buscar(gid); if (!g) return;
    actual = g; await D.ver(gid, eid);
  };

  function pintar(g) {
    var ctx = G.ctx(), ec = Core.estadoCompromiso(g, ctx), u = S.user;
    var cli = S.cartera.porClave.get(g.cliente_clave);
    var dato = function (k, v, full) { return '<div' + (full ? ' class="full"' : '') + '><div class="k">' + k + '</div><div class="v">' + (v || '<span style="color:var(--ink-3)">—</span>') + '</div></div>'; };
    var facturas = (g.facturas || []).length ? '<div class="gx-tw" style="margin:0"><div class="gx-ts"><table class="gx-t"><thead><tr><th>Doc.</th><th>Vence</th><th class="r">Pendiente al registrar</th><th>Situación actual (cartera)</th></tr></thead><tbody>' +
      g.facturas.map(function (f) {
        var act = cli ? cli.facturas.filter(function (x) { return x.idDoc === f.idDoc; })[0] : null;
        var sit = !S.cartera.disponible ? '—' : act ? 'Pendiente ' + fN(act.pendiente) + (act.pendiente < f.pendiente ? ' <span class="gx-chip verde">abonó ' + fN(f.pendiente - act.pendiente) + '</span>' : '') : '<span class="gx-chip verde2">Saldada</span>';
        return '<tr><td><b>' + esc(f.idDoc) + '</b></td><td class="nw">' + fF(f.vence) + '</td><td class="num r">' + fN(f.pendiente) + '</td><td>' + sit + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' : '<div class="gx-help">Sin facturas relacionadas (gestión a nivel de cliente).</div>';
    var vp = g.verificacion_pago;
    var evs = (g.evidencias || []);
    var cuerpo =
      (g.anulada ? '<div class="gx-banner err" style="margin:0"><i class="bi bi-slash-circle"></i><div><b>Gestión anulada</b> el ' + fFH(g.anulada_en) + ' por ' + esc(G.usuarioNombre(g.anulada_por)) + '.<br>Motivo: ' + esc(g.anulada_motivo || '—') + '</div></div>' : '') +
      '<div class="gx-dg">' +
      dato('Cliente', '<button class="gx-link" data-n="' + esc(g.cliente_nombre) + '" onclick="Gestion.cerrar(\'gxDet\');Gestion.abrirExpediente(this.dataset.n)">' + esc(g.cliente_nombre) + '</button>') +
      dato('Fecha y hora de la comunicación', fFH(g.fecha_hora)) +
      dato('Colaborador responsable', esc(g.colaborador_nombre)) +
      dato('Persona contactada', esc(g.persona_contactada)) +
      dato('Medio de comunicación', '<i class="bi ' + G.medioIcono(g.medio) + '"></i> ' + esc(G.medioLabel(g.medio))) +
      dato('Motivo', esc(G.motivoLabel(g.motivo))) +
      dato('Estado de la gestión', G.estadoChip(g.estado)) +
      dato('Próximo seguimiento', g.proximo_seguimiento ? fF(g.proximo_seguimiento) : '') +
      dato('Registrada', fFH(g.creado_en) + ' · ' + esc(G.usuarioNombre(g.creado_por))) +
      (g.actualizado_en ? dato('Última modificación', fFH(g.actualizado_en) + ' · ' + esc(G.usuarioNombre(g.actualizado_por))) : '') +
      dato('Saldo del cliente al registrar', g.saldo_cliente != null ? fM(g.saldo_cliente) + (g.saldo_vencido ? ' <span style="color:var(--ink-3)">(vencido ' + fM(g.saldo_vencido) + ')</span>' : '') : '') + '</div>' +
      (ec ? '<div class="gx-sec"><h4><i class="bi bi-cash-coin"></i> Compromiso de pago ' + G.chipCompromiso(ec) + '</h4><div class="gx-dg">' + dato('Monto comprometido', '<b>' + fM(ec.monto) + '</b>') + dato('Fecha de compromiso', fF(ec.fecha)) +
        dato('Cobrado desde la gestión', ec.conocido ? fM(ec.cobrado) : 'No verificable (sin cartera publicada)') + dato('Pendiente del compromiso', ec.conocido ? fM(ec.restante) : '') + '</div></div>' : '') +
      (vp ? '<div class="gx-pago ' + (vp.ok ? 'ok' : 'error') + '"><i class="bi bi-patch-check-fill" style="font-size:18px"></i><div><b>Pago verificado contra la cartera</b> (' + fFH(vp.validado_en) + '): ' + esc(vp.mensaje) + '</div></div>' : '') +
      '<div class="gx-sec"><h4><i class="bi bi-receipt"></i> Facturas relacionadas</h4>' + facturas + '</div>' +
      '<div><div class="gx-dg" style="margin-bottom:6px"><div class="k">Descripción de la comunicación</div></div><div class="gx-txt">' + esc(g.descripcion) + '</div></div>' +
      (g.respuesta_cliente ? '<div><div class="gx-dg" style="margin-bottom:6px"><div class="k">Respuesta del cliente</div></div><div class="gx-txt">' + esc(g.respuesta_cliente) + '</div></div>' : '') +
      '<div class="gx-sec"><h4><i class="bi bi-paperclip"></i> Evidencias (' + evs.length + ')</h4>' +
      (evs.length ? '<div class="gx-evg">' + evs.map(function (e) {
        return '<div class="gx-evc"><div class="th" id="th_' + e.id + '" onclick="Gestion.Detalle.ver(\'' + g.id + '\',\'' + e.id + '\')" title="Ver"><i class="bi ' + G.iconoArchivo(e.tipo_mime) + '"></i></div>' +
          '<div class="in"><b title="' + esc(e.nombre_archivo) + '">' + esc(e.nombre_archivo) + '</b>' + esc(Core.categoriaLabel(cfg, e.categoria)) + ' · ' + Core.fmtTamano(e.tamano) + '<br><span style="color:var(--ink-3)">' + esc(G.usuarioNombre(e.subido_por)) + ' · ' + fFH(e.subido_en) + '</span></div>' +
          '<div class="ac"><button class="gx-btn sm" onclick="Gestion.Detalle.ver(\'' + g.id + '\',\'' + e.id + '\')"><i class="bi bi-eye"></i> Ver</button><button class="gx-btn sm" onclick="Gestion.Detalle.descargar(\'' + g.id + '\',\'' + e.id + '\')"><i class="bi bi-download"></i></button></div></div>';
      }).join('') + '</div>' :
        '<div class="gx-banner warn" style="margin:0"><i class="bi bi-exclamation-triangle"></i><div><b>Sin evidencia documental.</b><br>Justificación registrada: ' + esc(g.sin_evidencia_justificacion || '— (no se registró justificación)') + '</div></div>') +
      '<div class="gx-help" style="margin-top:8px"><i class="bi bi-lock"></i> Las evidencias están en un almacenamiento privado; el acceso es por enlaces temporales autorizados con su sesión.</div></div>' +
      '<div id="det_aud"></div>';
    var pie = '<span class="gx-sp"></span>' +
      (u && u.esGerencia ? '<button class="gx-btn" onclick="Gestion.Detalle.cambios(\'' + g.id + '\')"><i class="bi bi-journal-text"></i> Historial de cambios</button>' : '') +
      (u && u.esGerencia && !g.anulada ? '<button class="gx-btn danger" onclick="Gestion.Detalle.anular(\'' + g.id + '\')"><i class="bi bi-slash-circle"></i> Anular</button>' : '') +
      (u && u.esAdmin && g.anulada ? '<button class="gx-btn" onclick="Gestion.Detalle.restaurar(\'' + g.id + '\')"><i class="bi bi-arrow-counterclockwise"></i> Restaurar</button>' : '') +
      (G.puedeEditar(g) ? '<button class="gx-btn" onclick="Gestion.cerrar(\'gxDet\');Gestion.Form.abrir({editar:\'' + g.id + '\'})"><i class="bi bi-pencil"></i> Editar / agregar evidencias</button>' : '') +
      '<button class="gx-btn pri" data-c="' + esc(g.cliente_clave) + '" onclick="Gestion.cerrar(\'gxDet\');Gestion.nueva({clave:this.dataset.c})"><i class="bi bi-plus-lg"></i> Nueva gestión a este cliente</button>';
    G.modal({ id: 'gxDet', tam: 'lg', titulo: g.numero, subtitulo: g.cliente_nombre + ' · ' + fFH(g.fecha_hora), cuerpo: cuerpo, pie: pie });
    miniaturas(evs);
  }

  /** Carga las miniaturas de las imágenes con URL firmada (en paralelo, sin bloquear) */
  function miniaturas(evs) {
    evs.filter(function (e) { return e.tipo_mime.indexOf('image/') === 0; }).forEach(function (e) {
      Repo.urlFirmada(e.ruta_storage, { segundos: 600 }).then(function (url) { var t = $('th_' + e.id); if (t) t.innerHTML = '<img alt="' + esc(e.nombre_archivo) + '" src="' + esc(url) + '">'; }).catch(function () {});
    });
  }

  /* ---------- visor ---------- */
  D.ver = async function (gid, eid) {
    var g = buscar(gid) || actual; if (!g) return;
    var e = (g.evidencias || []).filter(function (x) { return x.id === eid; })[0]; if (!e) return;
    G.modal({ id: 'gxVisor', top: true, tam: 'gx-viewer', titulo: e.nombre_archivo, subtitulo: Core.categoriaLabel(cfg, e.categoria) + ' · ' + Core.fmtTamano(e.tamano) + ' · ' + g.numero,
      cuerpo: '<div class="vb" id="vis_b"><div class="gx-empty" style="color:#94a3b8"><i class="bi bi-hourglass-split"></i>Solicitando acceso autorizado…</div></div>',
      pie: '<span class="gx-sp"></span><button class="gx-btn" onclick="Gestion.Detalle.descargar(\'' + gid + '\',\'' + eid + '\')"><i class="bi bi-download"></i> Descargar</button><button class="gx-btn pri" onclick="Gestion.cerrar(\'gxVisor\')">Cerrar</button>' });
    try {
      var url = await Repo.urlFirmada(e.ruta_storage, { segundos: 300 }), b = $('vis_b'); if (!b) return;
      if (e.tipo_mime.indexOf('image/') === 0) b.innerHTML = '<img alt="' + esc(e.nombre_archivo) + '" src="' + esc(url) + '">';
      else if (e.tipo_mime === 'application/pdf') b.innerHTML = '<iframe title="' + esc(e.nombre_archivo) + '" src="' + esc(url) + '"></iframe>';
      else {
        var txt = await Repo.descargarTexto(e.ruta_storage, 65536), m = Core.parseEML(txt);
        var cuerpoPlano = (/multipart\/|Content-Transfer-Encoding:\s*(base64|quoted-printable)/i.test(txt)) ? '' : txt.split(/\r?\n\r?\n/).slice(1).join('\n\n').slice(0, 2500);
        b.innerHTML = '<div class="gx-eml"><dl><dt>De</dt><dd>' + esc(m.de || '—') + '</dd><dt>Para</dt><dd>' + esc(m.para || '—') + '</dd>' + (m.cc ? '<dt>Cc</dt><dd>' + esc(m.cc) + '</dd>' : '') + '<dt>Asunto</dt><dd><b>' + esc(m.asunto || '—') + '</b></dd><dt>Fecha</dt><dd>' + esc(m.fecha || '—') + '</dd></dl>' +
          (cuerpoPlano ? '<dt style="font-size:10px;font-weight:700;color:var(--ink-3);margin-top:12px">MENSAJE</dt><pre style="white-space:pre-wrap;font:12.5px \'Inter\',sans-serif;margin-top:4px">' + esc(cuerpoPlano) + '</pre>' : '<div class="gx-help" style="margin-top:12px">Descargue el archivo .eml para abrirlo con su programa de correo y ver el contenido completo y los adjuntos.</div>') + '</div>';
      }
    } catch (err) { var bb = $('vis_b'); if (bb) bb.innerHTML = '<div class="gx-empty" style="color:#fca5a5"><i class="bi bi-x-octagon"></i>' + esc(G.error(err)) + '</div>'; }
  };
  D.descargar = async function (gid, eid) {
    var g = buscar(gid) || actual; if (!g) return;
    var e = (g.evidencias || []).filter(function (x) { return x.id === eid; })[0]; if (!e) return;
    try {
      var url = await Repo.urlFirmada(e.ruta_storage, { segundos: 120, descargar: e.nombre_archivo });
      var a = document.createElement('a'); a.href = url; a.download = e.nombre_archivo; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    } catch (err) { G.toast('No se pudo descargar: ' + G.error(err), true); }
  };

  /* ---------- acciones de gerencia ---------- */
  D.anular = async function (id) {
    var g = buscar(id); if (!g) return;
    var motivo = await G.pedirTexto({ titulo: 'Anular gestión ' + g.numero, etiqueta: 'Motivo de la anulación', placeholder: 'Ej.: registrada por error, cliente equivocado…', min: 10, aceptar: 'Anular gestión' });
    if (!motivo) return;
    try { await Repo.anularGestion(id, motivo); G.toast('Gestión ' + g.numero + ' anulada'); G.cerrar('gxDet'); await G.recargar(); }
    catch (e) { G.toast('No se pudo anular: ' + G.error(e), true); }
  };
  D.restaurar = async function (id) {
    var g = buscar(id); if (!g) return;
    if (!(await G.confirmar({ titulo: 'Restaurar gestión', mensaje: '¿Restaurar la gestión ' + g.numero + '? Volverá a contar en los indicadores.', aceptar: 'Restaurar' }))) return;
    try { await Repo.restaurarGestion(id); G.toast('Gestión restaurada'); G.cerrar('gxDet'); await G.recargar(); }
    catch (e) { G.toast('No se pudo restaurar: ' + G.error(e), true); }
  };
  D.cambios = async function (id) {
    var box = $('det_aud'); if (!box) return;
    box.innerHTML = '<div class="gx-help">Cargando bitácora…</div>';
    try {
      var rows = await Repo.listarAuditoria({ gestionId: id, limite: 200 });
      box.innerHTML = '<div class="gx-sec"><h4><i class="bi bi-journal-text"></i> Historial de cambios (auditoría)</h4>' + G.auditoriaHTML(rows, false) + '</div>';
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { box.innerHTML = '<div class="gx-banner err"><i class="bi bi-x-octagon"></i><div>' + esc(G.error(e)) + '</div></div>'; }
  };
})(window);
