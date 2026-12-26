# Lições e regras de construção dos funis

Este ficheiro é a referência de trabalho para as secções 4 e 5. O servidor envia só as regras ativas relevantes nas chamadas de leitura, adaptação e revisão que já existem. O histórico serve de evidência e conserva os motivos das decisões. A cábula ativa consolida as decisões vigentes. A revisão de 2026-12-22 dá prioridade à aprendizagem mais recente sobre o mesmo assunto e âmbito, e assinala abaixo as orientações substituídas. Continuam a aplicar-se as instruções atuais do utilizador e os contratos de tradução, branding e Funnelish.

## Cábula ativa para novos produtos

### Secções 3 e 4: fotografia de produto com nome hero (Towella, 2026-12-25)

- **Regra geral:** o nome do ficheiro ou URL não prova que existe um hero completo. A mesma chamada de classificação visual marca `hero=true` apenas numa composição com pessoa, preocupação pertinente, produto e inserts. Só essa evidência numa imagem selecionada, ou um hero gerado e concluído pelo workflow, pode dispensar a criação. Código: `hasVerifiedHero` em `backend/services/branding.ts`, propagação em `mediaTriage.ts` e `workflowAutomation.ts`; regressão: `tests/hero-detection.test.ts`.
- **Decisão do caso:** `plushira-hero.webp` mostrava apenas as oito toalhas sobre branco. Criar um hero Towella com a pessoa já presente nas fotografias, conjunto de 4 pequenas + 2 médias + 2 grandes, e visualização da textura; preservar o original, bundles e drafts externos.
- **Hipótese:** nenhuma; a causa foi confirmada na condição que usava o nome da URL.

### Secção 4: campos transplantados, comparação por linhas e capturas (Towella, 2026-12-24)

- **Regra geral — tradução:** ao transplantar um testemunho, preservar o tipo de marcador do bloco, incluindo texto direto (`fillFromBlock` em `visualComposition.ts`). A interface do template entra na mesma fila de tradução quando a locale não é neerlandesa; campos já marcados mantêm o cache. Preços formatados são dados comerciais e ficam fora dessa tradução. A limpeza de marca repetida só atua depois do separador do título, nunca no campo da marca. Regressões em `tests/visual-composition.test.ts` cobrem texto direto, UI, espaços inseparáveis em preços e marca no hero.
- **Regra geral — composição:** comparações com linhas repetidas de texto/ícones também usam o `comparison-table`, com as mesmas três a oito linhas da origem quando cabem. As datas e indicações de comprador verificado dos comentários mantêm-se, mesmo quando o leitor as deixou fora do corpo do testemunho. Proteção em `libraryAdaptation.ts`; regressões de linhas e metadados em `tests/library-adaptation.test.ts`.
- **Regra geral — sidebar:** remover a sidebar do concorrente também liberta a respetiva coluna no grid de origem, quando sobra apenas o artigo. A recomendação de especialistas de exemplo da nossa sidebar fica oculta sem um campo ligado à origem. Proteções `pruneMappedSource` e `hideUnprovenSidebarRecommendation` em `visualComposition.ts`, com regressões em `tests/visual-composition.test.ts`. Neste caso, o artigo passou de cerca de 490 px para 817,5 px no desktop de 1200 px, mantendo a sidebar autorizada do template.
- **Regra geral — secções excluídas:** um pequeno ícone sem item próprio, imediatamente antes de texto excluído, acompanha essa secção; não fica isolado entre conteúdo retido e o rodapé. Preservar fotografias e conteúdo de secções mantidas. Proteção em `MappedView.cut` (`pageMap.ts`) e regressão em `tests/page-map-text.test.ts`.
- **Regra geral — verificação:** imagens com `decoding="async"` precisam de descodificação e pintura antes de capturar cada segmento de uma página alta. A espera tem de funcionar com scripts da página desativados; não depender de callbacks de `requestAnimationFrame`. Proteção em `pageVerification.ts`, versão de captura 4; regressão com imagem num segmento intermédio e scripts desativados em `tests/page-verification-browser.test.ts`.
- **Decisão deste caso:** os 222 blocos anteriores foram reutilizados. Foram traduzidos apenas os campos que tinham ficado fora da sessão e corrigidas seis imagens com proveniência exata: duas features, a infografia e três imagens de garantia, aplicando os 90 dias já aprovados. Originais, bundles r3 e resultados anteriores preservados. Evidência em `projects/towels-nb-no/run/translation-repair/`.

### Secção 4: contrato estrito do leitor de páginas (Towella, 2026-12-24)

- **Regra geral:** no schema de saída estruturada, cada objeto com `additionalProperties: false` tem de listar em `required` todos os campos de `properties`. Campos sem informação usam os valores vazios já previstos pelo contrato; não se inventam avaliações.
- **Decisão deste caso:** `rating` e `reviewCount` das secções já existiam no contrato do leitor, mas faltavam na lista `required`. Corrigido em `agents/references/page-map.schema.json`, sem alterar a prompt de tradução ou o conteúdo das páginas.
- **Regressão:** `tests/page-reader-review-proof.test.ts` percorre o schema inteiro e verifica o contrato estrito, além da validação existente das avaliações lidas nas imagens.

### Secções 4 e 5: "data de hoje" do concorrente congelada na captura (Ear Cleaner / Aurelo, 2026-12-24)

- **Sintoma:** a verificação chumbou o Advertorial: "50% korting … maar alleen tot en met 22 december 2026!", um prazo já passado no dia da revisão.
- **Causa:** no concorrente, a data é preenchida por um script com o dia da visita (`<a class="date-aujourd-hui">`). Os scripts do concorrente não se recolhem, e a captura congelou o dia do download (22/12).
- **Decisão do utilizador (regra geral):** data dinâmica, como no concorrente.
- **Regra aplicada em código:** `backend/services/dynamicDate.ts`.
  - **Deteção, depois da tradução:** o dia da captura, ±1 dia, escrito na língua da página (com e sem ano), ou o texto de um elemento com classe de "data de hoje".
  - **Script nosso:** acrescentado ao fim da página aprovada (`siteTranslation.ts`). Troca esse texto pela data de cada visita. O texto continua a ser o do concorrente traduzido, e as outras datas (comentários, copyright) não mudam.
  - **Secção 5:** o leitor de layout lê a página sem o script (`withoutDynamicDate`), por isso o Funnelish guarda o texto congelado. O script vai para um bloco de código (`pageScript` em `convertPage`), onde o Funnelish o corre, como os scripts do template.
- **Regressão:** `tests/dynamic-date.test.ts` cobre a deteção, a execução no browser, o comentário com data intacto e o bloco de código na conversão.

### Secção 4: faixa de imprensa ilegível (Ear Cleaner / Aurelo, 2026-12-24)

- **Sintoma:** os quatro logótipos de "Gezien in" saíram minúsculos.
- **Causa:** a prova de imprensa antes das features fixava cada imagem em 140 px. Aqui, uma só imagem era a faixa inteira dos quatro logótipos (1170 px no concorrente).
- **Regra geral aplicada em código:** uma imagem de imprensa mantém a largura com que o concorrente a mostrava, limitada a 100%. Os 140 px ficam só quando falta essa geometria (`pressImageStyle` em `visualComposition.ts`).
- **Regressão:** `tests/visual-composition.test.ts` ("a press image keeps the competitor's displayed width…").
- **Nota:** a mesma página tinha passado na revisão anterior. O agente não assinala sempre os mesmos defeitos, por isso quando aparece um novo convém confirmar no DOM antes de o descartar.

### Secção 4: tabela de comparação vai SEMPRE para o nosso `comparison-table` (Ear Cleaner / Aurelo, 2026-12-23)

- **Regra do utilizador (repetida, regra geral):** quando a página do concorrente tem uma tabela de comparação, usa-se o template da nossa livraria (`funnelish-library/components/comparison-table`). Substitui a frase da lição 55 sobre não perder colunas: uma comparação com várias alternativas não fica numa tabela genérica.
- **Sintoma:** a Sales Page do Aurelo saiu com uma tabela genérica de 4 colunas (Aurelo, "Andere merken", "Andere oplossingen", com os ícones do concorrente) em vez do nosso componente.
- **Causa:** nas páginas com mapa semântico (`page-map.json`), `adaptLibraryComponents` não corre. A comparação era tratada só por `adaptMappedCommerce`, que construía sempre a tabela genérica `data-mapped-comparison`.
- **Decisão do utilizador sobre várias alternativas:** um só cartão de alternativas, com os nomes de todas separados por " / " ("Andere merken / Andere oplossingen") e ✗ em todas as linhas; o cartão do produto leva ✓ em todas. Os ✓ que o concorrente dava a uma alternativa passam a ✗, tal como o ⚠ parcial. Na revisão, isto **não** é um defeito.
- **Regra aplicada em código:** `libraryComparison` em `backend/services/libraryAdaptation.ts`. O título e o subtítulo seguem a ordem da página. As linhas mantêm os marcadores de tradução e não se trazem ícones nem logótipo do concorrente. `finishComparison` (`visualComposition.ts`) passa a correr também nas páginas com mapa: espelha as linhas, aplica a cor da marca e põe a fotografia master. A tabela genérica fica só como recurso quando o componente não cabe: menos de 3 ou mais de 8 linhas, ou coluna do produto por identificar.
- **Alinhamento:** o `comparison-table` tem `text-align: left` próprio na raiz. O contentor centrado do concorrente centrava, no desktop, só as linhas com quebra. Não basta deixar de copiar o estilo herdado, porque o CSS herda de qualquer forma. O cabeçalho e as linhas no telemóvel continuam centrados pelo próprio template.
- **Regressão:** `tests/library-adaptation.test.ts` ("mapped comparison with several alternatives goes into OUR comparison-table…").

### Secção 5: Checkout correto chumbado pela verificação de texto (Ear Cleaner / Aurelo, 2026-12-23)

- **Sintoma:** "Páginas gravadas, mas a verificação encontrou diferenças em: Checkout" com "texto aprovado presente na pré-visualização: 94.2%". O workflow ficou em falha com o checkout certo.
- **Causa:** a verificação comparava todas as palavras visíveis da página aprovada local com a pré-visualização do Funnelish. No checkout, a lista de pacotes (`product-list`) e o resumo da encomenda (`order-summary`) são desenhados pelo Funnelish a partir dos produtos do passo (1x €29,95 · 3x €39,95 · 5x €54,95), enquanto a página local mantém as ofertas de exemplo do template (72%, €16,65, "Priority Shipping"). Todas as palavras "em falta" eram desses exemplos.
- **Regra aplicada em código:** `VISIBLE_TEXT` (`backend/services/funnelishSave.ts`) ignora `product-list` e `order-summary` nas duas páginas. Os produtos são enviados e confirmados à parte em `funnelishProducts.ts`. O resto do texto continua a exigir ≥95%. Medido: 94,2% → 100%.
- **Regressão:** `tests/funnelish-convert.test.ts` ("section 5 text check ignores the Funnelish package list…").
- **Antes de mexer no conversor por uma falha de verificação:** listar primeiro as palavras em falta. Se forem preços, percentagens ou envio, o problema está na comparação e não na página.

### Secção 5: textos publicados como "custom HTML" num concorrente Funnelish (Ear Cleaner / Aurelo, 2026-12-23)

- **Sintoma:** no editor do Funnelish, a primeira feature da Sales Page saiu nativa e as seguintes saíram como blocos "Your custom HTML will be rendered here". O relatório da gravação tinha 32 avisos "bloco sem tipo nativo convertido em código". O Organizer, com um site quase igual, tinha saído bem na véspera.
- **Causa:** os dois concorrentes são páginas Funnelish, mas de versões diferentes do editor. O template e o concorrente do Organizer aninham cada texto como `element-wrapper › .el-N › .paragraph`; o do Ear Cleaner como `element-wrapper › .paragraph.el-N`, sem o nível do meio. O leitor de layout (`EXTRACT_LAYOUT` em `backend/services/funnelishLayout.ts`) só procurava `.paragraph`/`.headline`/`.container` um nível abaixo do primeiro filho, classificou esses textos como `unknown` e o conversor publicou-os como código.
- **Regra geral aplicada em código:** um elemento de texto ou contentor reconhece-se pela classe do próprio filho do wrapper ou do neto (`paragraph`, `headline`, `container`), qualquer que seja a profundidade usada pela versão do editor. Visualmente igual não quer dizer estrutura igual: nunca depender de um único nível de aninhamento.
- **Medido na página aprovada:** blocos `unknown` 32 → 0 (parágrafos 25 → 54, títulos 17 → 20). O Organizer dá o mesmo resultado antes e depois.
- **Regressão:** `tests/funnelish-convert.test.ts` ("Funnelish texts are native in both editor nestings…") cobre as duas formas.
- **Sinal a vigiar:** qualquer aviso "bloco sem tipo nativo convertido em código" num texto simples (sem imagem, tabela ou formulário) indica outra estrutura por reconhecer. Não aceitar a gravação sem o ver. O `funnelishLayout.ts` faz parte da impressão da conversão (`conversionFingerprint`), por isso a próxima execução da secção 5 volta a converter e gravar a página.

### Correção de geração: rótulos e cápsulas de métricas (2026-12-23)

- **Caso Aurelo:** a verificação recusou corretamente o master com texto francês usado na sidebar, apesar de as restantes fotografias estarem localizadas. Foi criada uma revisão neerlandesa do mesmo master, preservando a geometria, as três unidades e o original. Aprovar as outras imagens não comprova o idioma de todas as ocorrências do produto.
- **Regra geral aplicada em código:** ocultar uma métrica de exemplo sem proveniência inclui a sua cápsula decorativa quando só resta o ícone associado. Não esconder a navbar, o logo, links, imagens ou texto de outros componentes. `hideTemplateViewCounters` percorre a estrutura pelo conteúdo remanescente, sem IDs do concorrente nem profundidade fixa.
- **Regressão:** `tests/template-view-counters.test.ts` cobre diferentes agrupamentos, métricas repartidas em parágrafos, proteção dos links e do logo e preservação do conteúdo editorial. Registos, master localizado e evidência da retoma em `projects/ear-cleaner-nl-nl/run/generation-repair-2026-12-23/`. A retoma reutiliza a tradução e limita a IA à revisão final.
- **Resumo de avaliações em imagem:** uma nota/contagem impressa num asset não aparece nos blocos de texto. `adaptMappedReviews` preserva os assets de resumo anteriores aos cartões, deduplicando a mesma imagem entre ocorrências, sem confundir fotografias de clientes nem copiar números do template. A regressão em `tests/library-adaptation.test.ts` confirma a presença da imagem e a associação das fotografias aos respetivos cartões.
- **Legibilidade da prova:** uma faixa de avaliações com muito espaço transparente pode estar presente e continuar ilegível. O leitor de páginas pode guardar `rating` e `reviewCount` da secção, incluindo a leitura visual do asset original. Com ambos comprovados, a Library apresenta texto nativo a 18 px; sem esses dados conserva a imagem. `tests/page-reader-review-proof.test.ts` valida a passagem desses valores e rejeita formatos inválidos ou números sem texto/imagem de origem. Não inferir números da template nem confundir presença no DOM com legibilidade.

### Ads: continuidade dos rostos com o funil (2026-12-22)

- **Regra geral pedida pelo utilizador:** qualquer rosto identificável num criativo deve pertencer a uma pessoa já presente nas imagens do respetivo funil. Preservar a identidade através da fotografia original como referência de edição; não basta gerar alguém parecido. Esta regra substitui a preservação automática das pessoas do anúncio concorrente. Não alterar o funil para justificar uma cara nova.
- **Implementação:** `ads.service.ts` recolhe os assets locais efetivamente referenciados pelas páginas traduzidas, entrega fotografias completas e folhas de contacto ao agente existente e inclui os hashes no contexto da cache. O agente escolhe as identidades de acordo com `ads-generation.md` e o eventual `ads/creative-brief.md`. Sem referência utilizável, compor sem rostos identificáveis.
- **Validação:** `tests/ads-workflow.test.ts` verifica referências usadas versus não usadas, imagens em estruturas aninhadas/CSS, entrega ao gerador, alteração do hash quando muda a fotografia e proteção contra referências fora do projeto. A identidade facial final exige revisão visual; estes testes não demonstram por si só semelhança de uma imagem ainda por gerar.
- **Decisão do Organizo:** manter seis ângulos longos, adaptar o kit digital do concorrente à pasta física e usar a mulher do hero/advertorial nas cenas pessoais, incluindo o funeral cinematográfico. Brief e originais preservados em `projects/organizer-nl-nl/ads/`.

<!-- funnel-rules:shared -->
- Resolver divergências pela decisão mais recente sobre o mesmo tema e âmbito, respeitando as instruções atuais do utilizador. Usar a data e a sequência da decisão. Um arquivo colocado no fim do ficheiro pode ser mais antigo. Uma escolha específica de um produto vale para esse produto; só uma aprendizagem explicitamente geral altera a regra dos seguintes. Uma intenção por demonstrar fica como hipótese.
- A origem editorial é a captura do concorrente deste produto. Preservar ordem, tom, conteúdo, relações entre texto e imagens e associação entre as duas páginas. Usar os parâmetros autorizados para factos comerciais. Não importar testemunhos, nomes, métricas, garantias, preços ou escassez de exemplos anteriores.
- Usar o enquadramento do nosso template. Preservar navbar, hero, sidebar, footer, estrutura e ações dos componentes estáticos. Checkout, upsells e confirmação usam os templates existentes e as substituições previstas. Pacotes e ações de compra usam o destino nativo. O conteúdo editorial fica em Poppins, 26 px nos títulos e 18 px no texto. Aplicar a cor autorizada do produto nos componentes previstos. Os tamanhos editoriais aplicam-se ao corpo; ações compactas, navegação e campos estáticos conservam a tipografia de UI.
- Ler significado e geometria em desktop e mobile. IDs e classes da origem servem de evidência do caso, nunca de pré-condição para reutilizar uma regra. Uma revisão manual mostra o que mudou num produto. Só promover a regra que também se aplica a estruturas diferentes.
- Os parâmetros comerciais e as escolhas aprovadas do produto prevalecem sobre preços, packs, ofertas, contactos e exemplos do concorrente ou do template. Aplicar a garantia aprovada, com 90 dias como política atual quando falta uma indicação explícita aprovada. Preservar durações de tratamento, entrega e utilização. Métricas e stock precisam de proveniência deste produto; um número de exemplo fica oculto quando falta a fonte.
- Uma tabela de comparação (produto contra uma ou mais alternativas, com ✓/✗ ou ícones) vai sempre para o `comparison-table` da Library. Leva o título e o subtítulo da origem e as linhas da origem. As alternativas ficam num só cartão, com os nomes de todas separados por " / " e ✗ em todas as linhas, e o cartão do produto leva ✓. Juntar as alternativas e trocar os ✓ delas por ✗ é decisão do utilizador (2026-12-23), não um defeito a assinalar. A tabela genérica só fica quando o componente não comporta as linhas (menos de 3 ou mais de 8).
- Uma data igual ao dia da captura, ou num elemento de "data de hoje", é a data do dia que o concorrente mostra por script. O nosso script (`dynamicDate.ts`) mostra a data de cada visita. Uma data assim não é um prazo terminado.
<!-- /funnel-rules:shared -->

### Leitura da origem

<!-- funnel-rules:reading -->
- Separar a abertura da Sales Page do primeiro benefício mesmo quando partilham um container. Identificar promessa, benefícios, preço, prova, fotografia e CTA pelos seus papéis. Agrupar título e descrição de cada USP. Uma etiqueta promocional ou legenda não é um benefício.
- Distinguir título, prova acima do título, corpo, passos, legenda, CTA e oferta final. Uma FAQ e uma menção a encomendar no texto não são CTAs. Registar todos os comentários, fotografias associadas e perguntas com as suas respostas. Estados fechados ou exclusivos de um viewport podem conter conteúdo real.
- Identificar o que é comum aos dois viewports e o que pertence apenas a um deles. Cada variante só é exigida onde a origem a apresenta. Preservar todas as FAQs e comentários, incluindo os que excedem a capacidade inicial de um componente.
- Localizar cada pessoa consistentemente entre páginas e assinaturas. Distinguir os contactos do concorrente do conteúdo editorial e os seletores de packs do conteúdo de oferta. Ao ter dúvida entre preservar um bloco editorial e descartá-lo, preservar e indicar a dúvida. Localizar referências comerciais ao mercado; conservar identidades legais, locais de estudos, acontecimentos históricos e origens factuais. Uma estatística estrangeira mantém a atribuição à sua fonte.
<!-- /funnel-rules:reading -->

### Adaptação e composição

<!-- funnel-rules:composition -->
- Ao usar o componente autorizado de reviews da Library com mais de três cartões, reutilizar o carrossel existente e limitar a largura do track ao componente. Preservar todos os cartões e as associações entre texto e foto. A grelha, lista ou outro carrossel autorizado seguem o mapa e a referência validada do caso. A quantidade de comentários por si só não decide o desenho de outras secções.
- Ao promover benefícios para os slots do template, conservar a posição relativa dos blocos de imprensa, prova e conteúdo que os precedem. Usar a marca uma única vez no título composto. Manter as menções legítimas no corpo.
- Usar um componente da Library quando representa o grupo completo. Conservar a secção de origem quando a capacidade ou o desenho do componente faria desaparecer conteúdo. Manter a prova num campo próprio, frases inline com ênfase intactas, passos agrupados e comentários com o texto e a foto certos. Preencher bandeiras de mercado pelo contrato existente.
- Fora das comparações (que vão para o `comparison-table`), conservar tabelas como uma unidade, com cabeçalhos, linhas, células, ícones e relações entre colunas. Remover cadeias de containers vazios gerados pelo compositor sem eliminar espaçadores explícitos, imagens de fundo, colunas ocupadas ou nós estáticos. Associar estilos mobile pela identidade inequívoca do conteúdo. Um grupo ambíguo não recebe o estilo do vizinho.
- Usar media com proveniência exata e manter a ligação ao bloco correto. Uma escolha explícita do hero tem prioridade, seguida pelo hero gerado e pela edição da origem. Preservar o GIF e o seu movimento. Quando se cria um hero com fundo fotográfico, mostrar a pessoa e a preocupação real do produto. Guardar os originais e aplicar o orçamento de compressão existente.
- Isolar estilos concorrentes do template e de outras instâncias da Library. Conservar bordas, hierarquia e estados dos componentes após a tradução. Manter o espaçamento mobile previsto e atribuir cada padding ou margem à fronteira que o produz. Uma largura capturada em píxeis não representa a largura de todos os ecrãs. Preservar as colunas da origem quando legíveis. Ajustes de texto conservam significado e factos. Uma troca de disposição exige evidência de adequação ao componente autorizado. Não impor uma profundidade fixa ou uma quantidade global de rows.
- Aplicar uma correção a todas as ocorrências do bloco em cada viewport. As ações de comentários preservam rótulos, tempos, ícones e espaçamento legíveis. Um vídeo usa o GIF correspondente pela proveniência, incluindo backups após mover a seleção. A capa do vídeo não comprova animação.
<!-- /funnel-rules:composition -->

### Revisão antes de aprovar

<!-- funnel-rules:review -->
- Confirmar cada secção mantida no mapa, CTA final, FAQ, comentário e imagem associada. Confirmar a promessa, o hero selecionado e o movimento dos GIFs. Uma imagem carregada ou a mesma contagem de blocos não comprova identidade. Procurar fotos trocadas, exemplos do template que escaparam, botões duplicados e caixas vazias.
- Procurar perdas de destaque, ordem, colunas, resultados gráficos, margens, legibilidade e estados fechados. A adaptação para os nossos componentes e para Poppins é deliberada. Assinalar diferenças de conteúdo ou layout comprovadas pelas capturas e pelo DOM. Rever só a informação visual necessária e não pedir novamente tradução ou imagens já concluídas. Nas retomas, comparar as diferenças com a revisão anterior e as capturas atuais. Reutilizar apenas verificações cujos ficheiros e regras aplicáveis continuam compatíveis.
- Guardar evidência desktop e mobile e fixar a revisão exata em comparações no Funnelish. Verificar no browser o início, meio e fim de páginas altas com capturas por segmentos quando necessário. No Funnelish, confirmar os componentes editáveis, os destinos dos CTAs e a identidade do hero aprovado. Manter rascunhos existentes que tenham sido editados manualmente.
- Imagens pendentes em Brand & Media podem coexistir com a tradução de texto. Erros comprovados de conteúdo, recursos ou layout impedem a aprovação final até correção. Retomas com IA são limitadas a duas por passo; limites de subscrição aguardam a hora indicada. Uma falha repetida requer diagnóstico e uma correção concreta antes de gastar outra execução.
<!-- /funnel-rules:review -->

### Onde as regras são aplicadas

| Proteção | Código e regressão |
| --- | --- |
| Mapa semântico, hero e cobertura das secções | `pageReader.ts`, `pageMap.ts`, `visualComposition.ts`, `pageVerification.ts` · `page-map-text`, `visual-composition` e `page-verification` |
| Comentários, tabelas, mobile e componentes estáticos | `libraryAdaptation.ts`, `funnelishLayout.ts`, `funnelishConvert.ts` · `library-adaptation`, `funnelish-library`, `funnelish-viewport` e `funnelish-convert` |
| Hero aprovado, capturas por revisão, páginas altas e checkout | `funnelishConvert.ts`, `funnelishSave.ts`, `pageVerification.ts`, `funnelishProducts.ts` · `funnelish-convert`, `page-verification-browser` e `funnelish-products` |

Registar aqui as correções futuras. Uma regra geral vai para a cábula ativa com proteção em código e regressão ou com indicação de que precisa de revisão humana. Um valor, desenho ou decisão específico do produto fica no histórico como exemplo. Uma intenção não comprovada fica marcada como hipótese. Os ficheiros de projeto, os exemplos do planeador e os relatórios guardam evidência, não uma segunda cábula de regras.

## Precedência e orientações substituídas

Revisão consolidada em 2026-12-22 após a lição 52. As entradas numeradas conservam o diagnóstico e o estado observado à data. A aplicação atual de cada tema é a que segue na cábula ativa. Se uma aprendizagem posterior a esta revisão mudar a regra geral, atualizar a cábula e esta tabela no mesmo trabalho.

| Tema | Orientação antiga ou ambiguidade | Decisão vigente e fundamento mais recente |
| --- | --- | --- |
| Garantia | Lições 40 e 46 repunham o prazo do concorrente | Lição 52. Garantia aprovada e política de 90 dias da referência de execução; durações de utilização e entrega preservadas |
| Reviews e carrosséis | Lição 19 exigia um HTML específico; a regra de mais de três cartões podia parecer universal | Lições 49 e 52. Usar o componente autorizado adequado ao caso; o carrossel existente é o comportamento do componente reviews com muitos cartões |
| Grelhas mobile | Lição 8 podia ser lida como ordem para empilhar todas as colunas | Lição 52. Conservar a disposição legível; as duas colunas do quadro deste produto foram mantidas com texto equivalente mais curto |
| Containers e rows | Lições 1 e 26 sugeriam uma profundidade ou contagem fixa | Lições 40, 44 e 49. Interpretar a estrutura e os grupos semânticos, preservar todos os filhos necessários e converter para os componentes autorizados |
| Capacidade dos componentes | Lições 9 e 10 admitiam perda de títulos, avaliações parciais ou outros detalhes; o exemplo antigo tinha cinco FAQs | Lições 40, 49 e 52. Preservar todas as perguntas, respostas, provas e relações; usar outro componente autorizado ou conservar a origem quando necessário |
| Localização factual | O arquivo de 2026-12-17 mandava mudar todos os países e instituições | Lição 52 e referência de execução. Localização comercial consistente, mantendo estatísticas atribuídas, locais de estudos e identidades legais |
| USPs | Lição 14 impunha uma quinta garantia mesmo quando substituía um benefício | Lição 37. Conservar o quinto benefício real; usar a garantia no slot previsto quando faltam benefícios, respeitando o componente |
| Cor da marca | Lição 19 usava sempre a cor do concorrente | Lições 37, 50 e 52. Cor aprovada para o produto, incluindo a escolha explícita do utilizador |
| GIF e fotografia de capa | Recuperações antigas podiam apresentar um frame parado | Lições 40, 47 e 52. Resultado animado conserva movimento; capa ou primeiro frame não equivalem ao GIF concluído |
| Campos de exemplo | Lição 25 admitia conservar uma frase de avaliações do template sem fonte | Lições 49 e 52. Dados aprovados ou provenientes deste produto; ocultar o exemplo quando falta a fonte |
| Bloqueios e retomas | O arquivo dizia que notas nunca bloqueavam; outra passagem podia sugerir repetir até funcionar | Lições 34, 40, 51 e 52. Pendências de media permitem traduzir; erros finais comprovados bloqueiam aprovação; retomas limitadas e diagnóstico antes de repetir |

### Como acrescentar a próxima aprendizagem

1. Identificar o tema e comparar com a cábula e a tabela de precedência.
2. Registar data, âmbito, motivo e evidência. Distinguir regra geral, decisão do produto e hipótese.
3. Quando a decisão mais recente substitui uma anterior, assinalar a anterior e atualizar a regra consolidada. Evitar duas instruções gerais incompatíveis sobre o mesmo tema.
4. Ligar a regra à proteção em código e ao teste existente, ou indicar que depende de revisão humana e que validação falta.
5. Conservar os originais, o histórico de decisões e os componentes estáticos autorizados. Uma revisão das lições pode invalidar o contexto de futuras composições; voltar a gerar páginas exige uma tarefa própria.

## Histórico de diagnósticos e decisões

As orientações substituídas estão identificadas na tabela acima e nas notas junto às entradas relevantes. As restantes observações continuam limitadas ao âmbito e à data registados.



### 2026-12-16 · safe-scissor-nl-nl (Knipora; concorrente safe-pro.co)

O concorrente também é Funnelish, mas a sales page inteira está dentro de **um único
elemento "custom HTML"**, com 10 `<section>` (hero, passos, vidro de teste,
testemunhos, comparação, reviews, FAQ, garantia, fecho).

1. **A sales page saiu só com o hero vazio.**
   - **Causa:** o hero do concorrente era procurado como "o filho de topo que contém o
     H1". Aqui esse filho era a página inteira, por isso a página toda foi excluída como
     "hero".
   - **Regra:** descer pelos invólucros com um único filho até à lista real de secções.
   - **Proteção:** `sourceBody` em `backend/services/visualComposition.ts`.
2. **O texto do hero estava todo escondido (título, USPs, preço, botão).**
   - **Causa:** sem testemunho entre aspas, o slot de trust era escondido com
     `hideOptional`, que sobe até ao `.element-wrapper` mais próximo. Esse wrapper era a
     coluna inteira do hero.
   - **Regra:** esconder só o slot (`container-box`), nunca o wrapper à volta.
     Atenção a `hideOptional` em `container-box`.
   - **Proteção:** `fillHeroTrust`.
3. **USPs partidos e botão não reconhecido.**
   - **Problema:** cada `<li>` tem título e descrição, e cada metade ia para um slot
     diferente. O botão `a.spx-cta-button` não era reconhecido, e a legenda do vídeo
     ("Norman Brown, bombeiro") contava como USP.
   - **Regra:** um `<li>` dá um único USP. Classes com `button` ou `cta` são botões.
     `figure`/`figcaption` não são benefícios.
   - **Proteção:** `sourceHeroFacts`.
4. **Título do hero.**
   - **Problema:** o título do concorrente era copiado tal como estava.
   - **Regra:** se o título é só uma promessa (sem `|`), usar `Produto™ | Promessa` e
     tirar o "with <marca do concorrente>" do fim. Se já tem `|` (Kalmera, Liviara),
     fica como está.
   - **Proteção:** `promiseWithoutBrand` e o teste em `tests/visual-composition.test.ts`.
5. **Comentário do hero vazio.**
   - **Problema:** os testemunhos do concorrente não abrem com aspas.
   - **Regra:** sem testemunho entre aspas, usar o primeiro comentário real da secção
     de testemunhos/reviews do concorrente.
   - **Proteção:** `heroFacts.review`.
6. **Barra fixa do concorrente na nossa página.**
   - **Problema:** a barra "Within reach… Get SafePro X now" vinha junto.
   - **Regra:** na sales page, os elementos `position: fixed` do concorrente saem,
     porque o template tem o seu próprio sticky CTA.
7. **Advertorial estreito e cortado no telemóvel do Funnelish** (16779px contra 10002px
   aprovados).
   - **Causa:** o artigo vai para o Funnelish como custom HTML com os estilos calculados
     no desktop. O truque full-bleed `calc(50% - 50vw)` ficou congelado como
     `margin-left: -281.25px`, e `margin: 0 auto` como `0 281.25px`.
   - **Regra:**
     - margens laterais negativas passam a 0;
     - margens laterais iguais acima de 40px voltam a `auto`;
     - larguras de 600px ou mais passam a `max-width`;
     - imagens mantêm a proporção (`aspect-ratio`).
   - **Proteção:** `responsiveInline` em `backend/services/funnelishConvert.ts` e o teste
     em `tests/funnelish-convert.test.ts`.
8. **Cartões "imagem | texto" empilhados no desktop do Funnelish.**
   - **Âmbito atual.** A adaptação de colunas segue a geometria e a legibilidade do caso conforme a lição 52. Esta correção não manda empilhar todas as grelhas mobile.
   - **Causa:** só `display:grid` era fixado, não `grid-template-columns`.
   - **Regra:** fixar as colunas em proporções `fr` e empilhá-las abaixo de 767px.
     `object-fit` também é fixado.
   - **Proteção:** `pinStyles` em `backend/services/funnelishLayout.ts` e o teste em
     browser.

9. **Secções do concorrente não entravam nos nossos componentes.**
   - **Regra do utilizador:** copiar o concorrente, mas no nosso template. Isto aplica-se
     sempre que temos o componente:
     - comentários vão para `testimonials` (que na secção 5 passa à estrutura Veloma);
     - perguntas e respostas vão para `faq`;
     - tabela de comparação vai para `comparison-table` (o HTML do utilizador, na cor do
       tema);
     - imagem + título + parágrafo + botão vão para `feature-1..4`.
     O que não temos fica copiado tal como está.
   - **Como:** o planner visual passou a estar ligado por omissão na Sales Page
     (`VISUAL_PLANNER=0` desliga).
     - As features só ficam reservadas para o código quando o código as preencheu.
     - Secções cujo desktop e mobile diferem só num botão, ou que são tabela no desktop e
       cartões no mobile, são emparelhadas pelos blocos que têm em comum.
     - Componente novo: correr `scripts/build-comparison-component.mts`.
   - **Proteção:** `tests/visual-planner.test.ts` e `tests/visual-composition.test.ts`.

10. **Comentários e tabela continuavam a ser os do concorrente (2.ª verificação).**
    - **Atualização pelas lições 40, 49 e 52.** As perdas descritas abaixo documentam a implementação antiga. Preservar provas, resultados de células e conteúdo editorial ao escolher o componente atual.
    - **Causa:** só a IA do planner os passava para os nossos componentes. O plano do
      Knipora foi feito antes de a tabela ter papéis definidos e nunca é refeito por cima.
      O componente `testimonials` (3 cartões, sem título por cartão) também não era o
      contentor de comentários Veloma que o utilizador deu. Resultado: títulos dos
      testemunhos perdidos, 4.º testemunho cortado, a grelha de 8 avaliações e a tabela
      ficaram como no concorrente.
    - **Correção, por código e antes da IA** (`backend/services/libraryAdaptation.ts`):
      - uma `<table>` de ✓/✗ com 3 colunas e até 8 linhas, ou os mesmos cartões no
        telemóvel, passa para a nossa tabela (`comparison-table`);
      - uma grelha de cartões de comentários passa para os cartões Veloma (`reviews`,
        construído com `scripts/build-reviews-component.mts`):
        - campos: título, nota + contagem, foto ou vídeo, bandeira NL/BE alternada,
          nome, título + texto do comentário;
        - conta como comentário um cartão com classe review/testimonial, aspas ou
          estrelas;
      - a IA deixa de mexer nos nós já convertidos.
    - **Exceções (deixadas como no concorrente):**
      - cartões de garantia ou de benefício, mesmo com título + texto;
      - avaliações com menos de 5 estrelas (os nossos cartões mostram sempre 5 estrelas
        Trustpilot);
      - tabelas com mais de 8 linhas ou em que o produto não ganha todas.
    - **Perde-se, de propósito** (está no rasto `libraryAdaptation` do contexto):
      - a nota "parcial" (⚠️) da alternativa, que passa a ✗;
      - as barras de distribuição de estrelas;
      - "Verified" e as datas dos comentários.
    - **Telemóvel:** o concorrente mostrava só 4 linhas (1, 2, 7, 8) atrás de "Show all".
      A nossa tabela usa as 8 linhas da vista desktop.
    - **Armadilhas técnicas:**
      - Os elementos Funnelish ainda têm o seu `<style>` dentro durante a composição: o
        CSS não conta como texto.
      - O linkedom perde `!important` em `style.setProperty`: escrever o atributo `style`
        como texto.
      - O CSS Veloma força `display:flex !important` nos wrappers.
      - As fotos `project:` só aparecem com o servidor. Numa renderização local é preciso
        resolver `data-funnel-media`, senão parecem em falta.
    - **Proteção:** `tests/library-adaptation.test.ts`. Kalmera e Liviara ficaram iguais
      byte a byte.

11. **Hero com ✓ vazios e etiqueta vermelha de desconto vazia.**
    - **Causa:** esconder o texto de um USP 4–5 (ou do desconto sem oferta) deixava o
      ícone da mesma linha.
    - **Correção:** `hideIconOnlyRows` esconde a linha inteira. O botão do concorrente
      mantém a 2.ª linha ("+ free test glass →"). A legenda é o primeiro texto curto
      depois do botão.

12. **Vídeos do concorrente apareciam como caixas vazias ou imagens paradas.**
    - **Decisão do utilizador:** onde o concorrente tem vídeo, mostramos GIF, com
      qualidade.
    - **Causa:** o download já convertia cada mp4 em GIF (`tools/videos.ts`: perfis de
      720px/15fps até 360px/6fps, o primeiro que fique abaixo de 5 MB) e guardava-o em
      `content/copy`. A composição, porém, só trocava `<img>`. O `<video>` chegava
      sem endereço e mostrava só a pré-visualização (`poster`), ou nada quando o
      concorrente não tinha `poster`.
    - **Correção:** `videosToGifs` troca cada `<video>` pelo seu GIF:
      - a versão editada no Brand & Media ganha; se não houver, usa a conversão do download;
      - o GIF fica no enquadramento do vídeo original (proporção, recorte, cantos);
      - nos cartões de comentários, o GIF entra no lugar da foto.
    - **Exceção:** um vídeo cujo mp4 não foi descarregado fica com a pré-visualização.
    - **Aviso "Sem correspondência exata de proveniência" (Brand & Media):**
      - **Causa:** o ficheiro aprovado veio de um Download anterior. O Download foi
        refeito e esse vídeo não voltou. A entrada da seleção ficou sem endereço do
        concorrente (`sourceUrls`), por isso o código não a aplica por aproximação, e
        bem.
      - **Correção:** confirmar a que vídeo pertence. Compara-se um frame com a miniatura
        do vídeo descarregada. No Knipora: diferença 6, contra 55 num GIF sem relação; é
        o testemunho de Thomas M. (v173).
      - Depois, gravar `sourceUrls` com o endereço exato do vídeo (do `snapshot.json`,
        ocorrência `video`) em `data/branding/<id>.json`, com uma nota de proveniência
        e cópia de segurança antes.
      - Nunca aplicar sem essa confirmação.
    - **Proteção:** `tests/video-gifs.test.ts`.
13. **A tradução falhou: "A tradução alterou a estrutura ou a ênfase do bloco b77".**
    - **Causa (erro meu):** a 2.ª linha do botão do concorrente ("+ free test glass →")
      foi acrescentada como `<span data-funnel-block>` *dentro* do elemento do bloco
      b77. Ao reaplicar o texto traduzido, `funnelPreview.applyBlock` compara a
      estrutura do elemento e rejeita-o, porque surge uma tag que o bloco não tem.
    - **Correção:** o texto extra entra como irmão a seguir ao elemento do bloco, nunca
      dentro dele.
    - **Regra:** um bloco marcado (`data-funnel-block`) nunca recebe filhos novos depois
      de recolhido. Conteúdo novo vai noutro elemento, com o seu próprio bloco.
    - **Proteção:** `scripts/check-composition.mts` passa cada bloco de cada página pelo
      mesmo `applyBlock` da tradução e falha antes de a tradução começar.
14. **O utilizador montou o Knipora à mão para servir de exemplo. Lê `ESTRUTURA-MANUAL-KNIPORA.md` antes de compor um site.**
    - **Atualização pela lição 37.** A quinta garantia aplica-se quando não apaga um quinto benefício real.
    - O padrão é o Kalmera: componentes nativos, editáveis, nos blocos do template. A
      forma como o concorrente construiu a página não conta.
    - Copia-se o conteúdo do concorrente e melhora-se a apresentação: cartões na cor do
      tema, GIFs, bandeiras, Trustpilot.
    - O hero é obrigatório e leva **sempre 5 USPs**, curtas e agressivas. A 5.ª é "Geen
      resultaat? Geld terug!". Se o concorrente não tiver USPs, criam-se a partir da
      página.
    - Afirmações que pedem comprovação vão na mesma, com asterisco (*).
15. **Secção 5: a sales page no telemóvel saía com o layout do desktop, e o advertorial ficava 45% mais alto.**
    - **Causa 1:** o bloco de código personalizado era fixado só a 1440px. O telemóvel
      recebia esse HTML, o que dava 753px de largura num ecrã de 390px, cartões em 3
      colunas e uma tabela deformada.
    - **Correção 1:** o desktop e o mobile aprovados vão no mesmo bloco e trocam aos
      767px (`byViewport`).
    - **Causa 2:** grelhas com áreas nomeadas (`"media head" / "media body"`). Só as
      colunas eram fixadas, por isso o texto caía para baixo da foto.
    - **Correção 2:** fixar também `grid-template-areas` e a posição de cada célula.
    - **Sinal:** na verificação da secção 5, "largura mobile" acima de 390 ou uma altura
      mais de 20% acima da aprovada.
    - **Proteção:** `tests/funnelish-viewport.test.ts` e o teste de grelha em
      `tests/funnelish-convert.test.ts`.
16. **Segundo exemplo feito à mão pelo utilizador: o Inhalis (concorrente veladall.com, InhaleBoost). Lê `ESTRUTURA-MANUAL-INHALIS.md`.**
    - **Concorrente parecido com o nosso template:** mapeia-se bloco a bloco. Os 4 blocos imagem + texto do concorrente vão para os 4 blocos "BASED ON USP" do template, que neste caso ficam.
    - **Hero:** a prova social que o concorrente tem no hero (cartão de avaliação, caixa do médico) entra no nosso hero. O subtítulo do concorrente sai.
    - **Prova repetida:** uma linha Trustpilot debaixo de cada imagem. Por baixo dos botões alternam a escassez e a garantia.
    - **Erros a procurar antes de dar o funil por acabado:**
      - comentários por traduzir;
      - nome ou avatar com o género errado;
      - nomes do concorrente que ficaram (o autor muda a meio do artigo);
      - o mesmo número com dois países ("Britse" e "Nederlandse" specialisten);
      - contadores com data fixa já expirada.

17. **Secção 5 com um concorrente Shopify: o Funnelish recebeu 0,5% do advertorial e 26% da sales page (Lungs Pills / Ademora, 2026-12-17).**
    - **Sintoma:**
      - No advertorial ficaram só o logo, a sidebar e o rodapé.
      - Na sales page desapareceu tudo entre as reviews e o rodapé: acordeões, "Hoe het werkt", "Wat je kunt verwachten" e as FAQ.
      - A gravação foi feita na mesma. Só a verificação depois de gravar deu "texto desktop 15,7%".
    - **Causa 1:** a leitura da página aprovada (`funnelishLayout.ts`) só conhecia markup Funnelish (`.section`, `.section_row`, `.element-wrapper`).
      - O Kalmera passou porque o concorrente dele já era uma página Funnelish.
      - Um concorrente Shopify ou um site próprio é só HTML (`details`, `h2`, `p`, `div` em flex), e esse texto perdia-se sem nenhum erro.
    - **Causa 2:** o `<div class="js">` do tema tem `display: contents`, com tamanho 0, e era tratado como escondido.
    - **Causa 3:** a conversão (`funnelishConvert.ts`) ignorava blocos fora de uma secção. Caíam aí:
      - os componentes da biblioteca ("science", "feature-1");
      - as FAQ, dentro de uma `section` do concorrente.
    - **Correção:** o HTML do concorrente passa a componentes nativos:
      - títulos → headline;
      - parágrafos e listas → paragraph;
      - imagens → image;
      - `details`/`summary` → FAQ;
      - filhos lado a lado em flex/grid → container com caixas;
      - cartões com fundo, borda ou sombra → container.
    - **Correção (conversão):**
      - blocos soltos vão para uma secção de uma coluna, pela ordem da página;
      - um bloco da biblioteca marcado `data-library-adapted` (as reviews) é lido como secção inteira, para continuar a ser reconhecido;
      - uma `.section` só conta como secção do template se tiver `el-<id>` ou uma `.section_row` direta.
    - **Proteção:** antes de gravar cada página, `approvedTextCoverage` (`funnelQa.ts`) compara os blocos de texto aprovados com o config.
      - Abaixo de 95%, a página não é gravada e o erro diz quais blocos faltam.
      - Com o código novo: advertorial 99,5%, sales page 100%.
      - O Kalmera dá 100% em todas as páginas.
    - **Testes:** `tests/funnelish-convert.test.ts`:
      - "a store-built competitor … none dropped";
      - "section 5 refuses a conversion that lost approved text".
    - **Regra:** a forma como o concorrente construiu a página nunca pode fazer desaparecer texto aprovado. Se a conversão não souber ler um bloco, a gravação pára.
    - **Segunda falha, no mesmo dia:** voltar a correr a secção 5 não mudava nada.
      - A página já estava gravada, com a mesma revisão e a mesma versão aprovada, e o código só voltava a verificar essa gravação partida.
      - **Correção:** só se verifica de novo sem converter quando a verificação nunca correu. Uma gravação que falhou a verificação é convertida e gravada outra vez.
    - **Terceira falha (já gravado e verificado, mas com defeitos visuais):**
      - O título das reviews saiu "★★★★★ ★★★★★ Wat anderen zeggen": o título lido incluía a linha de estrelas que o template já tem por cima. As estrelas do início do título passam a ser retiradas (`detectReviews`).
      - O primeiro cartão do carrossel era mais largo e mais alto: vinha da caixa 0 do template, que tem a foto com outro tamanho. Todos os cartões passam a sair do mesmo modelo (`buildReviews`).
      - A barra fixa do CTA ficou com o laranja do template (#F5A623). Passa a usar um tom claro da cor do tema (`tintStickyBars` na secção 5 e o mesmo tom na composição da secção 4).
      - Uma página gravada e verificada era sempre saltada, por isso uma correção no conversor nunca chegava lá. Cada gravação guarda agora uma impressão da conversão (`conversionFingerprint`: código do conversor, estruturas de referência e cor do tema). Se mudar, a página é convertida e gravada outra vez.

18. **O advertorial chegou ao Funnelish com o texto certo, mas sem o design do concorrente (Lungs Pills / Ademora, 2026-12-18).**
    - **Sintoma:** os cartões e caixas azuis perderam a barra azul à esquerda; os títulos perderam as maiúsculas e a linha azul por baixo; os critérios perderam os quadrados verdes; os números "01…07" ficaram cinzentos e pequenos; o "91%" ficou invisível no cartão azul-escuro; no mobile o texto ficou encostado à borda do ecrã (x = 0).
    - **Onde se perdeu:** medido no browser, a página aprovada (download + secção 4) tinha quase tudo; o grosso perdia-se na secção 5. A secção 4 tinha três defeitos próprios.
    - **Secção 4 (`visualComposition.ts`, tipografia do template):**
      - pintava de #303030 todo o texto, incluindo cores próprias do concorrente (azul, branco em fundo escuro). Agora só muda a cor do texto neutro escuro (`isNeutralDark`);
      - números e figuras soltos ("01", "91%") não são copy: mantêm o tamanho, a letra e a cor do concorrente (`isFigure`);
      - punha `padding-left:0` no próprio elemento do concorrente, o que apagava o recuo dos quadrados e o recuo interno das caixas. Agora só o faz no invólucro `.paragraph` do Funnelish.
    - **Secção 5 (`funnelishLayout.ts` / `funnelishConvert.ts`):**
      - lia só a borda de cima e aplicava-a aos quatro lados. Agora lê cada lado e grava `border.sides` (barra à esquerda, separador em cima, linha em baixo);
      - uma linha desenhada por `::after`/`::before` (até 8 px de altura) passa a borda de baixo/cima, com o mesmo espaçamento;
      - `text-transform` vai para `font.fontStyling.textTransform`;
      - um quadrado desenhado por `::before` em absoluto passa a uma caixa inline no início do parágrafo, com o mesmo tamanho, borda e recuo;
      - **regra do utilizador:** no mobile, o conteúdo nunca encosta ao ecrã. `phoneGutter` garante 10 px de cada lado aos primeiros blocos do concorrente, somando o recuo que o template já dá.
    - **Testes:** `tests/funnelish-convert.test.ts` "competitor design survives section 5…"; `tests/visual-composition.test.ts` "editorial typography leaves the competitor's figures and accent colours alone".
    - **Nota:** mexer em `visualComposition.ts` muda a impressão da aprovação (a implementação entra no fingerprint dos templates). É preciso recompor (a tradução vem toda da cache, 0 chamadas à IA) e aprovar o site outra vez.

19. **A Sales Page que o utilizador teve de refazer à mão no Funnelish (Lungs Pills / Ademora, 2026-12-18).**
    - **Âmbito atual conforme as lições 49 e 52.** O HTML de reviews, a disposição e a cor abaixo documentam esta revisão manual. As escolhas de outro produto seguem o respetivo mapa e componente autorizado.
    - **Como foi estudado:** três versões lado a lado, com capturas e estilos medidos no browser:
      - a do concorrente (`original-captures/.../content/.../desktop/original.png`);
      - a nossa, gravada a 17/12 às 20:43 (`funnelish-log/2026-12-17T20-38-47-913Z/content-5773516`);
      - a do utilizador, pela pré-visualização pública (`/ademora/SalesPage?preview=5773516&revision=latest`).

      Os blocos HTML dele estão guardados em `funnelish-library/referencias-utilizador/2026-12-18-ademora-sales-page/`.
    - **O que o utilizador mudou, e porque estávamos errados:**
      1. **Reviews:** trocou o nosso "carrossel" pelo componente HTML dele `lv-reviews` (`reviews-carousel.html`):
         - cada cartão tem foto, bandeira, nome, linha "NN jaar" e citação; sem título nem estrelas;
         - tem setas ‹ › e pontos; mostra 3 cartões no desktop e 1 no mobile.

         **Erro:** pusemos o componente nativo do Veloma (grelha de 3) a deslizar com CSS, sem setas nem pontos e com títulos e estrelas Trustpilot em cada cartão. **Regra:** um carrossel não se faz nativo no Funnelish; usa-se o HTML do utilizador e trocam-se só as fotos, os nomes e as citações aprovadas.
      2. **"Waarom je lichaam NAC nodig heeft":** refez os 4 cartões como no concorrente: caixas #EAF1FB, raio 12, título a negrito, texto centrado, 2×2 no desktop e empilhadas no mobile.

         **Erro (secção 4):** o planeador trocou os 4 cartões só de texto do concorrente pelo componente `science`, que tem um ícone SVG por cartão em círculos dourados e cartões creme. São cores e ícones do template, e o concorrente não tem ícones.

         **Erro (secção 5):** os SVG perderam-se na conversão e ficaram círculos vazios de 300 px no Funnelish.

         **Regra:** não substituir uma secção do concorrente por um componente com imagens/ícones que o concorrente não tem; se o fizer, a secção 5 tem de levar os ícones (nunca deixar molduras vazias).
      3. **"60 dagen voor herstel":** o planeador usou `feature-1`, que tem coluna de imagem.
         - Localmente a coluna vazia é escondida e o texto fica centrado.
         - No Funnelish a coluna vazia voltou e o texto ficou numa metade.
         - Na versão do utilizador continua fora do centro.

         **Regra:** uma coluna escondida na página aprovada tem de desaparecer também no config (ou a secção leva uma só coluna).
      4. **"Wat je kunt verwachten":** pôs a secção com fundo #EAF1FB e números em círculos azul-marinho de 40 px.

         **Erro (secção 5):** localmente havia fundo, círculos e linha vertical. No Funnelish ficaram "pílulas", sem fundo e sem linha: perdemos o fundo da secção, a largura e altura fixas do círculo e a linha.
      5. **"Hoe het werkt":** os números dos passos passaram a círculos azul-marinho (o passo 1 ainda ficou em pílula). A imagem ficou mais pequena (~310 px).
      6. **Cor do tema:** pintou de azul-marinho #0F2A5C, a cor escura do concorrente:
         - o botão (cantos 100 px, com sombra);
         - a barra fixa;
         - "Ademora™" no título;
         - os ícones das USPs (`checkmark-facebook-blue.webp`, 35 px, em vez dos vistos verdes).

         **Erro:** a cor do tema vinha do logo (#075BA8). **Regra:** a cor do tema é a cor escura da marca do concorrente (o Kalmera também, #173551).
      7. **Acordeão (Gebruik / Hoe het werkt / …):** caixa com o azul-marinho a 17%, raio 12, até 850 px.

         **Erro:** o nosso ficou sem fundo. O concorrente tem faixa azul-clara.
      8. **Peças novas no topo e no hero** (para o template):
         - a barra de Natal com contagem decrescente (`countdown-banner.html`, cor #0f2a5c, "Dagelijkse aanbieding");
         - a barra de confiança por baixo do CTA (`trust-bar.html`: Veilig betalen / Discrete verzending / 90 dagen garantie).
      9. **Título do hero:** cortou a segunda oração ("— en help je lichaam om dat zo te houden.") e pôs o título todo a negrito. Ficou em 3 linhas no desktop.
    - **Regra geral:**
      - Antes de dar a secção 5 por feita, comparar as três versões bloco a bloco: estrutura, cores, ícones, formas (círculo ≠ pílula), fundos de secção, colunas vazias e imagens sem conteúdo. Não basta "100% do texto".
      - O que é desenho e não se faz nativo (carrossel, contagem, barra de confiança) vem dos componentes HTML do utilizador. Não se improvisa.

20. **Como pensar a construção, e as regras de envio (utilizador, 2026-12-18).**
    - **Pensar, não copiar à letra.** Cada site é diferente. Lê-se a página como caixas: cada caixa é um container.
      - 4 caixas em 2×2 são linhas com 2 containers lado a lado, repetidas linha a linha.
      - Uma tabela constrói-se da mesma maneira.
      - Decide-se a estrutura e escolhem-se as peças do Funnelish que lhe servem.
    - **Nativo ou HTML:**
      - nativo para o conteúdo editável (texto, cartões, listas, tabelas, passos);
      - HTML só para o que o Funnelish faz mal de forma nativa: carrossel com setas e pontos, contagem decrescente, barra de ícones de confiança;
      - nunca "tudo em HTML".
    - **O advertorial não tem template:** tem de sair certo a partir da estrutura do concorrente.
    - **Envio (`skipReason` em `funnelishSave.ts`, com teste):**
      - as variantes da Sales Page que se enviam vêm dos **pagamentos** dos parâmetros (decisão do utilizador, 2026-12-25; `unusedVariant` em `funnelishSave.ts`, com teste em `tests/funnelish-library.test.ts`): Stripe → só a Stripe; Shopify Payments → só a Shopify; os dois → as duas. Registos antigos sem escolha contam como os dois;
      - **regra geral:** a variante Shopify vende na própria página. A linha das bundles (botões `/cart/`) não existe na página aprovada, por isso a conversão mantém-na por cima dos contactos e os CTAs apontam para ela, nunca para o checkout Stripe (`keepStoreOffers` em `funnelishConvert.ts`, com teste em `tests/funnelish-convert.test.ts`);
      - a lista de variantes do Funnelish abre em "Active" e esconde a que está a 0% (a Shopify): o editor procura-a em "All" (`openPageEditor`, com teste em `tests/funnelish-editor.test.ts`; Towella, 2026-12-25);
      - os links `YOUR_STORE/cart/VARIANT_ID`, nomes, preços e fotografias dessas bundles são os do template e preenchem-se à mão antes de dar tráfego. O log avisa;
      - uma página cuja revisão no Funnelish já não é a última que gravámos foi editada à mão e não é sobrescrita. O log diz porquê, e conta como feita.
    - **Mobile = desktop na leitura** (`funnelishLayout.ts`). Um bloco flex/grid ou um cartão decorado é contentor nos dois ecrãs ou em nenhum.
      - A decisão é tomada no desktop e reaplicada no mobile pela assinatura do bloco (ids de texto + imagens).
      - Antes, as árvores desalinhavam-se e o mobile de um bloco ia parar a outro.
      - Uma grelha que passa a 1 coluna no mobile fica empilhada, com caixas a 100% e o `gap` como margem: os cartões "91% / 86%" estavam lado a lado e colados.
    - **Anúncios:** os modelos de imagem devolvem 1122×1402 px, que é 4:5 à vista mas não ao píxel. Isto dava "A imagem gerada não tem proporção 4:5" e deitava fora as 10 imagens.
      - Até 2% de diferença: a imagem é acertada para 1080×1350 (`fitFourFive`).
      - Mais do que isso: a IA recompõe-a em 4:5 a alargar o fundo.
      - Só dá erro se mesmo assim falhar.

21. **Concorrente que montou a página toda num bloco "custom" (Zenvia, 2026-12-18).**
    - **O erro:** a página do concorrente no Funnelish tinha o artigo inteiro num único elemento custom (eid 458514). A secção 5 copiava qualquer bloco custom como código, e o advertorial saiu com 429 KB de HTML num bloco, a Sales Page com 1,57 MB.
    - **A correção** (`funnelishLayout.ts`, `element()`): um bloco custom com títulos (h1–h3) e pelo menos 5 parágrafos é conteúdo de página e lê-se como qualquer site (`raw`).
      - Resultado: 288 e 314 componentes nativos e 100% do texto aprovado.
      - Os widgets pequenos sem títulos ficam em código: barra de stock, cartão Trustpilot, selo de clientes.
    - **Regra:** nunca aceitar um bloco custom gigante no relatório da secção 5. Se o `created` for baixo para uma página longa, desconfiar.

22. **Vídeos com `data-src` que não vinham no download (Pawclara, 2026-12-18).**
    - **O erro:** nas páginas Funnelish, o vídeo é `<video poster=… data-src="….mp4">` e só ganha `src` (com token) quando o script o carrega.
      - O download registava-o como vídeo e depois, ao ler os `data-src`, regravava-o como "imagem".
      - Como um .mp4 marcado como imagem é recusado, os dois vídeos da Sales Page desapareceram sem aviso e só veio uma capa.
    - **A correção** (`mediaCollector.ts`, com teste em `media-discovery.test.ts`): um `data-src` .mp4/.webm/.mov, ou um link já visto como vídeo, fica vídeo.
      - Depois é convertido em GIF (≤5 MB) como os outros.
      - O token não faz falta: o link sem parâmetros responde 200.
    - **Para um projeto já descarregado:** registar o GIF no download com `sourceUrl` e `downloadedHash` do mp4, e na seleção com `sourceUrls` e `sourceHash`. Só assim a tradução o põe no lugar do vídeo.

23. **Página real certa, editor errado no mobile (Zenvia, 2026-12-18).**
    - **O erro:** um contentor de 2 colunas a 48% empilhava no telemóvel na página real, mas no editor (vista mobile) ficava numa coluna de 165px.
    - **A causa** (lida no código do editor, `blockProps`): em tablet e mobile o editor **apaga** `children` do estilo desse dispositivo, a menos que o estilo tenha `responsive.children: true`, e usa as larguras de desktop. É essa a marca que o próprio editor grava quando se muda a largura de uma coluna em mobile. Nós gravávamos `mobile.children` sem a marca. O `index` nas colunas também é preciso (é por ele que as larguras de mobile se ligam às colunas), mas sozinho não resolveu.
    - **A correção** (`phoneWidths` e `slotsFor` em `funnelishConvert.ts`, com teste): as colunas levam `index`, e quem define larguras de mobile marca `style.responsive.children = true`. As páginas do Device já gravadas e editadas à mão foram corrigidas só nesses campos, sem tocar no resto.
    - **Regra:** verificar o mobile também no editor, não só na pré-visualização. Qualquer campo por dispositivo (`children`, `previewItems`, etc.) só conta no editor com a marca `responsive.<campo>`.

24. **Checkout, upsells e thank-you sem logo nem cor do funil (Zenvia, 2026-12-18).**
    - **O erro:** só o advertorial e a Sales Page levavam o logo e a cor. As outras 4 páginas ficavam com o círculo "LOGO" do template e botões laranja.
    - **A correção:**
      - Em `visual-components.json`, as 4 páginas passam a ter `logos` e `brandAccents`, e `brandFixedPage` em `visualComposition.ts` aplica-os (com teste). Os botões "Nee, bedankt" ficam neutros.
      - As páginas fixas não eram ligadas às imagens nossas, e o logo saía em branco. Agora são ligadas com `renderFixedPage` em `templateComposition.ts`.
    - **Regra:** depois da secção 5, ver as 6 páginas, não só o advertorial e a Sales Page.

25. **Template Louvidian atualizado pelo utilizador (2026-12-19).**
    - **Como atualizar:** o template local é a captura das páginas **publicadas** em louvidian.com/Template/… (funil 1300866). Passos:
      1. Confirmar no Funnelish a revisão efetivamente publicada e compará-la com o URL público. Save e Publish são operações distintas.
      2. Comparar a página pública com `reference.html` (textos e `data-eid`).
      3. Capturar de novo com `captureOriginalSite` e instalar com `scripts/install-visual-templates.mts`.
      4. Atualizar `reference.html` e `manifest.json`. O `hydrated.html` do checkout é o `rendered.html` da captura sem scripts.
      5. Verificar se os seletores de `visual-components.json` ainda existem.
      6. Compor um produto com `scripts/check-composition.mts`; não escreve no estado.
      - Os componentes (reviews, FAQ, hero-trust, etc.) vêm das páginas manuais da Liviara, não do template.
    - **O que mudou desta vez:** logo do checkout (`780164`/`620248` → `280844`), contagem decrescente no checkout, barra "Veilig betalen / Discrete verzending / 90 dagen garantie" no hero da Sales Page, email support@louvidian.com na thank-you, e uma secção de reviews nova (`224139`) dentro da coluna principal.
    - **O erro que apanhámos:** o compositor refazia a coluna principal só com a hero e as 4 features (`row.replaceChildren`), e qualquer bloco novo do template perdia-se.
    - **A correção** (`fillTopReviews` em `visualComposition.ts`, com teste; `topReviews` em `visual-components.json`): o bloco fica depois das features e, depois do plano da IA, recebe as 3 primeiras reviews do concorrente (dos nossos componentes "reviews" ou "testimonials": nome, texto, foto) com as bandeiras do mercado de destino. Essas reviews saem do componente de baixo, sem duplicados. A nota e a contagem vêm do perfil, senão do concorrente, senão fica a frase do template. Sem reviews, o bloco esconde-se.
    - **Regras do utilizador:** 90 dias sempre; email sempre support@louvidian.com.
    - **Regra:** depois de atualizar o template, procurar blocos novos e confirmar que o compositor não os deita fora.
26. **Estrutura das páginas: uma row, um container por contexto (utilizador, 2026-12-19).**
    - **Atualização pelas lições 40, 44 e 49.** O agrupamento por contexto mantém-se. A contagem de rows e a profundidade abaixo deixam de ser pré-condições universais.
    - **O que estava mal:** no advertorial do Zenvia, um único container leva tudo. Noutras sales pages criámos sections e rows à toa.
    - **Regra:** a página inteira é **uma row**. No máximo duas: a primeira é a sales page em si; a segunda, quando faz sentido, leva a FAQ e o footer.
    - Dentro da row há um **container por contexto**: o container da hero, o de cada secção, o da FAQ, etc.
    - Dentro de cada container ficam as colunas/secções desse contexto (imagem à esquerda, texto à direita, como no template).
    - Nunca um container que leva tudo, nem sections/rows novas para cada bloco.
27. **Alinhamento a 10 px (utilizador, 2026-12-19; Pawclara ficou quase certo, mas teve de acertar à mão).**
    - **Regra:** todas as caixas ficam a **10 px dos limites** no mobile.
    - Imagem e texto alinham pela mesma linha: nunca uma imagem mais perto do limite do que o texto, nem texto mais para dentro do que a imagem.
    - Antes de gravar, comparar a margem esquerda e a direita de imagens, títulos, parágrafos e botões; têm de bater certo.
28. **Revisão de texto do Zenvia e do Pawclara já no Funnelish (2026-12-19).**
    - **Médico com nome húngaro:** o advertorial dizia "Dr. Halász Mihály" no autor, na apresentação e na assinatura. Nas citações, a tradução já tinha mudado para "Michiel". A paciente era "Marjan" no início e "Margreet" no resto.
      - **Causa:** a regra 6 da prompt de tradução manda trocar nomes. Mas `03-translation-execution.md` proíbe localizar "factual identities" e só diz explicitamente que os nomes de reviewers são localização comercial. O modelo tratou o médico do advertorial como pessoa real.
      - **Agravante:** cada bloco é traduzido em separado, por isso o mesmo nome saiu diferente em blocos diferentes.
      - **Correção:** "Dr. Michiel Visser" (Halász = pescador = Visser) e "Margreet" em todo o texto.
      - **Regra:** autores, médicos e pacientes de um advertorial são personagens comerciais e localizam-se como os reviewers. Na revisão, procurar cada nome próprio e confirmar que é o mesmo em toda a página.
    - **Preços do advertorial diferentes do checkout:** o advertorial dizia € 69,95, normal € 139,90 e € 139,95 no P.S.; o checkout tem 1x € 49,95, com preço normal € 100.
      - **Regra:** o checkout manda. Depois de definir os preços, todos os preços escritos no advertorial e na sales page têm de bater com ele.
    - **"Sehtropfen" não são "oogdruppels":** o produto do Pawclara são gotas no comer para a visão. O advertorial diz "Geen oogdruppels", mas a sales page chamava-lhe "oogdruppels" (Augentropfen).
      - **Correção:** "zichtdruppels".
      - **Regra:** termos do produto traduzem-se pelo sentido e têm de bater com o advertorial.
    - **Outros erros de texto:**
      - "All rights reserved." ficou em inglês no rodapé dos advertorials.
      - O upsell dizia "€24.95" (com ponto). No Zenvia era também o preço errado: o produto do upsell está a € 44,95.
      - O reviewer "Gisela T." (nome alemão) aparecia no cabeçalho de uma review assinada "Greet T.".
      - Os textos do template misturavam "je" e "u" na mesma frase.
    - **Como foi feito:** cada string foi trocada só nos elementos indicados, na última revisão do utilizador; o script recusa gravar se a página mudou entretanto. Depois de gravar, comparou-se elemento a elemento com o backup: só mudaram os elementos indicados, mais as normalizações do editor (`selected`).
      - Script: `tmp/cmp/review-fix.mts`; backups em `tmp/cmp/review/backup`.
29. **Download encravado para sempre na sales page (Enery Saver, 2026-12-19).**
    - **Sintoma:** o download ficou quase uma hora em "Concorrente 1/1 · Sales Page", sem erro. O Chrome sem cabeça estava parado.
    - **Causa:** na captura mobile, depois do `rendered.html`, o capturador troca cada GIF/WebP animado por uma imagem parada e esperava por `image.decode()`. Uma imagem `loading="lazy"` fora do ecrã nunca carrega, e o `decode()` nunca termina.
      - Encontrado com `DEBUG=pw:api` (o último `page.evaluate` nunca terminou) e `tmp/cmp/discover-test.mts`.
    - **Correção** (`originalCapture.ts`): a imagem passa a `loading="eager"` e o `decode()` tem limite de 3 s. A análise da página passou a terminar em cerca de 3 min.
    - **Proteção** (`mediaJobs.ts`): cada página tem um limite de 15 min (`DISCOVER_TIMEOUT_MINUTES`). Se passar, o download falha com uma mensagem clara, em vez de ficar parado em silêncio.
    - **Regra:** nenhuma espera no browser pode ficar sem limite de tempo (`decode`, `fonts.ready`, `networkidle`, `response.body`).
    - **Retoma:** um reinício do servidor corta um download a meio. Ao arrancar, o servidor volta a começar sozinho, uma vez, os downloads que estavam em "running" (`resumeInterruptedDownloads`). Os que falharam ficam como estão.
30. **Seleção automática do generator: primeiras falhas (Enery Saver, 2026-12-19).**
    - **Imagens transparentes em branco:** um logótipo branco ("HEALTH DAILY") e o ícone do menu chegaram à IA como quadrados brancos, porque a folha achatava a transparência sobre branco.
      - **Correção:** imagens com transparência vão sobre cinzento médio (`mediaTriage.ts`, `TRIAGE_VERSION` 2).
    - **Bandeira do Reino Unido num site NL:** não tem produto nem texto, por isso ficou de fora.
      - **Regra nova:** bandeiras, mapas e símbolos de outro país também vão para o generator, porque têm de ser localizados.
    - **Download incompleto:** a sales page falhou porque o Chrome da captura foi fechado à mão durante um reinício. A seleção correu só sobre o advertorial.
      - **Correção:** um "Procurar imagens em falta" volta a correr a seleção e junta as imagens novas ao generator, enquanto a marca ainda não foi criada (`topUp` em `workflowAutomation.ts`). As marcas não são pedidas outra vez.
      - **Regra para mim:** ao reiniciar o servidor, nunca fechar os Chrome da captura de um servidor que já está a trabalhar.

31. **Quantidades das bundles desapareceram (Enery Saver, 2026-12-19).**
    - **Sintoma:** o passo 3 dizia "Indica as quantidades…", mas a caixa não aparecia.
    - **Causa:** a caixa só aparecia com o download terminado. Um novo download da sales page (iniciado às 12:41) escondeu-a. Além disso, a junção de imagens (`topUp`) não cobria a marca já escolhida (`awaiting_brand_creation`), por isso o download terminava em "Pending validation" e não aprovava a seleção sozinho.
    - **Correção:**
      - A caixa do nome e das quantidades aparece sempre que a marca está escolhida. O botão fica inativo, com uma nota, até o download e a seleção terminarem.
      - O que se escreve não se perde quando a página atualiza.
      - O `topUp` inclui `awaiting_brand_creation`.
      - Ao arrancar, o servidor corre a seleção automática nos downloads terminados que ainda não a tiveram.
    - **Regra:** nenhum campo que o utilizador tem de preencher pode depender do estado de outro passo. Se o passo ainda não está pronto, mostra-se o campo e desativa-se só o botão, com a razão.

32. **GIF de 31 MB ficou de fora do download (Signals Remover, 2026-12-19).**
    - **Causa:** o download recusava imagens acima de 20 MB e cortava cada pedido aos 20 segundos.
    - **Regra do utilizador:** descarrega-se tudo na íntegra, e o que passa do limite é comprimido.
    - **Correção:**
      - Limites de 200 MB por imagem e 500 MB por vídeo, e 3 minutos por pedido.
      - Um GIF acima de 7 MB é recomprimido localmente (FFmpeg, os mesmos perfis dos MP4) e o original fica em `content/originals`.
      - No teste, o GIF de 31 MB ficou com 5,8 MB, com os 59 frames, em 8 segundos.

33. **Marca falhou depois de criada (Enery Saver e Signals Remover, 2026-12-19).**
    - **Enery Saver, "™" virou "?":** no Windows, a escrita do `logo.svg` pela IA trocou o ™ por "?", e a validação recusou o logo.
      - **Correção:** num logo sem ™, um texto isolado "?" é o ™ estragado e é reposto (`tools/logo.ts`). O rascunho guardado recupera-se sem nova chamada de IA.
    - **Signals Remover, animação demasiado grande:** um GIF de 1080×1080 com 158 frames passava o limite de processamento local, e isso parava toda a edição em lote logo depois da aprovação.
      - **Correção:** `fitAnimationBudget` reduz só a animação, o suficiente para caber no limite (ficou com 980 px e os 158 frames), em vez de falhar o lote.
    - **Regra:** um ficheiro problemático nunca pode bloquear o produto inteiro. Corrige-se ou reduz-se esse ficheiro, e o resto avança.

34. **10 horas para 2 sites (2026-12-19). Decisão do utilizador: retomas automáticas e nada de bloqueios por imagens.**
    - **Enery Saver:** 1 de 27 imagens foi recusada pelo filtro de segurança do gerador ("sexual"). Por causa dela, o lote ficou em `needs_attention` e a tradução não arrancou.
    - **Signals Remover:** o limite de uso da subscrição parou o lote, e nada o retomava.
    - **Correção:**
      - O lote termina como concluído, com as imagens por editar listadas no passo 3, e a tradução arranca.
      - O hero falhado vira uma nota, em vez de derrubar o lote.
      - As falhas de marca, seleção e download repetem sozinhas (até 2 vezes com IA). No limite da subscrição, o servidor espera pela hora indicada.
      - Ao arrancar, o servidor retoma tudo isto (`workflowAutomation.ts`).
    - **Objetivo:** 2 sites em 2–3 horas, carregando só em Start Workflow, escolhendo a marca e aprovando.

35. **Sales page "fora de ordem" (Enery Saver e Signals Remover, 2026-12-19).**
    - **Erro:** o compositor pôs o hero e as reviews do template no topo e colou a seguir a página inteira do concorrente (com um segundo hero, com "PowerSave™" e sem a imagem principal). O planeador trocou 5 secções por componentes da biblioteca. No Funnelish, o mobile ficou com 1731 px de largura.
    - **Regra do utilizador:**
      - a sales page é o template Louvidian (hero → 4 features → reviews → benefício extra → FAQ + footer);
      - o concorrente usa o mesmo template, por isso copia-se na íntegra, secção a secção, na ordem do template;
      - só se adequa quando é diferente;
      - uma secção sem lugar no template (os ingredientes) fica na posição em que o concorrente a tem.
    - **Correção desta noite:** `tmp/cmp/template-fill.mts` preenche o template no Funnelish com os textos e as imagens já traduzidos e grava sem publicar.
      - Larguras verificadas: 1440 em desktop e 390 em mobile.
      - O GIF de 31 MB do Signals Remover foi comprimido e ficou com a nossa embalagem por cima do produto do concorrente (overlay).
      - A imagem do médico também ficou com o nosso product master por cima do KeraVex.
    - **Feito a 2026-12-20:** a regra está no `visualComposition.ts` (ver 36). O `template-fill.mts` deixa de ser preciso.

36. **Revisão do workflow com as correções à mão do Enery Saver (2026-12-20).**
    O utilizador corrigiu e publicou o Enery à mão. Comparámos a configuração que enviámos com a dele (`tmp/cmp/cfg-diff.cjs`), elemento a elemento. Cada diferença passou a ser regra no código.
    - **Sales page: porque é que as 4 features do template ficavam vazias.** Eram três erros encadeados:
      - o título do hero era o primeiro texto grande da página, e no Enery é a barra "🔥Limited Time Offer – Act Fast!" (25 px). O hero verdadeiro (32 px) passava a ser tratado como "feature 1" e falhava. **Regra:** no primeiro ecrã, ganha o maior título, não o primeiro;
      - uma faixa "⭐ As seen in…" antes das features cortava a sequência. **Regra:** faixas antes da primeira feature são saltadas;
      - os botões do concorrente são `<div class=btn>`, e o código só conhecia `<a class=btn>`. Um rótulo curto por cima do título ("Rated 4.8/5 by customers", no Signals) também bloqueava. **Regra:** os dois tipos de botão contam; o rótulo é descartado.
      - O plano visual da IA passa a ignorar as secções que o código já pôs nas features. Antes, falhava com "elemento ausente".
      - **Verificação:** `npx tsx scripts/check-composition.mts <id>` avisa quando há menos de 4 features preenchidas. Enery e Signals: 4/4 em desktop e mobile.
    - **Botões e selo do template não se alteram** (o utilizador repôs à mão "BESTEL MET 50% KORTING →", "NU BESTELLEN →" e o selo "50% OFF"). O composer já não copia o texto do botão do concorrente nem os seus 86%/70%. Só os parâmetros do produto (`ctaText`, `offerText`) os mudam.
    - **Pacotes só no checkout:** os cartões de pacote do corpo ("5x PowerSave™ £200 £79.99…", "ORDER 1 · 50% OFF · £40 £19.95") e o cabeçalho deles saem da sales page.
    - **Contacto do concorrente:** o bloco "Customer service experts" com o email dele (info@britainglow.com) e a linha de links legais saem. O nosso rodapé já tem o support@louvidian.com.
    - **Cor do tema** (= cor do logo, `#14663B` no Enery), aplicada no fim da conversão da secção 5 (`themeNatives`):
      - todos os botões com cor do advertorial e da sales page (o concorrente trazia o azul `#2375bc`); texto branco quando o tema é escuro;
      - as variáveis do HTML personalizado do template: barra de stock `--brand-color`, pacotes do checkout `--brand`, mais `--brand-dark` e os fundos claros derivados. O verde `#319364` do template nunca fica;
      - fundo alternado das features 2 e 4 = tema + `21` (transparência), como o utilizador fez;
      - os ícones de check dos USPs são o selo do template, gerado na cor do tema (`funil/library-assets/check-<cor>.webp`, a partir de `funnelish-library/components/icons/check-seal.webp`).
      - Upsells e thank-you ficam como estão (o utilizador diz que estão bem).
    - **FAQ da sales page começam fechadas.**
    - **Advertorial:** os títulos de secção (26 px) ganham 10 px à esquerda e à direita.
      - "fill" nas imagens ficou de fora: o utilizador mudou 5 de 26 e não há regra segura, porque "fill" estica imagens com outra proporção.
    - **Imagens fixas do template** (navbar, bancos, Bancontact, rating): usam os links originais do template no Funnelish. Já não se envia uma cópia de cada.
      - Como funciona: ao preparar o template guarda-se `origins.json` (ficheiro → link original), lido no envio. Só para arquivos da biblioteca, nunca para imagens do concorrente.
      - Só o logo muda.
    - **Checkout:** os 3 testemunhos de exemplo ("Peter van Dijk", com citação vazia) são removidos (`removeSamples` no `visual-components.json`).
    - **Carrossel do hero:**
      - slide 1 = hero gerado (GIF);
      - os seguintes = as outras imagens da galeria do concorrente, só as já editadas pelo branding (uma imagem por editar pode mostrar a marca dele, como o GIF da KeraVex).
    - **Download só do que se vê:**
      - Problema: na sales page do Enery, 24 das 65 imagens eram restos escondidos de outros produtos do concorrente ("SilkTone", "VitaSchlank"). Gastavam download e créditos de triagem.
      - Causa: ficavam com tamanho 0 e eram rejeitadas, mas a passagem pelos links `data-src` dava-lhes 120×100 e voltava a aceitá-las.
      - **Regra:** uma imagem escondida em todas as vistas não se descarrega, exceto os slides escondidos de carrosséis e galerias.
    - **GIFs que não chegavam ao branding:**
      - Problema: a nova captura do Enery (12:43) ficou com as imagens lazy no GIF transparente de 1×1 (`data:`; o link real estava em `data-src`), e as features 3 e 4 ficaram sem imagem.
      - **Regra:** depois do scroll, a captura carrega as imagens lazy que o site não trocou, com limite de tempo. Um `data:` nunca ganha ao ficheiro real.
    - **Por decidir pelo utilizador:**
      - aplicar as nossas bundles no passo do checkout no Funnelish (mais tarde, junto com os parâmetros);
      - o produto do order bump é uma escolha dele.

37. **Bundles nos parâmetros, produtos dos steps e correções à mão do Signals Remover (2026-12-20).**
    - **Bundles e upsell passam para a fase 1 (parâmetros).** Cada bundle tem quantidade, preço de venda, preço riscado e tag opcional; o upsell tem preço e preço riscado (1 unidade). Ficam em `data/inputs/<id>.json` (`bundles`, `upsell`; `inputSchema` 7).
      - O Brand & Media deixa de pedir quantidades: escolhida a marca (e validado o download), o logo, o master e as fotografias das bundles começam sozinhos (`startBrandFromParameters`). A aprovação humana do logo/master/bundles continua.
      - Mudar só preços ou tags não invalida o branding (`brandInputs`: só as quantidades contam).
      - O hero da sales page mostra o preço da bundle mais pequena (o checkout manda, item 28).
    - **Produtos dos steps no Funnelish** (`funnelishProducts.ts`), no fim da secção 5, depois de as páginas estarem gravadas e verificadas. É o step do funil, não o editor; usa as mesmas chamadas da app (`wfunnels/{f}/steps/{s}/products`: POST, PUT, DELETE).
      - **Checkout:** um produto por bundle, por ordem crescente: "3 x Marca™", preço, preço riscado no bloco do template (`<s>€80</s>,-` e o preço a vermelho), fotografia da bundle, cor do tema e tag. A tag vazia dá 3 = "2+1 GRATIS", 5 = "3+2 GRATIS" e, nas outras quantidades, a poupança ("BESPAAR €40"). A predefinida é a de 2 unidades.
      - O order bump (Priority Shipping) e a automação (Shopify, ligada à mão) não se tocam.
      - **Upsell-Purchase:** "1 x Marca™" com o preço do upsell, sem tag.
      - **Nunca por cima de edições à mão:** só se mexe num step cujos produtos ainda são os do template ("… x Product™", imagem istockphoto) ou exatamente os que enviámos da última vez (`funil/funnelish-products.json`). Um step editado fica como está e a mensagem da secção 5 di-lo.
    - **Hero da sales page (o utilizador corrigiu o Enery e o Signals da mesma maneira):**
      - O nosso cartão Trustpilot saiu. Volta a linha do template, "Uitstekend 4,8 · 12.689 Beoordelingen", com a nota e a contagem do concorrente no formato do mercado. Sem nota nem contagem, fica escondida.
      - O testemunho vai para o cartão do template, por baixo do botão. Pode vir sem aspas ("I've tried so many creams…"): conta um comentário na primeira pessoa dentro do hero. O nome do autor, colado antes do texto, fica escondido.
      - A linha de poupança "Bespaar € 23,95" não é USP. Antes ocupava o primeiro lugar e empurrava os outros.
      - O 5.º USP do concorrente ocupa o lugar da garantia ("Geen resultaat? Geld terug!"). A garantia só fica quando o concorrente tem 4 ou menos.
      - **Substituída pela regra ativa de proveniência (lições 49/52):** a barra de stock só mostra percentagem quando existe um valor autorizado para este produto; sem fonte fica oculta. Preservar a estrutura do componente.
      - Os botões quase pretos do template (#202020) também passam à cor do tema.
    - **Números no formato do mercado:** a tradução deixava "4.8/5" e "12,689". Agora, fora do inglês, ficam "4,8/5" e "12.689" (`localNumbers`).
    - **10 px no telemóvel:**
      - **Causa:** o `phoneGutter` não entrava nas colunas dos containers (no Funnelish têm `type` "%"/"px"), ignorava blocos sem margem e só via os do concorrente. Por isso ficavam textos colados ao ecrã.
      - **Agora:** conta paddings e margens de rows, colunas e containers. Uma caixa do concorrente entra inteira; uma caixa do template fica no sítio e mede-se o que está lá dentro. Num container lado a lado, só a primeira coluna toca a esquerda. Respeita margens negativas e ignora o que não aparece no telemóvel.
      - Imagens mais largas do que um telemóvel de 375 px encolhem para caber entre as margens.
      - **Validação:** `tmp/cmp/edge-check.mts <url de preview>` mede a 390 px o que fica a menos de 10 px. No Enery mediu só as estrelas (5 px), os ícones dos USPs (7 px) e uma imagem de 395 px (-2 px), exatamente o que o conversor agora corrige.
    - **Cartões dos ingredientes (esclarecimento do utilizador):** em 19/12, o compositor antigo meteu os ingredientes do concorrente no componente de comentários do template: foto, bandeira, nome, Trustpilot e "★★★★★" no título.
      - O utilizador tirou o Trustpilot porque aqueles cartões não são comentários. Deixou o nome do ingrediente como título e deu-lhes fundo claro.
      - **Regra:** copiar o concorrente. Reutilizar um componente parecido está certo, mas adaptado ao que o conteúdo é. Um cartão de ingrediente não leva estrelas, Trustpilot nem bandeira.
      - O compositor de hoje já copia estes cartões do concorrente (imagem, "Glycolic Acid 7%", texto), sem Trustpilot.
      - **Cor:** caixas claras coloridas do concorrente (#EDFAF7) passam a um tom claro do tema: mesma tonalidade, 95% de luz (#003E2E dá #E8FFF9; o utilizador usou #E8FFFA). Cinzentos e brancos ficam.
    - **Ainda à mão no Signals:** o logo ficou mais pequeno. Ainda não é regra.
38. **Advertorial vazio no Lifting cream (Liftique, irishhealthjournal.com, 2026-12-20).**
    - **Sintoma:** a página de relatório só tinha o cabeçalho do template, os 4 bullets da sidebar e o rodapé. A tradução tinha 4 blocos.
    - **Causa:** no Funnelish do concorrente, a linha com o artigo e a sidebar tem a classe `sticky` (a sidebar acompanha o scroll). O compositor removia tudo o que tinha `.sticky` como se fosse uma barra fixa de compra, e o artigo inteiro saiu.
    - **Agora:** um elemento que contém o título do artigo nunca sai por ser `sticky`, e um `.sticky` com mais de 600 caracteres não é barra. O advertorial passou de 4 para 131 blocos.
    - **Sinal de alarme:** advertorial com poucos blocos na tradução. `scripts/check-composition.mts` avisa com "só N blocos de texto".
39. **Sales page "não enviada" no Lifting cream (2026-12-20).** A sales page Stripe FOI gravada (revisão 01MAA9NMGAG1DS7NF7NFRNFH2T), mas a secção 5 ficou "falhada" por dois motivos:
    - **Largura mobile 1212px:** a faixa de logótipos das revistas (marquee: logos duplicados a rodar) vai num bloco de código com estilos inline. A lista de propriedades copiadas não tinha `overflow`, por isso o `.marquee` perdeu o `overflow-x:hidden` e a faixa alargou a página toda no telemóvel. Perdeu-se também a animação, porque os `@keyframes` estavam dentro de `@scope`.
      - **Agora** (`funnelishLayout.ts`, `pinStyles`): copia `overflow-x`, `white-space` e o `overflow-y` quando corta. As animações em loop levam os `@keyframes` (procurados também dentro de `@scope`/`@media`).
      - **Regra:** um bloco de código tem de ficar dentro dos 390px no telemóvel. Faixas que rodam e carrosséis precisam do seu `overflow:hidden`.
    - **Variante Shopify contada como falha:** era saltada de propósito (regra em vigor até 2026-12-24), mas entrava na lista "diferenças em". Agora as páginas saltadas não contam como falha e aparecem como "– não enviada (motivo)".
    - **Hero "48 Beoordelingen":** o concorrente escreve "Excellent ⭐ 4.8 | 13,420 reviews", sem "/5". A nota não era reconhecida e a contagem apanhava o primeiro número da linha ("4.8" → 48).
      - **Agora:** a contagem é o número antes de "reviews/beoordelingen…", e uma nota ≤5 nessa linha conta como nota. Fica "Uitstekend 4,8 · 13.420 Beoordelingen".

40. **Teeth Paste / Dentiva: mapa semântico, media e verificação antes do Funnelish (2026-12-21).**
    - **Atualização pela lição 52.** A preservação da garantia do concorrente foi substituída pela garantia aprovada e pela política da referência de execução.
    - **Não decidir secções pelo tamanho da letra ou pelo wrapper do HTML.** O concorrente tinha o hero e os quatro benefícios no mesmo contentor. Remover esse contentor apagava o corpo; trocar `break` por `continue` depois desse corte não resolvia. O agente lê as capturas e os itens desktop/mobile, guarda `funil/page-map.json` e o compositor usa esse mapa para separar hero, benefícios, comentários, FAQ e contactos. Criar o mapa sem o consumir não altera o resultado.
    - **Library com dados da origem.** Os benefícios usam os nossos componentes; os comentários usam o componente `reviews` da library, com nome, texto e fotografia associados pelo mapa. Preservar todos os comentários e todas as FAQs (neste produto, três comentários e nove perguntas); a capacidade de um componente não autoriza cortar conteúdo. Esconder os cartões de exemplo do template. As estrelas dos comentários usam o asset local da library.
    - **Ao substituir uma secção, não apagar o componente acabado de inserir.** O corte do conteúdo de origem também podia remover o novo componente por o considerar decoração sem itens. Guardar a posição com um marcador, cortar a origem e inserir o componente depois. Retirar botões residuais que perderam o título quando o benefício passou para a library. Uma segunda anotação tem de conservar os marcadores de spans/CTAs já existentes, para os traduzir.
    - **O mapa do hero tem prioridade sobre heurísticas posteriores.** O código ainda sobrescrevia o testemunho escolhido pelo mapa com um parágrafo sobre testes em pacientes. Usar o comentário real e a sua fotografia; não conservar o avatar de exemplo do template.
    - **Nome do ficheiro não prova que a imagem está certa.** Os resultados antigos tinham imagens de outras posições. Comparar conteúdo e proveniência; recuperar associações válidas dos ficheiros existentes e regenerar só o que falta. Uma alteração intencional de bandeira pode mudar muito a assinatura visual: rever essa exceção, sem desativar a validação para todas as imagens. A revisão também encontrou duas imagens com texto italiano que tinham escapado à seleção inicial; foram localizadas e ligadas por URL/hash.
      - **Decisão do caso — Glunora / Diabetes Machine, 2026-12-25:** as duas imagens de bandeiras foram geradas corretamente para a Noruega, mas `verifyBatch` rejeitou-as por similaridade de cor baixa (0,246 e 0,068). Recuperados os resultados existentes após inspeção visual das duas origens e saídas; importação pelo conversor normal com dimensões e transparência preservadas. Auditoria por hashes em `projects/diabetes-machine-nb-no/run/photo-recovery-2026-12-25T22-57-04.241Z/review.json`. Nenhuma nova geração nem relaxamento geral do comparador. **Hipótese:** nenhuma; rejeição reproduzida com as assinaturas dos ficheiros exatos.
    - **GIF nunca passa a primeiro frame estático.** Retirar o fallback `*-still.webp` como resultado concluído. Texto em faixas lisas pode ser traduzido e reaplicado em cada frame por código. Uma prótese sem marca visível não é motivo para recusar esse percurso. Ao medir fundos lisos, agrupar tons próximos: dithering/compressão divide a mesma cor em vários tons.
      - Duas variantes com primeiro/último frame parecidos podem ter contagens e tempos diferentes. Não copiar o GIF inteiro entre elas só por essa semelhança. Preservar os frames, os delays e o loop de cada origem; comprimir para até 7 MB. Na recuperação deste produto foram verificadas as oito variantes.
      - Intermédios da edição ficam no cache da tentativa, para não colidirem com `*-still.webp` antigos. Novos resultados preservam versões anteriores. Em downloads antigos, o URL pode estar no registo MP4 e não no GIF; recuperar apenas o GIF irmão exato, com proveniência, para não deixar um vídeo de 800 px a alargar o mobile.
    - **Coerência factual e editorial.** Localizar a mesma pessoa de forma consistente, incluindo a assinatura; preservar a duração explícita da garantia da origem (60 dias não vira 90). Uma nota interna truncada do concorrente foi classificada como `junk` no mapa deste produto, não transformada numa regra que elimine texto comercial. Corrigir traduções que mudem o sentido: “não acrescentar mais cola” não é “deixar de usar cola”. Prompts de tradução preservados.
    - **Verificação efetiva antes da aprovação e da secção 5** (`pageVerification.ts`): primeiro cobertura por IDs do mapa e contagem de comentários; depois browser nas seis páginas em desktop/mobile, recursos e overflow; só depois comparação do agente com capturas da origem. Igualdade significa conteúdo, ordem, associações e apresentação correta nos componentes autorizados, não igualdade pixel a pixel entre línguas/templates diferentes.
      - Relatório: `funil/page-verification.json`; capturas: `funil/verification/`. A resposta do agente fica em cache por HTML, assets e mapa; uma animação capturada noutro frame não deve gastar outra chamada. Falhas locais são corrigidas antes de pedir revisão de IA.
      - Erros bloqueiam a aprovação e a leitura da versão pela secção 5. Alterações posteriores ao HTML, aos assets locais ou ao mapa invalidam a verificação. A aprovação humana continua necessária. Esta camada identifica defeitos e bloqueia a passagem; não implica que todos os defeitos possíveis tenham correção automática.
      - **Evidência desta execução:** relatório final `passed`, sem issues, 12 capturas e 46 testes de regressão aprovados. Nenhum envio/publicação no Funnelish feito nesta correção. A passagem neste produto não aprova automaticamente o seguinte.

41. **Funnelish: login confundido com sessão ativa durante o carregamento (2026-12-21).**
    - Três tentativas no Dentiva acabaram em `locator.click: Timeout 30000ms`; as capturas mostravam o ecrã de login, antes de duplicar o funil ou enviar páginas.
    - O CDP ficava disponível antes da navegação e o detetor tratava a ausência temporária do campo de password como autenticação. Esperar pela navegação e por evidência positiva do painel; uma página vazia/loading não prova login.
    - Revalidar a sessão depois de abrir `/funnels`, antes de clicar na navegação. Uma sessão expirada passa a `needs_login` em vez de um timeout de clique.
    - O script `funnelish-login.mts` deve abrir com `visible:true`; em headless o utilizador não conseguia autenticar-se. O perfil é `data/funnelish-profile`, distinto do Chrome habitual.
    - Nove testes aprovados, incluindo formulário de login atrasado, lista de funis vazia mas autenticada e expiração durante a navegação. O login real continua a exigir o utilizador; os testes não o substituem.

42. **Funnelish V3: aviso de boas-vindas bloqueia a duplicação (2026-12-21).**
    - Depois do login, a tentativa parava em `locator.hover` sobre a linha do modelo. A captura mostrava o modal “Funnelish V3 is here” a intercetar o rato.
    - Fechar apenas esse aviso conhecido (`.welcome-popup`, botão `Close`) antes de navegar/duplicar. O aviso aparece depois da navegação autenticada; uma verificação imediata de visibilidade podia passar cedo demais. Esperar brevemente pela montagem e confirmar que ficou oculto.
    - Não forçar cliques através do overlay nem fechar indiscriminadamente diálogos de clone/save. Testes cobrem o aviso atrasado e preservam outros diálogos.
    - Confirmação real sem duplicar: sessão autenticada, aviso fechado, linha do modelo acessível e um botão de clone encontrado. Isso verifica este bloqueio; não prova por si só que o envio completo terminou.

43. **Funnelish: abrir o editor pela aplicação, com a sessão da variante (Dentiva, 2026-12-21).**
    - O URL direto `editor.v2.funnelish.com/?mode=funnel_page&...` sem sessão podia redirecionar para o step. O timeout de 90 segundos era consequência dessa navegação, não falta de ficheiros nem necessidade de voltar a gerar as páginas.
    - Abrir o step autenticado e usar «Edit page». Manter a janela de origem aberta durante o handshake e trabalhar no popup real. Confirmar funil, step, página e presença de sessão antes de gravar; nunca guardar ou registar o identificador temporário da sessão.
    - Intercetar o config e bloquear Publish no contexto antes do primeiro pedido do popup. Rotas instaladas só no tab anterior não protegem nem preenchem o editor novo. Remover a interceção do config e o listener de revisões após cada Save, antes de verificar a persistência sem injeção.
    - Selecionar a variante exata e abrir o editor no seu painel, mesmo com uma só variante. Esperar pelo botão dentro do diálogo evita clicar no botão do header enquanto o painel ainda monta. Observar novas páginas do contexto: janelas com `noopener` não emitem `popup` no tab de origem. Rejeitar um destino diferente antes de gravar. Testes locais cobrem handshake, variantes, `noopener` e destino incorreto; a confirmação real tem de incluir Save, reabertura e comparação desktop/mobile.
    - O fim do login e o agendamento da retoma pertencem à mesma entrada da fila, para que esperar pela fila não termine antes de o trabalho seguinte estar agendado.
    - Confirmação real final: funil `1307362`, seis páginas gravadas e verificadas em desktop/mobile, variante Shopify preservada, produtos do Checkout e Upsell-Purchase preenchidos. Estado `completed` em `data/funnels/850959881a205b64e7a094a2.json`; prova por página em `projects/teeth-paste-nl-nl/funil/funnelish-save.json`. Revisões guardadas como rascunhos, sem Publish.

44. **Conversão: uma secção pode misturar rows e componentes irmãos (Dentiva, 2026-12-21).**
    - A Sales Page aprovada tinha 48 blocos; a secção do concorrente continha rows e a nossa secção de reviews como irmã. Filtrar apenas os filhos `row` apagava os dois títulos e as três reviews (8 blocos), bloqueando o envio a 83,3% de cobertura.
    - Preservar todos os filhos pela ordem aprovada: rows mantêm-se; grupos consecutivos de outros blocos passam a rows de uma coluna. Não reduzir a validação de cobertura para contornar a perda. Confirmação local no layout real: 48/48 blocos, zero em falta; regressão cobre rows antes e depois das reviews.

45. **Logo válido com ™ em `tspan` não pode bloquear o branding (Roller/Rollora, 2026-12-21).**
    - O download tinha terminado. As duas tentativas de branding criaram logo, master e bundles, mas o validador só reconhecia o trademark num `<text>` isolado. O SVG usava corretamente `<text>Rollora<tspan ...>™</tspan></text>` e era rejeitado como se o símbolo estivesse em falta.
    - Normalizar o `tspan` para um texto separado, preservando a fonte, cor, transformação e baseline medidos no SVG. Aplicar depois a mesma regra de proximidade ao nome e de recorte do canvas. Testes cobrem entidades, normalização repetida, posicionamento e preservação do desenho; não aceitar logos sem ™.
    - Recuperar a revisão criada com `reviewBrandDraft`, importar as fotografias de bundles existentes e retomar Media na fila do servidor; não consumir outra geração de logo/master/bundles por causa de uma rejeição sintática. Guardar cópia do logo, master original e estado antes da normalização. Um master com extensão WebP mas conteúdo PNG é convertido localmente pelo percurso de recuperação existente.
    - Confirmação real: revisão 2 de Rollora recuperada com bundles 1/3/5; estado `adapting`, 18 imagens em edição, em `data/branding/bb3e62aa3f44f63d622a24c2.json`. A retoma foi pedida pelo utilizador; isto confirma o desbloqueio do branding, não a conclusão da edição nem das páginas.

46. **Composição e capturas longas não podem bloquear traduções já concluídas (Roller/Rollora, 2026-12-21).**
    - **Atualização pela lição 52.** A deteção dos períodos da origem continua útil; a sua reposição por cima da garantia aprovada foi corrigida.
    - `Nó de texto em falta: b61`: ao cortar texto direto e preservar um filho `<strong>`, ficavam marcadores e índices antigos. Remover os marcadores consumidos e recalcular os índices dos nós preservados; não ignorar erros do renderer. Uma mesma frase pode ocupar um nó de texto na origem e um parágrafo inteiro no template: traduzir cada ocorrência pelo seu marcador efetivo.
    - Fixar a identidade dos itens do mapa antes de cortar secções. Recontar ocorrências depois de retirar o hero associa avaliações e CTAs repetidos à secção errada. Uma variante escondida sem entrada própria no mapa não pode ser associada à primeira ocorrência visível e manter cartões de oferta vazios.
    - Preservar frases com texto e `<strong>` como uma unidade, sem separar avaliação, nota e contagem em cinco parágrafos. Não copiar ícones SVG dos botões como conteúdo editorial. O componente de reviews conserva subtítulo **e** resumo da avaliação, além das fotografias e textos dos comentários.
    - Larguras inline calculadas para a captura (1440 px, margens negativas) passam a seguir o viewport quando a geometria comprova que eram secções de largura total. Componentes de reviews dentro de flex containers precisam de `min-width:0` e largura limitada à coluna.
    - O Chrome repetia o topo do advertorial depois de cerca de 16384 px numa captura de página inteira. O DOM e o scroll real continham o resto do artigo. Capturar páginas longas por segmentos de viewport e compor o PNG localmente; invalidar a cache da revisão visual quando o método de captura muda. Regressão real de 30000 px confirma cores distintas no início, meio e fim.
    - Rever alertas do agente contra o DOM e uma captura aproximada: a negação `niet` estava presente em b93. Corrigir apenas falhas confirmadas. Nomes localizados da mesma paciente ficaram uniformes; os períodos polacos `60-dniowa`, `60 dni` e `Testuj … 60 dni` são reconhecidos para conservar a garantia da origem conforme a regra de fidelidade já registada, sem alterar períodos de tratamento ou entrega. Prompts preservados.
    - Confirmação real: Roller em `awaiting_review`, 291/291 blocos, seis páginas, 12 capturas e `status:passed`, `issues:[]` em `projects/roller-nl-nl/funil/page-verification.json`. Revisão direta documentada em `run/recovery-review-answer.json`. Traduções existentes e media reutilizados; só a frase de avaliação recuperada precisou de tradução local. Não houve publicação nem envio para o Funnelish nesta recuperação.

47. **O hero gerado não pode ser substituído por uma imagem estática do concorrente (Roller/Rollora, 2026-12-21).**
    - O GIF `advertorial/generator/hero-r2-full-logo-r2.gif` já existia e estava concluído, mas `fillHero` escolhia primeiro o hero estático editado do concorrente. A Sales Page mostrava a senhora com o produto em vez da perna com o roll-on. O contexto também confundia uma correspondência automática de imagem com uma escolha manual.
    - Ordem: seleção manual explícita, hero gerado (preferindo a versão animada), hero editado do concorrente, master e origem. Uma imagem encontrada automaticamente pelo nome não constitui override manual. Regressão cobre GIF versus imagem estática, escolha manual e fallback sem hero gerado.
    - Confirmação local: desktop/mobile usam o GIF existente, 16 frames, 800×800, 2400 ms e loop infinito. Só o HTML da Sales Page mudou; seis páginas verificadas, sem erros. Evidência em `run/hero-review-answer.json` e `funil/verification/1-content-mobile.png`. Sem geração de imagens, retradução, publicação ou gravação em Funnelish. A versão corrigida aguarda nova revisão local antes de substituir o rascunho remoto.

48. **Hero: mostrar a preocupação real e manter uma pessoa visível (Rollora, 2026-12-21).**
    - Pedido do utilizador: manter uma pessoa com rosto visível no fundo. Neste produto, o foco visual são manchas castanhas na pele; uma perna vermelha com pressão do dedo e músculo luminoso comunicava dor/inchaço e foi rejeitada. Fundo aprovado: senhora sentada, rosto visível, a apontar para manchas castanhas na perna.
    - Os dois quadros de comparação devem ter uma diferença percetível em mobile, preservando textura, tom, exposição e enquadramento. Não representar inchaço quando o foco são manchas. O utilizador pediu reutilizar o GIF do círculo do hero original do concorrente; conservar os seus frames em vez de deixar uma macro estática ou inventar outra animação.
    - Versão final: `advertorial/generator/hero-person-skin-spots-r3-a258f31a.gif`, 97 frames, 4030 ms, 800×800, loop infinito, 2.184.464 bytes. Movimento confirmado dentro do círculo e zero píxeis em movimento fora dele. Pessoa, produto, quadros e fundo imóveis. Imagem estática correspondente com o mesmo nome em WebP. Ficheiros antigos preservados.
    - Regras permanentes atualizadas apenas no prompt único de Brand & Media, `agents/prompts/02-brand-and-media.md`. Prompt/instruções desta edição em `run/hero-person-skin-spots-prompts.md`; montagem e QA em `run/hero-person-skin-spots-manifest.json`; revisão em `run/person-hero-review-answer.json`. Nova Sales Page local verificada e a aguardar aprovação; nenhuma publicação ou gravação em Funnelish nesta alteração.

49. **O JSON, a geometria e a imagem carregada são provas diferentes (Roller e Teeth Paste).**
    - Comparar revisões pelo ID. `revision=latest` do editor aponta para outro HTML depois de uma edição. Usar o JSON enviado, o arquivo do concorrente e capturas de browser da revisão exata. Com 844 px de altura no viewport mobile, cortar segmentos de 900 px falhava o PNG longo. Usar a altura real e escala CSS nas secções 4 e 5.
    - Uma secção vazia no Dentiva continha rows e containers com slots sem conteúdo. Retirar a cadeia gerada por código, de dentro para fora, só quando não tem conteúdo ou imagem de fundo. Preservar os nós nativos do template, os espaçadores explícitos e os slots das colunas de uma estrutura ocupada.
    - Com o mesmo conteúdo em wrappers diferentes, o índice do filho não identifica o bloco. Associar estilos mobile pela identidade e unicidade do texto/media e do grupo. Blocos repetidos ambíguos não herdam o estilo do vizinho. Regras de slots do próprio template continuam intactas. Transmitir também família, peso, itálico, alinhamento e espaçamento de letras quando a tipografia mobile pede valores diferentes.
    - Os dois produtos separam a prova acima do título do corpo do benefício. Usar a geometria e a associação no mapa para levar a prova para um parágrafo editável próprio. Não copiar avaliações de outro produto. Um `<table>` ou um grupo com papel semântico de tabela transporta também o resultado visual das células. Quando o componente da Library não produziu a tabela, conservar o bloco inteiro, ícones e relações entre colunas em desktop/mobile.
    - Na Sales Page do Roller, a imagem de exemplo do slider continuou a carregar depois de falhar o envio do hero aprovado. Cobertura de texto e contagem de imagens deram uma validação enganadora. Se a imagem principal selecionada não tiver um URL resolvido no Funnelish, impedir que a página seja gravada com o exemplo.
    - Separar decisões contextuais e medições confirmadas. Números e vistos em listas exigem identificar o agrupamento editorial, sem impor os mesmos estilos a tudo. As novas reviews do Checkout Dentiva, a garantia e os ajustes manuais do order bump não autorizam modificar os componentes estáticos nem transportar valores para outro produto. Evidências, limitações e regressões na [auditoria dos dois funis](../docs/auditoria-funnelish-roller-dentiva.md).

**Ainda por decidir ou por fazer:**
- A barra fixa do concorrente ("Within reach when it counts · Free test glass included")
  é trocada pelo nosso sticky CTA, e essas duas frases perdem-se.
- A legenda do vídeo do especialista no hero ("Norman Brown, firefighter for 28 years")
  não tem lugar no nosso hero.
- Secção 5: quando o concorrente constrói a página em custom HTML (como o Knipora), o
  corpo inteiro vai para o Funnelish como um único bloco de código. Os nossos componentes
  lá dentro ainda não são separados em componentes nativos editáveis.
- O concorrente fala de "Britse wegen" (UK) num site NL. Falta o utilizador decidir se
  se adapta.
- Em `templateComposition.ts`, o percurso legado (sem arquivo visual) tem benefícios de
  bexiga fixos na sidebar do advertorial. Só servem para o Liviara e não podem aparecer
  noutro produto nesse percurso.

50. **Referência do produto em Brand & Media (Organizo, 2026-12-22).**
    - A seleção do generator inclui fotografias do produto e imagens com texto para traduzir. Escolher só pelo fundo mais uniforme fez uma infografia servir de referência. O SVG foi criado, mas faltaram o master e todos os packs.
    - Reutilizar o resultado da classificação do download atual. Excluir referências marcadas sem produto e dar prioridade às fotografias confirmadas. Usar o fundo como critério entre candidatas da mesma prioridade. A fotografia carregada e a referência manual mantêm a prioridade prevista no workflow.
    - Um logo vetorial pode declarar ™ num `<title id="…">` associado por `aria-labelledby`. O validador deve reconhecer o título com atributos e ajustar a caixa sem redesenhar os contornos. Se os artefactos já existirem, recuperar com `reviewBrandDraft`.
    - Verificação com o Organizo na revisão 3, a aguardar aprovação com logo, master transparente e packs de 1, 2 e 3. Regressões em `tests/same-product.test.ts` e `tests/logo-trademark.test.ts`. A escolha da referência usa código e a classificação já guardada.

51. **Cobertura por viewport na verificação (Organizo, 2026-12-22).**
    - O concorrente tinha introduções diferentes para os comentários em desktop e mobile. O verificador exigia as duas frases em ambas as versões, bloqueando uma tradução concluída.
    - Reutilizar os itens e a visibilidade das capturas originais para exigir cada texto no viewport correspondente. Um item comum continua obrigatório nos dois. Preservar a deteção de perda real e o vínculo aos hashes das páginas.
    - Regressão em `tests/page-verification.test.ts` cobre variantes diferentes e a remoção de uma variante obrigatória. Traduções existentes são reutilizadas.

52. **Revisão do Organizo e correções que persistem (2026-12-22).**
    - O adaptador semântico reuniu oito comentários numa fila com larguras destinadas a três. Reutiliza agora o carrossel existente, com largura limitada ao componente. A regressão de oito cartões está em `tests/library-adaptation.test.ts`.
    - A promoção dos benefícios aos slots do template deslocava a imprensa para depois dos benefícios. Os blocos de imprensa que antecedem o primeiro benefício são agora preservados antes dos slots, com imagens limitadas à largura disponível.
    - A montagem repunha o prazo de garantia da origem por cima da revisão local. Usa a garantia aprovada dos factos ou os 90 dias da referência de execução quando essa indicação não existe. `approvedGuaranteeTranslation` mantém durações de tratamento e entrega fora desta substituição. Regressão em `tests/source-guarantee.test.ts`.
    - Preços e packs corrigidos na revisão local vêm dos parâmetros atuais. Mapas e logótipos de entrega também exigem revisão visual de localização. A tradução do texto por si só pode deixar a geografia errada. Originais preservados e duas imagens revistas guardadas como novas versões.


    **Princípios de construção confirmados neste processo.**
    - Interpretar os blocos pelo significado e pela geometria em cada viewport. A identidade de um bloco e as suas ocorrências são coisas distintas. As ações dos oito comentários partilhavam os mesmos identificadores, e a formatação precisava de chegar a todas as ocorrências.
    - Preservar a ordem visual ao substituir componentes. Um benefício pode passar para um slot do nosso template, mas a imprensa que o precedia continua antes dele. A cobertura textual também tem de respeitar as variantes de desktop e mobile.
    - Preservar a organização original quando ela é legível. No quadro de quatro benefícios, a solução final manteve duas colunas e encurtou duas expressões neerlandesas equivalentes. Empilhar todos os cartões não passa a ser uma regra geral. Tipografia, largura e comprimento do texto têm de ser avaliados em conjunto.
    - Distinguir corpo editorial de interface compacta. As ações de comentários precisam de espaçamento, ícones e dimensões próprios. As caixas internas herdadas da origem não podem continuar a impor larguras incompatíveis com o texto traduzido.
    - O título do template pode já conter a marca. Retirar a repetição apenas da promessa desse título, preservando menções legítimas no corpo. Regressão em `tests/template-composition.test.ts`.
    - Ler métricas inteiras. Espaços, espaços inseparáveis e entidades HTML podem separar os milhares. Quando existe um valor explícito no mapa semântico, usá-lo no hero. Neste caso, «12 523» tinha sido reduzido incorretamente a «523».
    - Uma capa de vídeo carregada não comprova movimento. Recuperar o GIF descarregado pela proveniência, incluindo a cópia guardada quando a seleção foi movida. Um GIF pendente em Media continua a exigir acompanhamento próprio.
    - Tratar números de exemplo dos componentes como placeholders. O stock dos CTAs usa o valor explícito da origem ou é escondido quando esse dado falta. A marca, os preços, os packs e a garantia seguem as respetivas fontes autorizadas.
    - Confirmar a última correção pela diferença efetiva. Na conclusão, cinco páginas eram idênticas à revisão anterior e a Sales Page diferia apenas nos quatro números de stock, de 5 para 7. A revisão direta usou essa comparação e a captura atual. Não foi necessário voltar a traduzir o funil.

    **Âmbito e pontos que exigem julgamento.**
    - Correções no servidor com regressões incluem o carrossel semântico, a garantia aprovada e a marca única no título. O conjunto final de composição e verificação passou 36 testes. O Organizo passou a validação real das seis páginas e 12 capturas. Isto não comprova execução real em todos os concorrentes futuros.
    - São decisões deste produto os valores dos packs, o texto neerlandês revisto e as novas imagens de entrega. O uso de ícones neutros evita atribuir uma transportadora sem confirmação.
    - A equivalência visual entre grelha, lista e carrossel depende do contexto. Não ficou demonstrada uma regra universal para trocar uma disposição por outra. Conservar a disposição da origem e recorrer ao componente autorizado quando a sua capacidade e legibilidade estiverem comprovadas.
    - Evidência detalhada em `projects/organizer-nl-nl/run/translation-review-repair-2026-12-22.md` e `translation-final-review-evidence.json`. A escolha de duas colunas é a solução observada neste funil, não uma regra baseada no produto ou no concorrente.

53. **CSV Shopify automático e SKU por quantidade (utilizador, 2026-12-22).**
    - Depois de sincronizar o produto em `ec_products`, criar automaticamente `run/shopify-products.csv` com o cabeçalho do ficheiro fornecido. A primeira sessão indica o caminho do ficheiro.
    - Cada bundle dos parâmetros gera uma variante da opção `Bundle`. O valor da opção usa `quantidadexMarca™`, sem espaços, como `2xDentiva™`, `4xDentiva™` e `6xDentiva™`; a quantidade inclui as unidades grátis. O símbolo ™ é obrigatório no fim do nome. O SKU usa `quantidade_NomeProduto`, preservando o nome aprovado, como `2_Dentiva`, `4_Dentiva` e `6_Dentiva`.
    - As fotografias dos packs são associadas pela quantidade no manifest de branding, nunca pela ordem dos ficheiros. Incluir URLs públicos em `Variant Image` e `Image Src`, reutilizando uploads por hash; falhas ficam registadas sem bloquear o CSV. A marca escolhida atualiza o nome nas opções, nos SKUs e no título. O handle e as quantidades das opções mantêm-se nas retomas. As versões anteriores do CSV são preservadas.
    - O importador de encomendas reconhece o prefixo numérico antes de `_`. Multiplicar as unidades do pack pela quantidade de packs comprados para calcular as unidades físicas e o custo. O teste cobre dois packs de seis como 12 unidades.
    - Proteção em `shopifyProductCsv.ts`, `cortexSync.ts` e `orderQuantity.ts`. Regressão em `tests/shopify-product-csv.test.ts` e `tests/order-quantity.test.ts`. O CSV desta operação descreve as bundles dos parâmetros. A importação no Shopify é uma operação posterior.

54. **Envio interrompido e correspondência responsive de grupos (Organizo, 2026-12-22).**
    - Um `fetch failed` na secção 5 não significa que nenhuma página tenha chegado. Consultar `funnelish-save.json`, as revisões atuais e os eventos antes de repetir. No caso observado, cinco páginas tinham revisão gravada e a última continuava na revisão inicial; a sales page tinha também uma verificação mobile falhada.
    - Dois títulos diferentes entre desktop e mobile impediam a correspondência do scope inteiro e eliminavam os estilos mobile de grupos interiores que eram iguais. Recuperar grupos únicos com o mesmo tipo e o mesmo conteúdo completo, mesmo sob wrappers/antepassados diferentes. Nunca emparelhar grupos ambíguos por posição, ID do concorrente ou profundidade fixa. Preservar os componentes estáticos do template.
    - Leituras da API Funnelish têm timeout e até duas repetições para falhas de transporte ou HTTP 408/502/503/504. Erros identificam método, endpoint e causa técnica, sem credenciais. Escritas não se repetem automaticamente: uma ligação interrompida pode ter ocorrido depois da gravação.
    - Grelhas e carrosséis precisam também de geometria, além da orientação. Recolher o número de colunas e o overflow por viewport e as larguras mobile. Preservar a grelha e o `flex-basis` dos cartões com CSS de apoio nos componentes nativos criados; percentagens sem impedir shrink comprimem todos os cartões. Não alterar os componentes estáticos do template.
    - O renderer Funnelish impõe também `max-width` às caixas. Ao preservar larguras de uma grelha/carrossel, remover explicitamente esse limite nas caixas geradas; `flex-basis` sozinho não chega. Verificar larguras reais no browser por viewport: uma altura total aceitável pode esconder cartões comprimidos. O teste de regressão reproduz o limite de 25% e confirma que o verificador recusa a geometria comprimida.
    - Gravar o estado da secção 5 numa fila por ficheiro: notificações de progresso concorrentes não podem sobrescrever o estado final depois de concluir. Regressão em `funnel-setup.test.ts`.
    - Não aumentar a tolerância da verificação de altura para contornar colunas estreitas. Corrigir a geometria e voltar a verificar desktop/mobile em rascunho, sem Publish. Proteção em `funnelishLayout.ts` e `funnelishApi.ts`; testes em `funnelish-viewport.test.ts`, `funnelish-convert.test.ts` e `funnelish-api.test.ts`.

55. **Revisão bloqueada por composição e factos inconsistentes — Aurelo (2026-12-22).**
    - Tradução completa e revisão aprovada são estados diferentes. Neste caso, os 156 blocos estavam traduzidos; a revisão encontrou 11 problemas concretos. Retomar com cache, corrigir os componentes e rever os hashes novos, sem voltar a traduzir a página inteira nem aceitar um relatório antigo.
    - Preços da oferta final vêm dos parâmetros, tal como os do hero. Aplicar a substituição apenas aos dois valores monetários identificados numa secção `offer`, depois da tradução, preservando texto, ênfase e outras quantias. Não alterar preços noutras secções por substituição global.
    - Uma comparação desenhada em colunas independentes precisa de linhas partilhadas para conservar o alinhamento de texto e ícones. Preservar todas as alternativas e resultados originais. ~~Usar a Library quando representa o grupo completo; uma comparação de três resultados não deve perder uma coluna para caber num componente de dois produtos.~~ **Substituído em 2026-12-23:** a comparação vai sempre para o `comparison-table`, com as alternativas num só cartão (ver cábula ativa). O logótipo precisa de contraste com o fundo do cabeçalho.
    - Promover só o prefixo contíguo de benefícios para os slots do template. Uma garantia, comparação ou outra secção intercalada impede puxar benefícios posteriores para cima dela. A âncora preferida das reviews é o título editorial; uma imagem de rating reutilizada mais acima não determina a posição da secção. Medir a ordem pelo percurso DOM, sem depender de uma profundidade fixa.
    - Conservar a disposição de selos quando legível. No caso observado, os quatro pares imagem/texto precisaram de duas colunas mobile; a regra reutilizável é conservar cada par e dar largura suficiente ao texto, sem impor quatro colunas a 390 px.
    - O alias de autoria do mapa prevalece sobre nomes escolhidos independentemente numa tradução em cache. Confirmar também legendas dentro das imagens: neste caso duas fotografias que não tinham entrado na seleção precisaram apenas de localizar as legendas. Originais preservados.
    - Imagens editoriais ligadas por `a > picture > img` precisam de largura máxima também nos invólucros: um anchor com largura intrínseca pode deslocar a imagem para fora do artigo mesmo quando o `img` parece responsivo. Títulos omitidos no mapa devem ser corrigidos no artefacto semântico, não por uma exceção com o texto do produto no código.
    - Proteção em `libraryAdaptation.ts`, `pageMap.ts`, `visualComposition.ts` e `siteTranslation.ts`. Testes de preços, comparação, selos, autoria e âncora de reviews em `library-adaptation.test.ts` e `page-map-text.test.ts`; regressão completa com `visual-composition.test.ts` e `site-translation.test.ts`: 39 testes passaram. Evidências em `projects/ear-cleaner-nl-nl/run/translation-repair/`. Aprovação humana e envio ao Funnelish continuam por fazer.

56. **SVG aceite na galeria mas rejeitado pelo browser — envio Aurelo (2026-12-22).**
    - Um HTTP 200 no upload não comprova que o recurso é utilizável como imagem. A Sales Page foi guardada, mas a verificação encontrou 12 imagens partidas; o CDN Funnelish servia SVGs locais do logótipo/ícones com `Content-Type: text/plain; charset=utf-8`.
    - Preservar os SVGs originais. Antes do upload, converter a cópia local de SVG estático para PNG transparente com resolução limitada. Calcular o hash/cache sobre os bytes efetivamente enviados, para não reutilizar o URL `.svg` inválido guardado anteriormente. GIFs e outros formatos mantêm os seus bytes.
    - Verificar a página no browser depois de gravar, em desktop/mobile, sem diminuir a validação de imagens. Reenviar apenas a página afetada; preservar as restantes revisões e edições manuais. Sem Publish.
    - Implementação em `funnelishSave.ts`, com versão de upload incluída no fingerprint do conversor. Regressão em `tests/funnelish-image-upload.test.ts`: PNG real com alpha, dimensões limitadas, cache antigo ignorado, deduplicação por conteúdo e original intacto. Testes da API também passaram.

## Como verificar um site novo antes de aprovar (secção 4)

1. **A sales page tem corpo?** Corre `npx tsx scripts/check-composition.mts <id>` (compõe localmente, sem IA) e
   lê os avisos ⚠. "Corpo do concorrente 0 caracteres" quer dizer que a captura foi toda excluída.
2. **O hero tem título, USPs e botão visíveis?** Procura `data-hidden-template-sample`
   num wrapper grande.
3. **O bloco tem mais de 6 textos?** Poucos blocos traduzidos na sales page é sinal de
   alarme.
4. **Depois da secção 5:** compara as alturas desktop/mobile do aprovado com as do
   Funnelish (a verificação já o faz). Uma diferença acima de 20% é quase sempre um
   estilo desktop congelado.
5. **Antes de aprovar/enviar para o Funnelish:** confirmar `status: passed` e `issues: []`
   em `funil/page-verification.json`, abrir as capturas em `funil/verification/` e rever
   as páginas. O relatório tem de corresponder aos HTMLs, imagens e mapa atuais.
   Um build que passa, uma contagem de caracteres ou um reinício do servidor não
   demonstram, por si só, que os componentes e as imagens estão corretos.

## Arquivo da antiga cábula de composição visual

Observações e instruções registadas em dezembro de 2026. A cábula ativa no topo deste ficheiro governa os próximos produtos, incluindo quando uma decisão posterior substitui uma instrução antiga.

Esta referência complementa os contratos existentes. Não substitui nem modifica os prompts de tradução, branding, validação ou Funnelish. Não autoriza chamadas pagas, publicação ou secção 5.

### Tipografia aprovada pelo utilizador

Converter diretamente o **corpo editorial do concorrente para Poppins**, com **headlines a26px e texto a18px**, em desktop e mobile. Esta é uma adaptação autorizada, não uma diferença por resolver. Não gastar investigação a igualar famílias ou ficheiros de fontes do concorrente. Conservar negritos, destaques, agrupamentos, ordem, larguras e espaçamentos. Navbar, footer, estrutura/elementos da nossa hero e pequenos elementos de UI conservam a apresentação dos seus componentes do template.

O Download continua a arquivar o original sem esta conversão. A normalização é determinística na composição, antes de apresentar a preview. Capturas públicas brutas permanecem guardadas; quando se compara o fluxo de texto, pode apresentar-se também uma referência com a mesma tipografia aprovada, claramente identificada. Reflow causado por esta regra não deve ser confundido com perda de estrutura. A tradução não redefine tipografia.

### Processo obrigatório

1. Identificar os arquivos e os seus manifestos antes de ler o contrato editorial legado. Confirmar desktop/mobile, fontes, recursos, estados, screenshots e geometria. Se o arquivo completo existe, não o reduzir à lista antiga de parágrafos.
2. Abrir os URLs públicos da biblioteca e validar a reconstrução local **sem concorrente**. Consultar os JSONs do editor existentes para confirmar componentes; declarar quando um export não existe. O DOM público arquivado é evidência, não um export inventado do editor.
3. Advertorial: usar navbar editorial desktop/mobile, footer e sidebar reais da biblioteca. Conservar integralmente a ordem e os agrupamentos do body do concorrente por defeito. Sales Page: conservar navbar, footer, hero e os campos/componentes existentes. As quatro páginas finais usam diretamente os templates e exclusivamente as substituições autorizadas.
4. Preencher campos nos nós originais. Não acrescentar spans a texto direto em flex/grid. Não reconstruir o título da hero quando os seus spans/strong já existem. Não alterar negritos, parágrafos, destaques ou imagem para caber numa contagem fixa de campos.
5. Se é necessária interpretação editorial, consultar o contexto compacto: screenshots completos, recortes de secção, geometria, hierarquia, tipografia, assets e estados. Abrir os ficheiros apontados. Não enviar HTML/CSS completos desnecessariamente. Extração, importação de CSS, associação de recursos e renderização são determinísticos no servidor.
6. Guardar decisões num plano de dados por produto com motivo e evidência. IDs do concorrente só pertencem a esse plano, ligado ao SHA256 dos snapshots, nunca a condições no backend. Componentes estruturais pertencem à biblioteca; texto/imagens do produto pertencem ao projeto. Uma alteração da captura exige rever o plano.
7. Reutilizar cache, traduções e assets apenas quando compatíveis. Associar media por proveniência exata (URL/hash), nunca pela posição ou semelhança. Resultado antigo sem vínculo fica preservado e assinalado. Sem imagem acessível, preservar o espaço e dimensões, sem ícone partido.
8. Compilar os estágios template → source → branding → translation → final, em cópia isolada. Separar alterações editoriais das operações de tradução. Não gastar créditos reais em testes.
9. Capturar página inteira a1200px e390px, DPR1/zoom normal, mesmas condições, após fontes/imagens/layout estabilizarem. Abrir/fechar FAQs e outros estados editoriais; medir o container realmente recortado, não apenas o retângulo do texto que existe dentro dele.
10. Para cada diferença, identificar elemento, origem, correção, novo HTML e screenshot. Repetir. Comparar pixels em versões equivalentes; com idioma/branding diferente, comparar geometria, componentes, estilos e fluxo. Guardar prints brutos e explicar exclusões; nunca esconder um erro numa máscara ou numa percentagem global.
11. Validar o controller/rotas/recursos reais, além do renderer isolado. Não declarar conclusão antes de verificar as seis páginas nas duas larguras. Guardar estado e próximo passo progressivamente.

### Erros concretos a evitar

- O wrapper real do browser precisa de margem zero; preservar só o body espelhado deixa os8px de margem padrão.
- Dois DOMs responsivos precisam de IDs e grupos radio separados. O rádio oculto pode desmarcar o visível.
- CSS do concorrente não pode entrar em componentes nossos que reutilizam IDs Funnelish. Isolar também cada instância da biblioteca. Regras que nomeiam a raiz precisam de `:scope` nesse contexto.
- Copiar apenas o subtree pode perder CSS definido fora dele. Recolher as regras relevantes e fontes, incluindo os estados que só correspondem depois da interação.
- Não bloquear a composição para reproduzir a fonte do concorrente: aplicar Poppins26/18. O isolamento técnico existente apenas evita que fontes externas afetem os nossos templates.
- Hero mobile não deve receber as dimensões desktop do logo. Preservar proporção do espaço quando a imagem muda.
- Substituir innerHTML após formatar strong pode desfazer a formatação. Estilos persistentes devem sobreviver à tradução.
- Remover o footer de um componente composto pode duplicar o padding da fronteira. O espaçamento deve pertencer a uma única fronteira.
- `[open]` de um disclosure nativo precisa dos estilos originais do estado ativo, incluindo bordas e ícone. Não copiar scripts de tracking ou runtime do concorrente.
- Uma FAQ com a palavra `order` ou `bestelling` não é um botão de compra. Reconhecer o componente antes de classificar a ação.
- Não descartar variantes ocultas de accordions/carousels como se fossem conteúdo morto. Excluir duplicados de viewport apenas quando a geometria e a estrutura justificam.
- Não usar um recorte antigo da hero quando existe o GIF/asset original completo.
- Não corrigir fidelidade copiando marcas ou ofertas erradas da referência manual. Aplicar os factos aprovados e documentar a diferença.

### Decisões observadas no exemplo Liviara

| Página/secção | Concorrente observado | Versão manual observada | Regra reutilizável e limite |
| --- | --- | --- | --- |
| Advertorial, enquadramento | Chrome e apresentação próprios do concorrente | Navbar editorial, sidebar e footer da nossa biblioteca | Separar chrome de body; copiar os componentes reais e suas variantes |
| Advertorial, narrativa | História com parágrafos, imagens e destaques, incluindo blocos de produto adicionais | Mesma progressão narrativa em grupos editoriais nossos; algumas imagens/blocos adicionais não aparecem | Conservar ordem/agrupamentos e parametrizar os grupos; omissões exigem evidência neste produto, não viram regra geral |
| Advertorial, prova/garantia/comentários | Componentes próprios e nomes da origem | Componentes nossos de prova, garantia e comentários, com conteúdo localizado | Usar a estrutura validada e preencher dados aprovados; não inventar prova social nem intenções do autor |
| Sales, hero | Hero do concorrente | Hero da nossa biblioteca com seus componentes e campos preenchidos | Preservar a hero; mapear promessa, oferta, USPs, imagem e comentário sem refazer a estrutura |
| Sales, benefícios | Blocos visuais alternados de imagem/texto | Quatro componentes nossos, incluindo captions de confiança | Mapear grupos completos quando compatíveis; extras do concorrente não podem desaparecer para manter um número fixo |
| Sales, mecanismo/reviews | Ordem e apresentação do concorrente | Mecanismo/ingredientes antes das reviews | É uma decisão observada nesta adaptação; não assumir que qualquer novo produto requer reordenação igual |
| Sales, oferta | Cartão adicional separado | Oferta nas posições existentes da hero/CTAs | Evitar duplicação quando a referência validada prova essa equivalência; não omitir automaticamente ofertas de outros produtos |
| Sales, largura/FAQ | Gutters e runtime próprios da origem | Secções de página inteira e cinco FAQs no desenho da biblioteca | Componentes de página inteira devem preservar largura/estados fora dos gutters da origem |
| Quatro páginas fixas | Não usadas como referência visual | Templates Louvidian | Não adaptar estrutura a partir do concorrente; aplicar só substituições autorizadas |

É observável **o que mudou**. A intenção de aumentar confiança, simplificar compra ou melhorar conversão é uma inferência, não um facto comprovado por screenshots. Não incluir essa inferência como requisito obrigatório para produtos futuros.

Sem uma versão manual de referência, preservar o body completo do concorrente e adaptar ao nosso enquadramento com estas regras estruturais. Não reproduzir omissões específicas de Liviara por memória.

### Regras de conteúdo do utilizador (2026-12-15)

**Atualização pelas lições 28, 40 e 52.** Os valores comerciais seguem os parâmetros e a garantia aprovada. Preservar a atribuição de factos externos, conforme a referência de execução. As formulações gerais abaixo conservam a decisão histórica.

- O objetivo é **copiar o concorrente** (o site descarregado) e adaptá-lo ao nosso template. O Liviara é só o teste de não-regressão, não é um modelo a copiar.
- **Não pôr em causa o conteúdo do concorrente.** Alegações, médicos, "aprovado por N médicos", números de clientes, ratings, urgência e garantias da origem mantêm-se como estão: se o concorrente o diz, a responsabilidade é dele. A revisão não remove nem suaviza estas afirmações, nem as bloqueia como "risco". Só pode assinalá-las como nota, se o prompt de tradução o pedir. O código continua a não *acrescentar* prova que não exista na origem nem nos parâmetros.
- **Coerência entre o advertorial e a Sales Page.** Uma pessoa, médico, marca, número ou história referida numa página tem de aparecer igual na outra (por exemplo, "Dr. Sophie" no advertorial ⇒ "Dr. Sophie" na Sales Page). A localização de nomes e cidades para o país de destino tem de ser a mesma em todo o funil.
- **Cidades e referências locais** do país de destino em todo o funil. Isto já está coberto por `translation-prompt.md` e por `03-translation-execution.md`, que não se alteram.
- Melhorar a conversão (história, persuasão, CTA) é permitido e desejável. Tornar a copy mais agressiva do que a do concorrente é um passo à parte, que só se faz a pedido.

57. **O que o utilizador corrigiu à mão na Sales Page da Towella (Noruega, 2026-12-25).** Testes em `tests/funnelish-library.test.ts`.
    - **Regra geral: um componente da biblioteca aprovado na secção 4 chega inteiro ao Funnelish.** A tabela comparativa tinha ícones SVG, não ✓/✗ em texto; a conversão não a reconhecia e desmontava-a em caixas. Agora é lida pelas classes do próprio componente (`LayoutNode.comparison`), e perder um componente dá erro no envio (`lostComponents`).
    - **Regra geral: HTML só quando o Funnelish não o faz de forma nativa.** Colunas numa só linha são nativas, sem bloco de CSS; um bloco custom só com texto passa a título/parágrafo.
    - **Regra geral: os widgets do template levam o texto aprovado** (`replaceTexts`). A barra de confiança saía em neerlandês. A faixa de pagamentos da Holanda/Bélgica só fica em nl e fr-BE.
    - **Regra geral: só se usam fontes que a página carrega.** As outras passam a Poppins.
    - **Comentários** (cartão do utilizador, `components/reviews`): fundo branco, sombra leve, fotografia a toda a largura, nome sem cidade, texto sem aspas, linha de compra verificada à parte. A linha só existe se estiver na página aprovada. Uma tira de estrelas (131×20) não é uma fotografia. A página local da secção 4 usa os mesmos cartões (`reviewCards.ts`, com teste em `tests/review-cards.test.ts`): cidade, aspas exteriores e proporção original da fotografia não são conteúdo em falta na revisão. O primeiro cartão do template tinha a fotografia fixa em 345×313, com branco dos lados; agora todas ocupam a largura do cartão. No Funnelish, a fotografia do cartão não leva largura nem altura, como nos cartões do utilizador: só com altura encolhe e deixa branco dos lados; com as duas, o servidor de imagens estica a cara.
    - **Variante Shopify: não há página de checkout.** As bundles (`components/shopify-bundles`, HTML do utilizador) ficam logo a seguir aos comentários, no contentor com o ID `bundles`, e todos os botões de compra descem até lá. As imagens sem altura definida carregam logo nesta variante (`loadBeforeScroll`): a carregar durante a descida, empurravam as bundles para fora do ecrã. Preços e fotografias vêm dos parâmetros e da marca. Nota e portes grátis só aparecem se a página aprovada os afirmar. Uma bundle sem link fica com o botão desativado e o log avisa.
    - **Decisão do caso:** a Towella (Noruega) vende só com Shopify Payments; 1 conjunto = 8 peças.
    - **Links do checkout (decisão do utilizador, 2026-12-26):** não se escrevem à mão. A secção 5 procura-os na loja do mercado antes de enviar (`storeLinks.ts`, com teste em `tests/store-links.test.ts`). Cada mercado tem a sua loja: Holanda e Bélgica em euros, Noruega em coroas. Produto em falta, moeda ou preço diferentes, ou link que não abre: nada é enviado.

### Regras do utilizador a partir dos funis feitos à mão (Knipora e Inhalis, 2026-12-17)

**Atualização pelas lições 37, 40, 49 e 52.** Aplicar as exceções factuais de localização, conservar o quinto benefício real e exigir correção dos erros finais comprovados. As escolhas de UI e componentes destes exemplos têm o âmbito do respetivo produto.

Os guias completos estão em `funnelish-library/ESTRUTURA-MANUAL-KNIPORA.md` e `funnelish-library/ESTRUTURA-MANUAL-INHALIS.md`.

- **Tom: a mesma agressividade do concorrente, nem menos nem mais.** Se o concorrente já é agressivo, chega. Suavizar é um erro, venha de onde vier (tradutor, revisão ou adaptação): no Inhalis, um tradutor externo suavizou os testemunhos. Intensificar também não se faz.
- **Todo o contexto vai para o mercado de destino.** Cidades, pessoas, médicos, especialistas e instituições mudam para o país de venda. Se se vende para a Holanda, "240 especialistas britânicos" passa a "240 especialistas holandeses" (ou belgas, no mercado NL/BE). No funil não pode ficar nenhuma referência ao país do concorrente; a verificação automática assinala as que escapem.
- **Pacotes de preço e ofertas nunca vão para a Sales Page.** O funil tem uma página de checkout própria para isso. Os pacotes do concorrente não entram, e isto não conta como "secção do concorrente em falta".
- **Primeiro decide-se o caso:**
  - concorrente parecido com o template: mapeia-se 1:1, e os blocos imagem + texto do concorrente vão para os 4 blocos "BASED ON USP";
  - concorrente diferente: constrói-se com componentes nativos, como no Knipora.
- **Hero:** o nosso é a base. A prova do hero do concorrente entra (cartão de avaliação, caixa do médico). O subtítulo do concorrente sai. Levam sempre 5 USPs curtas, sem negrito.
- **Prova repetida:** a linha Trustpilot da nota e do número de avaliações vai debaixo de cada imagem dos blocos imagem + texto.
- **Nomes localizados iguais em todo o funil:** o autor, os médicos e as pessoas das histórias. Não pode ficar nenhum nome, instituição ou país do concorrente (por exemplo "Mitchell" ou "British Journal").
- **Comentários do Facebook:**
  - traduzidos;
  - com nome e avatar do mesmo género que o original;
  - no mesmo número que no concorrente.
- **Verificação automática** (`backend/services/funnelQa.ts`):
  - no fim da tradução, as notas "⚠ Verificação do funil" assinalam:
    - texto por traduzir;
    - o país do concorrente;
    - nomes e marca do concorrente;
    - traduções muito mais curtas do que o original (cortadas ou suavizadas);
    - contadores com data fixa já passada;
  - na secção 5, o registo assinala contadores expirados e imagens fora do Funnelish.

  As notas não bloqueiam nada, mas cada uma tem de ser vista antes de aprovar.

### Aprendizagem entre produtos

- **Exemplos curados** (versionados): `agents/references/adaptation-examples/*.json`.
- **Exemplos aprendidos** (estado local): `data/learning/adaptation-examples/<projeto>.json`. São gravados automaticamente quando a tradução é aprovada (`approveTranslation` → `recordApprovedAdaptation`, só código).
  - Fontes: o `funil/visual-adaptation.json` aprovado e o `funil/lessons.json` do projeto.
  - Formato de `funil/lessons.json`: `[{"page":"content","text":"..."}]`. Durante a revisão, escrever lá o que funcionou e o que não funcionou.
- O planeador (`VISUAL_PLANNER=1`) lê as duas pastas: valores aprendidos por campo, operações por página e lições.
- Para promover um exemplo aprendido a curado, copiá-lo para `agents/references/adaptation-examples/` e fazer commit.
- As regras gerais (como as desta página) ficam aqui. As lições específicas de um componente ficam no `lessons.json` do produto.
