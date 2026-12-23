# Organizer / Organizo — interrupção do envio para Funnelish

## Diagnóstico confirmado

Produto `c156b141a7e37831861fb5e8`, funil existente `1307811`.

A execução das 14:58 UTC parou às 15:05 UTC com `fetch failed`. O erro foi registado sem método, endpoint ou causa de transporte, pelo que a causa de rede exata dessa execução não é recuperável. Não há evidência de falha de login ou de rejeição por versão.

A inspeção por Playwright e API autenticada confirmou que Advertorial, Sales Page Stripe, Checkout, Upsell-Purchase e Thank you tinham revisões gravadas. A última página, Upsell Thankyou (`5788302`), continuava na revisão inicial `01MAF45ZP7AX2FRAK530FRMXC3`. Não havia novas revisões publicadas. A variante Shopify fica excluída pela regra existente.

Também havia uma falha real de layout na Sales Page: a pré-visualização mobile tinha 18 989 px, contra 13 488 px na versão aprovada. Os benefícios e reviews tinham texto comprimido em colunas de cerca de 40–80 px.

## Causa responsive e correção

Dois títulos diferiam entre desktop e mobile. A correspondência estrita do conteúdo do scope pai falhava, impedindo a passagem dos estilos mobile aos seus grupos interiores. O fallback existente recuperava apenas folhas, deixando os containers com a orientação e as larguras de desktop.

`mergeMobile` recupera agora grupos únicos de mesmo tipo e conteúdo completo, mesmo que os seus wrappers/antepassados não coincidam. Grupos ambíguos continuam sem correspondência automática. A solução não usa os IDs, nomes do produto, seletores do concorrente ou profundidade fixa. Os componentes estáticos do template mantêm o seu contrato.

A primeira retoma recuperou estilos mobile mas ainda falhou a altura: 17 598 px. A inspeção adicional confirmou que a grelha de benefícios (4 colunas desktop, 2 mobile) e o carrossel de 8 reviews perdiam a sua geometria ao passar para containers nativos. O layout recolhe agora número de colunas, overflow horizontal e larguras mobile; CSS de apoio preserva a grelha e o flex-basis dos cartões, sem os comprimir para caberem todos. A segunda retoma trata apenas a Sales Page.

A medição final inclui também `flex-wrap`: uma grelha de 2 colunas pode estar implementada como flex, com cada filho a 50%. Essa geometria é preservada sem depender de CSS Grid ou de IDs da página.

## Robustez da API

GET tem timeout e até duas repetições para falhas de transporte ou HTTP 408/502/503/504. Os erros de transporte identificam método, endpoint e código técnico sem expor o token. Escritas não são repetidas automaticamente. Autenticação inválida não é repetida.

## Validação local

- 21 testes de conversão e viewport passaram, incluindo o novo caso de título diferente num antepassado e wrappers diferentes com o mesmo grupo interior.
- 3 testes da API passaram: recuperação limitada, diagnóstico da causa e ausência de repetição de escritas/401.
- 8 testes da secção 5 passaram juntamente com os 3 testes da API. A primeira execução revelou uma corrida entre notificações de progresso e estado final. A gravação de estado foi serializada por ficheiro, com regressão específica de 40 notificações concorrentes, antes da execução final.
- `npm run build` passou.
- Ensaio com as árvores desktop/mobile reais arquivadas recuperou dois containers com colunas mobile a 100%.

Dados de leitura e comparação em `tmp/organizer-send-diagnosis/`. Revisões, capturas e verificações da retoma ficam em `projects/organizer-nl-nl/funil/funnelish-save.json`, `funil/funnelish-log/` e `run/finish.jsonl`. O resultado final será acrescentado após a execução. A execução final conjunta dos quatro ficheiros de testes passou: 32 testes, zero falhas.

A retoma usa o funil existente, os textos e imagens aprovados e o cache de uploads. Não chama IA, não traduz, não gera imagens e não executa Publish. Lição reutilizável registada no ponto 54 de `funnelish-library/LICOES.md`.

## Resultado final confirmado

Estado `completed`, com seis páginas gravadas e verificadas em desktop/mobile. A variante Shopify foi preservada sem envio conforme a regra atual. Checkout e Upsell-Purchase têm os produtos dos parâmetros. Todas as verificações de não publicação passaram. Nenhuma geração de imagens ou tradução foi executada.

A revisão visual encontrou ainda um falso positivo da verificação de altura: o renderer impunha `max-width` nas caixas, mesmo com `flex-basis` correto. A correção remove esse limite apenas nos componentes gerados que têm geometria explícita. O teste de browser reproduz esse limite e confirma tanto a correção como a recusa da versão comprimida. `verifySavedPage` passa também a verificar as larguras reais destes containers em desktop e mobile.

Verificação independente final, sem alterar a página: {"desktop": {"ok": true, "detail": "50 larguras verificadas; 0 diferenças", "height": 9039}, "mobile": {"ok": true, "detail": "45 larguras verificadas; 0 diferenças", "height": 13695}}. Todas as larguras medidas passaram. As capturas reais finais confirmam duas colunas nos benefícios em mobile e cartões legíveis no carrossel.

Build e 32 testes passaram; o teste de deteção de caixas comprimidas voltou a passar após acrescentar o verificador à secção 5. Servidor reiniciado com o código atualizado na porta 3000.

Evidência resumida: `projects/organizer-nl-nl/run/funnelish-recovery-validation-2026-12-22.json`. Capturas finais: `/Users/goncalo.correia/Documents/CORTEX/CORTEX/projects/organizer-nl-nl/funil/funnelish-log/2026-12-22T16-05-06-493Z/content-5788296/`.
