-- Valores iniciales de cada empresa. El administrador los cambia en Configuración.
create function public.seed_sla(p_org_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.sla_settings (organization_id) values (p_org_id) on conflict do nothing;
  insert into public.sla_policies (organization_id, priority, response_minutes, resolution_minutes) values
    (p_org_id, 'urgent', 60, 240),
    (p_org_id, 'high', 120, 480),
    (p_org_id, 'normal', 240, 1440),
    (p_org_id, 'low', 480, 2400)
  on conflict do nothing;
$$;--> statement-breakpoint

create or replace function public.seed_new_organization() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_areas(new.id);
  perform public.seed_sla(new.id);
  return null;
end
$$;--> statement-breakpoint
select public.seed_sla(id) from public.organizations;--> statement-breakpoint

-- Las siguientes funciones son para src/worker, que atiende a todas las empresas.

-- Toma correos por enviar. Quedan apartados 5 minutos: si el proceso muere, se reintentan.
create function public.claim_emails(p_limit integer)
returns table (id uuid, recipient text, subject text, text_body text, html_body text)
language sql security definer set search_path = '' as $$
  update public.email_outbox o
  set attempts = o.attempts + 1, next_attempt_at = pg_catalog.now() + interval '5 minutes'
  where o.id in (
    select e.id from public.email_outbox e
    where e.status = 'pending' and e.next_attempt_at <= pg_catalog.now()
    order by e.created_at
    limit p_limit
    for update skip locked
  )
  returning o.id, o.recipient, o.subject, o.text_body, o.html_body
$$;--> statement-breakpoint

-- Registra el resultado. Tras un error espera 2, 4, 8, 16 y 32 minutos, y al sexto intento desiste.
create function public.finish_email(p_id uuid, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.email_outbox set
    status = case when p_error is null then 'sent' when attempts >= 6 then 'failed' else 'pending' end,
    sent_at = case when p_error is null then pg_catalog.now() end,
    last_error = p_error,
    next_attempt_at = pg_catalog.now() + pg_catalog.make_interval(mins => pg_catalog.power(2, attempts)::integer),
    text_body = case when p_error is null or attempts >= 6 then '' else text_body end,
    html_body = case when p_error is null or attempts >= 6 then '' else html_body end
  where id = p_id and status = 'pending'
$$;--> statement-breakpoint

-- Marca y devuelve los avisos de tiempo que tocan ahora, uno por ticket. Van al responsable y a
-- quien atiende; si no hay, a todo el área; y si tampoco, a los administradores (salvo confidencial).
create function public.claim_sla_alerts()
returns table (kind text, organization_name text, slug text, time_zone text, number integer, title text,
  area text, is_confidential boolean, due_at timestamptz, recipients text[])
language sql security definer set search_path = '' as $$
  with due as (
    select s.ticket_id,
      case
        when s.resolution_due_at <= pg_catalog.now() and s.breach_alerted_at is null then 'breach'
        when s.response_due_at <= pg_catalog.now() and s.response_alerted_at is null then 'response'
        else 'warning'
      end as kind
    from public.ticket_sla s
    join public.organizations o on o.id = s.organization_id and o.status = 'active'
    join public.sla_settings c on c.organization_id = s.organization_id and c.enabled
    where s.running_since is not null
      and (
        (s.resolution_due_at <= pg_catalog.now() and s.breach_alerted_at is null)
        or (s.response_due_at <= pg_catalog.now() and s.response_alerted_at is null)
        or (s.warn_at <= pg_catalog.now() and s.warned_at is null and s.resolution_due_at > pg_catalog.now())
      )
    for update of s skip locked
  ),
  marked as (
    update public.ticket_sla s set
      breach_alerted_at = case when d.kind = 'breach' then pg_catalog.now() else s.breach_alerted_at end,
      response_alerted_at = case when d.kind = 'response' then pg_catalog.now() else s.response_alerted_at end,
      warned_at = case when d.kind = 'warning' then pg_catalog.now() else s.warned_at end
    from due d
    where s.ticket_id = d.ticket_id
    returning s.ticket_id, d.kind,
      case when d.kind = 'response' then s.response_due_at else s.resolution_due_at end as due_at
  )
  select m.kind, o.name, o.slug, c.time_zone, t.number, t.title, a.name, a.is_confidential, m.due_at,
    coalesce(
      (select pg_catalog.array_agg(u.email) from public.area_members am join public.users u on u.id = am.user_id
        where am.area_id = t.area_id and (am.is_manager or am.user_id = t.assignee_id)),
      (select pg_catalog.array_agg(u.email) from public.area_members am join public.users u on u.id = am.user_id
        where am.area_id = t.area_id),
      (select pg_catalog.array_agg(u.email) from public.memberships ms join public.users u on u.id = ms.user_id
        where ms.organization_id = t.organization_id and ms.role = 'admin' and ms.status = 'active'
          and not a.is_confidential),
      '{}')
  from marked m
  join public.tickets t on t.id = m.ticket_id
  join public.areas a on a.id = t.area_id
  join public.organizations o on o.id = t.organization_id
  join public.sla_settings c on c.organization_id = t.organization_id
$$;--> statement-breakpoint

revoke execute on function public.seed_sla(uuid), public.claim_emails(integer),
  public.finish_email(uuid, text), public.claim_sla_alerts() from public;--> statement-breakpoint
grant execute on function public.claim_emails(integer), public.finish_email(uuid, text),
  public.claim_sla_alerts() to tickets_app;--> statement-breakpoint

revoke all on public.sla_settings, public.holidays, public.sla_policies, public.ticket_sla,
  public.email_outbox from tickets_app;--> statement-breakpoint
grant select, update (enabled, time_zone, always_open, work_days, opens_at, closes_at, warn_minutes)
  on public.sla_settings to tickets_app;--> statement-breakpoint
grant select, insert, update (name), delete on public.holidays to tickets_app;--> statement-breakpoint
grant select, insert, update (response_minutes, resolution_minutes), delete on public.sla_policies to tickets_app;--> statement-breakpoint
grant select, insert, update on public.ticket_sla to tickets_app;--> statement-breakpoint
grant insert on public.email_outbox to tickets_app;--> statement-breakpoint

create policy sla_settings_select on public.sla_settings for select to tickets_app
  using (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy sla_settings_update on public.sla_settings for update to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint

create policy holidays_select on public.holidays for select to tickets_app
  using (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy holidays_write on public.holidays for all to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint

create policy sla_policies_select on public.sla_policies for select to tickets_app
  using (organization_id = (select public.current_org_id()));--> statement-breakpoint
create policy sla_policies_write on public.sla_policies for all to tickets_app
  using (organization_id = (select public.current_org_id()) and (select public.current_org_role()) = 'admin');--> statement-breakpoint

create policy ticket_sla_visible on public.ticket_sla for all to tickets_app
  using (organization_id = (select public.current_org_id())
    and exists (select 1 from public.tickets t where t.id = ticket_id));--> statement-breakpoint

create policy email_outbox_insert on public.email_outbox for insert to tickets_app with check (true);
