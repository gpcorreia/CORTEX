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

**Ainda por decidir ou por fazer:**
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
