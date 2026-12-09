create table public.marina_onboarding (
  marina_id uuid primary key references public.marinas(id) on delete cascade,
  pricing_reviewed_at timestamptz,
  pricing_reviewed_by uuid references auth.users(id) on delete set null,
  payments_reviewed_at timestamptz,
  payments_reviewed_by uuid references auth.users(id) on delete set null,
  dismissed_at timestamptz,
  rehearsal_id uuid unique,
  rehearsal_created_at timestamptz,
  rehearsal_created_by uuid references auth.users(id) on delete set null,
  rehearsal_stay jsonb,
  check ((rehearsal_id is null) = (rehearsal_created_at is null)),
  check ((rehearsal_id is null) = (rehearsal_stay is null))
);

alter table public.marina_onboarding enable row level security;
revoke all on public.marina_onboarding from public, anon, authenticated, service_role;
grant select on public.marina_onboarding to authenticated;
grant select, insert, update on public.marina_onboarding to service_role;

create policy marina_onboarding_admin_read on public.marina_onboarding
for select to authenticated
using ((select private.is_marina_admin(marina_id)));

create function public.record_marina_booking_rehearsal(
  target_marina_id uuid, target_actor_id uuid, requested_arrival date,
  requested_departure date, requested_length_m numeric, requested_beam_m numeric,
  requested_draft_m numeric
)
returns table(outcome text, rehearsal_id uuid)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  marina_timezone text := private.booking_payment_actor_timezone(target_marina_id, target_actor_id, true);
  marina_today date;
  saved_id uuid;
begin
  if marina_timezone is null then
    return query select 'unauthorized', null::uuid;
    return;
  end if;

  select progress.rehearsal_id into saved_id
  from public.marina_onboarding progress where progress.marina_id = target_marina_id;
  if saved_id is not null then
    return query select 'saved', saved_id;
    return;
  end if;

  marina_today := (statement_timestamp() at time zone marina_timezone)::date;
  if (
    requested_arrival between marina_today and marina_today + 730
    and requested_departure between requested_arrival + 1 and requested_arrival + 365
    and requested_length_m between 0.01 and 9999.99
    and requested_beam_m between 0.01 and 9999.99
    and requested_draft_m between 0.01 and 9999.99
  ) is not true then
    return query select 'invalid', null::uuid;
    return;
  end if;

  -- This is a capacity snapshot. It takes no reservation lock and writes no booking data.
  if not private.capacity_is_available(target_marina_id, requested_arrival, requested_departure,
    requested_length_m, requested_beam_m, requested_draft_m, null) then
    return query select 'unavailable', null::uuid;
    return;
  end if;

  insert into public.marina_onboarding as progress (
    marina_id, rehearsal_id, rehearsal_created_at, rehearsal_created_by, rehearsal_stay
  ) values (
    target_marina_id, gen_random_uuid(), statement_timestamp(), target_actor_id,
    jsonb_build_object('arrivalDate', requested_arrival, 'departureDate', requested_departure,
      'vesselLengthM', requested_length_m, 'vesselBeamM', requested_beam_m, 'vesselDraftM', requested_draft_m)
  )
  on conflict (marina_id) do update set
    rehearsal_id = excluded.rehearsal_id,
    rehearsal_created_at = excluded.rehearsal_created_at,
    rehearsal_created_by = excluded.rehearsal_created_by,
    rehearsal_stay = excluded.rehearsal_stay
  where progress.rehearsal_id is null
  returning progress.rehearsal_id into saved_id;

  if saved_id is null then
    select progress.rehearsal_id into saved_id
    from public.marina_onboarding progress where progress.marina_id = target_marina_id;
  end if;
  return query select 'saved', saved_id;
end;
$$;

revoke all on function public.record_marina_booking_rehearsal(uuid, uuid, date, date, numeric, numeric, numeric)
from public, anon, authenticated;
grant execute on function public.record_marina_booking_rehearsal(uuid, uuid, date, date, numeric, numeric, numeric)
to service_role;

-- A normal pricing replacement emits one pricing audit event only when its
-- normalized snapshot changes. Direct pricing edits also emit material-change events.
create function private.invalidate_onboarding_pricing_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  affected_marina_id uuid;
begin
  for affected_marina_id in
    select distinct marina_id
    from (values (new.marina_id), ((new.before_data ->> 'marina_id')::uuid)) affected(marina_id)
    where marina_id is not null
    order by marina_id
  loop
    perform pg_advisory_xact_lock(hashtextextended('onboarding-pricing:' || affected_marina_id::text, 0));
    update public.marina_onboarding
    set pricing_reviewed_at = null, pricing_reviewed_by = null
    where marina_id = affected_marina_id and pricing_reviewed_at is not null;
  end loop;
  return new;
end;
$$;

revoke all on function private.invalidate_onboarding_pricing_review() from public, anon, authenticated, service_role;
create trigger audit_events_invalidate_onboarding_pricing_review
after insert on public.audit_events
for each row when (new.entity_type = 'pricing' and new.before_data is distinct from new.after_data)
execute function private.invalidate_onboarding_pricing_review();

create function private.invalidate_onboarding_payments_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.marina_onboarding
  set payments_reviewed_at = null, payments_reviewed_by = null
  where marina_id = new.id and payments_reviewed_at is not null;
  return new;
end;
$$;

revoke all on function private.invalidate_onboarding_payments_review() from public, anon, authenticated, service_role;
create trigger marinas_invalidate_onboarding_payments_review
after update of accepts_online_payment, accepts_pay_at_marina on public.marinas
for each row when (
  old.accepts_online_payment is distinct from new.accepts_online_payment
  or old.accepts_pay_at_marina is distinct from new.accepts_pay_at_marina
)
execute function private.invalidate_onboarding_payments_review();

grant execute on function private.pricing_configuration_snapshot(uuid) to service_role;

create function public.confirm_marina_onboarding_step(
  target_marina_id uuid, target_actor_id uuid, target_step text,
  expected_updated_at timestamptz, expected_configuration jsonb
)
returns text language plpgsql volatile security invoker set search_path = '' as $$
declare
  saved_updated_at timestamptz;
  saved_configuration jsonb;
begin
  if private.booking_payment_actor_timezone(target_marina_id, target_actor_id, true) is null then
    return 'unauthorized';
  end if;

  if target_step = 'pricing' then
    -- Lock in the same order as the pricing replacement: marina, then
    -- the pricing audit lock. The latter also serializes direct price edits.
    perform 1 from public.marinas where id = target_marina_id for key share;
    perform pg_advisory_xact_lock(hashtextextended('onboarding-pricing:' || target_marina_id::text, 0));
    select updated_at into saved_updated_at
    from public.marina_pricing_configs where marina_id = target_marina_id;
    saved_configuration := private.pricing_configuration_snapshot(target_marina_id);
    if saved_configuration is null or jsonb_array_length(saved_configuration -> 'seasons') = 0 or exists (
      select 1 from jsonb_array_elements(saved_configuration -> 'seasons') as seasons(season)
      where case saved_configuration ->> 'model'
        when 'per_meter' then season ->> 'meterRateMinor' is null
        else jsonb_array_length(season -> 'lengthRates') = 0
      end
    ) then
      return 'incomplete';
    end if;
  elsif target_step = 'payments' then
    select updated_at, jsonb_build_object('online', accepts_online_payment, 'atMarina', accepts_pay_at_marina)
    into saved_updated_at, saved_configuration
    from public.marinas where id = target_marina_id for no key update;
  else
    return 'invalid';
  end if;

  -- The snapshot catches edits to child pricing rows that don't update the
  -- parent timestamp. Compare both against the settings shown to the admin.
  if saved_updated_at is null or saved_updated_at is distinct from expected_updated_at
    or saved_configuration is distinct from expected_configuration then
    return 'stale';
  end if;

  if target_step = 'pricing' then
    insert into public.marina_onboarding (marina_id, pricing_reviewed_at, pricing_reviewed_by)
    values (target_marina_id, statement_timestamp(), target_actor_id)
    on conflict (marina_id) do update set
      pricing_reviewed_at = excluded.pricing_reviewed_at,
      pricing_reviewed_by = excluded.pricing_reviewed_by;
  else
    insert into public.marina_onboarding (marina_id, payments_reviewed_at, payments_reviewed_by)
    values (target_marina_id, statement_timestamp(), target_actor_id)
    on conflict (marina_id) do update set
      payments_reviewed_at = excluded.payments_reviewed_at,
      payments_reviewed_by = excluded.payments_reviewed_by;
  end if;
  return 'saved';
end;
$$;

revoke all on function public.confirm_marina_onboarding_step(uuid, uuid, text, timestamptz, jsonb)
from public, anon, authenticated;
grant execute on function public.confirm_marina_onboarding_step(uuid, uuid, text, timestamptz, jsonb)
to service_role;
