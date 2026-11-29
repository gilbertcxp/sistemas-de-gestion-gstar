-- =====================================================================
-- CXC · GESTIÓN Y SEGUIMIENTO DE CLIENTES  —  Migración SQL (Supabase)
-- =====================================================================
-- Ejecutar UNA VEZ por base de datos, en  Supabase → SQL Editor → New query.
-- Es idempotente: se puede volver a ejecutar sin perder datos.
--
-- Crea:
--   · Tablas:  cxc_gest_gestiones, cxc_gest_evidencias, cxc_gest_auditoria,
--              cxc_gest_config, cxc_gest_asignaciones
--   · Funciones de apoyo (rol, permisos, clave de cliente)
--   · Triggers: número de gestión, usuario/fecha automáticos, campos
--     inmutables, anulación controlada y BITÁCORA DE AUDITORIA
--   · Políticas RLS en todas las tablas
--   · Bucket PRIVADO de Storage  "cxc-evidencias"  + políticas
--
-- ---------------------------------------------------------------------
-- USO EN OTRA BASE DE DATOS (mismo módulo, otro proyecto Supabase)
-- ---------------------------------------------------------------------
--   1. Ejecutar este mismo archivo en el SQL Editor del otro proyecto.
--   2. Apuntar el cliente del sistema a ese proyecto (supabase-client.js).
--   3. Requisitos que debe cumplir esa base (si no, ajustar SOLO el
--      bloque "2. FUNCIONES DE APOYO"; el resto no cambia):
--        · tabla  public.usuarios(id uuid = auth.users.id, nombre text, rol text)
--        · tabla  public.app_state  (la usa CXC para publicar la cartera)
--   4. Quién es "gerencia": se define con la clave 'roles_gerencia' de
--      cxc_gest_config (lista de palabras separadas por coma que se buscan
--      dentro de usuarios.rol). No hace falta tocar código.
--   5. Si se desea otro prefijo de tablas, reemplazar "cxc_gest_" en este
--      archivo y en  assets/js/gestion/config.js  (sección "tablas").
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. VERIFICACIÓN DE REQUISITOS
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.usuarios') is null then
    raise exception 'Falta la tabla public.usuarios (id uuid, nombre text, rol text). Cree/ajuste esa tabla o adapte la sección 2 de este script.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. TABLAS
-- ---------------------------------------------------------------------

-- Parámetros configurables por el administrador (plazos de alertas, roles de gerencia)
create table if not exists public.cxc_gest_config (
  clave           text primary key,
  valor           text not null,
  descripcion     text,
  actualizado_por uuid,
  actualizado_en  timestamptz not null default now()
);

-- Clientes autorizados por colaborador.
-- Regla: un usuario SIN filas aquí puede trabajar con todos los clientes;
-- en cuanto la gerencia le asigna clientes, queda limitado a ellos.
create table if not exists public.cxc_gest_asignaciones (
  id             uuid primary key default gen_random_uuid(),
  usuario_id     uuid not null,
  cliente_clave  text not null,
  cliente_nombre text not null,
  asignado_por   uuid,
  asignado_en    timestamptz not null default now(),
  unique (usuario_id, cliente_clave)
);

create sequence if not exists public.cxc_gest_numero_seq;

-- Gestiones (comunicaciones con clientes)
create table if not exists public.cxc_gest_gestiones (
  id                         uuid primary key default gen_random_uuid(),
  numero                     text not null unique,
  cliente_nombre             text not null,
  cliente_clave              text not null,
  facturas                   jsonb not null default '[]'::jsonb,   -- foto de las facturas relacionadas al registrar
  saldo_cliente              numeric(16,2),                         -- saldo pendiente del cliente al registrar
  saldo_vencido              numeric(16,2),
  fecha_hora                 timestamptz not null,                  -- fecha y hora de la comunicación
  colaborador_id             uuid not null,
  colaborador_nombre         text not null,
  persona_contactada         text,
  medio                      text not null,
  motivo                     text not null,
  descripcion                text not null,
  respuesta_cliente          text,
  estado                     text not null,
  monto_comprometido         numeric(16,2),
  fecha_compromiso           date,
  proximo_seguimiento        date,
  sin_evidencia_justificacion text,
  verificacion_pago          jsonb,                                 -- resultado de validar el pago contra la cartera
  anulada                    boolean not null default false,
  anulada_por                uuid,
  anulada_en                 timestamptz,
  anulada_motivo             text,
  creado_por                 uuid not null,
  creado_en                  timestamptz not null default now(),
  actualizado_por            uuid,
  actualizado_en             timestamptz,
  constraint cxc_gest_ck_estado check (estado in (
    'contactado','sin_respuesta','en_seguimiento','compromiso_pago','compromiso_incumplido',
    'en_reclamacion','pago_parcial','pago_realizado','cerrada')),
  constraint cxc_gest_ck_facturas check (jsonb_typeof(facturas) = 'array'),
  constraint cxc_gest_ck_monto check (monto_comprometido is null or monto_comprometido > 0),
  constraint cxc_gest_ck_compromiso check ((monto_comprometido is null) = (fecha_compromiso is null)),
  constraint cxc_gest_ck_textos check (btrim(descripcion) <> '' and btrim(medio) <> '' and btrim(motivo) <> '')
);
create index if not exists cxc_gest_ix_cliente_fecha on public.cxc_gest_gestiones (cliente_clave, fecha_hora desc);
create index if not exists cxc_gest_ix_colaborador   on public.cxc_gest_gestiones (colaborador_id, fecha_hora desc);
create index if not exists cxc_gest_ix_fecha         on public.cxc_gest_gestiones (fecha_hora desc);
create index if not exists cxc_gest_ix_seguimiento   on public.cxc_gest_gestiones (proximo_seguimiento) where proximo_seguimiento is not null;

-- Evidencias (metadatos; el archivo vive en el bucket privado "cxc-evidencias")
create table if not exists public.cxc_gest_evidencias (
  id             uuid primary key default gen_random_uuid(),
  gestion_id     uuid not null references public.cxc_gest_gestiones(id) on delete restrict,
  cliente_nombre text not null,
  cliente_clave  text not null,
  colaborador_id uuid not null,                       -- colaborador responsable de la gestión
  categoria      text not null,
  nombre_archivo text not null,
  ruta_storage   text not null unique,
  tipo_mime      text not null,
  tamano         bigint not null,
  subido_por     uuid not null,
  subido_en      timestamptz not null default now(),
  constraint cxc_gest_ck_categoria check (categoria in ('whatsapp','correo','eml','pdf','carta','imagen','otro')),
  constraint cxc_gest_ck_tamano check (tamano > 0),
  constraint cxc_gest_ck_mime check (tipo_mime in ('image/png','image/jpeg','application/pdf','message/rfc822'))
);
create index if not exists cxc_gest_ix_evid_gestion on public.cxc_gest_evidencias (gestion_id);
create index if not exists cxc_gest_ix_evid_cliente on public.cxc_gest_evidencias (cliente_clave);

-- Bitácora de auditoría (solo se escribe por trigger; nadie la modifica)
create table if not exists public.cxc_gest_auditoria (
  id             bigserial primary key,
  tabla          text not null,
  registro_id    text not null,
  gestion_id     uuid,
  accion         text not null check (accion in ('INSERT','UPDATE','DELETE')),
  usuario_id     uuid,
  usuario_nombre text,
  cambios        jsonb,
  fecha          timestamptz not null default now()
);
create index if not exists cxc_gest_ix_aud_gestion on public.cxc_gest_auditoria (gestion_id, fecha desc);
create index if not exists cxc_gest_ix_aud_fecha   on public.cxc_gest_auditoria (fecha desc);

-- ---------------------------------------------------------------------
-- 2. FUNCIONES DE APOYO
--    (Única parte que depende de cómo se guardan los roles en cada base.)
-- ---------------------------------------------------------------------

-- Clave normalizada de un cliente: minúsculas, sin tildes, espacios colapsados.
-- Debe coincidir con GestionCore.clave() del módulo JS.
create or replace function public.cxc_gest_clave(p text)
returns text language sql immutable as $$
  select btrim(regexp_replace(
           lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'aeiouunaeiouun')),
           '\s+', ' ', 'g'))
$$;

create or replace function public.cxc_gest_rol()
returns text language sql stable security definer set search_path = public as $$
  select lower(coalesce((select u.rol from public.usuarios u where u.id = auth.uid()), ''))
$$;

create or replace function public.cxc_gest_es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.cxc_gest_rol() like '%administrador%'
$$;

-- Gerencia = administrador, o cualquier rol que contenga alguna de las palabras
-- configuradas en cxc_gest_config.roles_gerencia
create or replace function public.cxc_gest_es_gerencia()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.cxc_gest_rol() like '%administrador%'
    or exists (
      select 1
      from regexp_split_to_table(
             coalesce((select c.valor from public.cxc_gest_config c where c.clave = 'roles_gerencia'), ''), ',') as k
      where btrim(k) <> '' and public.cxc_gest_rol() like '%' || lower(btrim(k)) || '%'
    )
  )
$$;

create or replace function public.cxc_gest_nombre_usuario(p uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim((select u.nombre from public.usuarios u where u.id = p)), ''),
                  nullif(btrim((select u.rol    from public.usuarios u where u.id = p)), ''),
                  'Usuario')
$$;

-- ¿Puede el usuario actual trabajar con este cliente?
create or replace function public.cxc_gest_puede_cliente(p_clave text)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.cxc_gest_es_gerencia()
    or not exists (select 1 from public.cxc_gest_asignaciones a where a.usuario_id = auth.uid())
    or exists (select 1 from public.cxc_gest_asignaciones a
               where a.usuario_id = auth.uid() and a.cliente_clave = p_clave)
  )
$$;

-- ---------------------------------------------------------------------
-- 3. TRIGGERS
-- ---------------------------------------------------------------------

-- 3.1 Gestiones · alta: número automático, usuario/fecha desde la SESIÓN (no del cliente)
create or replace function public.cxc_gest_antes_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Usuario no autenticado.';
  end if;
  new.numero             := 'GC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.cxc_gest_numero_seq')::text, 6, '0');
  new.cliente_clave      := public.cxc_gest_clave(new.cliente_nombre);
  new.colaborador_id     := auth.uid();
  new.colaborador_nombre := public.cxc_gest_nombre_usuario(auth.uid());
  new.creado_por         := auth.uid();
  new.creado_en          := now();
  new.actualizado_por    := null;
  new.actualizado_en     := null;
  new.anulada            := false;
  new.anulada_por        := null;
  new.anulada_en         := null;
  new.anulada_motivo     := null;
  return new;
end $$;

-- 3.2 Gestiones · modificación: campos de identidad inmutables, anulación solo gerencia
create or replace function public.cxc_gest_antes_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then          -- mantenimiento desde SQL Editor / service_role
    return new;
  end if;

  if old.anulada and not (new.anulada is distinct from old.anulada) then
    raise exception 'La gestión % está anulada y no puede modificarse.', old.numero;
  end if;

  -- Campos que nunca cambian (trazabilidad)
  new.id                 := old.id;
  new.numero             := old.numero;
  new.cliente_nombre     := old.cliente_nombre;
  new.cliente_clave      := old.cliente_clave;
  new.fecha_hora         := old.fecha_hora;
  new.facturas           := old.facturas;
  new.saldo_cliente      := old.saldo_cliente;
  new.saldo_vencido      := old.saldo_vencido;
  new.colaborador_id     := old.colaborador_id;
  new.colaborador_nombre := old.colaborador_nombre;
  new.creado_por         := old.creado_por;
  new.creado_en          := old.creado_en;

  if new.anulada is distinct from old.anulada then
    if new.anulada then
      if not public.cxc_gest_es_gerencia() then
        raise exception 'Solo la gerencia puede anular gestiones.';
      end if;
      if btrim(coalesce(new.anulada_motivo, '')) = '' then
        raise exception 'Indique el motivo de la anulación.';
      end if;
      new.anulada_por := auth.uid();
      new.anulada_en  := now();
    else
      if not public.cxc_gest_es_admin() then
        raise exception 'Solo un administrador puede restaurar una gestión anulada.';
      end if;
      new.anulada_por := null; new.anulada_en := null; new.anulada_motivo := null;
    end if;
  else
    new.anulada_por := old.anulada_por; new.anulada_en := old.anulada_en; new.anulada_motivo := old.anulada_motivo;
  end if;

  new.actualizado_por := auth.uid();
  new.actualizado_en  := now();
  return new;
end $$;

-- 3.3 Evidencias · alta: hereda cliente/colaborador de la gestión
create or replace function public.cxc_gest_antes_insert_evidencia()
returns trigger language plpgsql security definer set search_path = public as $$
declare g public.cxc_gest_gestiones%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Usuario no autenticado.';
  end if;
  select * into g from public.cxc_gest_gestiones where id = new.gestion_id;
  if not found then
    raise exception 'La gestión de la evidencia no existe.';
  end if;
  if g.anulada then
    raise exception 'No se pueden agregar evidencias a una gestión anulada.';
  end if;
  if split_part(new.ruta_storage, '/', 1) <> new.gestion_id::text then
    raise exception 'Ruta de evidencia inválida.';
  end if;
  new.cliente_nombre := g.cliente_nombre;
  new.cliente_clave  := g.cliente_clave;
  new.colaborador_id := g.colaborador_id;
  new.subido_por     := auth.uid();
  new.subido_en      := now();
  return new;
end $$;

-- 3.4 Auditoría genérica (INSERT / UPDATE con diferencias / DELETE)
create or replace function public.cxc_gest_auditar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_pk text := coalesce(tg_argv[0], 'id');
  v_new jsonb; v_old jsonb; v_cambios jsonb; v_reg text; v_gestion uuid;
  v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new); v_cambios := v_new; v_reg := v_new ->> v_pk;
  elsif tg_op = 'UPDATE' then
    v_new := to_jsonb(new); v_old := to_jsonb(old); v_reg := v_new ->> v_pk;
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('antes', o.value, 'despues', n.value)), '{}'::jsonb)
      into v_cambios
      from jsonb_each(v_new) n
      left join jsonb_each(v_old) o on o.key = n.key
     where n.value is distinct from o.value
       and n.key not in ('actualizado_en', 'actualizado_por');
    if v_cambios = '{}'::jsonb then
      return new;
    end if;
  else
    v_old := to_jsonb(old); v_cambios := v_old; v_reg := v_old ->> v_pk;
  end if;

  v_gestion := case tg_table_name
                 when 'cxc_gest_gestiones'  then (coalesce(v_new, v_old) ->> 'id')::uuid
                 when 'cxc_gest_evidencias' then (coalesce(v_new, v_old) ->> 'gestion_id')::uuid
                 else null end;

  insert into public.cxc_gest_auditoria (tabla, registro_id, gestion_id, accion, usuario_id, usuario_nombre, cambios)
  values (tg_table_name, v_reg, v_gestion, tg_op, v_uid,
          case when v_uid is null then 'sistema' else public.cxc_gest_nombre_usuario(v_uid) end,
          v_cambios);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- 3.5 Config · quién y cuándo
create or replace function public.cxc_gest_antes_config()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.actualizado_por := auth.uid();
  new.actualizado_en  := now();
  return new;
end $$;

drop trigger if exists cxc_gest_tg_antes_insert on public.cxc_gest_gestiones;
create trigger cxc_gest_tg_antes_insert before insert on public.cxc_gest_gestiones
  for each row execute function public.cxc_gest_antes_insert();

drop trigger if exists cxc_gest_tg_antes_update on public.cxc_gest_gestiones;
create trigger cxc_gest_tg_antes_update before update on public.cxc_gest_gestiones
  for each row execute function public.cxc_gest_antes_update();

drop trigger if exists cxc_gest_tg_antes_insert_evid on public.cxc_gest_evidencias;
create trigger cxc_gest_tg_antes_insert_evid before insert on public.cxc_gest_evidencias
  for each row execute function public.cxc_gest_antes_insert_evidencia();

drop trigger if exists cxc_gest_tg_antes_config on public.cxc_gest_config;
create trigger cxc_gest_tg_antes_config before insert or update on public.cxc_gest_config
  for each row execute function public.cxc_gest_antes_config();

drop trigger if exists cxc_gest_tg_aud_gestiones on public.cxc_gest_gestiones;
create trigger cxc_gest_tg_aud_gestiones after insert or update or delete on public.cxc_gest_gestiones
  for each row execute function public.cxc_gest_auditar('id');

drop trigger if exists cxc_gest_tg_aud_evidencias on public.cxc_gest_evidencias;
create trigger cxc_gest_tg_aud_evidencias after insert or update or delete on public.cxc_gest_evidencias
  for each row execute function public.cxc_gest_auditar('id');

drop trigger if exists cxc_gest_tg_aud_config on public.cxc_gest_config;
create trigger cxc_gest_tg_aud_config after insert or update or delete on public.cxc_gest_config
  for each row execute function public.cxc_gest_auditar('clave');

drop trigger if exists cxc_gest_tg_aud_asignaciones on public.cxc_gest_asignaciones;
create trigger cxc_gest_tg_aud_asignaciones after insert or update or delete on public.cxc_gest_asignaciones
  for each row execute function public.cxc_gest_auditar('id');

-- ---------------------------------------------------------------------
-- 4. SEGURIDAD · privilegios y RLS
-- ---------------------------------------------------------------------
revoke all on public.cxc_gest_gestiones, public.cxc_gest_evidencias, public.cxc_gest_auditoria,
              public.cxc_gest_config, public.cxc_gest_asignaciones from anon, authenticated;
revoke all on sequence public.cxc_gest_numero_seq from anon, authenticated;
revoke all on sequence public.cxc_gest_auditoria_id_seq from anon, authenticated;

-- Sin DELETE para nadie desde la aplicación (las gestiones se ANULAN, no se borran).
grant select, insert, update on public.cxc_gest_gestiones   to authenticated;
grant select, insert         on public.cxc_gest_evidencias  to authenticated;   -- evidencia inmutable
grant select                 on public.cxc_gest_auditoria   to authenticated;   -- solo lectura
grant select, insert, update on public.cxc_gest_config      to authenticated;
grant select, insert, delete on public.cxc_gest_asignaciones to authenticated;

-- Solo se tocan las funciones de ESTE módulo (nunca las de otros módulos)
revoke execute on function
  public.cxc_gest_clave(text), public.cxc_gest_rol(), public.cxc_gest_es_admin(),
  public.cxc_gest_es_gerencia(), public.cxc_gest_nombre_usuario(uuid),
  public.cxc_gest_puede_cliente(text)
from public, anon;
grant execute on function
  public.cxc_gest_clave(text), public.cxc_gest_rol(), public.cxc_gest_es_admin(),
  public.cxc_gest_es_gerencia(), public.cxc_gest_nombre_usuario(uuid),
  public.cxc_gest_puede_cliente(text)
to authenticated;

alter table public.cxc_gest_gestiones    enable row level security;
alter table public.cxc_gest_evidencias   enable row level security;
alter table public.cxc_gest_auditoria    enable row level security;
alter table public.cxc_gest_config       enable row level security;
alter table public.cxc_gest_asignaciones enable row level security;

-- Gestiones
drop policy if exists cxc_gest_p_gest_select on public.cxc_gest_gestiones;
create policy cxc_gest_p_gest_select on public.cxc_gest_gestiones for select to authenticated
  using ((select public.cxc_gest_es_gerencia()) or public.cxc_gest_puede_cliente(cliente_clave));

drop policy if exists cxc_gest_p_gest_insert on public.cxc_gest_gestiones;
create policy cxc_gest_p_gest_insert on public.cxc_gest_gestiones for insert to authenticated
  with check (colaborador_id = auth.uid() and public.cxc_gest_puede_cliente(cliente_clave));

drop policy if exists cxc_gest_p_gest_update on public.cxc_gest_gestiones;
create policy cxc_gest_p_gest_update on public.cxc_gest_gestiones for update to authenticated
  using (colaborador_id = (select auth.uid()) or (select public.cxc_gest_es_gerencia()))
  with check (colaborador_id = (select auth.uid()) or (select public.cxc_gest_es_gerencia()));

-- Evidencias
drop policy if exists cxc_gest_p_evid_select on public.cxc_gest_evidencias;
create policy cxc_gest_p_evid_select on public.cxc_gest_evidencias for select to authenticated
  using ((select public.cxc_gest_es_gerencia()) or public.cxc_gest_puede_cliente(cliente_clave));

drop policy if exists cxc_gest_p_evid_insert on public.cxc_gest_evidencias;
create policy cxc_gest_p_evid_insert on public.cxc_gest_evidencias for insert to authenticated
  with check (exists (
    select 1 from public.cxc_gest_gestiones g
    where g.id = gestion_id and not g.anulada
      and (g.colaborador_id = auth.uid() or public.cxc_gest_es_gerencia())
  ));

-- Auditoría: solo gerencia lee; nadie escribe desde la app (lo hace el trigger)
drop policy if exists cxc_gest_p_aud_select on public.cxc_gest_auditoria;
create policy cxc_gest_p_aud_select on public.cxc_gest_auditoria for select to authenticated
  using ((select public.cxc_gest_es_gerencia()));

-- Config: todos leen; solo administrador modifica
drop policy if exists cxc_gest_p_cfg_select on public.cxc_gest_config;
create policy cxc_gest_p_cfg_select on public.cxc_gest_config for select to authenticated using (true);

drop policy if exists cxc_gest_p_cfg_insert on public.cxc_gest_config;
create policy cxc_gest_p_cfg_insert on public.cxc_gest_config for insert to authenticated
  with check (public.cxc_gest_es_admin());

drop policy if exists cxc_gest_p_cfg_update on public.cxc_gest_config;
create policy cxc_gest_p_cfg_update on public.cxc_gest_config for update to authenticated
  using (public.cxc_gest_es_admin()) with check (public.cxc_gest_es_admin());

-- Asignaciones: gerencia administra; cada usuario ve las suyas
drop policy if exists cxc_gest_p_asig_select on public.cxc_gest_asignaciones;
create policy cxc_gest_p_asig_select on public.cxc_gest_asignaciones for select to authenticated
  using (public.cxc_gest_es_gerencia() or usuario_id = auth.uid());

drop policy if exists cxc_gest_p_asig_insert on public.cxc_gest_asignaciones;
create policy cxc_gest_p_asig_insert on public.cxc_gest_asignaciones for insert to authenticated
  with check (public.cxc_gest_es_gerencia());

drop policy if exists cxc_gest_p_asig_delete on public.cxc_gest_asignaciones;
create policy cxc_gest_p_asig_delete on public.cxc_gest_asignaciones for delete to authenticated
  using (public.cxc_gest_es_gerencia());

-- ---------------------------------------------------------------------
-- 5. PARÁMETROS INICIALES (no pisa lo ya configurado)
-- ---------------------------------------------------------------------
insert into public.cxc_gest_config (clave, valor, descripcion) values
  ('dias_sin_contacto',      '7', 'Días sin gestionar a un cliente con facturas vencidas antes de generar alerta'),
  ('dias_aviso_compromiso',  '3', 'Días de anticipación para avisar que un compromiso de pago está por vencer'),
  ('dias_gracia_compromiso', '0', 'Días de gracia después de la fecha comprometida antes de considerarlo incumplido'),
  ('roles_gerencia',         'administrador,gerente,gerencia,director,contralor',
                             'Palabras (separadas por coma) que identifican al rol de gerencia dentro de usuarios.rol')
on conflict (clave) do nothing;

-- ---------------------------------------------------------------------
-- 6. STORAGE · bucket PRIVADO para evidencias
--    Ruta de cada archivo:  <id_gestion>/<uuid>_<nombre>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cxc-evidencias', 'cxc-evidencias', false, 10485760,
        array['image/png', 'image/jpeg', 'application/pdf', 'message/rfc822'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Subir: solo el responsable de la gestión (o gerencia), dentro de la carpeta de SU gestión
drop policy if exists cxc_gest_p_obj_insert on storage.objects;
create policy cxc_gest_p_obj_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'cxc-evidencias'
    and exists (
      select 1 from public.cxc_gest_gestiones g
      where g.id::text = (storage.foldername(name))[1]
        and not g.anulada
        and (g.colaborador_id = auth.uid() or public.cxc_gest_es_gerencia())
    )
  );

-- Ver/descargar (URL firmada): gerencia o quien tenga autorizado el cliente
drop policy if exists cxc_gest_p_obj_select on storage.objects;
create policy cxc_gest_p_obj_select on storage.objects for select to authenticated
  using (
    bucket_id = 'cxc-evidencias'
    and exists (
      select 1 from public.cxc_gest_gestiones g
      where g.id::text = (storage.foldername(name))[1]
        and ((select public.cxc_gest_es_gerencia()) or public.cxc_gest_puede_cliente(g.cliente_clave))
    )
  );
-- Sin políticas UPDATE/DELETE: los archivos de evidencia no se pueden modificar ni borrar desde la app.

commit;

-- Refresca el caché de esquema de la API (PostgREST)
notify pgrst, 'reload schema';

-- =====================================================================
-- Verificación rápida (opcional):
--   select count(*) from public.cxc_gest_gestiones;
--   select id, public, file_size_limit from storage.buckets where id = 'cxc-evidencias';
-- =====================================================================
