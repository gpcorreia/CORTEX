# Auditoria do workflow — 14 dezembro 2026

Âmbito: etapas 1, 2, 3, 5 e 6. Etapa 4 excluída de correções nesta auditoria. Sem publicação externa.

## Resultado por etapa

1. Inputs: validação por código de 1–3 concorrentes, sales page obrigatória, advertorial opcional, locale/moeda e fotografia para substituição. sameProduct permite produto do concorrente sem upload. Guardar e iniciar são ações separadas. Não usa prompt. Os testes de validação, persistência e rotas passaram.
2. Download: Playwright recolhe media e captura sanitizada; código descarrega, deduplica e converte estáticos e vídeos. Originais preservados. Sem prompt/IA. Testes de concorrência, advertorial omitido, lazy images, vídeos, conversão e backups passaram. Sites externos podem ter restrições próprias não cobertas por fixtures.
3. Brand & Media: prompt canónica agents/prompts/02-brand-and-media.md; operações names, branding e batch. Nome humano evita sugestões; master/logo e bundles precedem aprovação e edição da seleção. Testes com adaptadores falsos passaram. A geração real precisa de inspeção visual; não é garantida por esses testes. Limitação encontrada: o passo hero deteta existência apenas pelo nome do ficheiro ou URL, não pela composição visual, e escolhe o primeiro background disponível. Isto pode criar um segundo hero ou escolher uma imagem inadequada. A criação de WebP/GIF pelo worker também não tem prova real nesta auditoria. Não declarar esta parte totalmente validada.
4. Text Translation: não corrigida nesta auditoria. O teste de browser falhou porque o botão translate-site ficou invisível. Os restantes testes da suíte passaram. O problema visual reportado continua em aberto.
5. Funnel Parameters: APENAS leitura nesta auditoria. backend/services/funnelInputs.ts valida e grava nome, slug, preço e preço riscado em run/parameters-funnel.json e funil/inputs.json. Rota POST /workflows/:id/funnel/inputs. Não há implementação de duplicação Playwright nem transferência de JSON/HTML para Funnelish. Não foi acrescentada. Teste de parâmetros passou.
6. Ads: source validation e parser exigem IDs, CTA: Learn More/Shop Now, H:, PT: em linha separada e END_AD. Creative Generation usa 02-brand-and-media.md (Operation ads) e ads-generation.md; tradução usa translation-prompt.md integral e 03-translation-execution.md. XLSX preserva 422 cabeçalhos, usa campanha pausada, EUR e Europe/Amsterdam. Não publica na Meta. Sete testes específicos passaram com mocks. Não houve importação real no Meta Ads Manager.

## Correções nesta auditoria

- Contexto de Ads passou a identificar explicitamente productMaster e brandLogo, para não depender de interpretar a ordem de referências.
- Contexto recebe oferta comercial opcional de run/ads-offer.json; mercados dessa oferta têm prioridade. A Liviara tem NL/BE, €29,95 antes €60, 50%, 2+1 grátis e 90 dias. Sem total de bundle inventado. Para novos produtos, preencher este ficheiro quando a oferta precisar de substituir a do concorrente; ainda não existe formulário próprio para estes campos em Ads.
- Prompt Operation ads explicita que não deve adicionar produto onde o original não o mostra, nem redesenhar o Product Master. Original, cena, pessoas e restantes elementos são preservados.
- Estado local de branding da Liviara apontava para r4 inexistente, embora run/product-profile.json indicasse r5. Referência corrigida para r5; hashes históricos de aprovação não foram falsificados. Backups em tmp/product-media-jobs/729484ce29df89484389ca4e.

## Evidência e limites

Suíte completa: 79 testes, 77 passaram, 1 ignorado e 1 falhou na secção 4. Compilação passou. Após alteração no contexto Ads: 7/7 testes Ads passaram. Não se pode converter isto numa garantia de 90% de sucesso visual. As etapas por código têm evidência automatizada; geração de imagens, hero e integrações externas exigem verificação real.

Os originais Ads estão em ads/copy; correções da geração usam o master r5. O utilizador autorizou também a adaptação do anúncio textual 7 nesta auditoria. Os quatro grupos (IDs 1–10) ficaram em neerlandês; removidas desse anúncio as características do cinturão e a atribuição ao creme dos resultados do estudo de aquecimento. A adaptação preserva o problema e o tom narrativo, mas não é uma tradução literal do texto anterior. Não foram fabricados resultados pessoais de utilização do creme no novo final da história.

Imagens corrigidas com image_gen integrado e guardadas como ads/generator/1.webp até 10.webp (1200 × 1500). Product Master inserido apenas nas cenas que já tinham o produto (2 e 4). Nas restantes, texto localizado e cena preservada; 9 e 10 não tinham texto/produto e foram mantidas com margens para 4:5. Prompts exatas em run/ads-image-edit-prompts.json. Versões PNG rejeitadas arquivadas, recuperáveis, em tmp/product-media-jobs/729484ce29df89484389ca4e/ads-before-audit.

Servidor local: Source Validation, Creative Generation e Creative Strategy Translation atualizados com o resultado revisto; Excel deixado pendente a pedido do utilizador. Cache alinhado com os hashes dos originais, resultados, prompts e contexto atuais para reutilizar o trabalho no próximo Start Ads Workflow. Os ficheiros creative_strategy_translated.md e .json estão disponíveis. Sem publicação no Funnelish/Meta.

Servidor local recompilado e reiniciado; /login respondeu HTTP 200. No anúncio 7, a temperatura visível foi convertida de 107°F para 41,7 °C, preservando a fotografia de laboratório. Não há deployment remoto incluído nesta atualização.
