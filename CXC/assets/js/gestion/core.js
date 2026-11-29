/* ============================================================
   GestionCore — lógica de dominio de "Gestión y Seguimiento de Clientes".
   Módulo universal (navegador + Node): sin DOM ni Supabase, así se puede
   probar de forma aislada y reutilizar en otra base de datos / sistema.

   Convenciones:
     · Dinero en pesos con 2 decimales (se redondea con r2).
     · Fechas "solo día" como 'AAAA-MM-DD'; instantes como ISO (timestamptz).
     · Una factura está VENCIDA cuando dias > 0 y tiene saldo pendiente.
   ============================================================ */
(function (root) {
  'use strict';

  /* ---------- Valores por defecto (sobrescribibles con window.CXC_GESTION_OVERRIDES) ---------- */
  const DEFAULTS = {
    empresa: { nombre: 'Gstar Services S.A.', logo: '../CXP/assets/img/logo.png' },
    tablas: {
      gestiones: 'cxc_gest_gestiones', evidencias: 'cxc_gest_evidencias', auditoria: 'cxc_gest_auditoria',
      config: 'cxc_gest_config', asignaciones: 'cxc_gest_asignaciones', usuarios: 'usuarios'
    },
    bucket: 'cxc-evidencias',
    carteraKey: 'cxc_data',                 // fila de app_state donde CXC publica la cartera
    archivos: {
      maxBytes: 10 * 1024 * 1024,           // debe coincidir con file_size_limit del bucket
      maxPorGestion: 10,
      tipos: { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf', eml: 'message/rfc822' }
    },
    // Palabras que identifican al rol de gerencia en la UI (el servidor decide con cxc_gest_config.roles_gerencia)
    rolesGerencia: ['administrador', 'gerente', 'gerencia', 'director', 'contralor'],
    alertas: { diasSinContacto: 7, diasAvisoCompromiso: 3, diasGraciaCompromiso: 0 },
    minDescripcion: 20,
    minDescripcionSinEvidencia: 80,
    minJustificacion: 15,
    medios: [
      { id: 'whatsapp', label: 'WhatsApp',               icono: 'bi-whatsapp',        evid: 'whatsapp' },
      { id: 'correo',   label: 'Correo electrónico',     icono: 'bi-envelope',        evid: 'correo' },
      { id: 'llamada',  label: 'Llamada telefónica',     icono: 'bi-telephone',       sinEvidenciaComun: true },
      { id: 'visita',   label: 'Visita presencial',      icono: 'bi-geo-alt',         sinEvidenciaComun: true },
      { id: 'carta',    label: 'Carta / documento',      icono: 'bi-file-earmark-text', evid: 'carta' },
      { id: 'sms',      label: 'Mensaje de texto (SMS)', icono: 'bi-chat-dots',       evid: 'imagen' },
      { id: 'otro',     label: 'Otro',                   icono: 'bi-three-dots' }
    ],
    motivos: [
      { id: 'cobro_vencida',        label: 'Cobro de factura vencida' },
      { id: 'envio_factura',        label: 'Envío de factura' },
      { id: 'envio_estado',         label: 'Envío de estado de cuenta' },
      { id: 'seguimiento_compromiso', label: 'Seguimiento a compromiso de pago' },
      { id: 'negociacion',          label: 'Negociación / acuerdo de pago' },
      { id: 'confirmacion_pago',    label: 'Confirmación de pago' },
      { id: 'reclamacion',          label: 'Reclamación del cliente' },
      { id: 'otro',                 label: 'Otro' }
    ],
    categoriasEvidencia: [
      { id: 'whatsapp', label: 'Captura de WhatsApp' },
      { id: 'correo',   label: 'Captura de correo' },
      { id: 'eml',      label: 'Correo electrónico (EML)' },
      { id: 'pdf',      label: 'Documento PDF' },
      { id: 'carta',    label: 'Carta / documento' },
      { id: 'imagen',   label: 'Imagen' },
      { id: 'otro',     label: 'Otro' }
    ]
  };

  /* Estados de la gestión (ids = CHECK de la base de datos) */
  const ESTADOS = [
    { id: 'contactado',            label: 'Contactado',            tono: 'azul',     abierto: true,  reqSeg: false },
    { id: 'sin_respuesta',         label: 'Sin respuesta',         tono: 'gris',     abierto: true,  reqSeg: true  },
    { id: 'en_seguimiento',        label: 'En seguimiento',        tono: 'ambar',    abierto: true,  reqSeg: true  },
    { id: 'compromiso_pago',       label: 'Compromiso de pago',    tono: 'verde',    abierto: true,  reqSeg: true,  reqCompromiso: true },
    { id: 'compromiso_incumplido', label: 'Compromiso incumplido', tono: 'rojo',     abierto: true,  reqSeg: true  },
    { id: 'en_reclamacion',        label: 'En reclamación',        tono: 'morado',   abierto: true,  reqSeg: true  },
    { id: 'pago_parcial',          label: 'Pago parcial',          tono: 'turquesa', abierto: true,  reqSeg: true,  validaPago: 'parcial' },
    { id: 'pago_realizado',        label: 'Pago realizado',        tono: 'verde2',   abierto: false, reqSeg: false, validaPago: 'total' },
    { id: 'cerrada',               label: 'Gestión cerrada',       tono: 'oscuro',   abierto: false, reqSeg: false }
  ];
  const ESTADO_POR_ID = Object.fromEntries(ESTADOS.map(e => [e.id, e]));
  const estadoInfo = id => ESTADO_POR_ID[id] || { id, label: id || '—', tono: 'gris', abierto: true };

  /* ---------- Utilidades numéricas / texto ---------- */
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const r2 = v => Math.round((v + (v < 0 ? -1e-9 : 1e-9)) * 100) / 100;
  const sum = (arr, f) => r2(arr.reduce((s, x) => s + num(f ? f(x) : x), 0));
  const MAPA_TILDES = { 'Á': 'a', 'É': 'e', 'Í': 'i', 'Ó': 'o', 'Ú': 'u', 'Ü': 'u', 'Ñ': 'n', 'á': 'a', 'é': 'e', 'í': 'i', 'ó': 'o', 'ú': 'u', 'ü': 'u', 'ñ': 'n' };
  /* Clave de cliente: IDÉNTICA a public.cxc_gest_clave() del SQL */
  const clave = s => String(s == null ? '' : s).replace(/[ÁÉÍÓÚÜÑáéíóúüñ]/g, c => MAPA_TILDES[c]).toLowerCase().replace(/\s+/g, ' ').trim();
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /* ---------- Fechas ---------- */
  const p2 = n => String(n).padStart(2, '0');
  const hoyISO = (d) => { d = d || new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  const fechaLocal = (ts) => { if (!ts) return ''; const d = new Date(ts); return isNaN(d) ? '' : hoyISO(d); };
  const partes = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? [+m[1], +m[2], +m[3]] : null; };
  const utc = iso => { const p = partes(iso); return p ? Date.UTC(p[0], p[1] - 1, p[2]) : NaN; };
  /** días desde a hasta b (positivo si b es posterior a a) */
  const diffDias = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
  const sumaDias = (iso, n) => { const t = new Date(utc(iso) + n * 86400000); return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()); };
  const fmtFecha = iso => { const p = partes(iso); return p ? p2(p[2]) + '/' + p2(p[1]) + '/' + p[0] : ''; };
  const fmtFechaHora = ts => { if (!ts) return ''; const d = new Date(ts); return isNaN(d) ? '' : p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const fmtMoneda = v => { const n = r2(num(v)); const s = Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (n < 0 ? '-' : '') + 'RD$ ' + s; };
  const fmtNum = v => { const n = r2(num(v)); return (n < 0 ? '-' : '') + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  /** Valor de <input type="datetime-local"> (hora local) */
  const aInputDT = (d) => { d = d || new Date(); return hoyISO(d) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  const excelAISO = v => {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) { const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()); }
    const s = String(v).trim(); let m;
    if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return m[1] + '-' + m[2] + '-' + m[3];
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) return m[3] + '-' + p2(m[2]) + '-' + p2(m[1]);
    return '';
  };

  /* ---------- Cartera (la publicada por el módulo CXC) ---------- */
  /** raw = { allRows, rawByClient, fileName, publicadoEn } → estructura normalizada */
  function armarCartera(raw) {
    const out = { disponible: false, publicadoEn: raw && raw.publicadoEn || null, archivo: raw && raw.fileName || '', clientes: [], porClave: new Map() };
    if (!raw || !raw.allRows || !raw.allRows.length) return out;
    raw.allRows.forEach(r => {
      const filas = (raw.rawByClient && raw.rawByClient[r.name]) || [];
      const facturas = filas.map(row => ({
        doc: String(row[0] || '').trim(), idDoc: String(row[1] || '').trim(),
        fecha: excelAISO(row[3]), vence: excelAISO(row[4]), vendedor: String(row[5] || '').trim(),
        dias: num(row[6]), nota: String(row[7] || '').trim(),
        original: r2(num(row[8])), pagado: r2(num(row[9])), pendiente: r2(num(row[10]))
      })).filter(f => f.pendiente !== 0);
      const vencidas = facturas.filter(f => f.dias > 0 && f.pendiente > 0);
      const c = {
        nombre: r.name, clave: clave(r.name), total: r2(num(r.total)), facturas,
        vencido: sum(vencidas, f => f.pendiente), nVencidas: vencidas.length,
        maxDias: facturas.reduce((m, f) => Math.max(m, f.dias), 0)
      };
      out.clientes.push(c); out.porClave.set(c.clave, c);
    });
    out.disponible = out.clientes.length > 0;
    return out;
  }

  /* ---------- Compromisos y cobros (contra la cartera) ---------- */
  const esCompromiso = g => !!g && num(g.monto_comprometido) > 0 && !!g.fecha_compromiso;

  /** ¿Cuánto se ha cobrado desde que se registró la gestión? (según cartera vigente) */
  function cobradoGestion(g, cartera) {
    if (!cartera || !cartera.disponible) return { conocido: false, cobrado: 0, base: null, detalle: [] };
    const cli = cartera.porClave.get(g.cliente_clave || clave(g.cliente_nombre));
    const facs = Array.isArray(g.facturas) ? g.facturas : [];
    if (facs.length) {
      const detalle = facs.map(f => {
        const act = cli ? cli.facturas.find(x => x.idDoc === f.idDoc) : null;
        const antes = r2(num(f.pendiente)), ahora = act ? Math.max(0, r2(num(act.pendiente))) : 0;
        return { idDoc: f.idDoc, antes, ahora, cobrado: Math.max(0, r2(antes - ahora)), saldada: !act || ahora <= 0.005 };
      });
      return { conocido: true, cobrado: sum(detalle, d => d.cobrado), base: 'facturas', detalle };
    }
    if (g.saldo_cliente == null) return { conocido: false, cobrado: 0, base: null, detalle: [] };
    const ahora = cli ? Math.max(0, cli.total) : 0;
    return { conocido: true, cobrado: Math.max(0, r2(num(g.saldo_cliente) - ahora)), base: 'cliente', detalle: [] };
  }

  /** Estado derivado de un compromiso de pago: cumplido | vigente | por_vencer | vencido */
  function estadoCompromiso(g, ctx) {
    if (!esCompromiso(g)) return null;
    const cfg = ctx.cfg || DEFAULTS.alertas, hoy = ctx.hoy || hoyISO();
    const cob = cobradoGestion(g, ctx.cartera);
    const monto = r2(num(g.monto_comprometido)), cobrado = cob.conocido ? Math.min(cob.cobrado, monto) : 0;
    const restante = Math.max(0, r2(monto - cobrado));
    const limite = sumaDias(g.fecha_compromiso, cfg.diasGraciaCompromiso || 0);
    const dias = diffDias(hoy, g.fecha_compromiso);              // >0 faltan; <0 ya pasó
    let estado;
    if (cob.conocido && restante <= 0.005) estado = 'cumplido';
    else if (hoy > limite) estado = 'vencido';
    else if (dias <= (cfg.diasAvisoCompromiso || 0)) estado = 'por_vencer';
    else estado = 'vigente';
    return { estado, monto, cobrado, restante, dias, fecha: g.fecha_compromiso, conocido: cob.conocido, parcial: cobrado > 0 && restante > 0 };
  }
  const COMPROMISO_LABEL = { cumplido: 'Cumplido', vigente: 'Vigente', por_vencer: 'Por vencer', vencido: 'Incumplido' };

  /* ---------- Validación del estado de pago contra la cartera ---------- */
  /**
   * Facturas que el colaborador puede relacionar a un cliente: las abiertas hoy en la cartera
   * + las que figuraban en gestiones anteriores y YA no aparecen (saldadas), para poder
   * documentar un "Pago realizado".
   */
  function facturasDisponibles(cliente, gestionesCliente) {
    const abiertas = (cliente ? cliente.facturas : []).filter(f => f.pendiente > 0).map(f => Object.assign({}, f, { saldada: false }));
    const ids = new Set(abiertas.map(f => f.idDoc));
    const saldadas = [];
    (gestionesCliente || []).filter(g => !g.anulada).sort(porFechaAsc).forEach(g => {
      (g.facturas || []).forEach(f => {
        if (!ids.has(f.idDoc) && !saldadas.some(x => x.idDoc === f.idDoc)) {
          saldadas.push({ doc: f.doc || '', idDoc: f.idDoc, fecha: f.fecha || '', vence: f.vence || '', dias: num(f.dias),
            nota: '', vendedor: '', original: r2(num(f.original)), pagado: r2(num(f.original)), pendiente: 0, saldada: true, ultimoPendiente: r2(num(f.pendiente)) });
        }
      });
    });
    return { abiertas, saldadas };
  }

  /** Foto de las facturas seleccionadas, para guardar con la gestión */
  function snapshotFacturas(ids, disp) {
    const todas = disp.abiertas.concat(disp.saldadas);
    return ids.map(id => todas.find(f => f.idDoc === id)).filter(Boolean).map(f => ({
      idDoc: f.idDoc, doc: f.doc, fecha: f.fecha, vence: f.vence, dias: f.dias,
      original: f.original, pagado: f.pagado, pendiente: f.saldada ? 0 : f.pendiente
    }));
  }

  /**
   * Valida "Pago parcial" / "Pago realizado" contra los cobros registrados en la cartera.
   * previas: gestiones anteriores (no anuladas) del cliente, de las que se toma la referencia.
   */
  function validarPago(estadoId, idsFacturas, cliente, previas, ctx) {
    const info = estadoInfo(estadoId);
    if (!info.validaPago) return { aplica: false, ok: true };
    const cartera = ctx.cartera;
    const res = { aplica: true, ok: false, nivel: 'error', mensaje: '', detalle: [], cobrado: 0, cartera: cartera && cartera.publicadoEn || null };
    if (!cartera || !cartera.disponible) { res.mensaje = 'No hay cartera publicada para validar el pago. Pida que se publique la cartera de CXC.'; return res; }
    if (!idsFacturas || !idsFacturas.length) { res.mensaje = 'Seleccione las facturas a las que corresponde el pago para poder validarlo.'; return res; }
    const disp = facturasDisponibles(cliente, previas);
    const todas = disp.abiertas.concat(disp.saldadas);
    const prev = (previas || []).filter(g => !g.anulada).sort(porFechaAsc);

    res.detalle = idsFacturas.map(id => {
      const f = todas.find(x => x.idDoc === id);
      if (!f) return { idDoc: id, estado: 'desconocida', cobrado: 0 };
      // referencia: pendiente registrado por la última gestión anterior que incluía la factura
      let ref = null;
      for (let i = prev.length - 1; i >= 0 && ref === null; i--) {
        const s = (prev[i].facturas || []).find(x => x.idDoc === id);
        if (s) ref = { pendiente: r2(num(s.pendiente)), numero: prev[i].numero };
      }
      const ahora = f.saldada ? 0 : r2(f.pendiente);
      const abono = ref ? Math.max(0, r2(ref.pendiente - ahora)) : (f.saldada ? r2(num(f.ultimoPendiente)) : r2(f.pagado));
      return { idDoc: id, estado: f.saldada ? 'saldada' : 'abierta', pendiente: ahora, pagadoAcum: f.saldada ? f.original : f.pagado, ref, cobrado: abono, sinReferencia: !ref };
    });
    res.cobrado = sum(res.detalle, d => d.cobrado);

    if (info.validaPago === 'total') {
      const abiertas = res.detalle.filter(d => d.estado !== 'saldada');
      if (abiertas.length) {
        res.mensaje = 'No se puede marcar "Pago realizado": ' + abiertas.map(d => d.idDoc + (d.pendiente ? ' aún figura con saldo ' + fmtMoneda(d.pendiente) : ' no se encontró')).join('; ') + ' en la cartera publicada' + (cartera.publicadoEn ? ' el ' + fmtFechaHora(cartera.publicadoEn) : '') + '. Verifique que el cobro esté aplicado y publicado en CXC, o use "Pago parcial"/"En seguimiento".';
        return res;
      }
      res.ok = true; res.nivel = 'ok';
      res.mensaje = 'Pago verificado: ' + res.detalle.length + ' factura' + (res.detalle.length !== 1 ? 's' : '') + ' ya no figura' + (res.detalle.length !== 1 ? 'n' : '') + ' con saldo pendiente en la cartera.';
      return res;
    }
    // parcial: debe existir al menos un abono registrado en la cartera
    const conAbono = res.detalle.filter(d => d.cobrado > 0.005);
    if (!conAbono.length) {
      res.mensaje = 'No se detecta ningún abono en la cartera publicada para las facturas seleccionadas' + (res.detalle.some(d => d.ref) ? ' desde su última gestión' : '') + '. No se puede marcar "Pago parcial" hasta que el cobro esté aplicado y publicado en CXC.';
      return res;
    }
    res.ok = true; res.nivel = 'ok';
    res.mensaje = 'Abono verificado en la cartera: ' + fmtMoneda(res.cobrado) + (res.detalle.some(d => d.sinReferencia) ? ' (pagos acumulados de la factura; sin gestión previa de referencia)' : ' desde la última gestión') + '.';
    return res;
  }

  /* ---------- Orden, filtros y agrupaciones ---------- */
  const claveOrden = g => (g.fecha_hora || '') + '|' + (g.creado_en || '');
  const porFechaAsc  = (a, b) => claveOrden(a) < claveOrden(b) ? -1 : claveOrden(a) > claveOrden(b) ? 1 : 0;
  const porFechaDesc = (a, b) => porFechaAsc(b, a);
  const tieneEvidencia = g => !!(g.evidencias && g.evidencias.length);

  function ultimaPorCliente(gs) {
    const m = new Map();
    gs.filter(g => !g.anulada).slice().sort(porFechaAsc).forEach(g => m.set(g.cliente_clave, g));
    return m;
  }

  function aplicarFiltros(gs, f, ctx) {
    f = f || {};
    const q = clave(f.q || '');
    return gs.filter(g => {
      if (g.anulada && !f.anuladas) return false;
      const d = fechaLocal(g.fecha_hora);
      if (f.desde && d < f.desde) return false;
      if (f.hasta && d > f.hasta) return false;
      if (f.cliente && g.cliente_clave !== f.cliente) return false;
      if (f.colaborador && g.colaborador_id !== f.colaborador) return false;
      if (f.medio && g.medio !== f.medio) return false;
      if (f.estado && g.estado !== f.estado) return false;
      if (f.evidencia === 'con' && !tieneEvidencia(g)) return false;
      if (f.evidencia === 'sin' && tieneEvidencia(g)) return false;
      if (f.compromiso) {
        const ec = estadoCompromiso(g, ctx);
        if (f.compromiso === 'con' && !ec) return false;
        if (f.compromiso === 'sin' && ec) return false;
        if (f.compromiso === 'vigente' && !(ec && (ec.estado === 'vigente' || ec.estado === 'por_vencer'))) return false;
        if (f.compromiso === 'vencido' && !(ec && ec.estado === 'vencido')) return false;
        if (f.compromiso === 'cumplido' && !(ec && ec.estado === 'cumplido')) return false;
      }
      if (q) {
        const hay = clave([g.numero, g.cliente_nombre, g.persona_contactada, g.descripcion, g.respuesta_cliente, g.colaborador_nombre].join(' '));
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(porFechaDesc);
  }

  /** Seguimientos vigentes: el próximo seguimiento de la ÚLTIMA gestión de cada cliente, si sigue abierta */
  function seguimientos(gs, ctx) {
    const hoy = ctx.hoy || hoyISO(), out = [];
    ultimaPorCliente(gs).forEach(g => {
      if (!g.proximo_seguimiento || !estadoInfo(g.estado).abierto) return;
      const dias = diffDias(g.proximo_seguimiento, hoy);          // >0 vencido
      out.push({ g, fecha: g.proximo_seguimiento, dias, tipo: dias > 0 ? 'vencido' : dias === 0 ? 'hoy' : 'proximo' });
    });
    return out.sort((a, b) => a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0);
  }

  /** Clientes con saldo pendiente que no han sido gestionados en los últimos N días */
  function clientesSinGestion(todas, ctx, opts) {
    opts = opts || {};
    const cartera = ctx.cartera, hoy = ctx.hoy || hoyISO();
    if (!cartera || !cartera.disponible) return [];
    const dias = opts.dias != null ? opts.dias : (ctx.cfg || DEFAULTS.alertas).diasSinContacto;
    const ult = new Map();
    todas.filter(g => !g.anulada).forEach(g => { const d = fechaLocal(g.fecha_hora); if (!ult.has(g.cliente_clave) || d > ult.get(g.cliente_clave)) ult.set(g.cliente_clave, d); });
    return cartera.clientes
      .filter(c => (opts.soloVencidas ? c.nVencidas > 0 : c.total > 0))
      .filter(c => !opts.cliente || c.clave === opts.cliente)
      .filter(c => !ctx.autorizados || ctx.autorizados.has(c.clave))
      .map(c => { const u = ult.get(c.clave) || null; return { cliente: c, ultima: u, diasSin: u ? diffDias(u, hoy) : null }; })
      .filter(x => x.diasSin === null || x.diasSin >= dias)
      .sort((a, b) => (opts.soloVencidas ? b.cliente.vencido - a.cliente.vencido : b.cliente.total - a.cliente.total));
  }

  /* ---------- Indicadores del dashboard ---------- */
  function agruparPorColaborador(gs) {
    const m = new Map();
    gs.forEach(g => { const k = g.colaborador_id; if (!m.has(k)) m.set(k, { id: k, nombre: g.colaborador_nombre, n: 0 }); m.get(k).n++; });
    return Array.from(m.values()).sort((a, b) => b.n - a.n);
  }

  function kpis(filtradas, ctx, todas, filtros) {
    const act = filtradas.filter(g => !g.anulada);
    const ult = ultimaPorCliente(act);
    const comps = act.filter(esCompromiso).map(g => ({ g, ec: estadoCompromiso(g, ctx) }));
    const segs = seguimientos(act, ctx);
    const sinGest = clientesSinGestion(todas || act, ctx, { cliente: filtros && filtros.cliente, soloVencidas: false });
    let pendResp = 0; ult.forEach(g => { if (g.estado === 'sin_respuesta') pendResp++; });
    return {
      total: act.length,
      clientesContactados: new Set(act.filter(g => g.estado !== 'sin_respuesta').map(g => g.cliente_clave)).size,
      clientesGestionados: new Set(act.map(g => g.cliente_clave)).size,
      pendientesRespuesta: pendResp,
      compromisos: comps.length,
      montoCompromisos: sum(comps, c => c.g.monto_comprometido),
      compromisosVencidos: comps.filter(c => c.ec.estado === 'vencido').length,
      compromisosCumplidos: comps.filter(c => c.ec.estado === 'cumplido').length,
      seguimientosPendientes: segs.length,
      seguimientosVencidos: segs.filter(s => s.tipo === 'vencido').length,
      seguimientosHoy: segs.filter(s => s.tipo === 'hoy').length,
      sinGestionReciente: sinGest.length,
      sinGestionLista: sinGest,
      porColaborador: agruparPorColaborador(act),
      porEstado: ESTADOS.map(e => ({ id: e.id, label: e.label, n: act.filter(g => g.estado === e.id).length })),
      porMedio: (function () { const m = {}; act.forEach(g => { m[g.medio] = (m[g.medio] || 0) + 1; }); return m; })(),
      segs, comps
    };
  }

  /* ---------- Productividad por colaborador ---------- */
  function productividad(filtradas, ctx) {
    const act = filtradas.filter(g => !g.anulada);
    const segs = seguimientos(act, ctx);
    const m = new Map();
    const get = g => { if (!m.has(g.colaborador_id)) m.set(g.colaborador_id, { id: g.colaborador_id, nombre: g.colaborador_nombre, gestiones: 0, _clientes: new Set(), _contactados: new Set(), conEvidencia: 0, compromisos: 0, montoComprometido: 0, cumplidos: 0, incumplidos: 0, vigentes: 0, montoCobrado: 0, seguimientosPendientes: 0, seguimientosVencidos: 0 }); return m.get(g.colaborador_id); };
    act.forEach(g => {
      const p = get(g); p.gestiones++; p._clientes.add(g.cliente_clave);
      if (g.estado !== 'sin_respuesta') p._contactados.add(g.cliente_clave);
      if (tieneEvidencia(g)) p.conEvidencia++;
      const ec = estadoCompromiso(g, ctx);
      if (ec) {
        p.compromisos++; p.montoComprometido = r2(p.montoComprometido + ec.monto); p.montoCobrado = r2(p.montoCobrado + ec.cobrado);
        if (ec.estado === 'cumplido') p.cumplidos++; else if (ec.estado === 'vencido') p.incumplidos++; else p.vigentes++;
      }
    });
    segs.forEach(s => { const p = get(s.g); p.seguimientosPendientes++; if (s.tipo === 'vencido') p.seguimientosVencidos++; });
    return Array.from(m.values()).map(p => {
      const cerrados = p.cumplidos + p.incumplidos;
      return Object.assign(p, { clientes: p._clientes.size, contactados: p._contactados.size, efectividad: cerrados ? Math.round(p.cumplidos * 1000 / cerrados) / 10 : null });
    }).map(p => { delete p._clientes; delete p._contactados; return p; }).sort((a, b) => b.gestiones - a.gestiones);
  }

  /* ---------- Alertas ---------- */
  const ALERTAS_DEF = [
    { id: 'seguimiento_hoy',      label: 'Seguimientos para hoy',                     tono: 'azul',  icono: 'bi-calendar-event' },
    { id: 'seguimiento_vencido',  label: 'Seguimientos vencidos',                     tono: 'rojo',  icono: 'bi-calendar-x' },
    { id: 'compromiso_por_vencer', label: 'Compromisos de pago próximos a vencer',    tono: 'ambar', icono: 'bi-hourglass-split' },
    { id: 'compromiso_incumplido', label: 'Compromisos de pago incumplidos',          tono: 'rojo',  icono: 'bi-exclamation-octagon' },
    { id: 'sin_contacto',         label: 'Clientes con facturas vencidas sin contactar', tono: 'ambar', icono: 'bi-person-exclamation' }
  ];
  /** opts.usuarioId: limitar a las gestiones de ese responsable ("mis alertas") */
  function alertas(todas, ctx, opts) {
    opts = opts || {};
    const act = todas.filter(g => !g.anulada);
    const suyo = g => !opts.usuarioId || g.colaborador_id === opts.usuarioId;
    const out = { seguimiento_hoy: [], seguimiento_vencido: [], compromiso_por_vencer: [], compromiso_incumplido: [], sin_contacto: [] };
    seguimientos(act, ctx).filter(s => suyo(s.g)).forEach(s => {
      if (s.tipo === 'hoy') out.seguimiento_hoy.push({ tipo: 'seguimiento_hoy', g: s.g, fecha: s.fecha, dias: 0 });
      else if (s.tipo === 'vencido') out.seguimiento_vencido.push({ tipo: 'seguimiento_vencido', g: s.g, fecha: s.fecha, dias: s.dias });
    });
    // Un compromiso solo alerta si es el más reciente del cliente (los anteriores ya fueron reemplazados por un nuevo acuerdo)
    const ult = new Map();
    act.filter(esCompromiso).sort(porFechaAsc).forEach(g => ult.set(g.cliente_clave, g));
    ult.forEach(g => {
      if (!suyo(g)) return;
      const ec = estadoCompromiso(g, ctx);
      if (ec.estado === 'por_vencer') out.compromiso_por_vencer.push({ tipo: 'compromiso_por_vencer', g, ec, fecha: g.fecha_compromiso, dias: ec.dias });
      else if (ec.estado === 'vencido') out.compromiso_incumplido.push({ tipo: 'compromiso_incumplido', g, ec, fecha: g.fecha_compromiso, dias: -ec.dias });
    });
    out.sin_contacto = clientesSinGestion(act, ctx, { soloVencidas: true }).map(x => ({ tipo: 'sin_contacto', cliente: x.cliente, ultima: x.ultima, dias: x.diasSin, fecha: x.ultima }));
    out.seguimiento_vencido.sort((a, b) => b.dias - a.dias);
    out.compromiso_incumplido.sort((a, b) => b.dias - a.dias);
    out.compromiso_por_vencer.sort((a, b) => a.dias - b.dias);
    out.total = ALERTAS_DEF.reduce((s, d) => s + out[d.id].length, 0);
    return out;
  }

  /* ---------- Formulario de nueva gestión ---------- */
  const medioInfo = (cfg, id) => (cfg.medios || []).find(m => m.id === id) || { id, label: id || '—' };
  const motivoLabel = (cfg, id) => ((cfg.motivos || []).find(m => m.id === id) || { label: id || '—' }).label;

  /**
   * d: {cliente(clave), idsFacturas[], fechaHora(ISO local 'AAAA-MM-DDTHH:mm'), persona, medio, motivo,
   *     descripcion, respuesta, estado, monto, fechaCompromiso, proximo, nArchivos, justificacion}
   */
  function validarFormulario(d, ctx) {
    const cfg = ctx.config || DEFAULTS, e = {}, adv = [];   // ctx.config = configuración completa (no confundir con ctx.cfg = plazos de alertas)
    const hoy = ctx.hoy || hoyISO(), ahora = ctx.ahora || new Date();
    const txt = v => String(v == null ? '' : v).trim();
    if (!d.cliente) e.cliente = 'Seleccione el cliente.';
    else if (ctx.cartera && ctx.cartera.disponible && !ctx.cartera.porClave.has(d.cliente) && !ctx.clienteConHistorial) e.cliente = 'El cliente no existe en el catálogo de CXC.';

    let fechaDia = '';
    if (!d.fechaHora) e.fechaHora = 'Indique la fecha y hora de la comunicación.';
    else {
      const t = new Date(d.fechaHora);
      if (isNaN(t)) e.fechaHora = 'Fecha y hora no válidas.';
      else if (t.getTime() > ahora.getTime() + 5 * 60000) e.fechaHora = 'La comunicación no puede estar en el futuro.';
      else fechaDia = fechaLocal(t);
    }
    if (txt(d.persona).length < 2) e.persona = 'Indique la persona contactada.';
    if (!d.medio) e.medio = 'Seleccione el medio de comunicación.';
    if (!d.motivo) e.motivo = 'Seleccione el motivo de la gestión.';
    if (!d.estado) e.estado = 'Seleccione el estado de la gestión.';

    const mi = medioInfo(cfg, d.medio), sinArchivos = !d.nArchivos;
    const minDesc = (sinArchivos && mi.sinEvidenciaComun) ? cfg.minDescripcionSinEvidencia : cfg.minDescripcion;
    const lenDesc = txt(d.descripcion).length;
    if (!lenDesc) e.descripcion = 'Describa la comunicación realizada.';
    else if (lenDesc < minDesc) e.descripcion = (sinArchivos && mi.sinEvidenciaComun)
      ? 'Las gestiones telefónicas o presenciales sin evidencia requieren una descripción detallada (mínimo ' + minDesc + ' caracteres; lleva ' + lenDesc + ').'
      : 'La descripción es muy corta (mínimo ' + minDesc + ' caracteres; lleva ' + lenDesc + ').';
    if (sinArchivos) {
      if (txt(d.justificacion).length < cfg.minJustificacion) e.justificacion = 'Sin evidencias adjuntas debe justificar la ausencia de evidencia (mínimo ' + cfg.minJustificacion + ' caracteres).';
    }
    if (d.nArchivos > cfg.archivos.maxPorGestion) e.archivos = 'Máximo ' + cfg.archivos.maxPorGestion + ' archivos por gestión.';

    const info = estadoInfo(d.estado);
    const monto = num(d.monto), hayMonto = txt(d.monto) !== '' , hayFecha = !!d.fechaCompromiso;
    if (hayMonto && !(monto > 0)) e.monto = 'El monto comprometido debe ser mayor que cero.';
    if (hayMonto && !hayFecha) e.fechaCompromiso = 'Indique la fecha de compromiso de pago.';
    if (hayFecha && !hayMonto) e.monto = 'Indique el monto comprometido a pagar.';
    if (info.reqCompromiso && !hayMonto) e.monto = 'Un compromiso de pago requiere monto y fecha.';
    if (info.reqCompromiso && !hayFecha) e.fechaCompromiso = 'Un compromiso de pago requiere monto y fecha.';
    if (hayFecha && fechaDia && d.fechaCompromiso < fechaDia) e.fechaCompromiso = 'La fecha de compromiso no puede ser anterior a la comunicación.';

    if (info.reqSeg && !d.proximo) e.proximo = 'Este estado requiere programar el próximo seguimiento.';
    if (d.proximo && fechaDia && d.proximo < fechaDia) e.proximo = 'El próximo seguimiento no puede ser anterior a la comunicación.';
    if (info.validaPago && !(d.idsFacturas && d.idsFacturas.length)) e.facturas = 'Seleccione las facturas a las que corresponde el pago.';
    if (d.estado === 'compromiso_pago' && hayFecha && d.proximo && d.proximo > d.fechaCompromiso) adv.push('El próximo seguimiento es posterior a la fecha del compromiso; se recomienda dar seguimiento a más tardar ese día.');
    return { errores: e, advertencias: adv, ok: Object.keys(e).length === 0 };
  }

  /* ---------- Archivos de evidencia ---------- */
  const extension = nombre => { const m = /\.([A-Za-z0-9]{1,6})$/.exec(String(nombre || '')); return m ? m[1].toLowerCase() : ''; };
  // Redondea hacia arriba a 2 decimales para que "pesa X" nunca se vea igual al límite ("10.01 MB" vs "10 MB")
  const MB = b => (Math.ceil(b / 1048576 * 100) / 100) + ' MB';
  const fmtTamano = b => b >= 1048576 ? MB(b) : Math.max(1, Math.round(b / 1024)) + ' KB';

  function validarArchivo(f, cfg) {
    cfg = cfg || DEFAULTS;
    const ext = extension(f.name), tipos = cfg.archivos.tipos;
    if (!tipos[ext]) return { ok: false, error: '"' + f.name + '": formato no permitido (solo PNG, JPG, JPEG, PDF y EML).' };
    if (!f.size) return { ok: false, error: '"' + f.name + '": el archivo está vacío.' };
    if (f.size > cfg.archivos.maxBytes) return { ok: false, error: '"' + f.name + '": pesa ' + MB(f.size) + ' y el máximo es ' + MB(cfg.archivos.maxBytes) + '.' };
    // el tipo declarado por el navegador (si lo trae) debe ser coherente con la extensión
    if (f.type && ext !== 'eml' && f.type !== tipos[ext] && !(ext === 'jpg' && f.type === 'image/jpeg')) return { ok: false, error: '"' + f.name + '": el contenido (' + f.type + ') no corresponde a la extensión .' + ext + '.' };
    return { ok: true, ext, mime: tipos[ext] };
  }

  /** Verifica los primeros bytes (firma) para que un .exe renombrado a .pdf no pase */
  function firmaValida(ext, bytes) {
    const b = bytes || [];
    const starts = (...sig) => sig.every((v, i) => b[i] === v);
    if (ext === 'png') return starts(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A);
    if (ext === 'jpg' || ext === 'jpeg') return starts(0xFF, 0xD8, 0xFF);
    if (ext === 'pdf') { const s = String.fromCharCode.apply(null, Array.prototype.slice.call(b, 0, 1024)); return s.indexOf('%PDF-') >= 0; }
    if (ext === 'eml') {
      const s = String.fromCharCode.apply(null, Array.prototype.slice.call(b, 0, 4096));
      if (/^MZ/.test(s) || s.indexOf('\u0000') >= 0) return false;
      const hits = (s.match(/^(From|To|Subject|Date|Received|MIME-Version|Message-ID|Return-Path|Delivered-To|Content-Type|Reply-To|Cc):/gmi) || []).length;
      return hits >= 2;
    }
    return false;
  }

  const nombreSeguro = nombre => {
    const ext = extension(nombre), base = String(nombre || 'archivo').replace(/\.[A-Za-z0-9]{1,6}$/, '');
    const limpio = base.replace(/[ÁÉÍÓÚÜÑáéíóúüñ]/g, c => MAPA_TILDES[c]).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '').slice(0, 60) || 'archivo';
    return limpio + (ext ? '.' + ext : '');
  };
  const rutaStorage = (gestionId, nombre, uid) => gestionId + '/' + uid + '_' + nombreSeguro(nombre);

  function categoriaPorDefecto(medio, ext, cfg) {
    if (ext === 'eml') return 'eml';
    if (ext === 'pdf') return medio === 'carta' ? 'carta' : 'pdf';
    const mi = medioInfo(cfg || DEFAULTS, medio);
    return mi.evid && (mi.evid === 'whatsapp' || mi.evid === 'correo' || mi.evid === 'imagen' || mi.evid === 'carta') ? mi.evid : 'imagen';
  }
  const categoriaLabel = (cfg, id) => ((cfg.categoriasEvidencia || []).find(c => c.id === id) || { label: id }).label;

  /* ---------- Vista previa de EML (solo encabezados) ---------- */
  function decodificarPalabra(s) {
    return String(s || '').replace(/=\?([\w-]+)\?([BbQq])\?([^?]*)\?=/g, (_m, _cs, enc, txt) => {
      try {
        if (enc.toUpperCase() === 'B') {
          const bin = (typeof atob === 'function' ? atob(txt) : Buffer.from(txt, 'base64').toString('binary'));
          return decodeURIComponent(bin.split('').map(c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''));
        }
        return decodeURIComponent(txt.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, '%$1'));
      } catch (e) { return txt; }
    });
  }
  function parseEML(texto) {
    const cab = String(texto || '').split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ');
    const get = n => { const m = new RegExp('^' + n + ':\\s*(.*)$', 'mi').exec(cab); return m ? decodificarPalabra(m[1].trim()) : ''; };
    return { de: get('From'), para: get('To'), cc: get('Cc'), asunto: get('Subject'), fecha: get('Date') };
  }

  /* ---------- Roles (solo para la interfaz; el servidor es quien decide) ---------- */
  const esGerenciaRol = (rol, palabras) => { const r = String(rol || '').toLowerCase(); return (palabras || DEFAULTS.rolesGerencia).some(p => p && r.indexOf(String(p).toLowerCase()) >= 0); };
  const esAdminRol = rol => String(rol || '').toLowerCase().indexOf('administrador') >= 0;

  const api = {
    DEFAULTS, ESTADOS, estadoInfo, ALERTAS_DEF, COMPROMISO_LABEL,
    num, r2, sum, clave, esc,
    hoyISO, fechaLocal, diffDias, sumaDias, fmtFecha, fmtFechaHora, fmtMoneda, fmtNum, aInputDT, excelAISO,
    armarCartera, esCompromiso, cobradoGestion, estadoCompromiso, facturasDisponibles, snapshotFacturas, validarPago,
    porFechaAsc, porFechaDesc, tieneEvidencia, ultimaPorCliente, aplicarFiltros, seguimientos, clientesSinGestion,
    kpis, productividad, alertas, medioInfo, motivoLabel, validarFormulario,
    extension, fmtTamano, validarArchivo, firmaValida, nombreSeguro, rutaStorage, categoriaPorDefecto, categoriaLabel, parseEML,
    esGerenciaRol, esAdminRol
  };
  root.GestionCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
