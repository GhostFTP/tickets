-- Aislamiento entre empresas. La app fija app.user_id y app.org_id en cada transacción
-- (src/db/tenant.ts). Sin esos valores, las políticas no devuelven filas.
-- Las funciones SECURITY DEFINER leen como tickets_owner, que no está sujeto a RLS.

create function public.current_user_id() returns uuid
language sql stable set search_path = '' as $$
  select nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;--> statement-breakpoint

-- Rol en la empresa fijada; NULL si no es miembro activo o la empresa está suspendida.
create function public.current_org_role() returns public.membership_role
language sql stable security definer set search_path = '' as $$
  select m.role
  from public.memberships m
  join public.organizations o on o.id = m.organization_id
  where m.organization_id = nullif(pg_catalog.current_setting('app.org_id', true), '')::uuid
    and m.user_id = public.current_user_id()
    and m.status = 'active'
    and o.status = 'active'
$$;--> statement-breakpoint

-- Toda tabla de negocio debe usar: organization_id = (select public.current_org_id())
create function public.current_org_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select nullif(pg_catalog.current_setting('app.org_id', true), '')::uuid
  where public.current_org_role() is not null
$$;--> statement-breakpoint

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = public.current_user_id())
$$;--> statement-breakpoint

create function public.my_org_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select organization_id from public.memberships
  where user_id = public.current_user_id() and status = 'active'
$$;--> statement-breakpoint

-- Quien tiene el enlace todavía no es miembro: estas dos funciones son su único acceso.
create function public.get_invitation(p_token_hash text)
returns table (organization_name text, email text, role public.membership_role, account_exists boolean)
language sql stable security definer set search_path = '' as $$
  select o.name, i.email, i.role,
         exists (select 1 from public.users u where u.email = i.email)
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  where i.token_hash = p_token_hash
    and i.accepted_at is null and i.revoked_at is null
    and i.expires_at > pg_catalog.now()
    and o.status = 'active'
$$;--> statement-breakpoint

-- Devuelve el identificador de la empresa, o NULL si la invitación no es válida para esta persona.
create function public.accept_invitation(p_token_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.invitations;
  v_slug text;
begin
  select i.* into v_inv
  from public.invitations i
  join public.users u on u.id = public.current_user_id() and u.email = i.email
  where i.token_hash = p_token_hash
    and i.accepted_at is null and i.revoked_at is null
    and i.expires_at > pg_catalog.now()
  for update of i;
  if not found then return null; end if;

  select o.slug into v_slug from public.organizations o
  where o.id = v_inv.organization_id and o.status = 'active';
  if not found then return null; end if;

  -- Reactiva a quien fue dado de baja; no cambia el rol de un miembro activo.
  insert into public.memberships as m (organization_id, user_id, role)
  values (v_inv.organization_id, public.current_user_id(), v_inv.role)
  on conflict (organization_id, user_id) do update
    set role = excluded.role, status = 'active'
    where m.status = 'disabled';

  update public.invitations set accepted_at = pg_catalog.now() where id = v_inv.id;
  return v_slug;
end
$$;--> statement-breakpoint

revoke execute on all functions in schema public from public;--> statement-breakpoint
grant execute on all functions in schema public to tickets_app;--> statement-breakpoint

revoke all on public.platform_admins, public.organizations, public.memberships, public.invitations from tickets_app;--> statement-breakpoint
grant select on public.platform_admins to tickets_app;--> statement-breakpoint
grant select, insert, update (name, status) on public.organizations to tickets_app;--> statement-breakpoint
grant select, update (role, status) on public.memberships to tickets_app;--> statement-breakpoint
grant select, insert, update (revoked_at) on public.invitations to tickets_app;--> statement-breakpoint

create policy platform_admins_self on public.platform_admins for select to tickets_app
  using (user_id = (select public.current_user_id()));--> statement-breakpoint

create policy organizations_select on public.organizations for select to tickets_app
  using (id in (select public.my_org_ids()) or (select public.is_platform_admin()));--> statement-breakpoint
create policy organizations_insert on public.organizations for insert to tickets_app
  with check ((select public.is_platform_admin()));--> statement-breakpoint
create policy organizations_update on public.organizations for update to tickets_app
  using ((select public.is_platform_admin()));--> statement-breakpoint

create policy memberships_select on public.memberships for select to tickets_app
  using (organization_id = (select public.current_org_id()) or user_id = (select public.current_user_id()));--> statement-breakpoint
create policy memberships_update on public.memberships for update to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint

create policy invitations_org_admin on public.invitations for all to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin')
  with check (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin'
    and invited_by = (select public.current_user_id()));--> statement-breakpoint
-- El super admin solo maneja invitaciones de administradores.
create policy invitations_platform_admin on public.invitations for all to tickets_app
  using ((select public.is_platform_admin()) and role = 'admin')
  with check ((select public.is_platform_admin()) and role = 'admin'
    and invited_by = (select public.current_user_id()));
