/* ============================================================
   GestionConfig — configuración del módulo "Gestión y Seguimiento de Clientes".

   PARA USAR EL MÓDULO EN OTRA BASE DE DATOS / OTRA EMPRESA:
   no hace falta editar este archivo. Defina ANTES de cargar los scripts
   del módulo (por ejemplo en CXC/gestion.local.js, o un <script> en index.html):

     window.CXC_GESTION_OVERRIDES = {
       empresa: { nombre: 'Otra Empresa S.A.', logo: 'assets/logo.png' },
       tablas:  { usuarios: 'perfiles' },        // si la tabla de usuarios se llama distinto
       bucket:  'evidencias-cxc',               // si el bucket tiene otro nombre
       rolesGerencia: ['administrador', 'jefe']  // solo afecta a la interfaz
     };

   (La conexión a Supabase la define supabase-client.js de cada despliegue.)
   ============================================================ */
(function (root) {
  'use strict';
  function fusionar(base, extra) {
    Object.keys(extra || {}).forEach(function (k) {
      var v = extra[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) fusionar(base[k], v);
      else base[k] = v;
    });
    return base;
  }
  var base = JSON.parse(JSON.stringify(root.GestionCore.DEFAULTS));
  root.GestionConfig = fusionar(base, root.CXC_GESTION_OVERRIDES || {});
})(window);
