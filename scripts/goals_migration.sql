begin;

create table if not exists public.ec_goals (
  id uuid primary key default gen_random_uuid(),
  metric text not null default 'daily_revenue'
    check (metric in ('daily_revenue')),
  target_eur numeric(14,2) not null check (target_eur > 0),
  status text not null default 'active' check (status in ('active','achieved')),
  achieved_on date,
  achieved_value_eur numeric(14,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (metric,target_eur),
  check (
    (status='active' and achieved_on is null and achieved_value_eur is null)
    or
    (status='achieved' and achieved_on is not null and achieved_value_eur is not null)
  )
);

create or replace view public.ec_v_daily_store_revenue as
with campaign_revenue as (
  select stat_date as revenue_date,sum(revenue_eur) as revenue_eur
  from public.ec_v_campaign_daily
  group by stat_date
), unattributed_revenue as (
  select
    (ordered_at at time zone 'Europe/Lisbon')::date as revenue_date,
    sum(revenue_eur) as revenue_eur
  from public.ec_orders
  where campaign_id is null
    and status not in ('cancelled','refunded')
  group by (ordered_at at time zone 'Europe/Lisbon')::date
), combined as (
  select * from campaign_revenue
  union all
  select * from unattributed_revenue
)
select revenue_date,sum(revenue_eur)::numeric(14,2) as revenue_eur
from combined
group by revenue_date;

create or replace function public.ec_sync_revenue_goals()
returns integer
language plpgsql
security definer
set search_path=public
as $function$
declare
  updated_count integer := 0;
begin
  with reached as (
    select goal.id,day.revenue_date,day.revenue_eur
    from public.ec_goals goal
    cross join lateral (
      select revenue_date,revenue_eur
      from public.ec_v_daily_store_revenue
      where revenue_eur >= goal.target_eur
      order by revenue_date asc
      limit 1
    ) day
    where goal.metric='daily_revenue' and goal.status='active'
  ), updated as (
    update public.ec_goals goal
    set status='achieved',
        achieved_on=reached.revenue_date,
        achieved_value_eur=reached.revenue_eur,
        updated_at=now()
    from reached
    where goal.id=reached.id
    returning 1
  )
  select count(*)::integer into updated_count from updated;
  return updated_count;
end
$function$;

insert into public.ec_goals (metric,target_eur)
values
  ('daily_revenue',500),
  ('daily_revenue',1000),
  ('daily_revenue',2000),
  ('daily_revenue',10000)
on conflict (metric,target_eur) do nothing;

alter table public.ec_goals enable row level security;
revoke all on public.ec_goals from anon,authenticated;
revoke all on public.ec_v_daily_store_revenue from anon,authenticated;
revoke execute on function public.ec_sync_revenue_goals() from public,anon,authenticated;
grant execute on function public.ec_sync_revenue_goals() to service_role;

select public.ec_sync_revenue_goals();

commit;
