-- Áreas cuyos tickets atiende la persona: las que integra y, si es administrador,
-- también las que no son confidenciales.
create function public.staff_area_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from public.areas a
  where a.organization_id = public.current_org_id()
    and (
      exists (
        select 1 from public.area_members m
        where m.area_id = a.id and m.user_id = public.current_user_id()
      )
      or (not a.is_confidential and public.current_org_role() = 'admin')
    )
$$;--> statement-breakpoint

-- Folio consecutivo por empresa. El UPDATE bloquea la fila hasta el fin de la transacción,
-- así que dos altas simultáneas no obtienen el mismo número.
create function public.number_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.organizations set last_ticket_number = last_ticket_number + 1
  where id = new.organization_id
  returning last_ticket_number into new.number;
  return new;
end
$$;--> statement-breakpoint
create trigger tickets_number before insert on public.tickets
  for each row execute function public.number_ticket();--> statement-breakpoint

create function public.check_ticket_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null and new.assignee_id is distinct from old.assignee_id then
    -- FOR SHARE espera a quien esté quitando a esa persona del área en este momento.
    perform 1 from public.area_members
    where area_id = new.area_id and user_id = new.assignee_id for share;
    if not found then
      raise exception 'assignee is not a member of the area' using errcode = '23514';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'resolved' then
      new.resolved_at := pg_catalog.now();
    elsif new.status = 'closed' then
      new.closed_at := pg_catalog.now();
    else
      new.resolved_at := null;
      new.closed_at := null;
    end if;
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end
$$;--> statement-breakpoint
create trigger tickets_check_change before update on public.tickets
  for each row execute function public.check_ticket_change();--> statement-breakpoint

create function public.log_ticket_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.current_user_id();
begin
  if tg_op = 'INSERT' then
    insert into public.ticket_events (organization_id, ticket_id, actor_id, type)
    values (new.organization_id, new.id, v_actor, 'created');
    return null;
  end if;
  if new.assignee_id is distinct from old.assignee_id then
    insert into public.ticket_events (organization_id, ticket_id, actor_id, type, from_value, to_value)
    values (new.organization_id, new.id, v_actor, 'assignee', old.assignee_id::text, new.assignee_id::text);
  end if;
  if new.status is distinct from old.status then
    insert into public.ticket_events (organization_id, ticket_id, actor_id, type, from_value, to_value)
    values (new.organization_id, new.id, v_actor, 'status', old.status::text, new.status::text);
  end if;
  if new.priority is distinct from old.priority then
    insert into public.ticket_events (organization_id, ticket_id, actor_id, type, from_value, to_value)
    values (new.organization_id, new.id, v_actor, 'priority', old.priority::text, new.priority::text);
  end if;
  return null;
end
$$;--> statement-breakpoint
create trigger tickets_log_change after insert or update on public.tickets
  for each row execute function public.log_ticket_change();--> statement-breakpoint

create function public.touch_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.tickets set updated_at = pg_catalog.now() where id = new.ticket_id;
  return null;
end
$$;--> statement-breakpoint
create trigger comments_touch_ticket after insert on public.comments
  for each row execute function public.touch_ticket();--> statement-breakpoint

-- Al salir de un área, los tickets abiertos de esa persona vuelven a quedar sin asignar.
create function public.release_tickets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.tickets set assignee_id = null
  where area_id = old.area_id and assignee_id = old.user_id
    and status in ('pending_approval', 'new', 'in_progress', 'waiting');
  return null;
end
$$;--> statement-breakpoint
create trigger area_members_release_tickets after delete on public.area_members
  for each row execute function public.release_tickets();--> statement-breakpoint

revoke execute on function public.staff_area_ids(), public.number_ticket(), public.check_ticket_change(),
  public.log_ticket_change(), public.touch_ticket(), public.release_tickets() from public;--> statement-breakpoint
grant execute on function public.staff_area_ids() to tickets_app;--> statement-breakpoint

revoke all on public.tickets, public.comments, public.ticket_events from tickets_app;--> statement-breakpoint
grant select, insert, update (status, priority, assignee_id) on public.tickets to tickets_app;--> statement-breakpoint
grant select, insert on public.comments to tickets_app;--> statement-breakpoint
grant select on public.ticket_events to tickets_app;--> statement-breakpoint

create policy tickets_select on public.tickets for select to tickets_app
  using (organization_id = (select public.current_org_id())
    and (requester_id = (select public.current_user_id()) or area_id in (select public.staff_area_ids())));--> statement-breakpoint
create policy tickets_insert on public.tickets for insert to tickets_app
  with check (organization_id = (select public.current_org_id())
    and requester_id = (select public.current_user_id())
    and assignee_id is null and status in ('new', 'pending_approval'));--> statement-breakpoint
create policy tickets_update on public.tickets for update to tickets_app
  using (organization_id = (select public.current_org_id())
    and (requester_id = (select public.current_user_id()) or area_id in (select public.staff_area_ids())));--> statement-breakpoint

-- La subconsulta a tickets ya aplica su propia política: sin ver el ticket no se ve nada suyo.
create policy comments_select on public.comments for select to tickets_app
  using (organization_id = (select public.current_org_id()) and exists (
    select 1 from public.tickets t where t.id = ticket_id
      and (not is_internal or t.area_id in (select public.staff_area_ids()))));--> statement-breakpoint
create policy comments_insert on public.comments for insert to tickets_app
  with check (organization_id = (select public.current_org_id())
    and author_id = (select public.current_user_id()) and exists (
      select 1 from public.tickets t where t.id = ticket_id
        and (not is_internal or t.area_id in (select public.staff_area_ids()))));--> statement-breakpoint
create policy ticket_events_select on public.ticket_events for select to tickets_app
  using (organization_id = (select public.current_org_id())
    and exists (select 1 from public.tickets t where t.id = ticket_id));
