const fs=require('node:fs');const file='docs/section4-visual-integration.md';let s=fs.readFileSync(file,'utf8');const start=s.indexOf('Evidência principal:');const end=s.indexOf('## Retoma',start);if(start<0||end<0)throw Error('Missing report section');s=s.slice(0,start)+`Evidência principal atual:

- \`comparisons/iteration-4-1200\`: antes das correções principais, cinco estágios × seis páginas × duas larguras.
- \`comparisons/approved-typography-21\`: seis finais e seis templates, desktop/mobile, com a regra Poppins26/18 autorizada.
- \`comparisons/isolated-policy-22\`: source e branding das duas páginas editoriais. Os restantes estágios compatíveis são reutilizados por igualdade SHA256 em \`stage-capture-reuse.json\`.
- \`comparisons/faq-states-v8-1200\`: cinco perguntas abertas cumulativamente em desktop/mobile, verificando a visibilidade real da resposta.
- \`comparisons/server\`: respostas do controller Express real, sem adaptador de IA disponível.

As comparações editoriais guardam dois pares: o público bruto em \`raw-reference/side-by-side.png\` e a mesma referência com **apenas** a tipografia aprovada em \`side-by-side.png\`. Não se apresenta esta projeção como uma nova publicação do site manual. Capturas, HTML e recursos originais permanecem preservados.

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
- Controller real atual: seis respostas, três blocos em cache, **zero chamadas pagas e zero recursos com erro**; estado \`awaiting_review\`.
- Execução ampla anterior:90testes,86passaram, três falhas em \`ads-workflow.test.ts\` com \`Ads já está em execução\`, umskip. Essas falhas da secção6 não foram corrigidas nesta tarefa. Não se apresenta a suíte global como verde.
- A pintura da palavraLand do SELECT nativo foi normalizada simetricamente após o carregamento de fontes; opções, valor e dimensões são preservados. Os scripts do concorrente não são introduzidos na preview. Não há máscara de pixels nesse controlo.
- Nove resultados Brand & Media antigos sem proveniência exata continuam preservados e assinalados. O ensaio usa assets compatíveis existentes e da referência manual fornecida; não associa resultados antigos por semelhança. Nenhuma geração de imagens ou tradução paga foi executada.
- Os JSONs do editor existentes cobrem Advertorial/Sales. Nos quatro restantes não há export completo nesta pasta; a referência estrutural é o DOM público arquivado. Não foi inventado um JSON do editor.
- A fidelidade visual da cópia isolada não equivale a uma compra testada ou publicação. **Aprovação humana pendente; sem Save, Publish ou secção5.**

`+s.slice(end);fs.writeFileSync(file,s,'utf8');
