-- Product Research agent: clean single-table schema.
-- Execute manually in the Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.product_research (
  id uuid primary key default gen_random_uuid(),
  run_id text not null,
  payload_hash text not null,
  name text not null,
  product_name text not null,
  brand text,
  category text,
  competitor_url text not null,
  normalized_competitor_url text not null,
  canonical_product_url text not null,
  landing_page_url text not null,
  advertorial_url text,
  sales_page_url text,
  ad_url text,
  meta_ads_library_url text,
  image_url text,
  market text not null,
  language text,
  price_amount numeric(14,2),
  price_currency char(3),
  ad_id text,
  ad_active boolean not null default true,
  ad_started_on timestamptz,
  creative_format text,
  reach_value bigint check (reach_value is null or reach_value >= 0),
  reach_source_url text,
  reach_observed_at timestamptz,
  reach_period_start timestamptz,
  reach_period_end timestamptz,
  reach_scope text check (reach_scope is null or reach_scope in ('ad', 'advertiser')),
  reach_ad_id text,
  summary text not null,
  selection_reason text not null,
  angles jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  status text not null default 'pending_review' check (status in ('pending_review','approved','rejected','tested')),
  origin text not null default 'agent' check (origin = 'agent'),
  researched_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists product_research_normalized_url_uidx
  on public.product_research(normalized_competitor_url);
create index if not exists product_research_run_idx
  on public.product_research(run_id);
create index if not exists product_research_recent_idx
  on public.product_research(researched_at desc);
create index if not exists product_research_reach_idx
  on public.product_research(reach_value desc nulls last);
