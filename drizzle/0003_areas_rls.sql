-- Quién decide los integrantes de un área:
--   * normalmente, un administrador de la empresa;
--   * si es confidencial y ya tiene responsable, solo sus responsables. Así un administrador
--     no puede agregarse a RH por su cuenta.
create function public.can_manage_area_members(p_area_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when a.is_confidential and exists (
        select 1 from public.area_members m where m.area_id = a.id and m.is_manager
      ) then exists (
        select 1 from public.area_members m
        where m.area_id = a.id and m.is_manager and m.user_id = public.current_user_id()
      )
      else public.current_org_role() = 'admin'
    end
    from public.areas a
    where a.id = p_area_id and a.organization_id = public.current_org_id()
  ), false)
$$;--> statement-breakpoint

-- Quitar la confidencialidad expone el área: requiere el mismo permiso que elegir integrantes.
create function public.guard_area_confidentiality() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.is_confidential and not new.is_confidential
     and current_user = 'tickets_app' and not public.can_manage_area_members(old.id) then
    raise exception 'confidentiality can only be removed by an area manager' using errcode = '42501';
  end if;
  return new;
end
$$;--> statement-breakpoint
create trigger areas_guard_confidentiality before update on public.areas
  for each row execute function public.guard_area_confidentiality();--> statement-breakpoint

-- Quien pierde el acceso o pasa a solicitante sale de sus áreas, sin importar por qué vía.
create function public.leave_areas() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.area_members
  where organization_id = new.organization_id and user_id = new.user_id;
  return null;
end
$$;--> statement-breakpoint
create trigger memberships_leave_areas after update on public.memberships
  for each row when (new.status = 'disabled' or new.role = 'requester')
  execute function public.leave_areas();--> statement-breakpoint

create function public.seed_areas(p_org_id uuid) returns void
language sql security definer set search_path = '' as $$
  with new_areas as (
    insert into public.areas (organization_id, name, description, is_confidential) values
      (p_org_id, 'IT Support', 'Equipos, programas, accesos y red.', false),
      (p_org_id, 'Mantenimiento', 'Instalaciones, mobiliario y reparaciones.', false),
      (p_org_id, 'Recursos Humanos', 'Constancias, vacaciones y asuntos personales.', true),
      (p_org_id, 'Compras', 'Solicitudes de equipo, insumos y servicios.', false)
    on conflict do nothing
    returning id, name
  )
  insert into public.categories (organization_id, area_id, name, requires_approval)
  select p_org_id, a.id, c.name, c.requires_approval
  from new_areas a
  join (values
    ('IT Support', 'Falla de equipo', false),
    ('IT Support', 'Programas', false),
    ('IT Support', 'Accesos y contraseñas', false),
    ('IT Support', 'Red e internet', false),
    ('Mantenimiento', 'Reparación', false),
    ('Mantenimiento', 'Limpieza', false),
    ('Mantenimiento', 'Mobiliario', false),
    ('Recursos Humanos', 'Constancias', false),
    ('Recursos Humanos', 'Vacaciones y permisos', false),
    ('Recursos Humanos', 'Asunto personal', false),
    ('Compras', 'Equipo de cómputo', true),
    ('Compras', 'Insumos de oficina', true),
    ('Compras', 'Servicios', true)
  ) as c (area, name, requires_approval) on c.area = a.name
$$;--> statement-breakpoint

create function public.seed_new_organization() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_areas(new.id);
  return null;
end
$$;--> statement-breakpoint
create trigger organizations_seed_areas after insert on public.organizations
  for each row execute function public.seed_new_organization();--> statement-breakpoint
select public.seed_areas(id) from public.organizations;--> statement-breakpoint

revoke execute on function public.can_manage_area_members(uuid), public.guard_area_confidentiality(),
  public.leave_areas(), public.seed_areas(uuid), public.seed_new_organization() from public;--> statement-breakpoint
grant execute on function public.can_manage_area_members(uuid) to tickets_app;--> statement-breakpoint

revoke all on public.areas, public.area_members, public.categories from tickets_app;--> statement-breakpoint
grant select, insert, update (name, description, is_confidential, is_active) on public.areas to tickets_app;--> statement-breakpoint
grant select, insert, update (is_manager), delete on public.area_members to tickets_app;--> statement-breakpoint
grant select, insert, update (name, requires_approval, is_active) on public.categories to tickets_app;--> statement-breakpoint

create policy areas_select on public.areas for select to tickets_app
  using (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy areas_insert on public.areas for insert to tickets_app
  with check (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint
create policy areas_update on public.areas for update to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint

create policy categories_select on public.categories for select to tickets_app
  using (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy categories_insert on public.categories for insert to tickets_app
  with check (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint
create policy categories_update on public.categories for update to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint

create policy area_members_select on public.area_members for select to tickets_app
  using (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy area_members_insert on public.area_members for insert to tickets_app
  with check (organization_id = (select public.current_org_id()) and public.can_manage_area_members(area_id));--> statement-breakpoint
create policy area_members_update on public.area_members for update to tickets_app
  using (organization_id = (select public.current_org_id()) and public.can_manage_area_members(area_id))
  with check (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy area_members_delete on public.area_members for delete to tickets_app
  using (organization_id = (select public.current_org_id()) and public.can_manage_area_members(area_id));
