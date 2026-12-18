# Download: resultado técnico e visual

## Resultado medido

Foi reconstruído o original do concorrente Liviara, preservando a marca Elurica, idioma, navbar, footer, hero, ordem e agrupamentos. Sem tradução, branding ou templates nossos. Projeto existente preservado; ensaios isolados em tmp.

| Página | Viewport | Altura original/local | Pixels diferentes (>16 por canal) | Desvios de geometria | Overflow |
|---|---|---|---:|---:|---:|
| Advertorial | 1440×1000 | 14614 / 14614 | 0 | 0 | 0 |
| Advertorial | 390×844 | 16333 / 16333 | 0 | 0 | 0 |
| Sales | 1440×1000 | 7747 / 7747 | 0 | 0 | 0 |
| Sales | 390×844 | 11538 / 11538 | 0 | 0 | 0 |

Foram também abertos os seis FAQs da Sales Page, em estados cumulativos, separadamente em desktop e mobile: 12 comparações adicionais, todas com zero pixels diferentes e zero desvios de geometria. Foram comparadas linhas, propriedades tipográficas e cores, além das posições/dimensões. Nenhuma região foi excluída.

Isto confirma fidelidade visual nas condições e estados ensaiados. Não significa identidade binária das imagens nem validação automática de qualquer site futuro. O limiar por canal é 16; o critério genérico de aceitação permite menos de 0,01% de pixels acima desse limiar, mas neste caso foram medidos zero.

## Evidência e abertura

Índice local: http://127.0.0.1:1005/ — previews, screenshots lado a lado, diferenças e estados FAQ. Só serve derivados inertes e recursos, nunca HTML bruto.

Advertorial: `tmp/download-audit-liviara-final/advertorial/2026-12-14T23-56-50-605Z/`.

Sales: `tmp/download-audit-liviara-final/content/2026-12-14T23-58-43-590Z/`.

Em cada pasta desktop/mobile:
- original.png: captura browser do original, com normalização de animações documentada;
- local.png: captura browser da reconstrução local;
- side-by-side.png: original à esquerda e local à direita;
- diff.png: pixels diferentes assinalados a vermelho;
- comparison.json: métricas e causas por elemento;
- sections/: recortes de secções semânticas e tiras de 1000 px;
- state-N/: estado editorial adicional, com os mesmos artefactos de comparação.

## Causas corrigidas

1. Bloqueio de fontes: removido; fontes públicas carregadas e arquivadas. document.fonts.ready e decode das imagens fazem parte da prontidão.
2. Contexto partilhado: navegações/contextos independentes por viewport, escala 1 e mesmas condições de browser.
3. CSS perdido: arquivo externo/interno/imports, ordem e CSSOM; original preservado e derivado com URLs locais. Estilos computados e pseudo-elementos guardados para diagnóstico. A preview original usa as regras responsive originais e não fixa indiscriminadamente larguras/alturas.
4. Sanitização destrutiva: recebido.html/rendered.html são arquivados antes; preview.html é derivado, sem execução de scripts ou formulários. Navbar/footer são preservados na preview original e continuam a ser substituídos apenas na composição final dos templates.
5. Inventário incompleto: ocorrências pequenas, SVGs, ícones, avatars, fontes, fundos e variantes preservadas; deduplicação de bytes não apaga ocorrências. Seleção editável continua separada.
6. Downloads repetidos sem sessão: recolha visual reutiliza respostas carregadas e o contexto de pedidos; Brand & Media recebe os bytes arquivados quando disponíveis.
7. Conversão que percorria projetos antigos: Download passa uma lista explícita de ficheiros novos; testes confirmam que brand, generator e ads prévios não são alterados.
8. Falsos desvios de GIF: identificados no círculo da hero por recorte. O primeiro frame é usado simetricamente nas duas capturas; animações completas e DOM original ficam intactos no arquivo. CSS/Web Animations são normalizadas para screenshot. Não há máscaras para esconder diferenças.
9. Aprovação sem prova: o estado guarda relatório visual e falhas de recursos; o monitor permite abrir a reconstrução antes da aprovação manual.

## Recurso externo inacessível

https://www.mooinatuurlijk.com/public/img/check_input.svg responde HTTP 404. Evidência em resources/error no manifest de ambas as páginas. É uma referência declarada pelo site que não produziu diferenças nas vistas ensaiadas. Não foi inventado um ícone. Advertorial: 87 recursos identificados, 86 guardados; Sales: 43 identificados, 42 guardados. Os manifests mantêm status=incomplete por causa do 404, embora as comparações visuais passem.

## Estrutura para futuras recolhas

projects/<produto>/funil/original-captures/competitor-N/<página>/<revisão>/

Contém manifest.json, resources/, original-css/, desktop/ e mobile/. Os subdiretórios de viewport incluem o HTML recebido, DOM bruto, DOM normalizado para comparação, inventário hierárquico e geometria, CSS/estilos/fontes, previews e screenshots. Estados editoriais não substituem o inicial.

O contrato legado funil/copy/competitor-N/{advertorial,content}/{page.json,page.html,styles.css} mantém-se. Capturas novas acrescentam responsive.mobileHtml/mobileCss e visualArchive para a secção 4 consultar a variante e referência. Não houve migração automática ou reaprovação dos produtos existentes.

## Testes e limites

Passaram testes de navegação independente/DOM mobile, CSS externo e importado, SVG pequeno, FAQ e comparação, preview sem scripts, placeholder inacessível, conversão restrita e rotas que recusam HTML bruto. Os testes Ads/download/conversão passaram 15/15; captura/descoberta/segurança passaram 5/5. Na suíte completa, 79 passaram, 2 falharam e 1 foi ignorado: uma corrida no teste Ads sob carga (repetição isolada passou) e a falha preexistente de browser da secção 4, botão de tradução invisível. Não foram consumidos créditos de tradução ou geração.

A implementação reconhece interações editoriais comuns e tem limite de 16 candidatos por vista, com truncagem registada. Shadow DOM, canvas e iframes visíveis que não possam ser reproduzidos são assinalados, em vez de aprovados silenciosamente. A evidência real desta entrega é do concorrente Funnelish; fixtures cobrem CSS externo/imports e comportamento responsive/dinâmico reutilizável em Shopify. Um tema Shopify arbitrário ainda precisa da própria comparação real.

A captura permite apenas pedidos GET/HEAD e bloqueia tracking identificado; métodos restantes ficam registados em blockedRequests. Um site que carregue conteúdo editorial por POST precisa de classificação específica desse endpoint antes de o permitir, sem autorizar submissões comerciais. Não se pode concluir completude editorial de um componente apenas porque o estado inicial coincide sob a mesma política de rede.

Verificações finais adicionais: o teste completo de integração Download, com browser real e sem IA, passou; confirmou que o media editável reutiliza os bytes das duas navegações e que o SVG pequeno permanece no inventário visual. O teste de browser da secção 4 também passou após corrigir os seletores do próprio teste para abrir a aba 4 e clicar no CTA visível, em vez de variantes ocultas. Isto confirma o contrato de integração e os links das seis páginas, não resolve nem aprova o layout da secção 4.

Outra correção encontrada na regressão: o DOM serializado e CSS derivado são explicitamente UTF-8; CSS acessível via CSSOM preserva a interpretação original dos caracteres. Os bytes CSS originais e o derivado local são ficheiros distintos, sem substituir a evidência original.

Não foram executados Save, Publish, transferência JSON/HTML para Funnelish, nem publicações Meta. O trabalho da secção 4 não é dado como resolvido por esta entrega.

Fontes técnicas oficiais e estado de investigação: download-investigation.md.
