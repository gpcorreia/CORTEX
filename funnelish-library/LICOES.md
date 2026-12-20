# Lições dos funis — dicas, exceções e erros que não se repetem

Lê isto antes de compor ou rever um site novo (secções 4 e 5). Cada entrada diz o que
aconteceu, a regra que ficou e onde está a proteção (código e teste). Acrescenta uma
entrada nova sempre que um produto revelar um problema novo.

## Regras de conteúdo (decisões do utilizador)

- **Copiar o concorrente.** O conteúdo vem do site do concorrente, nunca do Liviara nem
  de outro produto. Não se questionam as alegações do concorrente. O advertorial e a
  sales page têm de dizer o mesmo.
- **Exceção: concorrente muito diferente do nosso template.** Se a sales page do
  concorrente não segue a estrutura Funnelish do template, o nosso template é preenchido
  com o que sabemos do produto, do advertorial e da sales page:
  - **Hero:** título no formato `Produto™ | Promessa`, com a promessa tirada do título
    do concorrente. Também os USPs, o botão e um comentário real.
  - **Corpo:** as secções do concorrente abaixo do hero. As que existem na biblioteca
    (comentários, tabela de comparação) passam para os nossos blocos.
- **Trust real.** Nunca acrescentar testemunhos, números de clientes, selos, garantias,
  contadores ou escassez que não existam no concorrente ou nos parâmetros.
- **Cor do tema** em todas as páginas e blocos da biblioteca. É a cor do produto, nunca a
  do template.
- **Bandeiras do mercado nos comentários.** NL/BE alternam: NL, BE, NL…
- **GIFs.** Onde o concorrente tem GIF, o nosso também é GIF.

## Erros encontrados e corrigidos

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
      - só se envia a variante Stripe de cada passo, nunca a Shopify;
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
      1. Confirmar no Funnelish que as páginas estão publicadas (revisão gravada = publicada).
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
      - A barra de stock do template ("93% verkocht") fica sempre visível, com a palavra na língua do mercado.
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
    - **Variante Shopify contada como falha:** é saltada de propósito (só se envia a Stripe), mas entrava na lista "diferenças em". Agora as páginas saltadas não contam como falha e aparecem como "– não enviada (motivo)".
    - **Hero "48 Beoordelingen":** o concorrente escreve "Excellent ⭐ 4.8 | 13,420 reviews", sem "/5". A nota não era reconhecida e a contagem apanhava o primeiro número da linha ("4.8" → 48).
      - **Agora:** a contagem é o número antes de "reviews/beoordelingen…", e uma nota ≤5 nessa linha conta como nota. Fica "Uitstekend 4,8 · 13.420 Beoordelingen".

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
