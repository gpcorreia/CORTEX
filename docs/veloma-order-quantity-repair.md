# Veloma — correção de quantidades (2026-12-16)

A importação tentava interpretar o primeiro segmento do SKU como quantidade. As variantes atuais usam SKUs de fornecedor ou SKU vazio, e indicam o pack em `variantTitle` (`1x Veloma™ Soap`, `2x ...`, `3x ...`). Isso deixou 60 registos da campanha ativa com quantidade nula; a interface convertia o nulo em zero e os COGS omitiam o produto.

`orderQuantity.ts` lê primeiro as unidades da variante, mantém suporte ao prefixo explícito de SKU legado `N_` e multiplica pela quantidade de bundles da Shopify. SKUs numéricos de fornecedor deixam de ser interpretados como unidades. Linhas sem pack explícito usam a quantidade Shopify, incluindo Express Priority Shipping. O importador passa a pedir `variantTitle`.

Foram consultadas as encomendas originais na Shopify, corrigidas apenas as quantidades nulas da Veloma e recalculados os 12 dias afetados, preservando o investimento em anúncios. Os dados anteriores estão em `tmp/veloma-quantity-repair/before-*.json`, o plano por encomenda em `plan.json` e a verificação posterior em `result.json`. Não repetir `--apply` para recalcular um plano já aplicado; a verificação independente está em `tmp/verify-veloma-repair.mts`.

O dia 15 tinha receita e COGS a zero apesar de conter cinco encomendas. Após correção: receita 151,65 EUR; COGS 38,92 EUR; ad spend 75,12 EUR; profit 37,61 EUR; ROAS 2,02. As quantidades de #LOV1110 a #LOV1114 são 1, 3, 1 (serviço Express), 1 e 3. Totais acumulados da campanha conferidos contra a soma dos daily stats.

Validação: build passou; os cinco testes de quantidade e atribuição de campanha passaram. Suite completa: 133 passaram, 7 falharam e 1 ignorado. Falhas fora do percurso alterado: ads-workflow (estado em execução), media-jobs (duas expectativas de pasta), session-one (identificador inválido), site-translation (três fixtures sem competitors). Nenhuma tradução ou geração paga foi executada.
