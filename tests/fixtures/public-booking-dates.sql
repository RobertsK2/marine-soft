-- Fill only gaps in Marina A's upcoming pricing calendar for browser fixtures.
-- Leave existing seasons and their rates intact for pricing-specific tests.
with missing_dates as (
  select unnest(
    datemultirange(daterange(date '__MARINA_TODAY__', date '__MARINA_TODAY__' + 30))
    - coalesce(range_agg(daterange(starts_on, ends_on)), '{}'::datemultirange)
  ) as dates
  from public.pricing_seasons
  where marina_id = 'd1000000-0000-4000-8000-000000000001'
), added_seasons as (
  insert into public.pricing_seasons (marina_id, name, starts_on, ends_on)
  select 'd1000000-0000-4000-8000-000000000001', 'E2E booking season', lower(dates), upper(dates)
  from missing_dates
  returning id, marina_id
)
insert into public.pricing_season_meter_rates (season_id, marina_id, nightly_rate_per_meter_minor)
select id, marina_id, 220 from added_seasons;
