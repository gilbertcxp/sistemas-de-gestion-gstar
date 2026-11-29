/* ============================================================
   GestionRepo — acceso a Supabase (tablas, Storage y bitácora).
   Toda la seguridad real vive en la base de datos (RLS + triggers,
   ver sql/gestion_clientes.sql); aquí solo se llama a la API y se
   traducen los errores a mensajes entendibles.
   ============================================================ */
(function (root) {
  'use strict';
  var Core = root.GestionCore;
  var cfg = function () { return root.GestionConfig; };
  var tabla = function (k) { return cfg().tablas[k]; };

  function GestionError(mensaje, codigo, original) { this.message = mensaje; this.code = codigo || 'ERROR'; this.original = original || null; this.name = 'GestionError'; }
  GestionError.prototype = Object.create(Error.prototype);

  function clasificar(e) {
    var m = String((e && e.message) || e || ''), c = String((e && e.code) || '');
    if (c === 'PGRST205' || c === '42P01' || c === '404' || /could not find the table|does not exist|schema cache|^not found$/i.test(m)) return new GestionError('Falta instalar el módulo en la base de datos (ejecutar sql/gestion_clientes.sql).', 'NO_INSTALADO', e);
    if (/bucket not found/i.test(m)) return new GestionError('Falta el bucket privado de evidencias (ejecutar sql/gestion_clientes.sql).', 'NO_BUCKET', e);
    if (/jwt|token.*expired|invalid claim/i.test(m) || c === 'PGRST301') return new GestionError('Su sesión venció. Cierre sesión y vuelva a entrar.', 'SESION', e);
    if (c === '42501' || /row-level security|permission denied|not authorized|unauthorized/i.test(m)) return new GestionError('No tiene permiso para realizar esta operación.', 'PERMISO', e);
    if (/violates check constraint/i.test(m)) return new GestionError('Los datos no cumplen las reglas de la base de datos: ' + m, 'REGLA', e);
    if (/failed to fetch|networkerror|load failed/i.test(m)) return new GestionError('Sin conexión con el servidor. Revise su internet e intente de nuevo.', 'RED', e);
    return new GestionError(m || 'Error inesperado.', 'ERROR', e);
  }
  function db() { if (!root.db) throw new GestionError('Sin conexión a la base de datos.', 'RED'); return root.db; }
  async function q(p) { var r = await p; if (r && r.error) throw clasificar(r.error); return r ? r.data : null; }

  function usuarioActual() {
    var u = (root.Auth && root.Auth.getUser && root.Auth.getUser()) || null;
    if (!u) return null;
    var rol = (u.role && u.role.label) || '';
    return { id: u.id, nombre: u.name || u.email || 'Usuario', email: u.email || '', rol: rol, esAdmin: Core.esAdminRol(rol), esGerencia: Core.esGerenciaRol(rol, cfg().rolesGerencia) };
  }

  /* ---------- instalación ---------- */
  async function verificarInstalacion() {
    var res = { ok: true, tablas: {}, bucket: null, faltan: [], detalle: [] };
    var claves = ['gestiones', 'evidencias', 'auditoria', 'config', 'asignaciones'];
    for (var i = 0; i < claves.length; i++) {
      var t = tabla(claves[i]);
      // GET normal (no HEAD): una tabla inexistente devuelve un cuerpo de error PGRST205 que se puede reconocer
      var r = await db().from(t).select('*').limit(1);
      if (r.error) {
        var ce = clasificar(r.error);
        res.tablas[claves[i]] = ce.code === 'PERMISO' ? 'sin_permiso' : false;
        if (ce.code === 'NO_INSTALADO') { res.ok = false; res.faltan.push(t); }
        else if (ce.code !== 'PERMISO') { res.ok = false; res.detalle.push(t + ': ' + ce.message); }
      } else res.tablas[claves[i]] = true;
    }
    try {
      var l = await db().storage.from(cfg().bucket).list('', { limit: 1 });
      if (l.error) { res.bucket = false; res.ok = false; res.faltan.push('bucket ' + cfg().bucket); } else res.bucket = true;
    } catch (e) { res.bucket = false; res.ok = false; res.faltan.push('bucket ' + cfg().bucket); }
    return res;
  }

  /* ---------- configuración (plazos de alertas) ---------- */
  async function cargarConfig() {
    var def = JSON.parse(JSON.stringify(cfg().alertas));
    var out = { alertas: def, rolesGerencia: cfg().rolesGerencia.slice(), crudo: {} };
    try {
      var rows = await q(db().from(tabla('config')).select('clave,valor'));
      (rows || []).forEach(function (r) { out.crudo[r.clave] = r.valor; });
      var n = function (k, d) { var v = parseInt(out.crudo[k], 10); return isFinite(v) && v >= 0 ? v : d; };
      out.alertas = { diasSinContacto: n('dias_sin_contacto', def.diasSinContacto), diasAvisoCompromiso: n('dias_aviso_compromiso', def.diasAvisoCompromiso), diasGraciaCompromiso: n('dias_gracia_compromiso', def.diasGraciaCompromiso) };
      if (out.crudo.roles_gerencia) out.rolesGerencia = String(out.crudo.roles_gerencia).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    } catch (e) { /* sin tabla: se usan los valores por defecto */ }
    return out;
  }
  async function guardarConfig(vals) {
    var u = usuarioActual(), filas = [
      { clave: 'dias_sin_contacto', valor: String(vals.diasSinContacto) },
      { clave: 'dias_aviso_compromiso', valor: String(vals.diasAvisoCompromiso) },
      { clave: 'dias_gracia_compromiso', valor: String(vals.diasGraciaCompromiso) }
    ];
    if (vals.rolesGerencia != null) filas.push({ clave: 'roles_gerencia', valor: String(vals.rolesGerencia) });
    await q(db().from(tabla('config')).upsert(filas, { onConflict: 'clave' }).select());
    return true;
  }

  /* ---------- gestiones ---------- */
  function selectGestiones() {
    return '*, evidencias:' + tabla('evidencias') + '(id,categoria,nombre_archivo,ruta_storage,tipo_mime,tamano,subido_por,subido_en)';
  }
  async function listarGestiones() {
    var todas = [], desde = 0, paso = 1000;
    for (;;) {
      var lote = await q(db().from(tabla('gestiones')).select(selectGestiones()).order('fecha_hora', { ascending: false }).order('creado_en', { ascending: false }).range(desde, desde + paso - 1));
      todas = todas.concat(lote || []);
      if (!lote || lote.length < paso) break;
      desde += paso;
    }
    todas.forEach(function (g) { g.evidencias = g.evidencias || []; g.monto_comprometido = g.monto_comprometido == null ? null : Number(g.monto_comprometido); g.saldo_cliente = g.saldo_cliente == null ? null : Number(g.saldo_cliente); g.saldo_vencido = g.saldo_vencido == null ? null : Number(g.saldo_vencido); });
    return todas;
  }
  async function obtenerGestion(id) {
    var g = await q(db().from(tabla('gestiones')).select(selectGestiones()).eq('id', id).single());
    if (g) { g.evidencias = g.evidencias || []; if (g.monto_comprometido != null) g.monto_comprometido = Number(g.monto_comprometido); }
    return g;
  }
  var COLUMNAS_NUEVA = ['cliente_nombre', 'facturas', 'saldo_cliente', 'saldo_vencido', 'fecha_hora', 'persona_contactada', 'medio', 'motivo', 'descripcion', 'respuesta_cliente', 'estado', 'monto_comprometido', 'fecha_compromiso', 'proximo_seguimiento', 'sin_evidencia_justificacion', 'verificacion_pago'];
  var COLUMNAS_EDITABLES = ['persona_contactada', 'medio', 'motivo', 'descripcion', 'respuesta_cliente', 'estado', 'monto_comprometido', 'fecha_compromiso', 'proximo_seguimiento', 'sin_evidencia_justificacion', 'verificacion_pago'];
  function pick(o, cols) { var r = {}; cols.forEach(function (c) { if (o[c] !== undefined) r[c] = o[c]; }); return r; }

  async function crearGestion(datos) {
    var u = usuarioActual(); if (!u) throw new GestionError('Sesión no válida.', 'SESION');
    var fila = pick(datos, COLUMNAS_NUEVA);
    // Estos campos los vuelve a fijar el servidor (trigger) a partir de la sesión; se envían solo por claridad.
    fila.cliente_clave = Core.clave(fila.cliente_nombre);
    fila.colaborador_id = u.id; fila.colaborador_nombre = u.nombre; fila.creado_por = u.id; fila.numero = 'PENDIENTE';
    var g = await q(db().from(tabla('gestiones')).insert(fila).select().single());
    g.evidencias = [];
    if (g.monto_comprometido != null) g.monto_comprometido = Number(g.monto_comprometido);
    return g;
  }
  async function actualizarGestion(id, cambios) {
    var g = await q(db().from(tabla('gestiones')).update(pick(cambios, COLUMNAS_EDITABLES)).eq('id', id).select().single());
    return g;
  }
  async function anularGestion(id, motivo) {
    return q(db().from(tabla('gestiones')).update({ anulada: true, anulada_motivo: motivo }).eq('id', id).select().single());
  }
  async function restaurarGestion(id) {
    return q(db().from(tabla('gestiones')).update({ anulada: false }).eq('id', id).select().single());
  }

  /* ---------- evidencias (bucket privado) ---------- */
  function uuid8() { return (root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/-/g, '').slice(0, 10); }
  async function subirEvidencia(gestion, archivo, categoria) {
    var u = usuarioActual(); if (!u) throw new GestionError('Sesión no válida.', 'SESION');
    var v = Core.validarArchivo({ name: archivo.name, size: archivo.size, type: archivo.type }, cfg());
    if (!v.ok) throw new GestionError(v.error, 'ARCHIVO');
    var ruta = Core.rutaStorage(gestion.id, archivo.name, uuid8());
    // Storage valida el tipo MIME de la parte del formulario (no la opción contentType) y los navegadores
    // reportan '' para .eml: se reenvuelve el archivo con el tipo correcto para que el bucket lo acepte.
    var cuerpo = (archivo.type === v.mime || typeof File === 'undefined') ? archivo : new File([archivo], archivo.name, { type: v.mime });
    var up = await db().storage.from(cfg().bucket).upload(ruta, cuerpo, { contentType: v.mime, upsert: false, cacheControl: '3600' });
    if (up.error) throw clasificar(up.error);
    var ins = await db().from(tabla('evidencias')).insert({
      gestion_id: gestion.id, categoria: categoria, nombre_archivo: archivo.name, ruta_storage: ruta, tipo_mime: v.mime, tamano: archivo.size,
      cliente_nombre: gestion.cliente_nombre, cliente_clave: gestion.cliente_clave, colaborador_id: gestion.colaborador_id, subido_por: u.id
    }).select('id,categoria,nombre_archivo,ruta_storage,tipo_mime,tamano,subido_por,subido_en').single();
    if (ins.error) throw clasificar(ins.error);   // el archivo queda huérfano (la app no tiene permiso de borrado, a propósito)
    return ins.data;
  }
  async function urlFirmada(ruta, opciones) {
    opciones = opciones || {};
    var r = await db().storage.from(cfg().bucket).createSignedUrl(ruta, opciones.segundos || 300, opciones.descargar ? { download: opciones.descargar } : undefined);
    if (r.error) throw clasificar(r.error);
    return r.data.signedUrl;
  }
  async function descargarTexto(ruta, maxBytes) {
    var url = await urlFirmada(ruta, { segundos: 120 });
    var resp = await fetch(url);
    if (!resp.ok) throw new GestionError('No se pudo leer el archivo (' + resp.status + ').', 'RED');
    var buf = await resp.arrayBuffer();
    return new TextDecoder('utf-8').decode(buf.slice(0, maxBytes || 65536));
  }

  /* ---------- auditoría, usuarios y asignaciones ---------- */
  async function listarAuditoria(opc) {
    opc = opc || {};
    var qy = db().from(tabla('auditoria')).select('*').order('fecha', { ascending: false }).limit(opc.limite || 200);
    if (opc.gestionId) qy = qy.eq('gestion_id', opc.gestionId);
    return (await q(qy)) || [];
  }
  async function listarUsuarios() {
    try { return (await q(db().from(tabla('usuarios')).select('id,nombre,rol'))) || []; } catch (e) { return []; }
  }
  async function listarAsignaciones() { return (await q(db().from(tabla('asignaciones')).select('*'))) || []; }
  /** Fail-safe: primero inserta lo nuevo y luego borra lo sobrante (un fallo a medias nunca deja al usuario sin restricción) */
  async function guardarAsignaciones(usuarioId, clientes) {
    var u = usuarioActual();
    var actuales = (await q(db().from(tabla('asignaciones')).select('id,cliente_clave').eq('usuario_id', usuarioId))) || [];
    var deseadas = new Map(clientes.map(function (c) { return [c.clave, c]; }));
    var nuevas = clientes.filter(function (c) { return !actuales.some(function (a) { return a.cliente_clave === c.clave; }); })
      .map(function (c) { return { usuario_id: usuarioId, cliente_clave: c.clave, cliente_nombre: c.nombre, asignado_por: u && u.id }; });
    if (nuevas.length) await q(db().from(tabla('asignaciones')).insert(nuevas).select());
    var sobrantes = actuales.filter(function (a) { return !deseadas.has(a.cliente_clave); }).map(function (a) { return a.id; });
    if (sobrantes.length) await q(db().from(tabla('asignaciones')).delete().in('id', sobrantes).select());
    return true;
  }

  root.GestionRepo = {
    GestionError: GestionError, usuarioActual: usuarioActual, verificarInstalacion: verificarInstalacion,
    cargarConfig: cargarConfig, guardarConfig: guardarConfig,
    listarGestiones: listarGestiones, obtenerGestion: obtenerGestion, crearGestion: crearGestion, actualizarGestion: actualizarGestion,
    anularGestion: anularGestion, restaurarGestion: restaurarGestion,
    subirEvidencia: subirEvidencia, urlFirmada: urlFirmada, descargarTexto: descargarTexto,
    listarAuditoria: listarAuditoria, listarUsuarios: listarUsuarios, listarAsignaciones: listarAsignaciones, guardarAsignaciones: guardarAsignaciones
  };
})(window);
