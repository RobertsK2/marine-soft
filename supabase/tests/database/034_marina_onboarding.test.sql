begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into auth.users (instance_id, id, aud, role, email)
values
  ('00000000-0000-0000-0000-000000000000', 'f3400000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'onboarding-admin@example.test'),
  ('00000000-0000-0000-0000-000000000000', 'f3400000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'onboarding-staff@example.test');
insert into public.organization_members (organization_id, user_id, role)
values
  ('d0000000-0000-4000-8000-000000000001', 'f3400000-0000-4000-8000-000000000001', 'marina_admin'),
  ('d0000000-0000-4000-8000-000000000001', 'f3400000-0000-4000-8000-000000000002', 'marina_staff');

insert into public.marina_onboarding (marina_id, dismissed_at) values
  ('d1000000-0000-4000-8000-000000000001', now()),
  ('e1000000-0000-4000-8000-000000000002', now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"f3400000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.marina_onboarding), 0::bigint, 'staff cannot read setup state');
select set_config('request.jwt.claims', '{"sub":"f3400000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.marina_onboarding), 0::bigint, 'AAL1 admin cannot read setup state');
select set_config('request.jwt.claims', '{"sub":"f3400000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select marina_id from public.marina_onboarding),
  'd1000000-0000-4000-8000-000000000001'::uuid, 'AAL2 admin reads only its marina');
select throws_ok($$update public.marina_onboarding set rehearsal_id = gen_random_uuid()$$,
  '42501', null, 'browser clients cannot set their own completion marker');
select throws_ok($$select * from public.record_marina_booking_rehearsal(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001',current_date+20,current_date+22,7,2,1)$$,
  '42501', null, 'browser clients cannot execute the service-only rehearsal RPC');
select throws_ok($$select public.confirm_marina_onboarding_step(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001','pricing',now(),'{}')$$,
  '42501', null, 'browser clients cannot execute the service-only confirmation RPC');
reset role;

create temp table live_counts as select
  (select count(*) from public.bookings) as bookings,
  (select count(*) from public.booking_holds) as holds,
  (select count(*) from public.booking_payment_balances) as balances,
  (select count(*) from public.booking_payments) as payments,
  (select count(*) from public.booking_offline_payments) as receipts,
  (select count(*) from public.notification_outbox) as notifications;

set local role service_role;
select is((select outcome from public.record_marina_booking_rehearsal(
  'e1000000-0000-4000-8000-000000000002','f3400000-0000-4000-8000-000000000001',current_date+20,current_date+22,7,2,1)),
  'unauthorized', 'service rehearsal verifies the actor belongs to the marina');
select is((select outcome from public.record_marina_booking_rehearsal(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000002',current_date+20,current_date+22,7,2,1)),
  'unauthorized', 'service rehearsal also requires marina admin membership');
select is((select outcome from public.record_marina_booking_rehearsal(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001',current_date-20,current_date-18,7,2,1)),
  'invalid', 'past stays cannot complete the rehearsal');
select is((select outcome from public.record_marina_booking_rehearsal(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001',current_date+20,current_date+22,1000,2,1)),
  'unavailable', 'oversized vessels cannot complete the rehearsal');
select is((select outcome from public.record_marina_booking_rehearsal(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001',current_date+20,current_date+22,7,2,1)),
  'saved', 'a suitable rehearsal persists successfully');
select is((select rehearsal_id from public.record_marina_booking_rehearsal(
  'd1000000-0000-4000-8000-000000000001','f3400000-0000-4000-8000-000000000001',current_date+20,current_date+22,7,2,1)),
  (select rehearsal_id from public.marina_onboarding where marina_id='d1000000-0000-4000-8000-000000000001'),
  'retry returns the first rehearsal ID');
reset role;

select results_eq($$select
  (select count(*) from public.bookings),
  (select count(*) from public.booking_holds),
  (select count(*) from public.booking_payment_balances),
  (select count(*) from public.booking_payments),
  (select count(*) from public.booking_offline_payments),
  (select count(*) from public.notification_outbox)$$,
  'select * from live_counts', 'rehearsal leaves bookings, holds, payments, receipts and outbox untouched');

create temp table setup_fixture as
select m.id, 'f3400000-0000-4000-8000-000000000001'::uuid as actor_id,
  m.updated_at as payments_version,
  jsonb_build_object('online', m.accepts_online_payment, 'atMarina', m.accepts_pay_at_marina) as payment_methods,
  c.updated_at as pricing_version, private.pricing_configuration_snapshot(m.id) as pricing,
  o.dismissed_at, o.rehearsal_id
from public.marinas m
join public.marina_pricing_configs c on c.marina_id = m.id
join public.marina_onboarding o on o.marina_id = m.id
where m.id = 'd1000000-0000-4000-8000-000000000001';
grant select on setup_fixture to authenticated, service_role;

-- Inject a failure at the final write, after both settings writes have run.
create function pg_temp.reject_progress() returns trigger language plpgsql as $$
begin raise exception 'test rollback'; end $$;
create trigger reject_progress before insert on public.marina_onboarding
for each row execute function pg_temp.reject_progress();
set local role authenticated;
select throws_ok($$select public.save_marina_pricing_settings('e1000000-0000-4000-8000-000000000002',
 null, now(),null,'{}',true,false)$$,'42501',null,'cross-marina saves denied');
select throws_ok($$select public.save_marina_pricing_settings(id,pricing_version,payments_version,
 pricing,pricing,false,false) from setup_fixture$$,'22023',null,'requires accepted method');
select throws_ok($$select public.save_marina_pricing_settings(id,pricing_version,payments_version,
 pricing,pricing || '{"seasons":[]}',true,true) from setup_fixture$$,'22023',null,'requires complete pricing');
select throws_ok($$select public.save_marina_pricing_settings(id,pricing_version,payments_version,
 pricing,pricing || '{"taxRateBps":123}',true,true) from setup_fixture$$,'P0001','test rollback','late error aborts save');
reset role;
select ok((select private.pricing_configuration_snapshot(f.id) = f.pricing and m.updated_at = f.payments_version
 and jsonb_build_object('online', m.accepts_online_payment, 'atMarina', m.accepts_pay_at_marina) = f.payment_methods
 and c.updated_at = f.pricing_version and o.pricing_reviewed_at is null and o.payments_reviewed_at is null
 from setup_fixture f join public.marinas m on m.id=f.id join public.marina_pricing_configs c on c.marina_id=f.id
 join public.marina_onboarding o on o.marina_id=f.id),'both settings and progress roll back');
drop trigger reject_progress on public.marina_onboarding;
savepoint direct_rate_edit;
update public.pricing_season_meter_rates set nightly_rate_per_meter_minor = nightly_rate_per_meter_minor + 1
where marina_id = (select id from setup_fixture);
set local role authenticated;
select throws_ok($$select public.save_marina_pricing_settings(id,pricing_version,payments_version,
 pricing,pricing,true,false) from setup_fixture$$,'PT409',null,'changed child rates conflict even with matching versions');
rollback to direct_rate_edit;
savepoint unified_save;
set local role authenticated;
select lives_ok($$select public.save_marina_pricing_settings(id,pricing_version,payments_version,
 pricing,pricing || '{"taxRateBps":123}',true,true) from setup_fixture$$,'unified save succeeds');
select ok((select c.tax_rate_bps=123 and m.accepts_online_payment and m.accepts_pay_at_marina
 and o.pricing_reviewed_by=f.actor_id and o.payments_reviewed_by=f.actor_id and o.rehearsal_id=f.rehearsal_id
 and o.dismissed_at=f.dismissed_at from setup_fixture f join public.marinas m on m.id=f.id
 join public.marina_pricing_configs c on c.marina_id=f.id join public.marina_onboarding o on o.marina_id=f.id),
 'settings and both milestones persisted');
select throws_ok($$select public.save_marina_pricing_settings(id,pricing_version,payments_version,
 pricing,pricing,true,false) from setup_fixture$$,'PT409',null,'second editor cannot overwrite winning save');
rollback to unified_save;
set local role service_role;
select is((select public.confirm_marina_onboarding_step(
  'e1000000-0000-4000-8000-000000000002', actor_id, 'payments', payments_version, payment_methods) from setup_fixture),
  'unauthorized', 'confirmation rejects a different marina');
select is((select public.confirm_marina_onboarding_step(
  id, 'f3400000-0000-4000-8000-000000000002', 'pricing', pricing_version, pricing) from setup_fixture),
  'unauthorized', 'confirmation rejects marina staff');
select is((select public.confirm_marina_onboarding_step(id, actor_id, 'pricing', pricing_version, pricing) from setup_fixture),
  'saved', 'current pricing can be confirmed');
select is((select public.confirm_marina_onboarding_step(id, actor_id, 'payments', payments_version, payment_methods) from setup_fixture),
  'saved', 'current accepted methods can be confirmed');
select is((select public.confirm_marina_onboarding_step(id, actor_id, 'pricing', pricing_version - interval '1 microsecond', pricing)
  from setup_fixture), 'stale', 'a timestamp mismatch rejects confirmation even with matching settings');
reset role;

-- A no-op pricing replacement recreates the season/rate rows and changes the
-- parent timestamp, but produces no material pricing event.
set local role authenticated;
select is((select r.outcome from setup_fixture f cross join lateral
  public.replace_marina_pricing_configuration(f.id, f.pricing_version, f.pricing) r),
  'updated', 'unchanged pricing saves through the normal pricing RPC');
update public.marinas set accepts_online_payment = accepts_online_payment
where id = (select id from setup_fixture);
reset role;
select ok((select o.pricing_reviewed_at is not null and o.payments_reviewed_at is not null
  from public.marina_onboarding o join setup_fixture f on o.marina_id = f.id),
  'no-op saves preserve both confirmations');

update public.pricing_season_meter_rates set nightly_rate_per_meter_minor = nightly_rate_per_meter_minor + 1
where season_id = (select id from public.pricing_seasons
  where marina_id = (select id from setup_fixture) and starts_on = date '2026-01-01');
select ok((select o.pricing_reviewed_at is not null and o.pricing_reviewed_by is not null and o.payments_reviewed_at is not null
  from public.marina_onboarding o join setup_fixture f on o.marina_id = f.id),
  'a direct rate edit preserves completion');

set local role service_role;
select is((select public.confirm_marina_onboarding_step(f.id, f.actor_id, 'pricing', c.updated_at, f.pricing)
  from setup_fixture f join public.marina_pricing_configs c on c.marina_id = f.id),
  'stale', 'a stale pricing snapshot is rejected even with the current parent timestamp');
select is((select public.confirm_marina_onboarding_step(f.id, f.actor_id, 'pricing', c.updated_at,
  private.pricing_configuration_snapshot(f.id))
  from setup_fixture f join public.marina_pricing_configs c on c.marina_id = f.id),
  'saved', 'changed pricing can be reviewed again');
update public.marinas set accepts_pay_at_marina = true, accepts_online_payment = not accepts_online_payment
where id = (select id from setup_fixture);
select is((select public.confirm_marina_onboarding_step(f.id, f.actor_id, 'payments', m.updated_at, f.payment_methods)
  from setup_fixture f join public.marinas m on m.id = f.id),
  'stale', 'a stale payment snapshot is rejected even with the current parent timestamp');
reset role;
select ok((select o.payments_reviewed_at is not null and o.payments_reviewed_by is not null and o.pricing_reviewed_at is not null
  and o.dismissed_at = f.dismissed_at and o.rehearsal_id = f.rehearsal_id
  from public.marina_onboarding o join setup_fixture f on o.marina_id = f.id),
  'payment changes preserve pricing, dismissal and rehearsal progress');

set local role service_role;
select is((select public.confirm_marina_onboarding_step(f.id, f.actor_id, 'payments', m.updated_at,
  jsonb_build_object('online', m.accepts_online_payment, 'atMarina', m.accepts_pay_at_marina))
  from setup_fixture f join public.marinas m on m.id = f.id),
  'saved', 'changed payment methods can be reviewed again');
reset role;

set local role authenticated;
select is((select r.outcome from setup_fixture f join public.marina_pricing_configs c on c.marina_id = f.id
  cross join lateral public.replace_marina_pricing_configuration(f.id, c.updated_at, f.pricing) r),
  'updated', 'the normal pricing RPC applies a material rate change');
reset role;
select ok((select o.pricing_reviewed_at is not null and o.pricing_reviewed_by is not null and o.payments_reviewed_at is not null
  and o.dismissed_at = f.dismissed_at and o.rehearsal_id = f.rehearsal_id
  from public.marina_onboarding o join setup_fixture f on o.marina_id = f.id),
  'the normal pricing save preserves completed progress');

select * from finish();
rollback;
