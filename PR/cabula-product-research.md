# Cábula de Product Research (Meta Ads Library)

Fonte: `cabula-product-research-coach.pdf` (cábula do coach, "How to do product research for free").
Este é o documento de referência da pesquisa diária (tarefa `daily-pr-meta-ads`).

## 1. Países (por esta ordem)

Principais: **UK (GB), Alemanha (DE), Israel (IL), França (FR), Espanha (ES), Itália (IT), Dinamarca (DK), Noruega (NO), Suécia (SE)**.
Só se nenhum destes der nada de jeito é que se passa a outros países. Nunca NL nem BE (são o nosso mercado).
Não pesquisar em "Todos os países": fica vago e redundante.

Reach: a Meta só mostra reach para anúncios vistos na **UE ou no Reino Unido**.
- IL e NO **não mostram reach** (testado a 18/12/2026). Um produto achado aí só passa se o mesmo anúncio/funil também correr num país da UE ou UK e aí tiver ≥ 10 000.

## 2. Palavras-chave do coach (copiar tal e qual)

Ganchos de advertorial (inglês, usar entre aspas para frase exata):
- "do you have trouble with"
- "doctors once told me"
- "with this new invention"
- "based on medical research"
- "this morning i woke up with"
- "I am [IDADE]" (ex.: "I am 67", "I am 72")
- "I was battling"
- the moment I had
- i never thought i
- after 3 weeks of using
- 5 reasons why / 3 reasons / 7 reasons
- learn more / see details / "read the article"

Categorias soltas: Pain, Knee, Aging, Joints, Cellulite, Energy, performance.

**Caminhos de URL, a dica mais forte** (a Meta encontra-os no link do anúncio), sempre com filtro de país:
- `/adv`
- `/advertorial`
- `/listicle`

Testado a 18/12/2026: `/adv` no UK devolve cerca de 2 800 anúncios. Só aparecem anúncios recentes depois de carregar 300 ou mais cartões, mas aí aparecem vários funis Funnelish (ex.: Britain Glow powersave/adv, glucogrip/adv, clear/adv).

Caminhos extra vistos nos produtos que o utilizador encontrou à mão: `/artikel` (SE), `/lnd`, `/article`.

## 3. Traduções para os outros países (adaptação minha, não está no PDF)

Usar o gancho na língua local quando o país não é UK/IL:
- DE: "Ärzte", "ich bin 67", "Gründe warum", "Artikel lesen", "Schmerzen", "Knie", "Gelenke"
- FR: "les médecins", "j'ai 67 ans", "raisons pour lesquelles", "lire l'article", "douleurs", "genou", "articulations"
- ES: "los médicos", "tengo 67 años", "razones por las que", "leer el artículo", "dolor", "rodilla", "articulaciones"
- IT: "i medici", "ho 67 anni", "motivi per cui", "leggi l'articolo", "dolore", "ginocchio", "articolazioni"
- DK: "lægerne", "jeg er 67", "grunde til", "læs artiklen", "smerter", "knæ", "led"
- NO: "legene", "jeg er 67", "grunner til", "les artikkelen", "smerter", "kne", "ledd"
- SE: "läkare", "jag är 67", "anledningar till", "läs artikeln", "smärta", "knä", "leder"
- IL: os ganchos em inglês e em hebraico (ex.: "רופאים", "דליפת שתן").

Os caminhos `/adv`, `/advertorial` e `/listicle` não se traduzem: usar iguais em todos os países.

## 4. Método que funciona (lições de 18/12/2026)

1. Pesquisar com a palavra-chave e o filtro de país, sem o filtro "Imagens".
2. **Carregar fundo**: clicar em "Ver mais" até cerca de 300 a 400 cartões. Ordenados por impressões, os anúncios antigos vêm primeiro e os de ≤ 30 dias só aparecem lá em baixo.
3. Ficar com os cartões ativos, de ≤ 30 dias, em imagem (ou DCO/carrossel de imagens) e com link.
   - A data aparece em dois formatos: "Começou a ser publicado a DD/MM/AAAA" ou "Foi iniciado a DD/MM/AAAA".
4. Verificar todos os links de uma vez fora do browser (pedido simples à página e procurar "funnelish" no HTML). Shopify/WordPress/GrapesJS → descartar.
5. Só para os Funnelish: abrir o anúncio (`/ads/library/?id=…`) → "Ver detalhes do anúncio" → "Transparência por localização" → ler "Alcance".
6. **Seguir o anunciante**: quando um anúncio passa ou fica perto, abrir a página do anunciante (`view_all_page_id`). Estas páginas ("Britain Glow", "Irish Health Journal", "Lebensharmonie"…) correm vários produtos ao mesmo tempo.
7. Podem correr 2 separadores em paralelo com cerca de 1 minuto entre pesquisas. Em 18/12/2026 nunca houve bloqueio com este ritmo.

## 5. Variações de caminho e leitura do contexto (indicações do utilizador, 18/12/2026)

**Os caminhos variam.** Nem todos os funis usam `/adv`. Pesquisar também:
- `advertorial` (palavra solta) e `/advertorial`
- `/listicle`, `/artikel`, `/article`, `/lnd`, `/presell`
- Ver sempre que padrões de URL aparecem nos funis encontrados e juntá-los à lista do dia seguinte.

**O reach lê-se em contexto, não como um corte seco.**
- Velocidade = reach ÷ dias a correr. É o número mais importante.
- 9 000 a 10 000 de reach já é praticamente prova: pode passar, marcado como "no limite".
- 40 000 em 15 dias (cerca de 2 700/dia) é brutal: alguém está a escalar agora. Prioridade máxima.
- Um anúncio com 5 dias e 8 000 (1 600/dia) vale mais do que um com 30 dias e 11 000 (370/dia).
- Ordenar os aprovados pela velocidade.

**Saturação.** Antes de aprovar, ver quantos vendedores correm o mesmo produto: pesquisar o nome do produto e contar páginas ou domínios diferentes com anúncios ativos.
- 1 a 3 vendedores: bom, ainda está fresco.
- Muitos vendedores (≥ 6) com reach baixo cada um: saturado. Quase-candidato, a não ser que a velocidade seja muito alta.
- Escrever a saturação na nota de cada produto.

**Resultados da primeira ronda com este método (18/12/2026)**
- "/adv" na **Suécia** foi a pesquisa mais rica: cerca de 20 funis de saúde e 12 Funnelish numa só pesquisa.
- "advertorial" no **UK** e "/adv" no **UK/DE** também deram vários.
- "/adv" em **FR** deu quase só ruído (roupa, influencers com #adv): em França usar os ganchos em francês.
- Páginas que correm vários produtos e convém seguir: British Wellness Blog / Health Journal UK (liova.co.uk), Britain Glow (journal.britainglow.com), Hälsoguiden Sverige (norrvita.com), Hälsoreportern / Lindra Besvär (lattvardag.com, halsoguiden.com).

## 6. As 5 checks (sem mudanças)

Ativo · Recente (≤ 30 dias) · Reach UE/UK ≥ 10 000 por anúncio · Funil Funnelish confirmado no HTML · Resolve um problema real.
Só imagens (sem vídeo). Listas SIM/NÃO do coach na prompt da tarefa.
