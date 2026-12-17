# Cábula de composição visual — secção 4

Esta referência complementa os contratos existentes. Não substitui nem modifica os prompts de tradução, branding, validação ou Funnelish. Não autoriza chamadas pagas, publicação ou secção 5.

## Tipografia aprovada pelo utilizador

Converter diretamente o **corpo editorial do concorrente para Poppins**, com **headlines a26px e texto a18px**, em desktop e mobile. Esta é uma adaptação autorizada, não uma diferença por resolver. Não gastar investigação a igualar famílias ou ficheiros de fontes do concorrente. Conservar negritos, destaques, agrupamentos, ordem, larguras e espaçamentos. Navbar, footer, estrutura/elementos da nossa hero e pequenos elementos de UI conservam a apresentação dos seus componentes do template.

O Download continua a arquivar o original sem esta conversão. A normalização é determinística na composição, antes de apresentar a preview. Capturas públicas brutas permanecem guardadas; quando se compara o fluxo de texto, pode apresentar-se também uma referência com a mesma tipografia aprovada, claramente identificada. Reflow causado por esta regra não deve ser confundido com perda de estrutura. A tradução não redefine tipografia.

## Processo obrigatório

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

## Erros concretos a evitar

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

## Decisões observadas no exemplo Liviara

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

## Regras de conteúdo do utilizador (2026-12-15)

- O objetivo é **copiar o concorrente** (o site descarregado) e adaptá-lo ao nosso template. O Liviara é só o teste de não-regressão, não é um modelo a copiar.
- **Não pôr em causa o conteúdo do concorrente.** Alegações, médicos, "aprovado por N médicos", números de clientes, ratings, urgência e garantias da origem mantêm-se como estão: se o concorrente o diz, a responsabilidade é dele. A revisão não remove nem suaviza estas afirmações, nem as bloqueia como "risco". Só pode assinalá-las como nota, se o prompt de tradução o pedir. O código continua a não *acrescentar* prova que não exista na origem nem nos parâmetros.
- **Coerência entre o advertorial e a Sales Page.** Uma pessoa, médico, marca, número ou história referida numa página tem de aparecer igual na outra (por exemplo, "Dr. Sophie" no advertorial ⇒ "Dr. Sophie" na Sales Page). A localização de nomes e cidades para o país de destino tem de ser a mesma em todo o funil.
- **Cidades e referências locais** do país de destino em todo o funil. Isto já está coberto por `translation-prompt.md` e por `03-translation-execution.md`, que não se alteram.
- Melhorar a conversão (história, persuasão, CTA) é permitido e desejável. Tornar a copy mais agressiva do que a do concorrente é um passo à parte, que só se faz a pedido.

## Regras do utilizador a partir dos funis feitos à mão (Knipora e Inhalis, 2026-12-17)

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

## Aprendizagem entre produtos

- **Exemplos curados** (versionados): `agents/references/adaptation-examples/*.json`.
- **Exemplos aprendidos** (estado local): `data/learning/adaptation-examples/<projeto>.json`. São gravados automaticamente quando a tradução é aprovada (`approveTranslation` → `recordApprovedAdaptation`, só código).
  - Fontes: o `funil/visual-adaptation.json` aprovado e o `funil/lessons.json` do projeto.
  - Formato de `funil/lessons.json`: `[{"page":"content","text":"..."}]`. Durante a revisão, escrever lá o que funcionou e o que não funcionou.
- O planeador (`VISUAL_PLANNER=1`) lê as duas pastas: valores aprendidos por campo, operações por página e lições.
- Para promover um exemplo aprendido a curado, copiá-lo para `agents/references/adaptation-examples/` e fazer commit.
- As regras gerais (como as desta página) ficam aqui. As lições específicas de um componente ficam no `lessons.json` do produto.
