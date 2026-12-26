-- Total cost (product + shipping) of each bundle, one entry per bundle:
-- [{"quantity":2,"cost_eur":7.34},{"quantity":4,"cost_eur":9.10}]
-- Null: product without the table; the order import uses unit_cost_eur and default_shipping_eur.
-- Only adds a column: existing products, orders and statistics are not changed.
alter table public.ec_products
  add column if not exists bundle_costs_eur jsonb
  check (bundle_costs_eur is null or jsonb_typeof(bundle_costs_eur) = 'array');

notify pgrst, 'reload schema';
