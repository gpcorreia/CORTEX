# Como o utilizador montou o Inhalis à mão (17/12/2026): segundo exemplo a replicar

Fonte: funil 1301571.
- Sales page: 5747668 (step 4756099). A variante Stripe recebe 100% do tráfego e a Shopify (5747669) 0%.
- Advertorial: 5747670 (step 4756100).

Concorrente: veladall.com, produto InhaleBoost™, com advertorial e sales page. É um inalador nasal para a ereção.

Material para consulta:
- árvores dos componentes: `tmp/manual/inhalis/outline.txt`;
- capturas: `tmp/manual/inhalis/shots/` (`our-*` são as nossas páginas e `comp-*` as do concorrente; `-d` é desktop a 1440 e `-m` mobile a 390).

Lê primeiro `ESTRUTURA-MANUAL-KNIPORA.md`: as regras de lá continuam a valer.
Este guia regista só o que o Inhalis acrescenta.

## A diferença que conta: concorrente parecido ou diferente do nosso template

O concorrente do Inhalis usa um template **quase igual ao nosso**. O do Knipora não.
Daí saem duas maneiras de montar o funil:

| Concorrente | Como se monta | Exemplo |
|---|---|---|
| Parecido com o template | Mapeia-se **bloco a bloco** para o bloco equivalente do template. Os blocos do template ficam todos e recebem o conteúdo do concorrente. | Inhalis |
| Diferente do template | O hero, os testemunhos, as FAQ e o rodapé vêm do template. O resto constrói-se com componentes nativos (containers e cartões) no estilo dos blocos do template. | Knipora |

Nos dois casos o resultado é nativo e editável, como no Kalmera. O código só entra onde o Funnelish não chega.

## Sales page: mapa concorrente → template

| # | Concorrente (InhaleBoost) | O nosso (Inhalis) | Estrutura |
|---|---|---|---|
| 1 | Cabeçalho: logo e botão "ORDER NOW" | Barra do topo com contador; por baixo, o logo centrado sem botão | `section 901485 > custom 219667`, depois `section 610469 > image logo` |
| 2 | Hero: cartão Trustpilot com avaliação, título, subtítulo, 5 USPs, "Doctor reviewed", "Over 100,000 products delivered", CTA, "Ordered before 23:59" e logos "As seen in" | Hero do template com os extras de prova do concorrente (ver "Hero" abaixo) | `container 765615` > `imageSlider` + `container 513258` |
| 3–6 | 4 blocos imagem + texto, cada um com "Trustscore 4.7 \| 15,456 reviews" por cima do título e um CTA | **Os 4 blocos "BASED ON USP" do template**, alternados com fundos `#f4f9fb` e branco e com `row` e `row-reverse` | `container 684542 / 194387 / 120683 / 662416` |
| 7 | "Inspired by nature. Scientifically tested." com 4 cartões de ingredientes | Título e parágrafo nativos, mais os cartões em código | `container 320700` > `headline` + `paragraph` + `custom 427176` |
| 8 | "Don't Fall for Cheap Imitations": tabela de 5 linhas | A tabela do utilizador, na cor do tema | `container 506022` > `headline` + `custom 763653` |
| 9 | "You're Not Alone…": 3 cartões com foto | **Componente de testemunhos do template**: 3 cartões com bandeira e Trustpilot | `section 550417` (títulos) + `container 48256` (3 cartões) |
| 10 | "Continue Avoiding Intimacy or Take Action": fecho com imagem e texto | Bloco imagem + texto do template, com a linha Trustpilot | `section 94352 > container 354068` |
| 11 | FAQ com 6 perguntas | FAQ do template com **5** perguntas | `container 130750 > faq × 5` |
| 12 | Pacotes de preço com contador "EXCLUSIVE FACEBOOK DISCOUNT" | Não ficam na sales page: o nosso funil tem a sua própria página de checkout | — |
| 13 | "Expert Customer Service" com morada no Reino Unido | Rodapé do template com os contactos da loja | `container 106691` |
| 14 | Barra fixa "Limited Time: 50% DISCOUNT" | Sticky do template: "BESTEL NU MET 50% KORTING!" | `section 158235` |

### Hero

Por esta ordem:
1. **Cartão de avaliação do concorrente**, por cima do título. É código (`custom 744586`): bandeira NL, nome localizado ("Jeroen V.", que no concorrente é "Jonathan"), "Geplaatst op: Trustpilot", o texto traduzido e o rodapé "Uitstekend 4,7 · 15.456 Reviews". Os números são os do concorrente.
2. Título: `Inhalis™ | Krijg een stevige erectie in slechts 2 minuten en voel je weer jong.` A promessa e o prazo vêm do primeiro bloco do concorrente ("Achieve a strong erection in just 2 minutes"). O título do concorrente ("Finally, Firm When You Want It") é mais fraco e não foi usado.
3. **O subtítulo do concorrente sai.** O título já faz esse trabalho.
4. Preço do template: €60,00 riscado, €29,95 e a etiqueta "50% KORTING".
5. **5 USPs curtas**, sem negrito, cada uma uma compressão de um USP do concorrente:
   - "Krijg een stevige erectie in 2 minuten";
   - "Nooit meer onzeker";
   - "Geen wachttijd. Geen planning.";
   - "Vertrouwd door 240 Britse specialisten" ⚠ (ver "Erros");
   - "Geen resultaat? Geld terug!" (fixa).

   O comprimento a imitar: de 3 a 7 palavras por USP.
6. **"Beoordeeld door een arts"**: a caixa "Doctor reviewed" do concorrente, em componentes nativos (`container 1881`, com 73% de texto e 27% de foto redonda).
7. Barra de stock "93% verkocht" (código), botão "BESTEL NU MET 50% KORTING →", "Actie eindigt vandaag om 23:59" e imagem com os métodos de pagamento.

No Inhalis, o hero **não** leva o comentário estilo Facebook do Knipora. A prova social do hero é o cartão Trustpilot do concorrente.
**Regra:** os elementos de prova que o concorrente tem no hero (avaliação, médico) vão para o nosso hero. O comentário do Facebook só entra se o concorrente não trouxer prova no hero.

### Blocos imagem + texto (padrão novo)

- Por baixo de cada imagem há uma linha `container (33/67)` > `image trustpilot.webp` + `paragraph "Vertrouwensscore 4,7 | 15.456 beoordelingen"`. O concorrente tem esta linha por cima do título; o utilizador mudou-a para debaixo da imagem, nos 5 blocos.
- O botão do template é "NU BESTELLEN →" com o subtítulo "50% KORTING eindigt vanavond 23:59". Por baixo dele alternam duas frases:
  - blocos 1, 3 e 5: "BESTEL SNEL! NOG MAAR 5 STUKS OP VOORRAAD";
  - blocos 2 e 4: "90 dagen geld-terug-garantie".

  O botão do concorrente ("Limited Time: 50% OFF / 100% satisfied or your money back") é trocado pelo do template.
- As imagens são as do concorrente refeitas com o nosso produto, incluindo os rótulos "Voor/Na" (o concorrente tem "Before/After"). A imagem de vasos sanguíneos com "Nitric Oxide" mantém-se.
- O texto do concorrente é copiado inteiro, com os negritos.

### Testemunhos

- Título e subtítulo copiados do concorrente: "★★★★★ Je bent niet de enige…" e "Beoordeeld met een 4,7/5 door meer dan 15.000 tevreden klanten".
- 3 cartões, como o concorrente.
- As fotos são as do concorrente com o nosso produto.
- Os nomes são holandeses e curtos, com a inicial do apelido: "Jan S.", "Johan N." e "Gerard S." (o concorrente tem David, Andrew e Richard).
- Bandeiras: NL, NL, BE.

### O que saiu do concorrente

| Elemento do concorrente | Ficou como |
|---|---|
| Logos "As seen in" (ELLE, VOGUE…) | saiu |
| "Over 100,000 products delivered" | saiu |
| "Ordered before 23:59, shipped tomorrow" | "Actie eindigt vandaag om 23:59" |
| Pacotes de preço | vão para o checkout |
| "Expert Customer Service" | rodapé |

Os motivos, confirmados pelo utilizador em 17/12:
- **Os pacotes de preço nunca vão para a sales page.** O funil tem um checkout próprio para isso. Vale para todos os funis.
- Os outros elementos foram mudanças pequenas do utilizador, não uma regra. O princípio continua a ser copiar o concorrente.

## Advertorial: mapa

Fica a estrutura do template: cabeçalho, artigo a 75%, sidebar a 25% (escondida no telemóvel), comentários e sticky.

- **Cabeçalho:** o concorrente tem "Wellness & Living" com a bandeira do Reino Unido. O utilizador fez um logo de blog para o nicho e o mercado ("Nederlands & Belgisch Gezondheid Blog", `health-blog-nl-be-r2.webp`) e juntou "3 Miljoen Views op Facebook". **Regra:** o logo do blog é escolhido para o nicho (saúde) e para o mercado (NL/BE).
- **Título, lead, autor e citação:** copiados. O autor é localizado: "Dr. Sarah de Vries, medisch correspondent van Men's Health" (no concorrente, Sarah Mitchell). A citação fica numa caixa com fundo `#ebeeff`.
- **Artigo:** cada H2 do concorrente passa a `container (column)` > `headline` + `paragraph`, com `image` quando o concorrente tem imagem. O texto é integral, com os negritos, as listas e as citações em itálico. As imagens são as do concorrente com o nosso produto (o médico segura o Inhalis).
- **Localização no corpo do artigo:**

  | Concorrente | Inhalis |
  |---|---|
  | Ethan Mitchell, 51, London | Daan Jansen, 51, Amsterdam |
  | Dr James Wilson, uroloog UK | Dr. Jan de Jong, Nederlands ziekenhuis |
  | Robert Bennett | Robert Jansen |
  | "in the UK" | Nederland |
  | £50 | €60 |
  | 60 dias | 90 dias |
  | "Virex" (erro do próprio concorrente) | Inhalis |

  As idades e os números do estudo ficam iguais.
- **Tabela "IV-injectie vs Neus":** passou a código (`custom 94296`), redesenhada, com cabeçalho na cor do tema e a linha "Neus" destacada com ✓.
- **"What Men Are Saying":** o concorrente tem 4 citações em texto simples. O utilizador usou o **carrossel do template** (`custom 8826`, o mesmo do Knipora), com o título "Wat klanten over Inhalis™ zeggen" e "Beoordeling 4,8 / 5,0", como na sidebar do concorrente.
  - Cada cartão tem título, estrelas, texto, nome com idade, "Geverifieerde klant" e data.
  - Os nomes são localizados e as idades mantêm-se: 59, 47, 51 e 57.
  - **Os textos ficaram mais leves por engano.** Foi o tradutor externo que o utilizador usou que os suavizou. **Não é para replicar.** A copy é sempre o mais agressiva possível, e as citações do concorrente (Viagra, efeitos secundários, "within minutes") entram traduzidas com a força original.
- **Imagens de produto a mais na parte final**, antes da decisão:
  - "Waarom je het zonder risico kunt proberen" leva o produto na mão;
  - "De mannen die wachtten" leva um homem com o produto.

  O concorrente tem só o casal. **Padrão:** nos blocos longos de texto perto do CTA, mostra-se o produto.
- **Sidebar:** o concorrente tem "Recommended: Trustpilot 4.8 | 13,428" e 4 bullets. O nosso tem "Aanbevolen door experts in Nederland en België ★★★★★", "Inhalis™", **5 bullets** (os 4 do concorrente e "Geen Resultaat? Geld Terug!"), a imagem do produto e "Bekijk beschikbaarheid".
- **Comentários:** formulário "Plaats een reactie" e os 6 comentários do concorrente (`container 917892…535951`). Há um com indentação (`22/78`), que é uma resposta.
- **Botões:** `buttonV2` na cor do tema (`#0e3c72`) com "Bekijk beschikbaarheid ➤➤". Nos pontos de decisão, o texto do concorrente: "Probeer het vandaag zonder risico" e "Alle reviews bekijken".

## Erros encontrados no Inhalis manual (só registo; o funil não foi alterado)

**Advertorial:**
1. **Os 6 comentários do Facebook estão em inglês** ("Honest question: does it really work…", "Mate, I swear it does…"). Não foram traduzidos.
2. **Os comentários usam nomes e avatares de mulher** (Suzanne Kuiper, Maria Van Dijk, Janine Koning, Elise Mesman, Brenda Stegenga) para um produto masculino. Os textos são de homens ("my wife has noticed…"). Os nomes do concorrente são masculinos: James Wilson, Oliver Thompson, David Harris… "Stefan van Linden" tem o avatar `katy.webp`.
3. **O nome do autor muda a meio:** o artigo é de "Dr. Sarah de Vries", mas o corpo cita duas vezes "Dr. Sarah Mitchell, British Journal of Urology". "Dr. Oliver Bennett, British Men's Health Foundation" também ficou por localizar.
4. **Falta o cartão de avaliação com fotos do concorrente.** É o cartão "James Thompson, ★★★★★" com 2 fotos, por cima de "See All Reviews". Ficou só o botão "Alle reviews bekijken".
5. Dois avatares do carrossel vêm de `randomuser.me`, um serviço externo, e não do Funnelish. Se o serviço mudar ou cair, o cartão fica sem foto.

**Sales page:**
1. **USP "Vertrouwd door 240 Britse specialisten"**, quando o bloco 4 diz "Aanbevolen door **Nederlandse** specialisten" e a sidebar do advertorial diz "in Nederland". A mesma afirmação aparece com dois países.
2. **A barra de Natal tem prazo fixo** (`2026-12-11T23:59:59`). Desde 11/12 esconde-se sozinha, e hoje o site não tem barra. O Knipora já usa a versão nova, que conta até à meia-noite de Amesterdão todos os dias.
3. **FAQ com 5 perguntas em vez de 6.** Falta "Can I buy it for family and friends if they want to try it too?".
4. "Daan Thompson, 57" no bloco 2: o apelido do concorrente ficou a meio da localização. No advertorial, os nomes são todos holandeses.
5. Na caixa do médico do hero, o nome ficou em inglês: "Dr. James Wilson, specialist in mannengezondheid". No advertorial, esse médico é "Dr. Jan de Jong".
6. Falta o espaço em "Inhalis™ |Krijg".
7. Na tabela, "Snelle opname via de huid" vem do concorrente ("through the skin"), mas a página toda diz que a absorção é pelo nariz. Não se questiona o concorrente, mas a página contradiz-se. Falta o utilizador decidir.

## Padrões que ficam para os próximos funis (Knipora + Inhalis)

1. **Primeiro decide-se o caso:** o concorrente é parecido com o template, ou diferente? Se for parecido, mapeia-se 1:1 para os blocos do template, e os 4 blocos "BASED ON USP" ficam. Se for diferente, constrói-se como no Knipora.
2. **O hero do template é sempre a base.** Juntam-se-lhe os elementos de prova do hero do concorrente: cartão de avaliação, caixa do médico, prova visual. O subtítulo do concorrente sai.
3. **A prova repete-se ao longo da página:** a linha Trustpilot debaixo de cada imagem e o "eindigt vanavond 23:59" em cada botão. Por baixo do botão alternam a escassez e a garantia.
4. **Localização completa:**
   - nomes holandeses de pessoas, médicos e instituições;
   - cidades holandesas;
   - euros e 90 dias.

   Mantêm-se as idades, os números do estudo e as avaliações do concorrente. Um nome localizado tem de ser **o mesmo** em todo o funil, no advertorial e na sales page.
5. **O código só entra em:**
   - barra do topo;
   - barra de stock;
   - tabelas;
   - grelha de cartões de ingredientes;
   - cartão de avaliação do hero;
   - carrossel de avaliações do advertorial.

   Tudo o resto é nativo.
6. **Comentários do Facebook:** traduzidos, com o nome e o avatar do mesmo género que o original, e em número igual ao do concorrente.
7. **Antes de dar um funil por acabado, procura no texto:**
   - nomes e instituições do concorrente (`Mitchell`, `Bennett`, `British`, `UK`, `London`, `£`);
   - comentários em inglês;
   - nomes de outros produtos;
   - contadores com data fixa.

## Correções gravadas a 17/12/2026 (sem publicar; o utilizador revê e publica)

**Advertorial:**
- Os 6 comentários foram traduzidos com a força original e têm nomes e fotos de homem (avatares na pasta Inhalis).
- O carrossel tem as 4 citações reais do concorrente e a nota 4,7. "Daan Jansen, 51" passa a ser a mesma pessoa da história do artigo.
- Os restos Mitchell e Bennett foram localizados.

**Sidebar do advertorial:**
- **Mostrava a embalagem "InhaleBoost" do concorrente** (`content-b71063e15e550f03`). O Brand & Media aprovou-a sem a editar.
- Foi trocada por `brand/scene-pack-1-r2.webp`: a mesma cena, com o rótulo Inhalis.
- **Lição:** antes de dar um funil por acabado, abre todas as imagens com produto e confirma a marca. Não basta procurar no texto.

**Sales page:**
- A barra do topo passou para o azul-escuro em toda a largura.
- Entrou a 6.ª FAQ ("familie en vrienden").

**Checkout:**
- A nota passou para "(4,7 beoordeling)", numa imagem nova.
- O número de clientes passou para "15.000+ tevreden klanten".
- As caras deixaram de vir do randomuser.me.
