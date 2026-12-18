# Ecomm — Workflows

Node.js + TypeScript + Express, frontend TypeScript e Tailwind. Sem React. O Workspace continua a usar os ficheiros locais existentes.

## Download — arquivo e preview do original

A recolha atual usa contextos e navegações independentes em desktop (1440×1000) e mobile (390×844), com fontes permitidas, espera de imagens/fontes/layout e scroll até fundo estável. Não usa IA. O inventário visual completo é separado dos filtros de seleção Brand & Media.

Cada recolha cria uma revisão em `funil/original-captures/competitor-N/{advertorial,content}/<revisão>/`. Guarda `manifest.json`, recursos públicos por hash, CSS original e, por viewport, `received.html`, `rendered.html`, `snapshot.json`, `stylesheets.json`, `computed.css`, `preview.html`, `original.png`, `local.png`, `diff.png`, `side-by-side.png` e `comparison.json`. Estados editoriais adicionais ficam em `state-N`; recortes em `sections`. O HTML bruto é evidência arquivada, não uma página executável servida pelo servidor. Só os derivados sem scripts e os recursos locais são servidos nas rotas autenticadas de Download.

A preview preserva a identidade, navbar, footer e idioma do concorrente. A comparação é anterior a branding/tradução/templates e não aprova automaticamente essas fases. A secção Download mostra links desktop/mobile e o estado de completude. Recursos inacessíveis e componentes não representados impedem declarar o arquivo completo; um pixel diff baixo, por si só, também não basta. A aprovação manual mantém-se.

O contrato editorial em `funil/copy` mantém compatibilidade com produtos antigos; capturas novas incluem a variante mobile e a referência ao arquivo. Nenhuma migração/recolha automática de produtos antigos. Conversões do Download ficam limitadas aos ficheiros novos dessa recolha; não percorrem silenciosamente brand, generator ou ads existentes.

Ensaio isolado: `npx tsx scripts/audit-download.mts <pasta-de-teste> [URL]`. Revisão local só de leitura: `npx tsx scripts/serve-download-audit.mts <pasta-de-teste> 1005`. Diagnóstico e evidência em `docs/download-investigation.md` e `tmp/download-audit-liviara-final`.

O acesso visual está disponível em `/login`. Não existe página pública de registo; a primeira conta é criada por `POST /api/signup`, e a sessão é iniciada por `POST /api/login`. Páginas e APIs privadas exigem uma sessão admin válida durante sete dias; pedidos sem sessão são redirecionados para o login ou recebem `401`. Configurar `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ADMIN_EMAIL` e `APP_ORIGIN` no `.env`.

Iniciar com npm run dev e abrir http://127.0.0.1:1000 (ou a porta indicada no terminal). npm run build recompila o frontend e o Tailwind.

### Deploy no Render

Usar a raiz deste repositório como Root Directory, `npm ci --include=dev && npm run build` como Build Command e `npm start` como Start Command. O build precisa das ferramentas TypeScript/Tailwind; `tsx` é também uma dependência de execução porque o servidor arranca a partir de TypeScript. Definir `NODE_ENV=production` para escutar em `0.0.0.0`; a porta vem de `PORT`, fornecida pelo Render. Configurar as variáveis de ambiente das integrações no serviço, sem publicar `.env`.

Incluir `package.json` e `package-lock.json` no mesmo commit das alterações do backend. `ffmpeg-static` pertence às dependências de produção e descarrega o binário adequado durante a instalação. O módulo só é carregado ao converter vídeos: se estiver em falta, essa operação reporta o erro sem impedir o arranque da API. Se o Render tiver uma instalação antiga em cache, usar **Clear build cache & deploy** depois de enviar o commit atualizado.

## 04 — Composição e tradução

Regra de composição do corpo editorial: **Poppins, headlines26px e texto18px**, aplicada deterministicamente ao adaptar o concorrente. Não é necessário reproduzir as fontes do concorrente. Navbar, footer, hero e UI dos nossos templates mantêm os respetivos componentes. Processo, critérios de verificação e aprendizagens permanentes em [agents/references/section4-visual-composition.md](agents/references/section4-visual-composition.md). Os originais do Download e os prompts de tradução permanecem preservados.

A ação existente da secção 4 compõe as seis páginas a partir dos HTMLs de `funnelish-library/auditoria-templates-louvidian/Templates/` (com fallback para `funnelish-library/Templates/`). O HTML do concorrente serve apenas de dados editoriais. Advertorial e Sales Page são compostos antes da tradução dos campos; as quatro páginas restantes são cópias com as substituições de nomes autorizadas. A interface mostra apenas links para as páginas finais. O mesmo botão permite voltar a compor, reutilizando o cache de tradução. Quando a sales page do concorrente está toda dentro de um único invólucro (por exemplo um elemento de código do Funnelish com várias `<section>`), a composição desce até às secções reais: o hero do template recebe o título em `Produto™ | Promessa`, os USPs (título e descrição de cada item juntos), o botão e um comentário real do concorrente, e as restantes secções ficam por baixo; barras fixas do concorrente não entram. Antes de aprovar, `npx tsx scripts/check-composition.mts <productId>` compõe localmente (sem IA) e avisa quando a sales page ou o advertorial ficam sem conteúdo do concorrente. As lições de cada produto (dicas, exceções e erros que não se devem repetir) ficam em `funnelish-library/LICOES.md`.

Os dados vêm dos parâmetros, da marca aprovada, da oferta guardada e de `funil/hero-offer.json`. Campos adicionais explícitos podem ser guardados em `run/product-profile.json`: `productName`, `storeName`, `colour`, `description`, `price` e `compareAtPrice`. Dados ou assets em falta são identificados por página/bloco. O CSS base dos templates está em `backend/public/core.min.css`. Duplicação, Save e Publish continuam fora da secção 4.

A reconstrução guarda também o plano estrutural validado pela IA em `funil/composition/competitor-N.json`. As seis páginas finais ficam em `funil/preview/competitor-N/`. Depois da revisão no browser, `funil/approved-version.json` regista o fingerprint, os caminhos e os hashes exatos das páginas aprovadas. A secção 5 deve consumir esse manifesto; qualquer alteração posterior aos HTMLs ou aos parâmetros invalida a versão aprovada e exige nova revisão.

Opcional: com `VISUAL_PLANNER=1` (páginas em `VISUAL_PLANNER_PAGES`, por omissão `content`), uma chamada de IA por página adapta secções do concorrente a componentes da Library e grava `funil/visual-adaptation.json`. O servidor valida o plano e nunca sobrescreve um plano existente; a auditoria fica em `funil/visual-adaptation.planner.json`. Ao aprovar a tradução, o plano e o `funil/lessons.json` do projeto ficam guardados em `data/learning/adaptation-examples/` e servem de exemplo aos produtos seguintes (ver a secção "Aprendizagem entre produtos" da cábula).

O Product Research agent envia para `POST /api/product-research/candidates`, público e sem sessão, chave API ou header Origin. A validação do payload e a idempotência mantêm-se; a listagem e o envio para o coach exigem sessão admin. O contrato de receção, reach, idempotência, migration e exemplos está em `agents/references/product-research-agent.md`; a migration Supabase é `scripts/product_research_candidates_migration.sql`.

O botão Send to Coach envia apenas os IDs selecionados para `/api/product-research/send-to-coach`. A configuração de escrita está em `backend/configs/spreadsheets.ts`; configurar `GOOGLE_SHEETS_CLIENT_EMAIL`, `GOOGLE_SHEETS_PRIVATE_KEY` e partilhar a sheet como Editor. Destino e separador podem ser definidos com `GOOGLE_SHEETS_SPREADSHEET_ID` e `GOOGLE_SHEETS_TAB_NAME`. O servidor preenche somente as oito colunas do coach, nas primeiras linhas completamente livres, sem aprovar produtos nem alterar TESTED.

## 06 — Ads

O XLSX de importação preenche `Billing Event = IMPRESSIONS` e `Creative Type = Link Page Post Ad`, conforme os dois exports de referência. Estes campos não podem ficar vazios. `Link Page Post Ad` identifica o formato; os campos de identidade (`Link Object ID`, Página, Instagram e `Story ID`) continuam vazios para seleção posterior no Ads Manager.

Em `/workflows/<produto>`, a secção Ads recebe Start Date, Start Time (00:00), Daily Budget (100) e Website URL. Colocar imagens numeradas em `ads/copy` e blocos `# 1` ou `# 2,3` com `CTA:`, `H:`, `PT:` e `END_AD` em `ads/creative_strategy.md`. Start Ads Workflow inicia imagens 4:5 e tradução com os prompts existentes. O Excel fica disponível assim que a tradução terminar, sem esperar pelas imagens. Não há publicação nem API da Meta.

A conta usa EUR e Europe/Amsterdam, conforme decisão do utilizador. Alterar `ADS_ACCOUNT_CURRENCY` e `ADS_ACCOUNT_TIMEZONE` no `.env` ou no ambiente para outra conta. A moeda comercial dos textos vem dos parâmetros do produto. Os países vêm de `targetCountries`, quando presentes, ou do mercado da locale; não se acrescenta Bélgica automaticamente a um produto NL.

Estado: `data/ads/<id>.json`. Inputs: `run/parameters-ads.json`. Logs: `run/ads.jsonl`. Cache e backups: `tmp/product-media-jobs/<id>/ads`. O mesmo botão retoma falhas, reutiliza blocos válidos e conserva correções manuais. Se `ads/generator` já contiver imagens (PNG, JPEG, WebP, GIF ou AVIF), a sessão 6 ignora toda a geração de imagens e preserva os ficheiros como estão, independentemente do cache, proporção ou existência de originais/master/logo. A interface indica a etapa ignorada. Continua com tradução do Creative Strategy e geração do Meta XLSX; imagens numeradas em falta são assinaladas sem gerar substituições. Uma pasta vazia mantém a geração normal em 4:5. Alterar apenas inputs de campanha não repete IA. `ADS_MODEL_CACHE_VERSION` permite invalidar o cache quando o modelo muda fora do `config.toml` do Codex.

As referências estão em `agents/references/meta-ads/`. O exportador preserva os 422 cabeçalhos, usa orçamento de campanha e deixa IDs, media, página e pixel vazios. Destination Type e placements não são inventados: os exports fornecidos deixam estes valores indefinidos/vazios. A importação e os defaults finais de Website/Advantage+ necessitam de confirmação no Meta Ads Manager; não foram testados com campanhas reais. Geração e tradução foram verificadas com mocks, sem consumir créditos de IA.

## Utilização

Ao guardar os parâmetros na sessão 1, o servidor cria logo `projects/<produto>-<locale>/`, incluindo `ads/{copy,generator}`, `advertorial/{copy,generator}`, `brand`, `content/{copy,generator}`, `funil` e `run`. O registo completo passa a `inputs.json` na raiz desse projeto; `run/parameters.json` mantém o snapshot usado pelas sessões. `data/inputs/<id>.json` contém apenas o localizador por ID, sem duplicar os parâmetros. O Download reutiliza a pasta preparada. Registos antigos continuam legíveis e são adotados ao guardar os parâmetros; ao retomar um Download antigo sem pasta associada, usa-se a mesma preparação por compatibilidade. Não há migração em massa. Guardar novamente mantém a pasta e os ficheiros; mudar de locale prepara outra pasta e conserva a anterior.

### Monitor e importação de aprovados

Em `/workflows`, **Sincronizar aprovados** consulta a spreadsheet do coach e atualiza a pipeline. Só produtos com `Worth testing? = yes` entram na lista; produtos já `TESTED` ficam no histórico, salvo reativação explícita. Os estados locais atualizam a cada cinco segundos sem voltar a consultar o Excel. Uma falha de sincronização preserva a última leitura válida. A operação não escreve na spreadsheet, não inicia downloads e não chama IA.

Os separadores **Ativos** e **Concluídos** distinguem a execução atual do histórico. **Concluir e desativar** preserva inputs, ficheiros e estados técnicos, mas bloqueia operações; **Reativar workflow** permite retomar. Não se pode concluir enquanto uma operação está a correr. O progresso técnico não é falsificado ao encerrar manualmente uma execução.

O registo de importação e o ciclo de vida ficam em `data/workflow-pipeline.json`, juntamente com os restantes estados locais. Não existe tabela Supabase de workflows nesta arquitetura; não são alteradas tabelas de produtos ou campanhas. Preservar esta pasta nos backups e no armazenamento persistente do servidor. Diagnóstico e capturas em [docs/workflow-monitor.md](docs/workflow-monitor.md).

1. Em Product Research, escolher Preparar teste. Aceita 1–3 concorrentes; a sales page é obrigatória e o advertorial é opcional para cada concorrente. Também recebe idioma/mercado, moeda e branding. Com branding, `symbol` controla explicitamente se o logo inclui um símbolo; quando é `false`, o logo contém apenas o nome e ™. Marcar «Vou vender o mesmo produto do concorrente» permite guardar sem fotografia (`sameProduct: true`). Quando existe uma fotografia enviada no input, essa fotografia é a referência autoritativa e tem prioridade sobre qualquer produto do concorrente. Sem fotografia, a referência vem dos downloads; o produto é preservado e apenas a marca visível e o texto a localizar são editados. Um produto sem marca/texto a alterar fica intacto, sem geração de imagem. Se o produto for diferente, a fotografia continua obrigatória. Sem branding, a fotografia é opcional. Os registos antigos mantêm o comportamento anterior.
2. Guardar inputs só guarda. O modal mostra Start workflow e Agora não. Start workflow inicia/reabre a execução e navega para /workflows/<produto>.
3. Workflows é o monitor: lista, pesquisa, estados, filtros e paginação. Cada execução tem uma página com sessões ligadas e estado atualizado.
4. Download recolhe imagens, GIFs/WebP animados e vídeos nativos úteis (MP4/WebM) para as pastas copy. Ao terminar todas as páginas, o backend converte localmente as imagens estáticas para WebP e os vídeos para GIFs completos até 5 MB antes de pedir revisão. Dimensões e transparência das imagens são preservadas; animações existentes ficam intactas. Os ficheiros originais convertidos ficam arquivados byte a byte em content/originals. Sem IA para download ou conversão. Podem correr até quatro produtos em paralelo, configurável por MAX_CONCURRENT_DOWNLOADS (1–8). O mesmo produto não pode descarregar duas vezes em simultâneo.
5. Ao terminar, fica Pending validation. Com branding, colocar a seleção em advertorial/generator e content/generator e clicar Validar seleção e criar branding. Só estes ficheiros entram no trabalho de media. Sem branding, confirmar os downloads dispensa produto/master/edições e não chama IA.
6. Com branding, a primeira chamada à IA sugere três marcas. Em alternativa, Guardar nome (sem IA) permite escolher uma marca própria. A marca escolhida cria um único logo SVG transparente em `brand/logo.svg` e um master transparente do produto com esse logo aplicado. O servidor compõe localmente as bundles escolhidas a partir desse master.
7. O servidor mostra logo, master e bundles e aguarda validação humana. Só depois da aprovação o servidor inicia a edição das imagens selecionadas no generator, usando o logo e o master aprovados como referências. O backend importa os resultados, conserva backups e monta animações localmente. Falhas ficam pendentes sem repetição automática.

O percurso tem 6 sessões: parâmetros, download, Brand & Media, Translation com versão local e revisão, Funnels e Ads. O workflow só espera pelo utilizador nestes pontos: (1) no download, enquanto coloca nas pastas generator as imagens a editar e valida a seleção; (2) em Brand & Media, para aprovar marca, logo, master e bundles (a aprovação inicia logo a edição das imagens); (3) depois de verificar as imagens editadas, para iniciar a tradução; (4) na secção 4, para aprovar o site — a secção 5 (Funnels) começa sozinha e não tem inputs manuais; uma nova aprovação do site volta a gravar as páginas no mesmo funil; (5) no fim da secção 5, para verificar o funil no Funnelish antes dos Ads.

8. O download também recolhe o HTML renderizado sanitizado, a ordem dos blocos e estilos desktop/mobile na mesma navegação das imagens, sem IA e sem scripts de tracking. Em produtos antigos sem essa recolha, usar Recolher estrutura em falta (sem IA); os projetos antigos não são migrados automaticamente.
9. Depois de aprovar o download e concluir Brand & Media, a sessão Translation fica disponível mediante confirmação explícita do utilizador. O servidor reconstrói o HTML/CSS sanitizado com os media finais e aplica Poppins (18 px no texto e 26 px nos títulos), com prioridade ao layout mobile. A IA recebe só blocos únicos de texto e a referência integral de tradução; cache por idioma, moeda, marca, texto e versão da prompt evita repetir o que já está traduzido. Retomas guardam os blocos válidos mesmo se outros falharem. Não são feitas traduções reais durante testes.
10. Na mesma sessão Translation, abrir as páginas fornecidas (sales page e, quando existir, advertorial), alternar Desktop/Mobile e clicar Aprovar site. A tradução é feita pela prompt; o que se aprova é o site pronto (as seis páginas, já traduzidas). O HTML é montado por código com as imagens locais, a ênfase original e a fonte Poppins instalada localmente. Scripts, integrações e fontes do concorrente não são executados; elementos dinâmicos e diferenças visuais ficam assinalados para revisão. A aprovação não publica: inicia a secção 5.
11. A sessão Funnels (secção 5) começa sozinha quando o site é aprovado na secção 4. Por Playwright, num Chrome com perfil próprio (`data/funnelish-profile`), duplica o funil modelo `MENTORSHIP_TEMPLATE` (1300866) com o nome `<MERCADO> - <Marca> - <DD/MM do dia seguinte>`, muda o domínio para `www.louvidian.com` e o path para a marca em minúsculas, e retira dos paths das páginas os números acrescentados pela duplicação. O resultado (ID do funil, URL e páginas) fica em `funil/funnelish.json` e os screenshots de cada passo em `funil/funnelish-log/`. Corre um produto de cada vez e não repete sozinho: uma falha mostra o motivo e o botão Retomar. Quando a sessão do Funnelish expira, a secção fica em "Precisa de login" e o botão Ligar ao Funnelish abre o Chrome para o login manual (sem passwords guardadas) e continua a seguir. Pelo terminal: `npx tsx scripts/funnelish-login.mts` e `npx tsx scripts/funnelish-duplicate.mts <productId>`. A seguir, no mesmo trabalho, faz o Save das páginas aprovadas: lê cada página de `funil/approved-version.json` (fingerprint e hashes verificados) num browser isolado, em desktop (1440px) e mobile (390px), e converte-a em componentes nativos e editáveis do Funnelish a partir do config da página duplicada. Os nós do template (navbar, hero, rodapé, checkout, produtos, upsell) mantêm a estrutura e as ações nativas e recebem os textos, imagens e cores aprovados; o conteúdo vindo do concorrente passa a secções, linhas, containers, títulos, parágrafos, imagens, botões, FAQs e sliders nativos. Para blocos de tipo conhecido usa as estruturas de referência de `funnelish-library/components/` (descritas em `manifest.json`), com os estilos de desktop, tablet e mobile já afinados: comentários (`reviews`, estrutura nativa do Veloma: título, avaliação e um cartão com foto, bandeira, nome, estrelas e texto por comentário aprovado) e tabela de comparação (`comparison-table`, bloco HTML com as linhas, o nome da alternativa, a foto do produto e as cores da marca). Só entram textos e imagens da página aprovada; um bloco com mais conteúdo do que a estrutura prevê (por exemplo um botão) segue a conversão genérica. As imagens são enviadas para a pasta com o nome da marca na galeria do Funnelish (criada quando falta), como as dos produtos anteriores. Nos cartões de comentários, a bandeira é a do país onde vendemos (em neerlandês alterna Países Baixos e Bélgica), desenhada por código em `funil/market-flags/`, e nunca a do concorrente. As imagens locais são enviadas para a biblioteca de imagens do Funnelish; uma imagem inacessível fica como componente vazio com a geometria aprovada. A gravação é feita pelo próprio editor (revisão com motivo "save", a partir da revisão atual confirmada), para que o HTML e o config venham da mesma composição; pedidos de publicação são bloqueados. Depois de cada página reabre o editor e a pré-visualização (com reload) e verifica revisão, persistência do config, texto no HTML, editabilidade de cada componente, texto, imagens, largura e altura em desktop e mobile e as ações dos CTAs, guardando capturas da página inteira e por secção ao lado da versão aprovada. O progresso (IDs, URLs, revisões, versão aprovada enviada e verificação) fica em `funil/funnelish-save.json` e permite retomar. A secção 5 só fica concluída quando todas as páginas estão verificadas; publicar continua a ser uma ação separada. Não há inputs manuais nesta secção: o nome e o path vêm do mercado e da marca, e os preços vêm do concorrente (`funil/hero-offer.json`) ou do perfil do produto.

Na tradução, o servidor classifica por código headlines e grupos compactos de cinco benefícios/garantias do checkout. A IA recebe essa função juntamente com o texto: headlines devem procurar caber em até cinco linhas mobile e USPs numa linha a 390 px, sempre sem remover factos, alterar números ou inventar promessas. O preview preserva o CSS computado, cores, caixas e ênfase recolhidos, aplicando Poppins localmente em toda a tipografia traduzida.

Ficheiros: funil/copy/competitor-N/{advertorial,content}/{page.json,page.html,styles.css}; funil/traducao/competitor-N/{advertorial,content}.json; funil/preview/competitor-N/{advertorial,content}.html. Estado em data/translations e cache de texto em tmp/product-media-jobs/<id>/translation. A reprodução local é uma base visual sanitizada, não um arquivo executável das integrações do concorrente. A referência de tradução permanece byte a byte intacta.

## Ficheiros do produto

projects/<produto>-<locale>/ mantém ads/copy e generator, advertorial/copy e generator, brand/, content/copy e generator, content/manifest.json e product.md. Não há projeto intermédio para downloads. Os originais selecionados são preservados em copy/selected-<hash> quando necessário. Os resultados ficam em generator e os artefactos de marca em brand/ com revisão no nome. Frames, folhas de contacto e cache de animações ficam em tmp/product-media-jobs/<id>/, fora do produto final.

No fluxo novo, a seleção completa entra num único pedido de edição. Frames únicos de animações são preparados por código e os resultados são montados localmente, preservando dimensões, duração e repetição. Os ficheiros originais ficam nos backups; só as entradas editadas são substituídas no generator. Resultados recebidos ficam também em tmp/product-media-jobs/<id>/brand-batch-r<revisão>/result.json. Quando a edição do primeiro frame não é reaproveitável píxel a píxel (a edição redesenha ligeiramente a imagem toda), as zonas editadas (onde as diferenças são densas, como o produto e o seu lettering) são aplicadas a todos os frames, desde que fiquem paradas na animação original; o resultado continua a ser um GIF. Se alguma zona editada se mover, ou se sobrar parte da edição por aplicar, fica a imagem estática do frame editado, para nunca mostrar a marca do concorrente. Para produtos que já passaram por esta fase: `npx tsx scripts/animate-branded-stills.mts <productId>` (sem IA; a secção 4 tem de ser aprovada de novo, porque o site muda).

Branding usa os artefactos `brand/logo.svg`, `brand/product-master-r<revisão>` e `brand/pack-<quantidade>-r<revisão>.webp`. Os packs são composições locais do master já marcado; não entram na seleção de imagens do generator.

## Estado e custos

`npm run usage:tokens` mostra os contadores locais por execução e etapa, sem chamar IA. O cache já está incluído nos tokens de entrada: não deve ser somado novamente. Estes registos não incluem todo o consumo desta conversa, a faturação própria de ferramentas de imagem ou necessariamente chamadas falhadas; não são uma fatura da conta.

As tarefas automáticas do Codex usam respostas de baixa verbosidade e limitam cada resultado de ferramenta guardado no histórico a 4000 tokens. Isto reduz contexto excessivo quando as ferramentas produzem saídas longas; não limita a referência de tradução, o resultado JSON, o raciocínio ou a qualidade das imagens. O ganho efetivo depende das próximas execuções. Modelo, aprovações, caches e ausência de retries automáticos mantêm-se. Configuração documentada em https://learn.chatgpt.com/docs/config-file/config-reference.

- data/inputs/<id>.json: parâmetros guardados.
- data/workflows/<id>.json: download e revisão.
- data/branding/<id>.json: marca, seleção congelada por hash, aprovação e adaptações.

Downloads em paralelo; tarefas de IA numa fila única para controlar recursos. CLI autenticado com ChatGPT e sem chaves API no processo filho. Sem compras de créditos ou fallback pago. Tokens conhecidos ficam por execução; não são convertidos numa fatura API fictícia. Parâmetros e seleção alterados invalidam a continuação dependente.

## Onde alterar

- backend/app.ts: segurança, middleware e montagem das rotas.
- backend/controllers/productResearch.controller.ts: research, inputs e status.
- backend/routes/api.routes.ts: autenticação, research, inputs e operações de comércio.
- backend/routes/workflowRoutes.ts: recolha e compatibilidade com o fluxo anterior.
- backend/routes/monitorRoutes.ts: monitor e ações das sessões.
- backend/services/mediaJobs.ts e mediaCollector.ts: downloads.
- backend/services/workflowMonitor.ts: representação do percurso e transições.
- backend/services/branding.ts: aprovação do master e adaptações.
- backend/services/funnelCapture.ts: estrutura, HTML sanitizado e estilos recolhidos na visita de media.
- backend/services/translationContext.ts: pré-condições e fingerprint textual da tradução, executada depois de Brand & Media.
- backend/services/funnelPresentation.ts: contrato tipográfico Poppins e regras responsivas da reconstrução local.
- backend/services/siteTranslation.ts: tradução por blocos, cache, montagem das versões locais e aprovação.
- backend/services/funnelPreview.ts: aplicação de texto com validação de estrutura e referências locais.
- backend/controllers/translationController.ts: endpoints da sessão Translation, previews e ficheiros locais.
- backend/tools/images.ts: conversão local para WebP após download e importação das imagens geradas, sem IA.
- backend/services/animation.ts: frames, zonas estáticas, cache e montagem local de GIF/WebP animado.
- backend/services/bundles.ts: composição local dos packs.
- backend/services/codexTask.ts: execução estruturada do Codex.
- backend/public/src/app.ts: pesquisa e modal de inputs.
- backend/public/src/workflows.ts: monitor e página da execução.
- agents/prompts/02-brand-and-media.md: ?nica prompt de Branding & Media, com quatro linhas; opera??o, dados necess?rios e refer?ncia de tradu??o s?o acrescentados pelo c?digo.
- agents/references/translation-prompt.md: referência integral preservada.

## Verificação

npm run build e npm test. Tests de branding usam adaptadores falsos, sem geração paga. O compositor de bundles é testado com imagens locais reais. APP_URL=http://127.0.0.1:1000 node tests/workflow-browser.mjs verifica separação guardar/iniciar, foto obrigatória, navegação, gates e mobile com IA simulada. A qualidade real da geração e a disponibilidade do imagegen no CLI precisam de ser confirmadas no primeiro produto executado pelo utilizador; não são garantidas pelos testes simulados.

## Cortex — Shopify

`backend/configs/shopify.ts` prepara o cliente GraphQL Admin API. Preencher no `.env` (os campos já existem):

```dotenv
SHOPIFY_SHOP_DOMAIN=nome-da-loja.myshopify.com
SHOPIFY_CLIENT_ID=
SHOPIFY_CLIENT_SECRET=
# Fallback opcional; deixar vazio quando se usa client credentials.
SHOPIFY_ADMIN_ACCESS_TOKEN=
SHOPIFY_API_VERSION=2026-10
```

A app tem de estar instalada na loja e ter `read_orders`; consultas além dos 60 dias exigem `read_all_orders`. Para uma app usada numa loja da mesma organização, o backend troca automaticamente `SHOPIFY_CLIENT_ID` e `SHOPIFY_CLIENT_SECRET` por um token de aproximadamente 24 horas, guarda-o apenas em memória e renova-o antes de expirar. Não é necessário copiar o token temporário para o `.env`. `SHOPIFY_ADMIN_ACCESS_TOKEN` permanece apenas como fallback para instalações antigas. Referências oficiais: [client credentials](https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant), [tokens](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens), [orders](https://shopify.dev/docs/api/admin-graphql/latest/queries/orders), [permissões de histórico](https://shopify.dev/docs/api/admin-graphql/latest/objects/Order).

`GET /api/shopify/orders?from=2026-11-01&to=2026-11-05` lê 50 encomendas por página; continuar com `after=pageInfo.endCursor` enquanto `hasNextPage`. A resposta é para revisão e não importa registos. Não inclui nomes, emails ou moradas dos clientes. Linhas de encomenda são limitadas a 100 e indicam `hasNextPage`, sem truncagem silenciosa para importação.

Próxima fase: usar estas encomendas na página de Campanhas, persistência idempotente, mapeamento de loja/produto/campanha e tratamento de moeda/reembolsos. `npm run build` e `npm test` validam compilação, regras e rotas; os testes não usam a Shopify real.
