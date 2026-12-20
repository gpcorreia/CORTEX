# Monitor de workflows

Implementado em 15 de dezembro de 2026. Não inicia IA, downloads, traduções ou publicação automaticamente.

## Diagnóstico

A lista anterior misturava execuções locais com linhas aprovadas da spreadsheet, sem um ciclo de vida persistente. Cada polling consultava novamente o CSV. O refresh de Product Research deixou de ser uma ação clara no monitor. Também não havia um estado separado para concluir/desativar execuções antigas.

## Comportamento atual

- **Sincronizar aprovados** faz `POST /api/workflows/sync`: lê a fonte atual uma vez, valida e guarda o snapshot. As aprovações novas entram imediatamente na pipeline. Sincronizar duas vezes não cria duplicados nem reativa workflows encerrados. Uma linha anteriormente rejeitada que passa a aprovada é reconhecida como nova aprovação.
- **Atualizar monitor** e o polling de cinco segundos leem estados locais e o último snapshot válido. Se a fonte falhar, o snapshot não é apagado. Uma instalação sem snapshot tenta a primeira leitura e mostra o erro se falhar.
- Os cartões mostram estado, etapa, descrição da operação, seis indicadores de etapas e progresso técnico. Pesquisa, filtros e paginação funcionam em cada separador.
- **Concluir e desativar** altera apenas o ciclo de vida administrativo. Inputs, assets, cache e estados técnicos são preservados. O histórico não apresenta artificialmente todas as etapas como executadas. **Reativar** recupera a execução. A API bloqueia alterações e execução em workflows desativados, incluindo as rotas antigas de Download e de edição de inputs.
- `TESTED = true` coloca uma linha importada no histórico por defeito. Uma reativação explícita prevalece nas sincronizações seguintes. Produtos sem aprovação não são acrescentados como novas operações.

## Dados e limpeza autorizada

O estado vive em `data/workflow-pipeline.json`. Os restantes ficheiros continuam em `data/{inputs,workflows,branding,translations,ads}` e `projects/`. Esta aplicação já guarda os workflows em ficheiros; não há uma tabela Supabase de workflows a migrar. As tabelas comerciais não foram alteradas. A pasta `data` requer o mesmo armazenamento persistente e backups que os restantes estados da aplicação.

Foram encerradas 17 execuções locais antigas. A vista de concluídos contém 27 entradas depois de juntar os produtos já TESTED da spreadsheet, sem duplicar nomes antigos cujos URLs/IDs mudaram. Bladder Control Cream e Erecton Inhaler foram preservados ativos; Erection/Inhaler é uma única entrada existente. Irritation Cream e Safe Scissor foram importados e os dois formulários foram abertos e verificados.

Veloma tem ficheiros e media no projeto, mas não tinha registo de inputs/workflow. A entrada foi recuperada e mantida ativa, com aviso específico de recuperação dos parâmetros originais. Não foram inventadas aprovações, etapas concluídas ou parâmetros. O monitor apresenta o projeto preservado sem iniciar operações.

Backup anterior: `tmp/workflow-monitor-backups/2026-12-15T16-40-04.509Z/before.json`. A limpeza não faz parte do arranque nem da sincronização; o script de manutenção tem uma marca que impede repeti-la sobre produtos novos.

## Verificação

`tests/workflow-pipeline.test.ts` verifica idempotência, novas aprovações, erros da fonte, preservação de lifecycle, reativação e escritas concorrentes. A regressão do fluxo normal da secção 4 também foi executada. `npm run build` passou.

`scripts/verify-workflow-monitor.mts` abre a aplicação Express real com Playwright e sessão local, verifica os cinco ativos e o histórico, clica em sincronizar, abre os formulários dos dois novos produtos, confirma bloqueio HTTP 409 de execução num workflow arquivado e verifica ausência de erros JavaScript e overflow mobile. Não guarda inputs nem inicia etapas de produto.

Capturas completas:

- `tmp/workflow-monitor-review/after-desktop.png`
- `tmp/workflow-monitor-review/after-mobile.png`
- `tmp/workflow-monitor-review/archived-desktop.png`
- `tmp/workflow-monitor-review/verification.json`

As imagens `before-desktop.png`/`previous-server-desktop.png`, quando existentes, mostram o backend anterior com os ficheiros estáticos atuais. Não são apresentadas como prova do design original.
