# Download: investigação e retoma

Estado: implementação e ensaio real concluídos para as quatro vistas iniciais e 12 estados FAQ. Zero pixels diferentes acima do limiar de 16 por canal; sem desvios de altura/geometria/linhas ou overflow. Uma referência externa responde 404 e impede declarar o arquivo integralmente completo. Projeto original Liviara preservado; ensaio final em tmp/download-audit-liviara-final. Nenhuma aprovação manual do produto foi alterada.

Diagnóstico confirmado: fontes bloqueadas; uma única navegação partilhava estado desktop/mobile; CSS externo não arquivado; nativeCss substituía estilos computados desktop; sanitização destruía a única referência; inventário de media confundido com seleção editável; conversão percorria ficheiros antigos; não existia comparação visual.

Arquitetura: revisões imutáveis por página, contextos independentes, arquivo original inerte, recursos locais por hash, derivados sanitizados por viewport, comparação de pixels/geometria e contrato editorial legado separado. Scripts do original nunca são executados na preview. As strings de HTML original são arquivadas apenas como evidência, conforme pedido explícito do utilizador.

Referências oficiais consultadas:
- https://playwright.dev/docs/browser-contexts — isolamento de contextos.
- https://playwright.dev/docs/api/class-page — screenshots fullPage, scale e animations; networkidle não é um critério geral de prontidão.
- https://developer.mozilla.org/en-US/docs/Web/API/FontFaceSet/ready — prontidão das fontes.
- https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/decode — descodificação de imagens.
- https://developer.mozilla.org/en-US/docs/Web/API/Window/getComputedStyle — valores resolvidos e pseudo-elementos.
- https://developer.mozilla.org/en-US/docs/Web/API/CSSStyleSheet/cssRules — regras e limites de acesso cross-origin.
- https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect — posições e dimensões.
- https://developer.chrome.com/docs/devtools/css/reference — diagnóstico das regras CSS e fontes.

Próximos marcos: implementar captura/arquivo/replay e comparação; integrar em Download sem tocar em produtos anteriores; testar fixtures Funnelish/Shopify; recolher o concorrente Liviara em cópia isolada; corrigir diferenças; guardar relatórios e limitações reais. Nenhuma IA de tradução/imagem, Save ou Publish autorizados nesta tarefa.

## Progresso de implementação

- Novo serviço originalCapture.ts com contextos/navegações independentes 1440×1000 e 390×844, fontes permitidas, espera de fontes/descodificação/layout, scroll até fundo estável com limites explícitos.
- Arquivo recebido/renderizado antes da sanitização, CSS original e derivado local, recursos por hash, estilos computados/pseudo-elementos, geometria, fontes, ocorrências e variantes responsive.
- Preview original independente, navbar/footer/idioma intactos e scripts desativados; rotas admin servem apenas derivados e recursos, nunca o HTML bruto.
- Download passa a reutilizar os bytes públicos já recolhidos; conversões limitadas à recolha atual. Contrato editorial antigo mantido, com variante mobile adicional e referência ao arquivo.
- Comparação automática de pixels, geometria, linhas, estilos, altura, overflow e recortes por secção; screenshots lado a lado e diff. Animações raster normalizadas ao primeiro frame apenas para comparação; originais intactos.
- Estados editoriais em pastas state-N: detalhes/FAQ/accordion/carrossel/read-more reconhecidos; compras e formulários não executados. Captura adicional e comparação de cada estado.

Ensaios em tmp/download-audit-liviara, tmp/download-audit-liviara-v2 e tmp/download-audit-liviara-final. Os dois primeiros preservam a evidência das iterações. No Advertorial: zero pixels diferentes nas duas larguras, alturas 14614/16333, geometria sem desvios. Uma referência externa /public/img/check_input.svg responde 404; o arquivo permanece incompleto por essa falha, mesmo com comparação visual correta. Sales Page inicialmente apresentou diferenças apenas no círculo GIF da hero; causa identificada por recorte e frames diferentes. Correção: normalização simétrica ao primeiro frame, sem alterar os GIFs arquivados.

Regressão: testes novos de captura independente, CSS importado, asset SVG pequeno, FAQ, preview inerte e comparação; teste de conversão restrita e placeholder com geometria passaram. Suite total: 79 passaram, 2 falharam e 1 ignorado. Falha de Ads por corrida em carga desapareceu na repetição isolada (7/7); 15/15 testes Ads/download/conversão passaram em conjunto. Falha de browser da secção 4 preexistente: botão translate-site invisível. Não foi feita tradução real durante testes.

Resultado final: Advertorial 1440 px, 14614 px de altura; Advertorial 390 px, 16333 px; Sales 1440 px, 7747 px; Sales 390 px, 11538 px. Todas as quatro comparações têm changedPixels=0 e geometry=[]. Os seis estados cumulativos de FAQ da Sales Page em cada largura também têm changedPixels=0 e geometry=[]. Nenhuma região foi excluída. Congelamento ao primeiro frame dos dois GIFs foi aplicado simetricamente apenas à comparação, com originais preservados.

Arquivo Advertorial: 87 recursos identificados, 86 guardados e uma falha 404. Sales: 43 identificados, 42 guardados e a mesma falha. URL indisponível: https://www.mooinatuurlijk.com/public/img/check_input.svg. Não tem efeito visível nas capturas comparadas; não foi inventado um ficheiro substituto. Os manifests mantêm status=incomplete por transparência. A validação visual e a completude de recursos são estados separados na implementação atual.

Revisão isolada disponível em http://127.0.0.1:1005/ (scripts/serve-download-audit.mts). Pastas exatas e screenshots no relatório docs/download-audit-results-2026-12-15.md. Tests de captura, descoberta, fallback, conversões restritas e bloqueio das rotas brutas passaram (5/5); testes Ads/download/conversão passaram (15/15). Confirmada compilação TypeScript. Sem IA paga, publicação ou alterações ao funil.

Limites reutilizáveis: só interações editoriais reconhecidas e até 16 candidatos por vista, com truncagem registada; Shadow DOM, canvas e iframes visíveis são assinalados como componentes que exigem replay dedicado. A comparação inicial foi validada no concorrente Funnelish Liviara e em fixtures com CSS externo/imports e comportamento responsive/dinâmico. Não equivale a provar fidelidade em qualquer tema Shopify arbitrário. Erros de recursos, limites de scroll e componentes não suportados nunca devem ser escondidos como validação completa.

Fecho: teste integrado real de Download passou (sem IA): bytes reutilizados das duas navegações, inventário completo separado da seleção, conversão restrita e originais preservados. Teste de integração browser da secção 4 passou após corrigir o próprio teste para selecionar a aba 4 e o CTA visível. Nenhuma correção do layout da secção 4 foi alegada. Corrigida também a codificação UTF-8 no replay de DOM/CSS e separado CSS bruto do derivado, sem alteração do arquivo original. Servidor local recompilado/reiniciado. Revisão isolada em porta 1005, com estados FAQ acessíveis. Gitignore permite entregar apenas os três testes de regressão relevantes sem expor os restantes testes locais.

Para retomar em novos produtos: executar captura isolada; inspecionar manifest, blockedRequests, recursos em falta e componentes não suportados; abrir as duas previews e os estados; ler pixels/geometria/linhas/overflow; só depois rever manualmente o Download. POSTs editoriais precisam de classificação específica; a política de captura bloqueia métodos diferentes de GET/HEAD e regista-os. Não utilizar o sucesso de Liviara como aprovação de sites futuros sem comparação.
