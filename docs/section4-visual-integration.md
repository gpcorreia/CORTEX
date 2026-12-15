# Integração visual do Download com a secção 4

Investigação de 15 de dezembro de 2026. Evidência em `tmp/section4-visual-integration`. Trabalho isolado em `projects/liviara-test-nl-nl` dentro dessa pasta. O projeto original, Save, Publish e secção 5 não foram alterados. Não foram efetuadas traduções nem gerações de imagens pagas.

Este relatório distingue implementação, comparação automática e aprovação humana. O estado progressivo e os próximos passos estão em [section4-integration-progress.md](section4-integration-progress.md). Os resultados numéricos completos são os `comparison.json`, não uma declaração de igualdade baseada na primeira dobra.

**Atualização autorizada pelo utilizador:** a família/tamanho das fontes do concorrente deixaram de ser critérios de igualdade. O corpo editorial passa diretamente a Poppins, headlines26px/texto18px. A verificação continua sobre estrutura, componentes, ordem, agrupamentos, larguras, alinhamentos e espaçamentos; variações de fluxo causadas pela tipografia aprovada são identificadas. Capturas públicas brutas são preservadas, com uma projeção adicional da tipografia aprovada quando necessária à comparação de layout. O Download e os prompts de tradução não são alterados por esta regra.

## Percurso da informação e correções

| Passagem | Perda ou risco encontrado | Correção implementada |
| --- | --- | --- |
| `originalCapture.ts` → arquivo | CSSOM podia reescrever backgrounds com variáveis; encoding de folhas externas; estado vivo de formulários ausente do HTML | CSS original preservado, charset explícito, valores/seleções/checked serializados; recursos e originais mantidos |
| Arquivo → `funnelCapture.ts` | Contrato editorial antigo era uma representação parcial; caminho absoluto impedia transportar o projeto | `visualArchive`, DOM/CSS mobile e inventário completo disponíveis; referência relativa dentro do projeto e resolução na leitura |
| `translationContext.ts` → composição | Dependência de `page.json` e plano legado podia ignorar um Download completo | Arquivo completo tem prioridade; fallback para `visualCaptures`; plano legado não bloqueia a composição visual |
| `compositionPlan.ts` legado | Texto anterior ao primeiro agrupamento podia desaparecer; omissões eram acrescentadas no fim | Prefixos e ordem da captura preservados; arquivo visual não é reduzido a esta lista |
| Composição → DOM | Extração apenas de alguns parágrafos; imagens pequenas, texto direto em DIVs e atributos podiam desaparecer | DOM integral mantido, inventário completo de recursos, blocos extraídos do DOM completo, tradução de nós diretos sem spans novos |
| Desktop → mobile | Deduplicar variantes destruía as diferenças responsive | Dois DOMs independentes; IDs visuais e nomes de rádio separados; media query escolhe a variante |
| CSS → componentes | IDs Funnelish repetidos entre concorrente e Library causavam contaminação; imports aninhados deixavam de funcionar | Imports expandidos deterministicamente; estilos isolados por origem, viewport e instância de componente; limites explícitos de `@scope` |
| Raiz de componente → CSS isolado | Regras que nomeavam a raiz deixavam de corresponder, perdendo largura/max-width | Seletores da raiz convertidos em `:scope`, sem aumentar artificialmente a especificidade |
| Referência → catálogo | Copiar só o subtree perdia regras exteriores e fontes | Extração das regras CSSOM que correspondem aos elementos; variantes desktop/mobile; fontes usadas incluídas localmente, com nomes tratados sem distinção de maiúsculas/minúsculas |
| Fontes → browser | `font-family: Open Sans` podia existir enquanto o browser pintava Times New Roman | Font-face incluído e deduplicado fora de `@scope`; validado também com `CSS.getPlatformFontsForNode` |
| Template → hero | Recriar o título com HTML novo alterava espaços/negritos | Campos preenchidos nos spans/strong existentes; estrutura original da hero preservada |
| Tradução → renderização | Substituir innerHTML desfazia o peso definido nos strong do subtítulo | Regra de apresentação permanece fora do texto substituído; marcadores mantidos nos nós originais |
| Brand & Media → assets | Resultados antigos já não tinham vínculo exato depois de mudar o inventário Download | Proveniência `sourceUrls/sourceHash` congelada nas novas seleções; associação por URL/hash exatos; resultados sem vínculo preservados e assinalados |
| Preview → recursos | Cada pedido de imagem podia reconstruir todo o workflow | Asset controller lê diretamente o estado; cache de composição invalida com fontes, perfil, plano, biblioteca e implementação |
| FAQ → preview sem scripts | A resposta podia continuar cortada; estado aberto perdia a borda de 1 px | Disclosures nativos com expansão real; estado `[open]` recebe os estilos `.faq.active`, preservando a apresentação original |
| Download → estados | Perguntas sobre encomendas eram confundidas com botões de compra | Disclosures reconhecidos estruturalmente; teste com pergunta contendo `order`; formulários não são submetidos |

O código comum está em `visualComposition.ts` e `visualAdaptationPlan.ts`; não contém condições, nomes ou IDs do concorrente Liviara. O plano do ensaio é dado por produto, ligado aos SHA256 dos snapshots. Um plano de outro produto ou de capturas alteradas é rejeitado.

## Biblioteca e referências

Os seis URLs de `funnelish-library/auditoria-templates-louvidian/Templates/manifest.json` foram abertos pelo Playwright, capturados e reconstruídos antes de introduzir o concorrente. Foram preservadas revisões completas em `visual-reference`, incluindo recursos, CSS, screenshots, snapshots e estados.

Os JSONs existentes do editor foram consultados: `advertorial/{navbar,body}.json` e `sales-page/{navbar,body,FAQs_FOOTER}.json`. Os outros quatro templates não têm exports completos do editor nesta pasta; a referência estrutural disponível é o DOM público arquivado e os metadados. Não foi inventado um export do editor. `library-component-validation.json` identifica presença no DOM e vínculo aos IDs efetivamente exportados, incluindo casos em que só a row está no JSON e a section é um ancestral do DOM.

`visual-components.json` identifica navbar, footer, sidebar, hero, campos, componentes de benefício e variantes de apresentação. `visual-adaptation-components.json` contém apenas estruturas parametrizadas; copy e imagens da referência ficam no projeto de ensaio. A biblioteca original capturada continua separada das variantes de composição.

Referências manuais fornecidas:

- https://www.louvidian.com/liviara/advertorial
- https://www.louvidian.com/liviara/product

Os concorrentes são os URLs dos inputs guardados no ensaio; não foram substituídos por uma página presumida.

## Ensaios e comparação

Foram compilados cinco estágios separados: template, source, branding, translation e final. A tradução reutiliza cache e texto da referência manual já disponibilizada; nenhum teste efetua uma tradução real. A cópia isolada guarda oferta, perfil e plano próprios.

As capturas de referência e preview usam 1200×1000 e 390×844, DPR 1, zoom normal, mesma locale e esquema de cor, página inteira, fontes prontas e imagens carregadas. Recortes de 1000 px permitem verificar abaixo da primeira dobra. Imagens animadas são comparadas no primeiro frame apenas no browser do ensaio; os bytes das previews e dos originais permanecem intactos.

Evidência principal atual:

- `comparisons/iteration-4-1200`: antes das correções principais, cinco estágios × seis páginas × duas larguras.
- `comparisons/approved-typography-21`: seis finais e seis templates, desktop/mobile, com a regra Poppins26/18 autorizada.
- `comparisons/isolated-policy-22`: source e branding das duas páginas editoriais. Os restantes estágios compatíveis são reutilizados por igualdade SHA256 em `stage-capture-reuse.json`.
- `comparisons/faq-states-v8-1200`: cinco perguntas abertas cumulativamente em desktop/mobile, verificando a visibilidade real da resposta.
- `comparisons/server`: respostas do controller Express real, sem adaptador de IA disponível.

As comparações editoriais guardam dois pares: o público bruto em `raw-reference/side-by-side.png` e a mesma referência com **apenas** a tipografia aprovada em `side-by-side.png`. Não se apresenta esta projeção como uma nova publicação do site manual. Capturas, HTML e recursos originais permanecem preservados.

| Página | Correções verificadas | Resultado / validação humana restante |
| --- | --- | --- |
| Advertorial | Coluna editorial/sidebar, prefixos/ordem, variantes navbar, autor, parágrafos/negritos, imagens completas, CTAs, prova social, garantia90dias e comentários; CSS isolado | Geometria coincide com a referência em Poppins26/18:11157px desktop/12621px mobile. Inhalis foi substituído por Liviara no título de prova e copyright. Rever conteúdo/ativos e aprovar manualmente. |
| Sales Page | Hero existente e seus campos/spans; logo responsive; imagem hero original inteira; cincoUSPs; quatro benefícios reais; ingredientes/reviews/FAQ; padding de fronteira e componentes de largura inteira | Geometria coincide:6086px desktop/9859px mobile. Hero/navbar/footer mantêm estrutura do template. Rever copy e media e aprovar manualmente. |
| Checkout | Template integral, nomes autorizados, valores/seleção de formulário preservados, recursos completos |2454/3960px; rever os dados comerciais/formulário. A preview não submete encomendas. |
| Upsell Thank You | Template integral, nomes autorizados, Poppins disponível localmente |1070/914px; validar a oferta herdada do template, incluindo24,95€, antes de qualquer exportação futura. |
| Upsell Purchase | Template integral, nomes autorizados e grupos rádio separados entre os doisDOMs |1168/1012px. A substituição por um nome menor muda uma quebra de linha mobile e desloca preço/aviso21,59px; é consequência autorizada do conteúdo, não perda de componentes. Validar oferta herdada. |
| Thank You Page | Template integral preservado |1000/1038px; comparação sem diferenças de pixels nas duas larguras. Aprovação humana pendente. |

As outras quatro páginas não recebem composição editorial do concorrente. Os seus HTMLs são preservados com as substituições de nomes autorizadas. Diferenças tipográficas autorizadas, imagens e nomes diferentes não são usadas para esconder alterações de largura, alinhamento ou componentes. Os snapshots brutos guardam os estilos calculados reais e os aliases de isolamento de fontes.

## Verificação e limites explícitos

- **14 testes focados passaram**: Download, descoberta, botão normal da secção4 e composição visual. TypeScript passou. Foram verificados imports/CSS externo, doisDOMs, prefixos/ordem, campos diretos, FAQ visível/recortada, estilos de estados, portabilidade, factos aprovados, planos desatualizados e colisões de CSS/fontes/rádios.
- Poppins26/18 é carregada a partir do pacote local já instalado. Não depende dos URLs de fontes do concorrente, nem requer API paga. A comparação de fontes do concorrente foi dispensada pelo utilizador.
- Controller real atual: seis respostas, três blocos em cache, **zero chamadas pagas e zero recursos com erro**; estado `awaiting_review`.
- Execução ampla anterior:90testes,86passaram, três falhas em `ads-workflow.test.ts` com `Ads já está em execução`, umskip. Essas falhas da secção6 não foram corrigidas nesta tarefa. Não se apresenta a suíte global como verde.
- A pintura da palavraLand do SELECT nativo foi normalizada simetricamente após o carregamento de fontes; opções, valor e dimensões são preservados. Os scripts do concorrente não são introduzidos na preview. Não há máscara de pixels nesse controlo.
- Nove resultados Brand & Media antigos sem proveniência exata continuam preservados e assinalados. O ensaio usa assets compatíveis existentes e da referência manual fornecida; não associa resultados antigos por semelhança. Nenhuma geração de imagens ou tradução paga foi executada.
- Os JSONs do editor existentes cobrem Advertorial/Sales. Nos quatro restantes não há export completo nesta pasta; a referência estrutural é o DOM público arquivado. Não foi inventado um JSON do editor.
- A fidelidade visual da cópia isolada não equivale a uma compra testada ou publicação. **Aprovação humana pendente; sem Save, Publish ou secção5.**

## Retoma

Não voltar a executar `prepare-section4-isolated.mts`, pois reporia o perfil do ensaio. Usar `compile-section4-isolated.mts [estágios]`, servidor de revisão na porta 1006 e os scripts de comparação com um novo nome de ciclo. Nunca sobrescrever um ciclo anterior. Confirmar hashes dos HTMLs antes de reutilizar screenshots.

A cábula permanente está em [section4-visual-composition.md](../agents/references/section4-visual-composition.md). A distinção observação/intenção é obrigatória: não transformar uma omissão observada neste exemplo numa regra universal para todos os produtos.


## Entrega técnica — 2026-12-15

Verificação final do índice: 99 links acessíveis e hashes dos 30 HTMLs dos cinco estágios confirmados. Os 14 testes focados foram repetidos após a última implementação e passaram novamente. `review/delivery-verification.json` guarda os resultados.

Ocorrência herdada identificada: no Advertorial mobile, a referência manual e a preview têm ambos 37 px de excesso horizontal. A imagem do componente `el-94583` tem largura explícita de 463 px dentro de 350 px. Foi preservada para corresponder à referência fornecida; não é causada pela conversão tipográfica. A métrica está nos dois snapshots, sem máscara. Uma futura correção de responsive desta imagem deve ser tratada como alteração intencional da referência, não como erro de download ou perda de informação.

Regra do utilizador aplicada: Poppins, headlines 26 px, texto editorial 18 px. Comparação de fontes do concorrente dispensada. Ciclo `approved-typography-21`: 12 baselines de templates sem diferenças de pixels/geometria; 12 vistas finais sem erros de recursos. As dez aberturas de FAQ em `faq-states-v8-1200` têm respostas visíveis e alturas coincidentes. Controller real: seis respostas e zero chamadas pagas. Capturas públicas brutas preservadas e distinguidas das referências com tipografia autorizada. Índice: http://127.0.0.1:1006/review/preview.html. Estado `ready_for_manual_review`; aprovação humana pendente. Sem Save, Publish, secção 5 ou alterações ao projeto original. Ofertas herdadas dos quatro templates finais continuam sujeitas a validação comercial antes de exportar.
