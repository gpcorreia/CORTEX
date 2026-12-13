begin;

alter table public.ec_expenses
  add column if not exists next_billing_on date;

create table if not exists public.ec_expense_transactions (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.ec_expenses(id) on delete restrict,
  billing_date date not null,
  amount_eur numeric(14,2) not null check (amount_eur >= 0),
  status text not null default 'recorded' check (status in ('recorded','void')),
  source text not null default 'automatic' check (source in ('automatic','manual')),
  created_at timestamptz not null default now(),
  unique (expense_id,billing_date)
);

create index if not exists ec_expense_transactions_date_idx
  on public.ec_expense_transactions(billing_date);
create index if not exists ec_expense_transactions_expense_date_idx
  on public.ec_expense_transactions(expense_id,billing_date desc);

create or replace function public.ec_sync_expense_transactions(
  p_through date default current_date
) returns integer
language plpgsql
security definer
set search_path = public
as $function$
declare
  inserted_count integer := 0;
begin
  if p_through is null then
    raise exception 'p_through não pode ser null';
  end if;

  with due as (
    select
      e.id as expense_id,
      e.first_charge_on as billing_date,
      e.amount_eur
    from public.ec_expenses e
    where e.expense_type = 'one_time'
      and e.first_charge_on <= p_through

    union all

    select
      e.id as expense_id,
      generated.due_on::date as billing_date,
      e.amount_eur
    from public.ec_expenses e
    cross join lateral generate_series(
      e.first_charge_on::timestamp,
      case
        when e.status = 'active' then p_through::timestamp
        else least(coalesce(e.last_charge_on,e.first_charge_on),p_through)::timestamp
      end,
      case when e.frequency = 'yearly' then interval '1 year' else interval '1 month' end
    ) generated(due_on)
    where e.expense_type = 'subscription'
      and e.first_charge_on <= p_through
  ), inserted as (
    insert into public.ec_expense_transactions (
      expense_id,billing_date,amount_eur,status,source
    )
    select expense_id,billing_date,amount_eur,'recorded','automatic'
    from due
    on conflict (expense_id,billing_date) do nothing
    returning 1
  )
  select count(*)::integer into inserted_count from inserted;

  update public.ec_expenses e
  set next_billing_on = (
    select min(generated.due_on::date) as due_on
    from generate_series(
      e.first_charge_on::timestamp,
      (p_through + interval '2 years')::timestamp,
      case when e.frequency = 'yearly' then interval '1 year' else interval '1 month' end
    ) generated(due_on)
    where generated.due_on::date > p_through
  )
  where e.expense_type = 'subscription'
    and e.status = 'active';

  update public.ec_expenses
  set next_billing_on = null
  where expense_type <> 'subscription' or status <> 'active';

  return inserted_count;
end
$function$;

create or replace view public.ec_v_expense_history as
select
  transaction.id,
  transaction.expense_id,
  expense.name,
  expense.category,
  expense.expense_type,
  expense.frequency,
  transaction.billing_date,
  transaction.amount_eur,
  transaction.status,
  transaction.source,
  transaction.created_at
from public.ec_expense_transactions transaction
join public.ec_expenses expense on expense.id = transaction.expense_id;

-- Backfill inicial: transforma todas as despesas já existentes em cobranças
-- reais desde first_charge_on até hoje. Assim, por exemplo, uma subscrição
-- iniciada em outubro cria a linha de outubro e também a de novembro. O
-- conflito único torna este bloco seguro para voltar a executar.
with historical_charges as (
  select
    expense.id as expense_id,
    expense.first_charge_on as billing_date,
    expense.amount_eur
  from public.ec_expenses expense
  where expense.expense_type = 'one_time'
    and expense.first_charge_on <= current_date

  union all

  select
    expense.id as expense_id,
    occurrence.due_on::date as billing_date,
    expense.amount_eur
  from public.ec_expenses expense
  cross join lateral generate_series(
    expense.first_charge_on::timestamp,
    case
      when expense.status = 'active' then current_date::timestamp
      else least(
        coalesce(expense.last_charge_on,expense.first_charge_on),
        current_date
      )::timestamp
    end,
    case
      when expense.frequency = 'yearly' then interval '1 year'
      else interval '1 month'
    end
  ) occurrence(due_on)
  where expense.expense_type = 'subscription'
    and expense.first_charge_on <= current_date
)
insert into public.ec_expense_transactions (
  expense_id,billing_date,amount_eur,status,source
)
select expense_id,billing_date,amount_eur,'recorded','automatic'
from historical_charges
on conflict (expense_id,billing_date) do nothing;

-- O dashboard passa a usar cobranças registadas, não projeções futuras.
-- A view anterior tinha nomes de colunas de projeção; o PostgreSQL não
-- permite renomeá-los com CREATE OR REPLACE VIEW.
do $dashboard$
begin
  if to_regclass('public.ec_v_campaign_daily') is not null
     and to_regclass('public.ec_orders') is not null then
    execute 'drop view if exists public.ec_v_business_overview';
    execute $view$
      create view public.ec_v_business_overview as
      with campaigns as (
        select coalesce(sum(ad_spend_eur),0) as spend,
               coalesce(sum(revenue_eur),0) as revenue,
               coalesce(sum(cogs_eur),0) as cogs
        from public.ec_v_campaign_daily
      ), unattributed as (
        select coalesce(sum(revenue_eur),0) as revenue,
               coalesce(sum(total_cogs_eur),0) as cogs
        from public.ec_orders
        where campaign_id is null and status <> 'cancelled'
      ), expenses as (
        select coalesce(sum(amount_eur),0) as realized_cost
        from public.ec_expense_transactions
        where billing_date <= current_date and status = 'recorded'
      )
      select (campaigns.revenue+unattributed.revenue)::numeric(14,2) as revenue_eur,
             campaigns.spend::numeric(14,2) as ad_spend_eur,
             (campaigns.cogs+unattributed.cogs)::numeric(14,2) as cogs_eur,
             expenses.realized_cost::numeric(14,2) as realized_expenses_eur,
             (campaigns.revenue+unattributed.revenue-campaigns.cogs-unattributed.cogs-campaigns.spend-expenses.realized_cost)::numeric(14,2) as profit_eur,
             round((campaigns.revenue+unattributed.revenue)/nullif(campaigns.spend,0),3) as roas
      from campaigns cross join unattributed cross join expenses
    $view$;
  else
    raise notice 'ec_v_business_overview nao foi alterada: dependencias de campanhas ausentes';
  end if;
end
$dashboard$;

alter table public.ec_expense_transactions enable row level security;
revoke all on public.ec_expense_transactions from anon,authenticated;
revoke all on public.ec_v_expense_history from anon,authenticated;
revoke execute on function public.ec_sync_expense_transactions(date) from public,anon,authenticated;
grant execute on function public.ec_sync_expense_transactions(date) to service_role;

select public.ec_sync_expense_transactions(current_date);

commit;

-- Atualiza imediatamente as funcoes expostas por supabase.rpc(...).
notify pgrst, 'reload schema';

-- Opcional no Supabase: depois de ativares a extensão pg_cron, executar uma vez:
-- select cron.schedule(
--   'ec-expense-sync-daily',
--   '15 0 * * *',
--   'select public.ec_sync_expense_transactions(current_date);'
-- );
