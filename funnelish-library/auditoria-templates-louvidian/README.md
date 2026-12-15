# Secção 4 | Reconstrução das seis páginas Louvidian

## Decisão para o servidor

Usa as exportações do editor como referência estrutural onde existem e as páginas públicas como referência visual e de comportamento. O ZIP original contém cinco JSONs do editor e seis HTMLs arquivados. A verificação de integridade confirmou que os seis HTMLs correspondem aos hashes do manifesto. A versão publicada de uma página pode omitir elementos que estão no editor ou acrescentar elementos através do runtime.

No Advertorial e na Sales Page, os componentes fixos devem manter a estrutura, estilos, ordem, IDs e comportamento responsive. O servidor aplica o conteúdo do concorrente e os dados aprovados do produto só nas zonas autorizadas do body. Mantém a navbar e o footer fora das substituições e da tradução. Na hero da Sales Page, atualiza os dados dentro dos componentes existentes. Nas quatro restantes páginas, parte da referência correspondente e aplica apenas as substituições já autorizadas. A captura, o plano e a tradução do concorrente só entram nas duas páginas editoriais.

## Mapa do Advertorial

| Elemento | Evidência | Instrução |
| --- | --- | --- |
| Navbar desktop/tablet | `navbar.json`, secção `778015`, logo editorial `755223`, ícone Facebook `532751`, texto `224050`. A secção está oculta em mobile. | Preservar a secção do editor. Proteger logótipo, ícone e texto de substituições por produto. |
| Navbar mobile | Secção `286686` no HTML arquivado e na página pública. A exportação desktop não a inclui. | Preservar a variante existente no HTML e validar a resolução e a visibilidade. Para um template inteiramente baseado no editor, obter também o JSON desta variante. |
| Corpo editorial | Secção `855529`, linha `643515`. A coluna de 75% começa com o container vazio `193934`. Seguem-se componentes de comentários de exemplo. | Preencher o espaço editorial nessa coluna. Preservar títulos, subtítulo, autoria, imagens e parágrafos de acordo com a captura. Resolver variantes desktop/mobile antes de emitir a assinatura. Tratar os comentários de demonstração como placeholders. |
| Sidebar | A coluna de 25% contém `985485` → `688493`. O título do produto é `446657`, a imagem é `655614` e o CTA é `566401`. | Preencher nome, imagem e benefícios nos elementos existentes. Conservar o cartão, o layout, os ícones e o CTA. Usar apenas alegações e prova social validadas para o produto. |
| Footer | O ZIP coloca o footer já dentro de `body.json`, na linha `979069` sob a secção `855529`. O bloco `106691` enviado antes corresponde também ao footer presente no JSON de Sales Page. | Proteger a linha `979069` quando se atualiza o body. Se o footer pretendido para o Advertorial for o layout de contactos do bloco `106691`, confirmar a secção completa e a colocação nesse template antes de trocar. |
| CTA inferior | Secção `249532` no arquivo e no site, fora dos dois JSONs do Advertorial. | Preservar o componente e ligar à Sales Page do mesmo produto e concorrente na preview. |

Os 80 IDs dos dois JSONs do Advertorial encontram correspondência no HTML arquivado. Essa verificação identifica os blocos, sem por si só demonstrar paridade de estilos e comportamento.

## Mapa da Sales Page

| Elemento | Evidência | Instrução |
| --- | --- | --- |
| Navbar | `navbar.json`: linha `511471`, parent `610469`, imagem `465136`. A imagem tem binding, o URL no estilo está vazio e o node não consta do HTML arquivado. | Manter o componente fixo e o binding do editor. Na preview local, usar a imagem resolvida pelo próprio template ou pelo binding já configurado. Se não resolver, manter a caixa da imagem vazia. |
| Hero | `body.json`: linha `443474` sob `337018`, hero `765615`. Slider `670628`, título `844062`, oferta `379310`, etiqueta `180310`, CTA `434501`. Os textos de benefícios estão em `152930`, `560908`, `629057`, `762443` e `65973`. | Preservar o slider, os wrappers, ícones, espaçamentos e botões. Atualizar apenas os dados aprovados. Manter a hero fora do agrupamento do restante corpo. Usar o preço real do produto e conservar as caixas quando faltarem assets. |
| Corpo abaixo da hero | O JSON da linha `443474` contém 104 IDs. Há 26 sem correspondência no HTML arquivado, incluindo o container `224139`. | Usar o JSON para conhecer a estrutura editável. Confirmar que elementos estão previstos na versão pública, ocultos ou dependentes do editor. Resolver discrepâncias por componente em vez de apagar toda a linha. |
| FAQ e footer | `FAQs_FOOTER.json`: linha `892764` sob `94352`. FAQ em `130750`, footer em `106691`. Os 26 IDs correspondem ao HTML arquivado. | Conservar o footer. A FAQ está separada do footer dentro do mesmo ficheiro. Mantê-la conforme a regra atual de conteúdo fixo, a menos que esteja explicitamente mapeada como zona editável do body. |

Mantém os títulos capturados ligados ao respetivo papel editorial. O bloco inicial não deve ir para o fim por ficar antes do primeiro início de secção do plano da IA. O CTA local da hero aponta ao Checkout do mesmo produto e concorrente. O original usa `#next-step`, que deve ser preservado na referência do editor.

## Quatro páginas fixas

| Página | Referência e comparação | Limite da preview local |
| --- | --- | --- |
| Checkout | HTML disponível. A página pública mostra três bundles com quantidade e preço por unidade, campos de contacto e oferta adicional. Preservar esses componentes, estilos e a disposição responsive. | `#submit-step` é uma ação do template. Verificar apresentação e campos sem submeter encomendas nem observar dados pessoais. |
| Upsell Thank You | HTML disponível. A página pública tem agradecimento, oferta adicional e botões de aceitação e recusa. Os dois usam `#next-step` no markup observado. | Preservar as duas ações no template. O destino efetivo de cada uma não se deduz da âncora sozinha. |
| Upsell Purchase | HTML disponível. A página pública tem seleção de oferta e ações `#yes-link-4615146` e `#no-link`. | Preservar a estrutura. O identificador de uma oferta de referência não comprova a ligação ao produto do funil reconstruído. |
| Thank You | HTML disponível. A página pública contém a confirmação, instruções e o placeholder `info@STORE.com`. | Preservar layout e aplicar apenas campos autorizados. O texto de demonstração não comprova encomenda, entrega ou contacto efetivo. |

Os quatro templates têm HTML público, sem JSON de editor no ZIP. O HTML permite orientar uma reconstrução visual e comparar a preview. Para copiar o comportamento editável de checkout, pagamento e upsell, usa a versão correspondente já existente no Funnelish, ou a exportação do editor quando disponível. O que foi observado no browser foi a apresentação pública, sem simular compras nem invocar esses controlos.

## Imagens e estilos

1. Conserva a caixa, a posição, as dimensões responsive e o recorte de cada imagem do template, incluindo as do slider. Resolve a referência aprovada pelo projeto. Para a camada estática da preview, lê `data-src`, `data-srcset` e `picture/source` quando aplicável. Resolve URLs relativas a partir da página de origem e serve recursos de apresentação pelas origens autorizadas. Mantém a configuração original nos JSONs.
2. Quando o asset estiver inacessível ou não existir, guarda o estado no inventário e apresenta uma caixa vazia, com a mesma geometria da imagem e sem ícone de imagem partida. Não faças pedidos com `src=""` e não apagues a caixa, o slide ou o container. Quando conhecido, usa width/height ou `aspect-ratio` de desktop e mobile. Se a dimensão só puder ser inferida do container, regista essa origem.
3. As seis referências arquivadas apontam para `/core.min.css`. A auditoria anterior do produto demonstrou que a política da preview local em HTTP bloqueava o CSS do próprio servidor. Corrige a rota e comprova o carregamento com estilos calculados. Mantém scripts e formulários da preview inativos. Se um componente precisar de runtime para apresentar o estado inicial, reproduz esse estado na preview estática separadamente da funcionalidade de compra.
4. Mantém os dados comerciais em campos autorizados. Um valor visível na referência pública ou num screenshot é apenas referência de layout até corresponder a dados aprovados do produto.

## Verificação pública

As seis páginas do manifesto abriram no browser no viewport de 1363 px. Foi inspecionada a estrutura visível e contado o estado das imagens, sem acionar botões de compra. A leitura do browser e a inspeção estática foram independentes. As contagens variam entre arquivo e página executada, pelo que funcionam como diagnóstico e não como regra de igualdade.

| Página pública | Imagens no HTML arquivado | Imagens com largura natural superior a 1 px no browser |
| --- | ---: | ---: |
| Advertorial | 25 | 24 de 25 |
| Sales Page | 33 | 20 de 20 |
| Checkout | 19 | 26 de 26 |
| Upsell Thank You | 1 | 1 de 1 |
| Upsell Purchase | 1 | 2 de 2 |
| Thank You | 3 | 3 de 3 |

Naquele momento, a referência DOM para `/core.min.css` não apresentava `sheet` nas páginas públicas. Isto não identifica a causa nem valida o CSS aplicado por outros meios. Esta sessão não testou o viewport mobile das páginas públicas nem a rota privada do servidor. Os URLs públicos exatos estão em `Templates/manifest.json` e em `inventario.json`.

## Pedido de implementação para o Codex

1. Usa `inventario.json` para localizar os nós e os JSONs originais para confirmar a configuração. Abre primeiro as seis referências base pelo mecanismo real de preview. Compara com as páginas publicadas em desktop e mobile e corrige layout e recursos da base antes de executar a composição.
2. Mapeia explicitamente as zonas fixas e as zonas editáveis. Mantém os IDs e wrappers fixos. Faz a composição criar os blocos editoriais dentro dos espaços previstos. Na Sales Page, preenche a hero existente e desativa a reconstrução genérica das duas colunas. Faz o caso de teste com um plano já guardado e dados completos.
3. Compara o HTML intermédio e a preview preenchida das seis páginas. Verifica a navbar editorial e o elemento Facebook, a sidebar e a assinatura única no Advertorial, o slider, oferta e CTA da Sales Page, e os componentes estáticos das outras quatro páginas. Força a indisponibilidade de pelo menos uma imagem num teste e confirma que o espaço e a restante página mantêm as dimensões, sem imagem partida.
4. Regenera as seis páginas sob `funil/preview/competitor-N/` na diretoria do produto. Entrega as seis previews para revisão, identifica discrepâncias por página e mantém a aprovação ligada à versão apresentada. A publicação e o envio para o Funnelish seguem na secção 5.

`inventariar.py` reproduz o inventário estático com a biblioteca padrão de Python. O diretório `Templates/` contém os ficheiros originais recebidos. Os HTMLs são referências de inspeção e devem ser servidos pela preview com as proteções existentes.
