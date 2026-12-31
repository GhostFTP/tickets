-- El estado inicial depende de la categoría y lo decide la base, no la app.
create or replace function public.number_ticket() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.organizations set last_ticket_number = last_ticket_number + 1
  where id = new.organization_id
  returning last_ticket_number into new.number;
  if exists (select 1 from public.categories where id = new.category_id and requires_approval) then
    new.status := 'pending_approval';
  end if;
  return new;
end
$$;--> statement-breakpoint

-- Aprueba un responsable del área, nunca quien pidió. Si no hay otro responsable y el área no es
-- confidencial, lo hace un administrador para que la solicitud no quede atorada.
create function public.can_approve(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tickets t
    join public.areas a on a.id = t.area_id
    where t.id = p_ticket_id
      and t.organization_id = public.current_org_id()
      and t.status = 'pending_approval'
      and t.requester_id <> public.current_user_id()
      and (
        exists (
          select 1 from public.area_members m
          where m.area_id = a.id and m.is_manager and m.user_id = public.current_user_id()
        )
        or (
          public.current_org_role() = 'admin' and not a.is_confidential
          and not exists (
            select 1 from public.area_members m
            where m.area_id = a.id and m.is_manager and m.user_id <> t.requester_id
          )
        )
      )
  )
$$;--> statement-breakpoint

create function public.apply_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ticket_events (organization_id, ticket_id, actor_id, type, to_value)
  values (new.organization_id, new.ticket_id, new.decided_by, 'approval', new.decision);
  update public.tickets
  set status = case new.decision when 'approved' then 'new' else 'rejected' end::public.ticket_status
  where id = new.ticket_id and status = 'pending_approval';
  if not found then
    raise exception 'ticket is not pending approval' using errcode = '23514';
  end if;
  return null;
end
$$;--> statement-breakpoint
create trigger approvals_apply after insert on public.approvals
  for each row execute function public.apply_approval();--> statement-breakpoint

create or replace function public.check_ticket_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Un ticket pendiente solo avanza por una decisión (trigger, profundidad 2) o al cambiar de categoría.
  if old.status = 'pending_approval' and new.status <> old.status
     and new.category_id = old.category_id and pg_catalog.pg_trigger_depth() = 1 then
    raise exception 'ticket requires approval' using errcode = '42501';
  end if;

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

create function public.category_label(p_category_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select a.name || ' / ' || c.name
  from public.categories c join public.areas a on a.id = c.area_id where c.id = p_category_id
$$;--> statement-breakpoint

create or replace function public.log_ticket_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := public.current_user_id();
begin
  if tg_op = 'INSERT' then
    insert into public.ticket_events (organization_id, ticket_id, actor_id, type)
    values (new.organization_id, new.id, v_actor, 'created');
    return null;
  end if;
  if new.category_id is distinct from old.category_id then
    insert into public.ticket_events (organization_id, ticket_id, actor_id, type, from_value, to_value)
    values (new.organization_id, new.id, v_actor, 'category',
      public.category_label(old.category_id), public.category_label(new.category_id));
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

-- Quién puede cambiar la categoría o el área: quien atiende el ticket. Sacarlo de un área
-- confidencial, o cambiarlo mientras espera aprobación, solo un responsable (o un administrador
-- si el área no es confidencial).
create function public.can_move_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.tickets t
    join public.areas a on a.id = t.area_id
    where t.id = p_ticket_id
      and t.organization_id = public.current_org_id()
      and t.status in ('pending_approval', 'new', 'in_progress', 'waiting')
      and t.area_id in (select public.staff_area_ids())
      and (
        (not a.is_confidential and (t.status <> 'pending_approval' or public.current_org_role() = 'admin'))
        or exists (
          select 1 from public.area_members m
          where m.area_id = a.id and m.is_manager and m.user_id = public.current_user_id()
        )
      )
  )
$$;--> statement-breakpoint

-- Es una función porque quien mueve un ticket puede dejar de verlo, y RLS impediría ese UPDATE.
create function public.move_ticket(p_ticket_id uuid, p_category_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ticket public.tickets;
  v_category public.categories;
begin
  select * into v_ticket from public.tickets where id = p_ticket_id for update;
  if not found or not public.can_move_ticket(p_ticket_id) then
    raise exception 'not allowed to move this ticket' using errcode = '42501';
  end if;
  select c.* into v_category
  from public.categories c join public.areas a on a.id = c.area_id
  where c.id = p_category_id and c.organization_id = v_ticket.organization_id
    and c.is_active and a.is_active;
  if not found or p_category_id = v_ticket.category_id then
    raise exception 'category is not available' using errcode = '23514';
  end if;

  update public.tickets set
    category_id = v_category.id,
    area_id = v_category.area_id,
    status = case
      when v_category.requires_approval then 'pending_approval'
      when v_category.area_id <> v_ticket.area_id or v_ticket.status = 'pending_approval' then 'new'
      else v_ticket.status
    end,
    assignee_id = case
      when v_category.requires_approval or v_category.area_id <> v_ticket.area_id then null
      else v_ticket.assignee_id
    end
  where id = v_ticket.id;
end
$$;--> statement-breakpoint

revoke execute on function public.can_approve(uuid), public.apply_approval(), public.category_label(uuid),
  public.can_move_ticket(uuid), public.move_ticket(uuid, uuid) from public;--> statement-breakpoint
grant execute on function public.can_approve(uuid), public.can_move_ticket(uuid),
  public.move_ticket(uuid, uuid) to tickets_app;--> statement-breakpoint

revoke all on public.approvals, public.attachments from tickets_app;--> statement-breakpoint
grant select, insert on public.approvals, public.attachments to tickets_app;--> statement-breakpoint

create policy approvals_select on public.approvals for select to tickets_app
  using (organization_id = (select public.current_org_id())
    and exists (select 1 from public.tickets t where t.id = ticket_id));--> statement-breakpoint
create policy approvals_insert on public.approvals for insert to tickets_app
  with check (organization_id = (select public.current_org_id())
    and decided_by = (select public.current_user_id()) and public.can_approve(ticket_id));--> statement-breakpoint

create policy attachments_select on public.attachments for select to tickets_app
  using (organization_id = (select public.current_org_id()) and case
    when comment_id is null then exists (select 1 from public.tickets t where t.id = ticket_id)
    else exists (select 1 from public.comments c where c.id = comment_id)
  end);--> statement-breakpoint
create policy attachments_insert on public.attachments for insert to tickets_app
  with check (organization_id = (select public.current_org_id())
    and uploaded_by = (select public.current_user_id()) and case
      when comment_id is null then exists (select 1 from public.tickets t where t.id = ticket_id)
      else exists (select 1 from public.comments c where c.id = comment_id)
    end);
