# Como o utilizador montou o Knipora à mão (16/12/2026) — a estrutura a replicar

Fonte: funil 1305181. Sales page 5770653 (step 4775116), advertorial 5770656 (step 4775117).
Template: funil 1300866. Concorrente: safe-pro.co (SafePro X).
Árvores completas: `tmp/manual/{sales,adv}-outline.txt` e `tmp/manual/tpl-{sales,adv}-outline.txt`.

## Regra-mãe

O padrão é o resultado aprovado no Kalmera: componentes nativos e editáveis no Funnelish.
Copia-se o conteúdo do concorrente (imagens, GIFs, textos, ordem dos argumentos) e
**veste-se com os blocos do nosso template**. Isto vale seja qual for a forma como o
concorrente construiu a página (o SafePro tem o corpo inteiro num único bloco de código).

Depois de copiar, **melhora-se**: o mesmo conteúdo, mais bonito e com mais confiança.
O objetivo é que o cliente confie no site e compre.

Só vai em código personalizado o que o Funnelish não faz nativamente:
- contador da barra do topo;
- barra de stock;
- tabela comparativa;
- carrossel de avaliações.

Um bloco de código com o corpo da página nunca é aceitável.

## Sales page — mapa template → concorrente

Ordem final que o utilizador montou (ids nativos do Funnelish):

| # | Bloco | Origem | Estrutura (dependências) |
|---|---|---|---|
| 1 | Barra do topo | **nova, estática em todos os sites** | `section 901485 > row > custom 465624` (contador "✦ EXCLUSIEVE KERSTAANBIEDING · Dagelijkse aanbieding · UUR MIN SEC") |
| 2 | Logo | template | `section 610469 > row > image 557282` (logo do produto em SVG) |
| 3 | Hero | **template, obrigatório** | ver "Hero" abaixo |
| 4 | 3 passos | concorrente → construído à mão | `container 625726 (row, 1 slot)` > `headline 21071` + `container 648183 (row, 3 slots, mobile column)` > 3 × `container (row, 1 slot, fundo tema 6%)` > `headline "1. …"` + `image (GIF)` + `paragraph` ; depois `paragraph 994544` (frase de fecho) |
| 5 | "Weet dat het werkt" | bloco imagem+texto do template (USP) | `container 487945 (row, 2 slots, fundo tema 6%, mobile column)` > [`image GIF`] [`container column` > `headline` + `paragraph` + `button` + `paragraph stock`] |
| 6 | "Al het andere…" | concorrente → cartões à mão | `container 850594` > `headline 7070` + `container 271534 (row, 2 slots)` > 2 × `container (fundo tema 16%)` > `image GIF` + `headline` + `paragraph` |
| 7 | Tabela 8 kenmerken | **tabela do utilizador** (código) | `custom 54429` (cor do tema, foto do produto) |
| 8 | Testemunhos | **componente do template** | `container 575649` > `container 223514 > headline "★★★★★ Wat klanten zeggen…"` + `container 615211 (row, 3 slots)` > 3 × cartão: `container column` > [`image GIF` + `container row (13.6/53/auto)` > `image bandeira` + `headline nome` + `image trustpilot`] [`paragraph "texto"`] |
| 9 | FAQ | template | `section 94352` > `headline` + `faq × N` (as perguntas do concorrente; os slots a mais apagam-se) |
| 10 | Rodapé | template | contactos, informação e copyright, iguais em todos os sites |
| 11 | Sticky | template | `section 158235` (fundo cor do tema) > `button` |

Blocos do template que saem quando o concorrente não os tem:
- os 4 blocos "BASED ON USP1..4" (imagem + título + texto + botão, alternados com `row-reverse`);
- o bloco opcional de garantia.

Os argumentos do concorrente ocupam o lugar deles.

### Hero (obrigatório, sempre)

`container 765615 (row; mobile column)`:
- `[imageSlider 670628]`
- `[container 513258 (column, 5 slots)]`, com por esta ordem:
  1. avaliação: `container 615352 (90px/120px/auto)` > `image estrelas` + `paragraph "Uitstekend 4,8"` + `paragraph "13.591 Beoordelingen"`;
  2. `headline 844062` "**Produto™ | Promessa**". O template pede *Function/Promise + Pain-point solution + Time Frame*. Exemplo: "Knipora™ | Ontsnap uit je auto in 6 seconden";
  3. preço: `container 292809` > `headline "€60,00 €29,95"` + `container (fundo vermelho)` > `image etiqueta` + `headline "50% OFF"`;
  4. **5 USPs, sempre 5**. Cada um é `container (row, 10%/auto)` > `image ✓` + `paragraph`:
     - USP1: a promessa central;
     - USP2: sub-benefício da promessa;
     - USP3: a vitória psicológica;
     - USP4: no template, "Klinisch/Dermatologisch getest". No Knipora, que não é cosmético, o utilizador pôs mais um benefício real do concorrente ("Binnen handbereik wanneer het telt");
     - USP5: **"Geen resultaat? Geld terug!"** (fixo).
  5. `custom 365719` barra de stock, `button 434501` (cor do tema), `headline "Actie eindigt vandaag om 23:59"`, `container > image métodos de pagamento`;
  6. **comentário estilo Facebook**: `container 781964 (15%/auto)` > `image avatar` + `container column` > `container (fundo cinza)` > `paragraph` (testemunho real do concorrente, 24–40 palavras) + `container (70/30)` > "Vind ik leuk · Antwoorden · 3d" + 👍 32.

**USPs: decisões do utilizador:**
- Mesmo quando o concorrente não tem secção de USPs (o SafePro não tem), o agente cria as 5 a partir do conteúdo da página: o que o produto faz, como, e porque é melhor.
- Devem ser **curtas e agressivas**. As do Knipora ficaram compridas demais. Bom exemplo, a sidebar do advertorial: "Twee slimme noodfuncties · Drukken zonder zwaaien · Veilig afgeschermd snijmes · Direct binnen handbereik · Meer gemoedsrust onderweg".
- Afirmação que precise de comprovação (suplementos, saúde): **mete-se na mesma**, porque se o concorrente diz, é porque tem. Acrescenta-se um asterisco (*) e o utilizador põe a nota por baixo.

### Melhorias que o utilizador fez em relação ao concorrente

- Os 3 passos ficam em cartões com fundo na cor do tema (6%), título numerado na cor do tema e GIF. O concorrente tem apenas um número e um texto.
- Os testemunhos vão para o componente do template, com GIF, bandeira NL/BE, nome e selo Trustpilot. Não se copia o cartão do concorrente. Os comentários gerados pelo código saíam desformatados.
- Os cartões "Al het andere" levam fundo de tema a 16%, GIF em cima e título centrado.

## Advertorial — mapa

Fica a estrutura do template: cabeçalho (logo do blog e "3 Miljoen Views op Facebook"),
artigo em 75%, sidebar em 25% e secção de comentários estilo Facebook. O artigo do
concorrente passa para componentes nativos:

- Título: `paragraph 881537`. Autor: `container 116103 (10%/auto)` > `image avatar` + `paragraph "Nico de Bruin · Bijgewerkt november 2026"`.
- `container 220941 (column)` > `image principal` + `headline (fundo #eef0fa)` com a citação, seguido de `paragraph` de introdução.
- **Cada ponto numerado**: `container (row, 2 slots, mobile column)` > [`image GIF`] [`headline "1. …"` + `paragraph` + `paragraph CTA "Bevrijd jezelf in minder dan twee seconden"`].
- Caixas de destaque "Wat dit betekent: …" e caixa de estatística: `paragraph` com fundo `#3b599824`.
- Caixa de transição: `paragraph (fundo #fff6e0)`.
- Oferta: `custom 725746`, com a secção "Geen kracht nodig. Eén druk is genoeg." do concorrente.
- **Avaliações**: o concorrente tem 3 cartões simples (Robert K., Sarah T., Denise W.). O utilizador meteu-os no carrossel do template (`custom 863444`): título, média de estrelas e cartões com título, estrelas, texto, nome e "Geverifieerde koper". Os mesmos textos, mais apresentáveis.
- `button 542356` e depois uma caixa de produto: `container 906607` > `image produto` + caixa "Klantbeoordelingen" com barras por estrelas (nativa) + `buttonV2` + `paragraph "🔒 90 dagen geld-terug-garantie · Verzonden vanuit Nederland"`.
- Sidebar: `container 688493` > `paragraph "título ★★★★★"` + `paragraph "Knipora ™"` + **5 USPs curtas** (`container 15%/auto` > `image ✓` + `paragraph`) + `image produto` + `buttonV2`.

## Erros no rascunho manual (feito à pressa) — a corrigir na versão melhorada

**Sales page:**
- Faltam as secções do concorrente:
  - avaliações (8, "Thousands of families trust…", 4,8/3.728);
  - garantia ("Try it for 60 days" com "60 days to try it" e "Free replacement. For life.");
  - fecho ("For the moment your family needs a way out.").
- O concorrente tem 4 testemunhos (Emma L., James H., Thomas M., Luke G.) e o template tem 3 cartões:
  - os cartões 1 e 2 têm o mesmo texto;
  - os nomes são os de exemplo do template (Peter van Dijk, Daan de Jong, John Bakker), em vez dos nomes do concorrente.
- No telemóvel, aparece no topo o texto "<!-- Facebook Pixel Code -->". Há um comentário HTML visível num bloco de código.
- Na tabela, a imagem "Traditionele noodhamer" não carrega e aparece o texto alternativo.
- Copyright "Veloma": confirmar o nome da loja.

**Advertorial:**
- Restos de outros produtos:
  - "Verzorging voor je handen" no cabeçalho;
  - "Handverzorging voor je avondroutine" na sidebar;
  - "© 2026 Handlinde";
  - "Wat klanten over Vascalia zeggen";
  - os 15 comentários do Facebook são de uma pomada (Dr. Sophie, articulações).
- "Het heet **SafePro X**" no bloco de oferta: é o nome do concorrente e tem de ser Knipora.
- Barras de estrelas com 90% + 40% + 7% + 0% + 1% = 138%: é impossível. O concorrente
  não tem distribuição de estrelas no advertorial. A regra de confiança diz que não se
  inventam números: usar só o que o concorrente mostra (4,8 · 3.728) ou retirar as barras.
- "5 Start" deve ser "5 sterren".

## Versão melhorada (funil 1305216 "NL - Knipora - 17/12 v2", só gravada)

A versão parte da estrutura manual do utilizador. Scripts: `tmp/manual/improve-{sales,adv}.mjs`.

**Sales page:**
- Hero: número real de avaliações (3.728, do concorrente) e 5 USPs curtas, com o
  benefício a negrito.
- Testemunhos: 4, como o concorrente, com os nomes e textos reais aprovados e as bandeiras
  NL/BE alternadas. O 4.º cartão é uma cópia do 3.º, com um slot a mais na linha.
- Avaliações: nova secção com o mesmo cartão, 2 linhas de 4 e o título "4,9 · Gebaseerd op
  3.728 beoordelingen". No telemóvel a 2.ª linha fica escondida, como o "Meer reviews
  tonen" do concorrente.
- **Cartões alinhados:** todas as imagens dos cartões com `fitImage: cover` e o mesmo
  tamanho (260×240 em linhas de 4). GIFs e fotos têm proporções diferentes, e sem isto
  os cartões ficavam desencontrados.
- Garantia de 90 dias e fecho: cópias do bloco imagem+texto+botão, alternadas com
  `row-reverse`. A garantia usa a foto do produto, porque o selo do concorrente diz
  "60 DAYS" e a nossa oferta é de 90.
- A foto de avaliação com a embalagem "SafePro" foi trocada pelo GIF do testglas.
  **Atenção:** o Brand & Media aprovou essa foto sem a editar.
- A tabela ficou com a imagem do martelo, e a barra do topo passou para a cor do tema.

**Advertorial:**
- Saíram os restos de outros produtos: Handlinde, mãos, Vascalia e SafePro X.
- As garantias ficaram todas em 90 dias.
- Barras de estrelas com a distribuição real do concorrente: 2.966 / 683 / 69 / 7 / 3 de
  3.728, ou seja, 80 / 18 / 2 / 0 / 0%.
- Comentários do Facebook: as 8 avaliações reais do concorrente, cada uma com um avatar
  do mesmo género. Os outros 7 comentários ficam escondidos. "Like · Comment" passou a
  "Vind ik leuk · Reageren".
- Botões na cor do tema.

**Por resolver (do utilizador):**
- O `head_js` das páginas do funil manual tem o pixel do Facebook colado com `^`
  (escapes da linha de comandos do Windows). O comentário HTML aparece como texto no topo
  e o pixel não funciona.
- Os blocos azul-escuros do advertorial (oferta e carrossel) mantêm o azul do template.

## Revisão do utilizador à v2 (16/12/2026): regras de critério

1. **Trazer sempre todas as secções do concorrente.** Se o concorrente as tem, é porque
   são necessárias por algum motivo. Não há exceções. Faltava "What customers say after testing it": 4 cartões com vídeo,
   título, texto com palavras a negrito, "nome, função, idade, cidade" e barra de
   carrossel.
2. **Uma secção parecida com outra que já construímos usa a mesma estrutura.** Neste caso
   a dos 3 passos a seguir ao hero, com mais um bloco para o nome. O cartão fica
   `container (fundo tema 6%)` > `image GIF` + `headline título` + `paragraph texto
   (negritos do concorrente)` + `paragraph nome (13px, cinza, negrito)`. Na linha, 4 slots
   no desktop e coluna no mobile.
3. **Nunca duas secções de comentários seguidas.** Fica uma a meio do funil, logo a seguir
   à tabela (os testemunhos), e a outra em baixo, mesmo antes das FAQ (as avaliações).
   Ordem final do Knipora: hero → 3 passos → "Weet dat het werkt" → "Al het andere" →
   tabela → testemunhos → garantia → fecho → avaliações → FAQ.
4. **USPs do hero curtas e agressivas, mas sem negrito.** É texto simples.
5. **Armadilha do Funnelish:** os slots são ordenados pelo campo `index`. Um slot
   copiado mantém o `index` do original e salta de lugar. Depois de acrescentar um slot,
   renumera `index` em `children` e em `style.desktop.children`.
