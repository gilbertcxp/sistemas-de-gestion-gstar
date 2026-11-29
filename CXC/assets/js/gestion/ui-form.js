/* ============================================================
   Gestion · Formulario — Nueva gestión / Editar gestión.
   Evidencias: selección manual o arrastrar y soltar, validación de
   formato (extensión + firma del archivo) y tamaño, subida al bucket
   privado y reintento si alguna falla.
   ============================================================ */
(function (root) {
  'use strict';
  var Core = root.GestionCore, Repo = root.GestionRepo, cfg = root.GestionConfig, G = root.Gestion, S = G.S, esc = Core.esc;
  var Form = G.Form = {};
  var F = null;
  var CAMPOS = { cliente: 'gf_cliente', fechaHora: 'gf_fecha', persona: 'gf_persona', medio: 'gf_medio', motivo: 'gf_motivo', descripcion: 'gf_desc', estado: 'gf_estado', monto: 'gf_monto', fechaCompromiso: 'gf_fcomp', proximo: 'gf_prox', justificacion: 'gf_just', facturas: 'gf_facts', archivos: 'gf_drop', pago: 'gf_pago' };
  var $ = function (id) { return document.getElementById(id); };
  var val = function (id) { var e = $(id); return e ? e.value : ''; };

  /* ---------- apertura ---------- */
  Form.abrir = function (opc) {
    opc = opc || {};
    if (!S.listo) { G.toast('Las gestiones aún se están cargando. Intente de nuevo en un momento.', true); return; }
    if (!S.instal || !S.instal.ok) { G.toast('El módulo no está instalado en la base de datos: falta ejecutar CXC/sql/gestion_clientes.sql.', true); return; }
    var editar = opc.editar ? S.gestiones.filter(function (g) { return g.id === opc.editar; })[0] : null;
    if (opc.editar && (!editar || !G.puedeEditar(editar))) { G.toast('No tiene permiso para editar esta gestión.', true); return; }
    var cat = G.catalogo();
    if (!editar && !cat.length) { G.toast('No hay clientes en el catálogo. Publique la cartera en CXC (Cargar Archivo → Publicar).', true); return; }
    F = { modo: editar ? 'editar' : 'nueva', g: editar, clave: editar ? editar.cliente_clave : (opc.clave || ''), archivos: [], sel: new Set(editar ? (editar.facturas || []).map(function (f) { return f.idDoc; }) : []), creada: null, editado: false, guardando: false, sucio: false, cerrado: false, pago: null };
    if (F.clave && !cat.some(function (c) { return c.clave === F.clave; }) && !editar) F.clave = '';
    var u = S.user, ahora = new Date();
    var v = editar || {};
    var existentes = editar ? (editar.evidencias || []) : [];
    var cuerpo =
      '<div class="gx-banner info" style="margin:0"><i class="bi bi-shield-check"></i><div>Usuario, fecha y hora de registro se guardan automáticamente desde su sesión y toda modificación queda en la bitácora de auditoría.</div></div>' +
      /* 1. Cliente */
      '<div class="gx-sec"><h4><i class="bi bi-building"></i> Cliente y facturas</h4><div class="gx-fg">' +
      '<div class="gx-fld gx-c8"><label>Cliente <span class="req">*</span></label><input class="gx-in" id="gf_cliente" list="gf_clientes" autocomplete="off" placeholder="Buscar cliente del catálogo…" value="' + esc(editar ? editar.cliente_nombre : (F.clave ? (cat.filter(function (c) { return c.clave === F.clave; })[0] || {}).nombre : '')) + '" ' + (editar ? 'disabled' : '') + '><datalist id="gf_clientes">' + cat.map(function (c) { return '<option value="' + esc(c.nombre) + '">'; }).join('') + '</datalist><div class="gx-err" id="gf_e_cliente"></div></div>' +
      '<div class="gx-fld gx-c4"><label>Colaborador responsable</label><input class="gx-in gx-ro" value="' + esc(editar ? editar.colaborador_nombre : u.nombre) + '" readonly><div class="gx-help">Se identifica con su sesión</div></div>' +
      '<div class="gx-c12" id="gf_cliinfo"></div>' +
      '<div class="gx-fld gx-c12"><label>Facturas relacionadas <span style="font-weight:400;color:var(--ink-3)">(opcional; obligatorio para pagos)</span></label><div id="gf_facts"></div><div class="gx-err" id="gf_e_facturas"></div></div></div></div>' +
      /* 2. Comunicación */
      '<div class="gx-sec"><h4><i class="bi bi-chat-left-text"></i> Comunicación</h4><div class="gx-fg">' +
      '<div class="gx-fld gx-c3"><label>Fecha y hora <span class="req">*</span></label><input type="datetime-local" class="gx-in' + (editar ? ' gx-ro' : '') + '" id="gf_fecha" value="' + (editar ? Core.aInputDT(new Date(editar.fecha_hora)) : Core.aInputDT(ahora)) + '" ' + (editar ? 'disabled' : 'max="' + Core.aInputDT(new Date(ahora.getTime() + 5 * 60000)) + '"') + '><div class="gx-err" id="gf_e_fechaHora"></div></div>' +
      '<div class="gx-fld gx-c3"><label>Persona contactada <span class="req">*</span></label><input class="gx-in" id="gf_persona" maxlength="120" placeholder="Nombre y cargo" value="' + esc(v.persona_contactada || '') + '"><div class="gx-err" id="gf_e_persona"></div></div>' +
      '<div class="gx-fld gx-c3"><label>Medio de comunicación <span class="req">*</span></label><select class="gx-in" id="gf_medio"><option value="">Seleccione…</option>' + cfg.medios.map(function (m) { return '<option value="' + m.id + '"' + (v.medio === m.id ? ' selected' : '') + '>' + esc(m.label) + '</option>'; }).join('') + '</select><div class="gx-err" id="gf_e_medio"></div></div>' +
      '<div class="gx-fld gx-c3"><label>Motivo de la gestión <span class="req">*</span></label><select class="gx-in" id="gf_motivo"><option value="">Seleccione…</option>' + cfg.motivos.map(function (m) { return '<option value="' + m.id + '"' + (v.motivo === m.id ? ' selected' : '') + '>' + esc(m.label) + '</option>'; }).join('') + '</select><div class="gx-err" id="gf_e_motivo"></div></div>' +
      '<div class="gx-fld gx-c12"><label>Descripción de la comunicación <span class="req">*</span></label><textarea class="gx-in" id="gf_desc" rows="4" maxlength="4000" placeholder="¿Qué se habló o comunicó? Incluya fechas, montos y acuerdos mencionados.">' + esc(v.descripcion || '') + '</textarea><div class="gx-help" id="gf_desc_help"></div><div class="gx-err" id="gf_e_descripcion"></div></div>' +
      '<div class="gx-fld gx-c12"><label>Respuesta del cliente</label><textarea class="gx-in" id="gf_resp" rows="2" maxlength="4000" placeholder="¿Qué respondió el cliente?">' + esc(v.respuesta_cliente || '') + '</textarea></div>' +
      '<div class="gx-fld gx-c4"><label>Estado de la gestión <span class="req">*</span></label><select class="gx-in" id="gf_estado"><option value="">Seleccione…</option>' + Core.ESTADOS.map(function (e) { return '<option value="' + e.id + '"' + (v.estado === e.id ? ' selected' : '') + '>' + esc(e.label) + '</option>'; }).join('') + '</select><div class="gx-err" id="gf_e_estado"></div></div>' +
      '<div class="gx-c8" id="gf_pago" style="display:none;align-self:end"></div></div></div>' +
      /* 3. Compromiso y seguimiento */
      '<div class="gx-sec"><h4><i class="bi bi-cash-coin"></i> Compromiso de pago y seguimiento</h4><div class="gx-fg">' +
      '<div class="gx-fld gx-c4"><label>Monto comprometido a pagar (RD$)</label><input type="number" class="gx-in" id="gf_monto" min="0" step="0.01" placeholder="0.00" value="' + (v.monto_comprometido != null ? v.monto_comprometido : '') + '"><div class="gx-err" id="gf_e_monto"></div></div>' +
      '<div class="gx-fld gx-c4"><label>Fecha de compromiso de pago</label><input type="date" class="gx-in" id="gf_fcomp" value="' + esc(v.fecha_compromiso || '') + '"><div class="gx-err" id="gf_e_fechaCompromiso"></div></div>' +
      '<div class="gx-fld gx-c4"><label>Próximo seguimiento <span id="gf_prox_req" class="req"></span></label><input type="date" class="gx-in" id="gf_prox" value="' + esc(v.proximo_seguimiento || '') + '"><div class="gx-presets" style="margin-top:6px"><button type="button" class="gx-preset" onclick="Gestion.Form.sumarSeg(1)">+1 día</button><button type="button" class="gx-preset" onclick="Gestion.Form.sumarSeg(3)">+3 días</button><button type="button" class="gx-preset" onclick="Gestion.Form.sumarSeg(7)">+7 días</button><button type="button" class="gx-preset" onclick="Gestion.Form.sumarSeg(15)">+15 días</button></div><div class="gx-err" id="gf_e_proximo"></div></div></div></div>' +
      /* 4. Evidencias */
      '<div class="gx-sec"><h4><i class="bi bi-paperclip"></i> Evidencias de la comunicación</h4>' +
      (existentes.length ? '<div style="margin-bottom:10px;font-size:12px;color:var(--ink-2)"><b>Ya adjuntas (' + existentes.length + '):</b> ' + existentes.map(function (e) { return '<span class="gx-evchip" style="cursor:default"><i class="bi ' + G.iconoArchivo(e.tipo_mime) + '"></i>' + esc(e.nombre_archivo) + '</span>'; }).join(' ') + '</div>' : '') +
      '<div class="gx-drop" id="gf_drop" tabindex="0"><i class="bi bi-cloud-arrow-up"></i><div class="t">Arrastre los archivos aquí o haga clic para seleccionarlos</div><div class="s">Capturas de WhatsApp o correo, correos .EML, PDF, cartas y documentos · PNG, JPG, JPEG, PDF, EML · máx. ' + Core.fmtTamano(cfg.archivos.maxBytes) + ' por archivo · hasta ' + cfg.archivos.maxPorGestion + ' archivos</div></div>' +
      '<input type="file" id="gf_file" multiple accept=".png,.jpg,.jpeg,.pdf,.eml,image/png,image/jpeg,application/pdf,message/rfc822" style="display:none">' +
      '<div class="gx-err" id="gf_e_archivos"></div><div class="gx-files" id="gf_files"></div>' +
      '<div class="gx-fld" id="gf_justbox" style="margin-top:12px"><label>Justificación de la ausencia de evidencia <span class="req">*</span></label><textarea class="gx-in" id="gf_just" rows="2" maxlength="1000" placeholder="Explique por qué no hay evidencia documental (ej.: llamada telefónica sin grabación, visita presencial en oficina del cliente…)">' + esc(v.sin_evidencia_justificacion || '') + '</textarea><div class="gx-err" id="gf_e_justificacion"></div></div></div>' +
      '<div id="gf_resultado"></div>';
    var pie = '<span class="gx-sp" id="gf_estado_txt"></span><button class="gx-btn" id="gf_cancelar" onclick="Gestion.cerrar(\'gxForm\')">Cancelar</button><button class="gx-btn pri" id="gf_guardar" onclick="Gestion.Form.guardar()"><i class="bi bi-check2-circle"></i> ' + (editar ? 'Guardar cambios' : 'Guardar gestión') + '</button>';
    G.modal({ id: 'gxForm', tam: 'lg', titulo: editar ? 'Editar gestión ' + editar.numero : 'Nueva gestión', subtitulo: editar ? editar.cliente_nombre : 'Registro de comunicación con el cliente', cuerpo: cuerpo, pie: pie, cerrarFuera: false,
      alCerrar: function () {
        if (F.guardando) return false;
        if (F.sucio && !F.cerrado && !F.creada && !F.editado && !root.confirm('Hay cambios sin guardar. ¿Descartarlos?')) return false;
        if (F.creada || F.editado) G.recargar();
        return true;
      } });
    enlazar();
    Form.cambioCliente(true);
    Form.refrescar();
    setTimeout(function () { var e = $(F.modo === 'nueva' && !F.clave ? 'gf_cliente' : 'gf_persona'); if (e && !e.disabled) e.focus(); }, 60);
  };

  /* ---------- eventos y estado del formulario ---------- */
  function enlazar() {
    var modal = $('gxForm');
    modal.addEventListener('input', function () { F.sucio = true; });
    $('gf_cliente').addEventListener('change', function () { Form.cambioCliente(); });
    $('gf_estado').addEventListener('change', function () { Form.refrescar(); });
    $('gf_medio').addEventListener('change', function () {   // las categorías automáticas siguen al medio elegido
      F.archivos.forEach(function (a) { if (a.catAuto && a.estado !== 'ok') a.categoria = Core.categoriaPorDefecto(val('gf_medio'), a.ext, cfg); });
      Form.refrescar();
    });
    $('gf_desc').addEventListener('input', Form.refrescar);
    $('gf_fcomp').addEventListener('change', function () { if (!val('gf_prox') && val('gf_fcomp')) $('gf_prox').value = val('gf_fcomp'); Form.refrescar(); });
    var drop = $('gf_drop'), inp = $('gf_file');
    drop.addEventListener('click', function () { inp.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
    inp.addEventListener('change', function () { agregar(Array.from(inp.files)); inp.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('drag'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('drag'); }); });
    drop.addEventListener('drop', function (e) { agregar(Array.from((e.dataTransfer && e.dataTransfer.files) || [])); });
  }
  function clienteActual() { return S.cartera.porClave.get(F.clave) || null; }
  function previas() {
    return G.gestionesCliente(F.clave).filter(function (x) { return !x.anulada && (!F.g || (x.id !== F.g.id && x.fecha_hora < F.g.fecha_hora)); });
  }
  /** Referencia para validar pagos: en edición se incluye la propia gestión (cobros desde su registro) */
  function previasPago() { return F.modo === 'editar' ? previas().concat([F.g]) : previas(); }
  function nExistentes() { return F.g ? (F.g.evidencias || []).length : 0; }
  function totalArchivos() { return F.archivos.length + nExistentes(); }

  Form.cambioCliente = function (inicial) {
    if (F.modo === 'nueva') {
      var nombre = val('gf_cliente').trim(), cat = G.catalogo();
      var c = cat.filter(function (x) { return x.nombre === nombre; })[0];
      var nueva = c ? c.clave : '';
      if (nueva !== F.clave) { F.sel = new Set(); F.clave = nueva; }
      if (nombre && !c) { var e = $('gf_e_cliente'); if (e) e.textContent = 'Seleccione un cliente de la lista (catálogo de CXC).'; }
      else { var e2 = $('gf_e_cliente'); if (e2) e2.textContent = ''; }
    }
    renderInfoCliente(); renderFacturas(); Form.refrescar();
  };

  function renderInfoCliente() {
    var box = $('gf_cliinfo'); if (!box) return;
    if (!F.clave) { box.innerHTML = ''; return; }
    var c = clienteActual(), gs = G.gestionesCliente(F.clave).filter(function (g) { return !g.anulada; }).sort(Core.porFechaDesc), ult = gs[0];
    box.innerHTML = '<div class="gx-cli-info"><span>Balance pendiente: <b>' + Core.fmtMoneda(c ? c.total : 0) + '</b></span><span>Vencido: <b style="color:var(--red)">' + Core.fmtMoneda(c ? c.vencido : 0) + '</b></span>' +
      '<span>Última gestión: <b>' + (ult ? Core.fmtFecha(Core.fechaLocal(ult.fecha_hora)) + ' · ' + esc(Core.estadoInfo(ult.estado).label) : 'Ninguna') + '</b></span>' + (!c ? '<span style="color:var(--gold)"><i class="bi bi-info-circle"></i> El cliente ya no tiene saldo en la cartera publicada</span>' : '') + '</div>';
  }

  function renderFacturas() {
    var box = $('gf_facts'); if (!box) return;
    if (!F.clave) { box.innerHTML = '<div class="gx-help">Seleccione primero el cliente.</div>'; return; }
    if (F.modo === 'editar') {
      var fs = (F.g.facturas || []);
      box.innerHTML = fs.length ? '<div class="gx-facts">' + fs.map(function (f) { return '<label style="cursor:default"><input type="checkbox" checked disabled><span class="nm">' + esc(f.idDoc) + '</span><span>' + Core.fmtFecha(f.vence) + '</span><span class="mt">' + Core.fmtNum(f.pendiente) + '</span></label>'; }).join('') + '</div><div class="gx-help">Las facturas relacionadas no se modifican después de registrar la gestión.</div>' : '<div class="gx-help">Esta gestión no tiene facturas relacionadas.</div>';
      return;
    }
    var disp = Core.facturasDisponibles(clienteActual(), previas());
    F.disp = disp;
    var ab = disp.abiertas.slice().sort(function (a, b) { return b.dias - a.dias; });
    var fila = function (f, saldada) {
      return '<label><input type="checkbox" value="' + esc(f.idDoc) + '" ' + (F.sel.has(f.idDoc) ? 'checked' : '') + ' onchange="Gestion.Form.marcarFactura(this)"><span class="nm">' + esc(f.idDoc) + '</span><span>' + (f.vence ? 'vence ' + Core.fmtFecha(f.vence) : '') + '</span>' +
        (saldada ? '<span class="sd">Saldada</span>' : (f.dias > 0 ? '<span class="vc">' + f.dias + ' días vencida</span>' : '<span style="color:var(--green);font-size:11px;font-weight:600">Al día</span>')) +
        '<span class="mt">' + Core.fmtNum(saldada ? f.ultimoPendiente : f.pendiente) + '</span></label>';
    };
    box.innerHTML = (ab.length || disp.saldadas.length)
      ? '<div class="gx-facts">' + ab.map(function (f) { return fila(f, false); }).join('') + disp.saldadas.map(function (f) { return fila(f, true); }).join('') + '</div>' +
        '<div class="gx-fbar" style="margin-top:8px"><button type="button" class="gx-btn sm" onclick="Gestion.Form.selVencidas()">Seleccionar vencidas</button><button type="button" class="gx-btn sm" onclick="Gestion.Form.selLimpiar()">Limpiar selección</button>' + (disp.saldadas.length ? '<span class="gx-help">Las "Saldadas" provienen de gestiones anteriores y permiten documentar un pago realizado.</span>' : '') + '</div>'
      : '<div class="gx-help">El cliente no tiene facturas con saldo en la cartera publicada.</div>';
  }
  Form.marcarFactura = function (cb) { if (cb.checked) F.sel.add(cb.value); else F.sel.delete(cb.value); F.sucio = true; Form.refrescar(); };
  Form.selVencidas = function () { F.sel = new Set((F.disp ? F.disp.abiertas : []).filter(function (f) { return f.dias > 0; }).map(function (f) { return f.idDoc; })); F.sucio = true; renderFacturas(); Form.refrescar(); };
  Form.selLimpiar = function () { F.sel = new Set(); renderFacturas(); Form.refrescar(); };
  Form.sumarSeg = function (n) { var base = (val('gf_fecha') || '').slice(0, 10) || Core.hoyISO(); $('gf_prox').value = Core.sumaDias(base, n); F.sucio = true; Form.refrescar(); };

  /** Actualiza todo lo que depende de estado, medio, archivos y descripción */
  Form.refrescar = function () {
    if (!F || !$('gxForm')) return;
    var estado = val('gf_estado'), info = estado ? Core.estadoInfo(estado) : null, medio = val('gf_medio'), mi = Core.medioInfo(cfg, medio);
    var sinArch = totalArchivos() === 0;
    var req = $('gf_prox_req'); if (req) req.textContent = info && info.reqSeg ? '*' : '';
    var jb = $('gf_justbox'); if (jb) jb.style.display = sinArch ? '' : 'none';
    var min = (sinArch && mi.sinEvidenciaComun) ? cfg.minDescripcionSinEvidencia : cfg.minDescripcion, len = val('gf_desc').trim().length;
    var h = $('gf_desc_help');
    if (h) { h.textContent = len + ' caracteres · mínimo ' + min + (sinArch && mi.sinEvidenciaComun ? ' (descripción detallada: gestión telefónica/presencial sin evidencia)' : ''); h.style.color = len >= min ? 'var(--green)' : 'var(--ink-3)'; }
    // validación del pago contra la cartera
    var panel = $('gf_pago');
    if (panel) {
      if (info && info.validaPago && F.clave) {
        var v = (F.modo === 'editar' && estado === F.g.estado && F.g.verificacion_pago)
          ? { ok: true, mensaje: F.g.verificacion_pago.mensaje + ' (verificación registrada el ' + Core.fmtFechaHora(F.g.verificacion_pago.validado_en) + ')' }
          : Core.validarPago(estado, Array.from(F.sel), clienteActual(), previasPago(), G.ctx());
        F.pago = v; panel.style.display = '';
        panel.innerHTML = '<div class="gx-pago ' + (v.ok ? 'ok' : 'error') + '"><i class="bi ' + (v.ok ? 'bi-check-circle-fill' : 'bi-x-octagon-fill') + '" style="font-size:18px"></i><div><b>Validación contra los cobros de la cartera:</b><br>' + esc(v.mensaje) + '</div></div>';
      } else { F.pago = null; panel.style.display = 'none'; panel.innerHTML = ''; }
    }
    renderArchivos();
  };

  /* ---------- archivos ---------- */
  async function agregar(files) {
    var rechazos = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (F.archivos.some(function (a) { return a.file.name === f.name && a.file.size === f.size; })) { rechazos.push('"' + f.name + '": ya está en la lista.'); continue; }
      if (totalArchivos() >= cfg.archivos.maxPorGestion) { rechazos.push('Máximo ' + cfg.archivos.maxPorGestion + ' archivos por gestión; se omitieron los restantes.'); break; }
      var v = Core.validarArchivo(f, cfg);
      if (!v.ok) { rechazos.push(v.error); continue; }
      var head = new Uint8Array(await f.slice(0, 4096).arrayBuffer());
      if (!Core.firmaValida(v.ext, Array.from(head))) { rechazos.push('"' + f.name + '": el contenido no corresponde a un archivo ' + v.ext.toUpperCase() + ' válido.'); continue; }
      F.archivos.push({ file: f, ext: v.ext, categoria: Core.categoriaPorDefecto(val('gf_medio'), v.ext, cfg), catAuto: true, estado: 'pendiente', error: '' });
    }
    F.sucio = true;
    var e = $('gf_e_archivos'); if (e) e.innerHTML = rechazos.map(esc).join('<br>');
    Form.refrescar();
  }
  function renderArchivos() {
    var box = $('gf_files'); if (!box) return;
    box.innerHTML = F.archivos.map(function (a, i) {
      var est = a.estado === 'ok' ? '<span class="st ok"><i class="bi bi-check-circle-fill"></i> Subido</span>' : a.estado === 'subiendo' ? '<span class="st up"><i class="bi bi-hourglass-split"></i> Subiendo…</span>' : a.estado === 'error' ? '<span class="st err" title="' + esc(a.error) + '"><i class="bi bi-exclamation-triangle-fill"></i> Error</span>' : '';
      var bloqueado = F.guardando || a.estado === 'ok';
      return '<div class="gx-file' + (a.estado === 'error' ? ' bad' : '') + '"><i class="bi ' + G.iconoArchivo(Core.DEFAULTS.archivos.tipos[a.ext]) + ' ic"></i><span class="nm" title="' + esc(a.file.name) + '">' + esc(a.file.name) + '</span><span class="sz">' + Core.fmtTamano(a.file.size) + '</span>' +
        '<select class="gx-in" ' + (bloqueado ? 'disabled' : '') + ' onchange="Gestion.Form.categoria(' + i + ',this.value)">' + cfg.categoriasEvidencia.map(function (c) { return '<option value="' + c.id + '"' + (a.categoria === c.id ? ' selected' : '') + '>' + esc(c.label) + '</option>'; }).join('') + '</select>' + est +
        (bloqueado ? '' : '<button class="gx-ic" title="Quitar" onclick="Gestion.Form.quitar(' + i + ')"><i class="bi bi-x-lg"></i></button>') + '</div>' +
        (a.estado === 'error' ? '<div class="gx-err" style="margin:-2px 0 4px 6px">' + esc(a.error) + '</div>' : '');
    }).join('');
  }
  Form.categoria = function (i, v) { if (F.archivos[i]) { F.archivos[i].categoria = v; F.archivos[i].catAuto = false; } };
  Form.quitar = function (i) { F.archivos.splice(i, 1); F.sucio = true; Form.refrescar(); };

  /* ---------- lectura y validación ---------- */
  function leer() {
    return { cliente: F.clave, idsFacturas: Array.from(F.sel), fechaHora: val('gf_fecha'), persona: val('gf_persona'), medio: val('gf_medio'), motivo: val('gf_motivo'),
      descripcion: val('gf_desc'), respuesta: val('gf_resp'), estado: val('gf_estado'), monto: val('gf_monto'), fechaCompromiso: val('gf_fcomp'), proximo: val('gf_prox'),
      nArchivos: totalArchivos(), justificacion: val('gf_just') };
  }
  function limpiarErrores() {
    Object.keys(CAMPOS).forEach(function (k) { var e = $('gf_e_' + k); if (e) e.textContent = ''; var c = $(CAMPOS[k]); if (c) c.classList.remove('bad'); });
  }
  function mostrarErrores(errores) {
    var primero = null;
    Object.keys(errores).forEach(function (k) {
      var e = $('gf_e_' + k); if (e) e.textContent = errores[k];
      var c = $(CAMPOS[k]); if (c) { c.classList.add('bad'); if (!primero) primero = c; }
    });
    if (primero) { primero.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (primero.focus) try { primero.focus({ preventScroll: true }); } catch (e) {} }
  }

  /* ---------- guardado ---------- */
  function estadoGuardando(si, txt) {
    F.guardando = si;
    var g = $('gf_guardar'), c = $('gf_cancelar'), t = $('gf_estado_txt');
    if (g) { g.disabled = si; g.innerHTML = si ? '<i class="bi bi-hourglass-split"></i> Guardando…' : (F.creada || F.editado ? '<i class="bi bi-arrow-repeat"></i> Reintentar subida de evidencias' : '<i class="bi bi-check2-circle"></i> ' + (F.modo === 'editar' ? 'Guardar cambios' : 'Guardar gestión')); }
    if (c) c.disabled = si;
    if (t) t.textContent = txt || '';
    var mx = document.querySelector('#gxForm .gx-mx'); if (mx) mx.style.visibility = si ? 'hidden' : '';
    renderArchivos();
  }
  Form.guardar = async function () {
    if (F.guardando) return;
    limpiarErrores();
    var d = leer(), previa = previas();
    var ctxForm = { config: cfg, cartera: S.cartera, hoy: Core.hoyISO(), ahora: new Date(), clienteConHistorial: G.gestionesCliente(d.cliente).length > 0 };
    var v = F.modo === 'editar' ? validarEdicion(d, ctxForm) : Core.validarFormulario(d, ctxForm);
    var pago = null, info = Core.estadoInfo(d.estado);
    if (info.validaPago && !v.errores.facturas && F.modo === 'nueva') {
      pago = Core.validarPago(d.estado, d.idsFacturas, clienteActual(), previa, G.ctx());
      if (!pago.ok) v.errores.pago = pago.mensaje;
    } else if (info.validaPago && F.modo === 'editar') {
      var vp = F.g.verificacion_pago;
      if (d.estado === F.g.estado && vp) {   // el estado de pago no cambió: se conserva la verificación original
        pago = { ok: true, conservada: true, mensaje: vp.mensaje, cobrado: vp.cobrado, detalle: vp.detalle, cartera: vp.cartera_publicada_en };
      } else {
        pago = Core.validarPago(d.estado, Array.from(F.sel), clienteActual(), previasPago(), G.ctx());
        if (!pago.ok) v.errores.pago = pago.mensaje;
      }
    }
    if (Object.keys(v.errores).length) { mostrarErrores(v.errores); G.toast('Revise los campos marcados en rojo.', true); return; }

    var hayArchivosPend = F.archivos.some(function (a) { return a.estado !== 'ok'; });
    var payload = null;
    if (!F.creada && !F.editado) {
      var cl = clienteActual(), disp = F.modo === 'nueva' ? Core.facturasDisponibles(cl, previa) : null;
      var comun = {
        persona_contactada: d.persona.trim(), medio: d.medio, motivo: d.motivo, descripcion: d.descripcion.trim(), respuesta_cliente: d.respuesta.trim() || null, estado: d.estado,
        monto_comprometido: String(d.monto).trim() !== '' ? Core.r2(Core.num(d.monto)) : null, fecha_compromiso: d.fechaCompromiso || null, proximo_seguimiento: d.proximo || null,
        // undefined = no tocar (la verificación original se conserva si el estado de pago no cambió)
        verificacion_pago: pago ? (pago.conservada ? undefined : { ok: true, mensaje: pago.mensaje, cobrado: pago.cobrado, detalle: pago.detalle, cartera_publicada_en: pago.cartera || null, validado_en: new Date().toISOString() }) : null
      };
      if (F.modo === 'nueva') {
        payload = Object.assign(comun, { cliente_nombre: (cl && cl.nombre) || G.catalogo().filter(function (c) { return c.clave === F.clave; })[0].nombre, facturas: Core.snapshotFacturas(d.idsFacturas, disp), saldo_cliente: cl ? cl.total : 0, saldo_vencido: cl ? cl.vencido : 0,
          fecha_hora: new Date(d.fechaHora).toISOString(), sin_evidencia_justificacion: d.nArchivos === 0 ? d.justificacion.trim() : null });
      } else {
        payload = comun; if (d.nArchivos === 0) payload.sin_evidencia_justificacion = d.justificacion.trim();
      }
    }
    estadoGuardando(true, payload ? (F.modo === 'editar' ? 'Guardando cambios…' : 'Registrando la gestión…') : 'Subiendo evidencias…');
    var res = $('gf_resultado'); if (res) res.innerHTML = '';
    try {
      if (payload && F.modo === 'nueva') F.creada = await Repo.crearGestion(payload);
      else if (payload) { var upd = await Repo.actualizarGestion(F.g.id, payload); F.editado = true; Object.assign(F.g, upd); }
      var gest = F.creada || F.g, fallos = 0;
      for (var i = 0; i < F.archivos.length; i++) {
        var a = F.archivos[i]; if (a.estado === 'ok') continue;
        a.estado = 'subiendo'; a.error = ''; $('gf_estado_txt').textContent = 'Subiendo evidencia ' + (i + 1) + ' de ' + F.archivos.length + '…'; renderArchivos();
        try { var ev = await Repo.subirEvidencia(gest, a.file, a.categoria); a.estado = 'ok'; (gest.evidencias = gest.evidencias || []).push(ev); }
        catch (e) { a.estado = 'error'; a.error = G.error(e); fallos++; }
        renderArchivos();
      }
      if (fallos) {
        if (res) res.innerHTML = '<div class="gx-banner warn"><i class="bi bi-exclamation-triangle"></i><div><b>La gestión ' + esc(gest.numero) + ' se guardó, pero ' + fallos + ' evidencia' + (fallos !== 1 ? 's' : '') + ' no se pudo' + (fallos !== 1 ? 'ieron' : '') + ' subir.</b><br>Puede reintentar ahora (botón inferior) o cerrar y agregarlas luego desde la gestión.</div></div>';
        estadoGuardando(false); G.toast('Gestión guardada, pero fallaron ' + fallos + ' evidencia(s).', true);
        return;
      }
      F.cerrado = true;
      G.toast((F.modo === 'editar' ? 'Gestión actualizada: ' : 'Gestión registrada: ') + gest.numero);
      estadoGuardando(false);
      G.cerrar('gxForm');
      await G.recargar();
    } catch (e) {
      estadoGuardando(false);
      if (res) res.innerHTML = '<div class="gx-banner err"><i class="bi bi-x-octagon"></i><div><b>No se pudo guardar.</b><br>' + esc(G.error(e)) + '</div></div>';
      G.toast('No se pudo guardar: ' + G.error(e), true);
    }
  };
  /** En edición no se valida el cliente ni la fecha (inmutables) */
  function validarEdicion(d, ctx) {
    var copia = Object.assign({}, d, { cliente: d.cliente, fechaHora: F.g.fecha_hora ? Core.aInputDT(new Date(F.g.fecha_hora)) : d.fechaHora });
    var v = Core.validarFormulario(copia, Object.assign({}, ctx, { clienteConHistorial: true, ahora: new Date(new Date(F.g.fecha_hora).getTime() + 3600000 * 24 * 365) }));
    delete v.errores.cliente; delete v.errores.fechaHora;
    v.ok = Object.keys(v.errores).length === 0; return v;
  }
})(window);
