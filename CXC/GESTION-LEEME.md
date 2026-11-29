# CXC · Gestión y Seguimiento de Clientes

Nuevo apartado dentro de **Cuentas por Cobrar** para registrar, documentar y presentar evidencia de las comunicaciones con clientes (cobros, envío de facturas y estados de cuenta, reclamaciones y compromisos de pago).

Se ve en el menú lateral de CXC → **Gestión de Clientes**, en el botón **Nueva gestión** y en la campana de alertas de la barra superior. Además hay un acceso al expediente desde **Antigüedad de Saldo** (columna *Gestión*) y desde **Estado de Cuenta** (botón *Historial de gestiones*).

## 1. Instalación (una vez por base de datos)

1. Supabase → **SQL Editor** → pegar y ejecutar `CXC/sql/gestion_clientes.sql`.
   Es idempotente (se puede volver a ejecutar) y crea tablas, triggers, políticas RLS y el bucket **privado** `cxc-evidencias`.
2. Recargar CXC. En *Gestión de Clientes → Configuración* debe aparecer todo en verde.
   Mientras no se ejecute el SQL el módulo muestra un aviso y el resto de CXC sigue funcionando igual.

## 2. Usarlo en otra base de datos

Todo lo específico de una base está concentrado en tres sitios:

| Qué | Dónde | Cuándo tocarlo |
|---|---|---|
| Conexión (URL y clave) | `supabase-client.js` de ese despliegue | Siempre: apunta al otro proyecto Supabase |
| Esquema, RLS, bucket | `CXC/sql/gestion_clientes.sql` | Ejecutarlo tal cual en el otro proyecto |
| Nombres, empresa, logo | `window.CXC_GESTION_OVERRIDES` (ver `assets/js/gestion/config.js`) | Solo si cambian tabla de usuarios, bucket, empresa o logo |

Requisitos que debe cumplir la otra base: tabla `public.usuarios(id uuid, nombre text, rol text)` (con `id = auth.users.id`) y `public.app_state` (donde CXC publica la cartera). Si los roles se guardan distinto, solo se ajusta la sección *2. FUNCIONES DE APOYO* del SQL; las políticas y el código no cambian.
Quién es “gerencia” se define sin tocar código en *Configuración → Roles de gerencia* (clave `roles_gerencia`).

La lógica de negocio está en `assets/js/gestion/core.js` (sin DOM ni Supabase), por lo que puede reutilizarse si el módulo se lleva a otro sistema (p. ej. React/Next.js).

## 3. Roles y permisos (aplicados por la base de datos con RLS)

| Quién | Puede |
|---|---|
| **Colaborador** (cualquier rol con acceso a CXC que no sea gerencia) | Registrar gestiones; ver y editar las **suyas**; ver gestiones y evidencias de los clientes que tiene autorizados; subir evidencias a sus gestiones |
| **Gerencia** (administrador, gerente, etc.) | Ver todo; anular gestiones (con motivo); adjuntar evidencias a cualquier gestión; ver bitácora, productividad y configuración; asignar clientes a colaboradores |
| **Administrador** | Todo lo anterior + modificar plazos de alertas y roles de gerencia + restaurar gestiones anuladas |

- **Clientes autorizados:** un colaborador *sin* clientes asignados trabaja con todos; al asignarle clientes (Configuración) queda limitado a ellos (gestiones, evidencias, formulario y alertas).
- **Nadie borra:** no existe permiso de borrado sobre gestiones, evidencias ni bitácora. Las gestiones se **anulan** (quedan visibles con su motivo).
- **Evidencias inmutables:** no se pueden modificar ni eliminar desde la aplicación.

## 4. Reglas de negocio

- **Número** `GC-AAAA-000001`, usuario, fecha y hora de registro se fijan **en el servidor** desde la sesión (el navegador no puede falsearlos).
- **Estados:** Contactado, Sin respuesta, En seguimiento, Compromiso de pago, Compromiso incumplido, En reclamación, Pago parcial, Pago realizado, Gestión cerrada.
- **Sin evidencia:** se exige justificación. En llamadas y visitas sin evidencia, además, una descripción detallada (mínimo 80 caracteres).
- **Próximo seguimiento:** obligatorio en los estados abiertos. El seguimiento vigente de un cliente es el de su **última** gestión; *Pago realizado* y *Gestión cerrada* lo cierran.
- **Validación de pagos contra la cartera de CXC** (`Deuda Original / Total Pagado / Deuda Pendiente`):
  - *Pago realizado*: todas las facturas seleccionadas deben haber **salido** de la cartera publicada (saldadas). Las facturas saldadas de gestiones anteriores aparecen en el selector como “Saldada”.
  - *Pago parcial*: debe existir un abono: baja del pendiente desde la última gestión que incluyó la factura (o, sin gestión previa, `Total Pagado` > 0).
  - Si no se cumple, el sistema **no deja guardar** y explica por qué. Se guarda el resultado de la verificación con la gestión.
- **Compromisos (derivados, se recalculan con cada cartera publicada):** *Cumplido* (el cobro cubre el monto), *Vigente*, *Por vencer* (dentro del aviso configurado) e *Incumplido* (venció la fecha, más los días de gracia, sin cobro completo).
  Cuando un cliente hace un nuevo compromiso, el anterior sigue contando como incumplido en los indicadores/productividad, pero deja de generar alertas.
- **Alertas** (campana y pestaña *Alertas*): seguimientos de hoy, seguimientos vencidos, compromisos por vencer, compromisos incumplidos y clientes con facturas **vencidas** sin gestión en N días (por defecto 7). Plazos configurables por el administrador. Cada colaborador ve las suyas; la gerencia puede ver las de todos.
- **Indicador “sin gestión reciente”:** considera clientes con balance pendiente; respeta el filtro de cliente pero **no** el de fechas (es “hasta hoy”).
- **Clientes contactados:** clientes con al menos una gestión con respuesta (excluye “Sin respuesta”).

## 5. Seguridad

- Evidencias en bucket **privado**; se ven/descargan con URL firmada temporal (5 min) que solo se emite a quien tenga permiso sobre ese cliente.
- Validación de archivos: solo PNG, JPG, JPEG, PDF y EML; máx. 10 MB y 10 archivos por gestión; se comprueba la **firma real** del archivo (un `.exe` renombrado a `.pdf` se rechaza) y el bucket repite la restricción de tamaño y tipo en el servidor.
- **Bitácora de auditoría** automática por triggers (alta, cambios con valor anterior y nuevo, anulaciones, evidencias, parámetros y autorizaciones). Solo la gerencia la lee y nadie puede alterarla desde la aplicación.
- Todo texto de usuarios se escapa al mostrarse (probado contra inyección HTML/JS, incluido el nombre de archivo).

## 6. Pruebas realizadas

- **SQL (74 pruebas)** en un PostgreSQL real en memoria (PGlite) con `auth`/`storage` simulados: migración e idempotencia, RLS por usuario y por cliente autorizado, triggers, inmutabilidad, anulación/restauración, evidencias, storage, bitácora y roles.
- **Lógica de negocio (115 pruebas)** en Node: compromisos, validación de pagos, filtros, KPIs, productividad, alertas, formulario y archivos.
- **Interfaz** en navegador contra un Supabase simulado: flujo completo por rol (gerencia, administrador, colaborador, colaborador restringido), carga y rechazo de archivos, fallo y reintento de subida, edición, anulación, expediente, visor (imagen/EML), configuración, Excel, PDF (incluido 160 gestiones en 8 páginas), móvil y base sin instalar.

## 7. Pendiente de confirmar / limitaciones conocidas

- **Aún no se ha ejecutado contra el Supabase real**: el SQL y las políticas se probaron en Postgres local y la interfaz contra un simulado. La primera ejecución real debe verificarse (Configuración → Estado de la instalación).
- Los *cobros* se validan contra la cartera de CXC publicada (no contra COMPENSACION ni otra fuente). Si una factura desaparece de la cartera por otro motivo (nota de crédito, reproceso) se interpretará como saldada.
- Si un archivo sube pero falla el registro de su evidencia, queda un archivo huérfano en el bucket (la aplicación no tiene permiso de borrado a propósito); es invisible y sin efecto.
- Para ejecutar como **administrador con un archivo recién cargado y sin publicar**, las validaciones usan esos datos locales; lo normal es publicar primero.
