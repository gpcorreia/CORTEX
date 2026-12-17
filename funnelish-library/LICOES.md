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

**Ainda por decidir ou por fazer:**
- Nota e contagem do concorrente no hero ("4,8 · 3.728"): ficam escondidas pela regra de
  confiança, porque o perfil do produto não as declara. Na secção de comentários copiada
  continuam visíveis.
- A barra fixa do concorrente ("Within reach when it counts · Free test glass included")
  é trocada pelo nosso sticky CTA, e essas duas frases perdem-se.
- A legenda do vídeo do especialista no hero ("Norman Brown, firefighter for 28 years")
  não tem lugar no nosso hero.
- Secção 5: quando o concorrente constrói a página em custom HTML (como o Knipora), o
  corpo inteiro vai para o Funnelish como um único bloco de código. Os nossos componentes
  lá dentro ainda não são separados em componentes nativos editáveis.
- O concorrente fala de "Britse wegen" (UK) num site NL. Falta o utilizador decidir se
  se adapta.
- O checkout ainda tem testemunhos de exemplo do template ("Peter van Dijk").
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
