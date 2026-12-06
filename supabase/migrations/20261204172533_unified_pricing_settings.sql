drop trigger audit_events_invalidate_onboarding_pricing_review on public.audit_events;
drop trigger marinas_invalidate_onboarding_payments_review on public.marinas;

create function public.save_marina_pricing_settings(
  target_marina_id uuid, pricing_version timestamptz, methods_version timestamptz,
  original_configuration jsonb, requested_configuration jsonb, online boolean, at_marina boolean
) returns table(updated_pricing timestamptz, updated_methods timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  marina public.marinas%rowtype;
  result record;
begin
  if auth.uid() is null or (auth.jwt()->>'aal') is distinct from 'aal2'
     or private.is_marina_admin(target_marina_id) is not true then
    raise exception 'Verified marina administrator required' using errcode = '42501';
  end if;
  if online is null or at_marina is null or not (online or at_marina) then
    raise exception 'Enable a payment method' using errcode = '22023';
  end if;
  if (jsonb_typeof(requested_configuration->'seasons') = 'array'
      and jsonb_array_length(requested_configuration->'seasons') > 0
      and jsonb_typeof(requested_configuration->'fees') = 'array') is not true
     or exists (select from jsonb_array_elements(requested_configuration->'seasons') s
       where requested_configuration->>'model' = 'length_interval'
         and coalesce(jsonb_array_length(s->'lengthRates'),0) = 0) then
    raise exception 'Complete pricing required' using errcode = '22023';
  end if;
  select * into strict marina from public.marinas where id = target_marina_id for update;
  -- Child edits can leave the parent version intact. Lock existing rows before comparing the snapshot.
  perform 1 from public.marina_pricing_configs where marina_id = target_marina_id for update;
  perform 1 from public.pricing_seasons where marina_id = target_marina_id for update;
  perform 1 from public.pricing_season_meter_rates where marina_id = target_marina_id for update;
  perform 1 from public.pricing_season_length_rates where marina_id = target_marina_id for update;
  perform 1 from public.marina_mandatory_fees where marina_id = target_marina_id for update;
  if methods_version is distinct from marina.updated_at or
     original_configuration is distinct from private.pricing_configuration_snapshot(target_marina_id) then
    -- This draft needs a new baseline. A serialization failure would retry the same stale request.
    raise exception 'Settings changed' using errcode = 'PT409';
  end if;
  select * into strict result from public.replace_marina_pricing_configuration(
    target_marina_id, pricing_version, requested_configuration);
  if result.outcome <> 'updated' then
    raise exception 'Settings changed' using errcode = 'PT409';
  end if;
  update public.marinas set accepts_online_payment = online, accepts_pay_at_marina = at_marina
    where id = target_marina_id returning updated_at into updated_methods;
  insert into public.marina_onboarding as o
    (marina_id, pricing_reviewed_at, pricing_reviewed_by, payments_reviewed_at, payments_reviewed_by)
    values (target_marina_id, statement_timestamp(), auth.uid(), statement_timestamp(), auth.uid())
    on conflict (marina_id) do update set
      pricing_reviewed_by = case when o.pricing_reviewed_at is null then excluded.pricing_reviewed_by else o.pricing_reviewed_by end,
      pricing_reviewed_at = coalesce(o.pricing_reviewed_at, excluded.pricing_reviewed_at),
      payments_reviewed_by = case when o.payments_reviewed_at is null then excluded.payments_reviewed_by else o.payments_reviewed_by end,
      payments_reviewed_at = coalesce(o.payments_reviewed_at, excluded.payments_reviewed_at);
  updated_pricing := result.updated_at;
  return next;
end;
$$;
revoke all on function public.save_marina_pricing_settings(uuid,timestamptz,timestamptz,jsonb,jsonb,boolean,boolean)
  from public, anon, service_role;
grant execute on function public.save_marina_pricing_settings(uuid,timestamptz,timestamptz,jsonb,jsonb,boolean,boolean)
  to authenticated;
