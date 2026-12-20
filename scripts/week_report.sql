SELECT
  SUM(COALESCE(ad_spend_eur, 0)) AS ad_spend_eur,
  SUM(COALESCE(revenue_eur, 0)) AS revenue_eur,
  SUM(COALESCE(cogs_eur, 0)) AS cogs_eur,
  SUM(COALESCE(profit_eur, 0)) AS profit_eur,
  ROUND(
    SUM(COALESCE(revenue_eur, 0))
    / NULLIF(SUM(COALESCE(ad_spend_eur, 0)), 0),
    2
  ) AS roas,
  SUM(COALESCE(total_orders, 0)) AS total_orders,
  COUNT(DISTINCT campaign_id)
    FILTER (WHERE ad_spend_eur > 0) AS campaigns_tested
FROM public.ec_campaign_daily_stats
WHERE "date" BETWEEN DATE '2026-12-06' AND DATE '2026-12-13';