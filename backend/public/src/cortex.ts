import {
  cortexData,
  totals,
  recentDailyStats,
  threeDayDecision,
  type CortexData,
  type Campaign,
  type Expense,
  type Status,
} from "./cortex-data.js";
import { icon } from "./cortex-shell.js";
const root = document.querySelector<HTMLElement>("#cortex-app")!;
const dialog = document.querySelector<HTMLDialogElement>("#cortex-dialog")!;
type ProductOption = { id: string; name: string; shopify_product_id: string };
let availableProducts: ProductOption[] = [];
let data: CortexData,
  selected =
    location.pathname.split("/")[2] ||
    new URLSearchParams(location.search).get("campaign") ||
    "",
  tab = "overview",
  search = "",
  status = "Active";
let from = "2026-10-25",
  to = "2026-11-05";
const page = location.pathname.split("/")[1];
let initialized = false;
const demoQuery = () => (data.source ? "" : "?demo=1");
const esc = (v: unknown) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const money = (v: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(
    v,
  );
const date = (v: string) =>
  new Date(v + "T12:00:00").toLocaleDateString("pt-PT", {
    day: "numeric",
    month: "short",
  });
const ratio = (v: number) => (v ? v.toFixed(2).replace(".", ",") + "x" : "—");
const profit = (v: number) =>
  `<strong class="${v >= 0 ? "positive" : "negative"}">${v > 0 ? "+" : ""}${money(v)}</strong>`;
const labels = {
  Active: "Ativa",
  Paused: "Pausada",
  Killed: "Finalizada",
  Planned: "Planeada",
  Completed: "Concluída",
};
const badge = (v: Status) =>
  `<span class="badge ${v.toLowerCase()}">${labels[v]}</span>`;
const thumb = (c: Campaign) =>
  `<span class="product-thumb ${c.color}" aria-hidden="true"><span>${esc(c.product.slice(0, 7))}</span></span>`;
const card = (title: string, body: string, extra = "") =>
  `<section class="panel ${extra}"><h2>${title}</h2>${body}</section>`;
const table = (headers: string[], rows: string[]) =>
  rows.length
    ? `<div class="table-scroll"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
        .map((entry) => {
          let cell = 0;
          return entry.replace(
            /<td>/g,
            () => `<td data-label="${esc(headers[cell++] ?? "")}">`,
          );
        })
        .join("")}</tbody></table></div>`
    : '<p class="empty-state">Sem registos neste período.</p>';
const row = (...cells: string[]) =>
  `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
const button = (action: string, text: string, cls = "", id = "") =>
  `<button type="button" class="${cls}" ${data?.readOnly && !["select", "orders", "retry", "refresh", "new-product", "new-campaign", "deactivate-campaign", "import-orders", "add-spend", "new-expense", "edit-expense", "deactivate-expense", "new-goal"].includes(action) ? 'disabled title="Edição na Supabase disponível numa próxima fase"' : ""} data-action="${action}" ${id ? `data-id="${esc(id)}"` : ""}>${text}</button>`;
function kpis(
  t: ReturnType<typeof totals>,
  ber = false,
  monthlySubscriptions?: number,
) {
  return `<div class="kpi-grid ${ber || monthlySubscriptions !== undefined ? "six" : ""}">${[["Revenue", t.incomplete ? "Por confirmar" : money(t.revenue), "research"], ["Ad Spend", money(t.spend), "campaigns"], ["COGS", t.incomplete ? "Por confirmar" : money(t.cogs), "expenses"], ["Profit", t.incomplete ? "Por confirmar" : profit(t.profit), "expenses"], ["ROAS", t.incomplete ? "Por confirmar" : ratio(t.roas), "dashboard"], ...(monthlySubscriptions !== undefined ? [["Subscrições / mês", money(monthlySubscriptions), "expenses"]] : []), ...(ber ? [["BER", t.incomplete ? "Por confirmar" : ratio(t.ber), "workflow"]] : [])].map(([label, value, glyph]) => `<div class="panel kpi"><span class="kpi-icon">${icon(glyph)}</span><div><span class="muted">${label}</span><b>${value}</b></div></div>`).join("")}</div>`;
}
function dates(campaigns: Campaign[]) {
  return [
    ...new Set(
      campaigns.flatMap((c) => [
        ...c.spend.map((d) => d.date),
        ...c.orders.map((o) => o.date),
      ]),
    ),
  ]
    .filter((d) => d >= from && d <= to)
    .sort();
}
function chart(campaigns: Campaign[], cumulative = true) {
  if (campaigns.some((c) => totals(c, from, to).incomplete))
    return '<p class="empty-state">Gráfico indisponível: existem valores históricos por confirmar neste período.</p>';
  const days = dates(campaigns);
  if (!days.length)
    return '<p class="empty-state">Sem dados no período selecionado.</p>';
  let running = 0;
  const values = days.map((d) => {
    const t = campaigns.map((c) => totals(c, d, d));
    const p = t.reduce((s, t) => s + t.profit, 0);
    running += p;
    return cumulative ? running : t.reduce((s, t) => s + t.revenue, 0);
  });
  const spend = days.map((d) =>
    campaigns.reduce((s, c) => s + totals(c, d, d).spend, 0),
  );
  const all = cumulative ? values : [...values, ...spend];
  const min = Math.min(0, ...all),
    max = Math.max(1, ...all),
    x = (i: number) => 60 + (i * 560) / Math.max(1, days.length - 1),
    y = (v: number) => 190 - ((v - min) / (max - min)) * 160;
  const line = (vals: number[], color: string) =>
    `<polyline points="${vals.map((v, i) => `${x(i)},${y(v)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5"/>${vals.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${color}"><title>${date(days[i])}: ${money(v)}</title></circle>`).join("")}`;
  return `<div class="chart-legend">${cumulative ? "● Profit acumulado" : '<span class="positive">● Revenue</span>　● Ad Spend'}</div><svg class="chart" viewBox="0 0 680 230" role="img" aria-label="${cumulative ? "Profit acumulado" : "Receita e investimento publicitário por dia"}"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#b452ff" stop-opacity=".3"/><stop offset="1" stop-color="#b452ff" stop-opacity="0"/></linearGradient></defs>${[
    0, 1, 2, 3, 4,
  ]
    .map((i) => {
      const v = min + ((max - min) * i) / 4;
      return `<path d="M60 ${y(v)}H640" stroke="#303445"/><text x="50" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}€</text>`;
    })
    .join(
      "",
    )}${cumulative ? `<polygon points="60,190 ${values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} ${x(values.length - 1)},190" fill="url(#area)"/>` : ""}${line(values, cumulative ? "#c36aff" : "#23e9a0")}${cumulative ? "" : line(spend, "#c36aff")}${days.map((d, i) => `<text x="${x(i)}" y="218" text-anchor="middle">${date(d)}</text>`).join("")}</svg>`;
}
function header() {
  const title =
    page === "dashboard"
      ? "Dashboard Geral"
      : page === "goals"
        ? "Objetivos"
      : page === "campaigns"
        ? "Campanhas"
        : "Despesas";
  const createActions = page === "campaigns"
    // Products and campaigns are created by the workflow (parameters, Brand & Media, Ads); only the orders import stays here.
    ? `${button("import-orders", "Importar orders Shopify", "header-action-secondary")}`
    : page === "expenses"
      ? button("new-expense", "+ Nova Despesa", "accent")
      : page === "goals"
        ? button("new-goal", "+ Novo Objetivo", "accent")
      : "";
  const refresh = page === "dashboard" ? "" : button("refresh", "Atualizar", "header-refresh");
  const description = page === "dashboard"
    ? "Visão global do teu e-commerce"
    : page === "goals"
      ? "Acompanha os marcos de revenue que fazem o negócio avançar."
      : page === "campaigns"
        ? "Gere as tuas campanhas, acompanha resultados e analisa as encomendas."
        : "Controla os custos e as subscrições do teu negócio.";
  return `<header class="page-header"><div><span class="page-kicker">Cortex intelligence</span><h1>${title}</h1><p>${description}</p></div>${refresh || createActions ? `<div class="header-actions">${refresh ? `<div class="header-utility-actions">${refresh}</div>` : ""}${createActions ? `<div class="header-create-actions">${createActions}</div>` : ""}</div>` : ""}</header><div class="demo-note"><span class="online-dot"></span> ${data.source ? `Supabase · Dados reais <span>· Atualizado ${new Date(data.loadedAt!).toLocaleTimeString("pt-PT")} · Shopify ${data.shopify?.configured ? "configurado" : "por configurar"}</span>` : "Modo demonstração <span>· Dados fictícios · Alterações guardadas nesta sessão do navegador</span>"}</div>`;
}
function periodControls(compact = false) {
  return `<div class="date-range ${compact ? "compact" : ""}"><label><span>De</span><input type="date" id="date-from" value="${from}" aria-label="Data inicial"></label><span class="date-arrow">→</span><label><span>Até</span><input type="date" id="date-to" value="${to}" aria-label="Data final"></label></div>`;
}
function campaignRows() {
  return data.campaigns.slice(0, 5).map((c) => {
    const t = totals(c, from, to);
    return row(
      `<a class="product-link" href="/campaigns/${c.id}${demoQuery()}">${thumb(c)}<b>${esc(c.product)}</b></a>`,
      date(c.start),
      badge(c.status),
      money(t.spend),
      t.incomplete ? "Por confirmar" : money(t.revenue),
      t.incomplete ? "Por confirmar" : money(t.cogs),
      t.incomplete ? "Por confirmar" : profit(t.profit),
      t.incomplete ? "Por confirmar" : ratio(t.roas),
      decisionFor(c, to),
    );
  });
}
function decisionFor(c: Campaign, through: string) {
  const r = threeDayDecision(c, through, data.asOf || to);
  return `<span class="decision ${r.action === "KILL" ? "negative" : r.action === "KEEP" ? "positive" : "muted"}" title="${esc(r.reason)}">${r.action}</span>`;
}
function reviewCard(c: Campaign) {
  const r = threeDayDecision(c, to, data.asOf || to);
  const days = recentDailyStats(c, to, 3);
  const average = (value: number) => days.length ? value / days.length : 0;
  const averageRevenue = average(r.revenue);
  const averageProfit = average(r.profit);
  return card(
    `Resumo · últimos ${days.length || 0} dias disponíveis (máximo 3)`,
    `<div class="recent-summary"><div class="recent-summary-top"><div class="decision-summary">${decisionFor(c, to)}<span>${days.length ? `${date(r.from)} – ${date(r.to)}` : "Sem dados"}</span></div><div class="recent-summary-results"><span><small>ROAS</small><b>${r.incomplete ? "Por confirmar" : ratio(r.roas)}</b></span><span><small>Profit total</small><b class="positive">${r.incomplete ? "Por confirmar" : money(r.profit)}</b></span></div></div><dl class="summary compact-summary"><div><dt>Revenue médio/dia</dt><dd>${days.length ? money(averageRevenue) : "—"}</dd></div><div><dt>Profit médio/dia</dt><dd>${days.length ? money(averageProfit) : "—"}</dd></div><div><dt>Dias incluídos</dt><dd>${days.length}</dd></div></dl><p class="section-note">${esc(r.reason)} A evolução diária abaixo mantém todos os dias da campanha.</p></div>`,
  );
}
function dashboard() {
  const ts = data.campaigns.map((c) => totals(c, from, to));
  const t = ts.reduce(
    (a, b) => ({
      ...a,
      revenue: a.revenue + b.revenue,
      spend: a.spend + b.spend,
      cogs: a.cogs + b.cogs,
      profit: a.profit + b.profit,
      incomplete: a.incomplete || b.incomplete,
      estimated: a.estimated || b.estimated,
    }),
    {
      revenue: 0,
      spend: 0,
      cogs: 0,
      profit: 0,
      roas: 0,
      ber: 0,
      orders: 0,
      units: 0,
      incomplete: false,
      estimated: false,
    },
  );
  for (const o of data.unattributedOrders ?? []) {
    if (o.date >= from && o.date <= to) {
      t.revenue += o.revenue;
      t.cogs += o.productCost + o.shipping + (o.otherCost ?? 0);
      t.profit += o.revenue - o.productCost - o.shipping - (o.otherCost ?? 0);
    }
  }
  t.roas = t.spend ? t.revenue / t.spend : 0;
  const expenses = (data.expenseSchedule ?? data.expenses)
      .filter((e) => e.date >= from && e.date <= to)
      .reduce((s, e) => s + e.amount, 0),
    investment = t.spend + t.cogs + expenses,
    net = t.profit - expenses,
    progress = investment ? Math.min(100, (t.revenue / investment) * 100) : 0;
  const monthlySubscriptions = data.expenseSummary?.monthlySubscriptionsEur ?? data.expenses
    .filter((expense) => expense.type === "Subscription" && (!expense.status || expense.status === "active"))
    .reduce((sum, expense) => sum + expense.amount / (expense.frequency === "Yearly" ? 12 : 1), 0);
  const chartTools = `<div class="chart-tools">${periodControls(true)}${button("refresh", "Atualizar", "chart-refresh")}</div>`;
  return `${kpis(t, false, monthlySubscriptions)}<div class="overview-grid">${card(`Profit acumulado ${chartTools}`, chart(data.campaigns), "chart-panel")}${card("Break-even do negócio", t.incomplete ? '<p class="empty-state">Break-even por confirmar: faltam valores no histórico. Consulta os avisos abaixo.</p>' : `<dl class="summary"><div><dt>Investimento total</dt><dd>${money(investment)}</dd></div><div><dt>Despesas operacionais</dt><dd>${money(expenses)}</dd></div><div><dt>Profit líquido</dt><dd>${profit(net)}</dd></div><div><dt>Falta recuperar</dt><dd>${money(Math.max(0, -net))}</dd></div></dl><div class="progress-row"><progress max="100" value="${progress}"></progress><b>${progress.toFixed(1)}%</b></div><div class="callout"><b>${net >= 0 ? "Break-even atingido" : "A recuperar investimento"}</b><p>${net >= 0 ? "A receita cobre todos os custos do período." : `Faltam ${money(-net)} para atingir o break-even.`}</p></div>`, "break-even-panel")}</div>${card(`Campanhas recentes ${data.readOnly ? '<a class="button" href="/campaigns">Ver campanhas</a>' : '<a class="accent button" href="/campaigns?demo=1&new=1">+ Nova campanha</a>'}`, table(["Produto / Campanha", "Início", "Status", "Ad Spend", "Revenue", "COGS", "Profit", "ROAS", "Decisão 3 dias"], campaignRows()), "data-panel campaigns-table")}`;
}
function orderTable(c: Campaign, compact = false) {
  const orders = c.orders.filter((o) => o.date >= from && o.date <= to);
  return table(
    [
      "Encomenda",
      "Data",
      "Quantidade",
      "Revenue",
      "Produto",
      "Shipping",
      "COGS",
      ...(compact ? [] : [""]),
    ],
    orders
      .slice(0, compact ? 3 : undefined)
      .map((o) =>
        row(
          `<b>${esc(o.number || o.id)}</b>`,
          date(o.date),
          String(o.quantity),
          money(o.revenue),
          money(o.productCost),
          money(o.shipping),
          money(o.productCost + o.shipping + (o.otherCost ?? 0)),
          ...(compact ? [] : [button("edit-order", "Editar custos", "", o.id)]),
        ),
      ),
  );
}
function dailyTable(c: Campaign, editable = false) {
  editable = editable && !data.readOnly;
  return table(
    [
      "Data",
      "Ad Spend",
      "Orders",
      "Revenue",
      "COGS",
      "Profit",
      "ROAS",
      "Decisão 3 dias",
      "Qualidade",
    ],
    dates([c]).map((d) => {
      const t = totals(c, d, d);
      return row(
        date(d),
        editable
          ? `<form data-spend="${d}" class="inline-form"><input type="number" aria-label="Ad spend ${d}" name="amount" min="0" max="100000000" step=".01" required value="${t.spend.toFixed(2)}"><button aria-label="Guardar investimento de ${d}">✓</button></form>`
          : money(t.spend),
        String(t.orders),
        t.incomplete ? "Por confirmar" : money(t.revenue),
        t.incomplete ? "Por confirmar" : money(t.cogs),
        t.incomplete ? "Por confirmar" : profit(t.profit),
        t.incomplete ? "Por confirmar" : ratio(t.roas),
        decisionFor(c, d),
        esc(
          c.daily?.find((s) => s.date === d)?.quality === "incomplete"
            ? "Por confirmar"
            : c.daily?.find((s) => s.date === d)?.quality === "estimated"
              ? "Estimado"
              : "Registado",
        ),
      );
    }),
  );
}
function campaignDetail(c: Campaign) {
  const t = totals(c, from, to);
  let body = "";
  if (tab === "overview")
    body = `${reviewCard(c)}${kpis(t, true)}<div class="overview-grid">${card("Evolução diária", chart([c], false), "chart-panel")}${card("Resumo da campanha", `<dl class="summary"><div><dt>Encomendas</dt><dd>${t.orders}</dd></div><div><dt>Unidades vendidas</dt><dd>${t.units ?? "Não disponível no histórico"}</dd></div><div><dt>Ticket médio (AOV)</dt><dd>${t.orders && !t.incomplete ? money(t.revenue / t.orders) : "—"}</dd></div><div><dt>Custo por encomenda (CPA)</dt><dd>${t.orders ? money(t.spend / t.orders) : "—"}</dd></div><div><dt>Margem bruta</dt><dd class="positive">${t.incomplete ? "—" : t.revenue ? (((t.revenue - t.cogs) / t.revenue) * 100).toFixed(1) : "0"}%</dd></div><div><dt>BER</dt><dd>${t.incomplete ? "Por confirmar" : ratio(t.ber)}</dd></div></dl>`)}</div>${card("Profit acumulado", chart([c]), "chart-panel")}${card("Resultados diários", dailyTable(c), "data-panel daily-table")}${card(`Últimas encomendas ${button("orders", "Ver todas →", "text-button")}`, orderTable(c, true), "data-panel orders-table")}`;
  if (tab === "orders")
    body = card(
      data.source
        ? "Encomendas registadas na Supabase"
        : 'Encomendas Shopify <span class="muted">Demonstração</span>',
      `<p class="section-note">O COGS inclui produto, transporte e outros custos. Usa “Importar orders Shopify” para carregar o período e atribuir as encomendas às campanhas antes de fechar o dia.</p>${orderTable(c)}`,
      "data-panel orders-table",
    );
  if (tab === "daily")
    body = card(
      `Resultados Diários ${button("add-spend", "+ Registar dia")}`,
      `<p class="section-note">KEEP/KILL usa os últimos 3 Daily Stats disponíveis; o dia atual é excluído. ROAS agregado = soma da receita ÷ soma de Ads. SCALE aguarda definição.</p>${dailyTable(c, true)}`,
      "data-panel daily-table",
    );
  if (tab === "budget")
    body = card(
      "Orçamento Diário",
      `<div class="budget-value">${money(c.budget)} <span>/ dia</span></div>${button("edit-budget", "Editar orçamento", "accent")}<h3>Histórico de alterações</h3>${table(
        ["Data", "Anterior", "Novo orçamento"],
        c.history.map((h) =>
          row(
            new Date(h.date).toLocaleString("pt-PT"),
            h.before === null ? "—" : money(h.before),
            money(h.after),
          ),
        ),
      )}`,
    );
  return `<div class="campaign-detail"><div class="tabs" role="tablist" aria-label="Detalhes da campanha">${[
    ["overview", "Visão Geral"],
    ["orders", "Orders (Encomendas)"],
    ["daily", "Resultados Diários"],
    ["budget", "Orçamento"],
  ]
    .map(
      ([id, label]) =>
        `<button role="tab" id="tab-${id}" aria-controls="campaign-tab" aria-selected="${tab === id}" data-tab="${id}">${label}</button>`,
    )
    .join(
      "",
    )}</div><div role="tabpanel" id="campaign-tab" aria-labelledby="tab-${tab}">${body}</div></div>`;
}
function campaigns() {
  const filtered = data.campaigns.filter(
    (c) =>
      (status === "all" || c.status === status) &&
      `${c.product} ${c.name}`.toLowerCase().includes(search.toLowerCase()),
  );
  const requestedCampaign = data.campaigns.find((campaign) => campaign.id === selected);
  const visible = status === "all"
    ? data.campaigns.filter((campaign) =>
        `${campaign.product} ${campaign.name}`.toLowerCase().includes(search.toLowerCase()),
      )
    : filtered;
  const c = requestedCampaign && visible.some((campaign) => campaign.id === requestedCampaign.id)
    ? requestedCampaign
    : visible[0];
  selected = c?.id ?? "";
  const path = selected ? `/campaigns/${selected}` : '/campaigns';
  if (location.pathname !== path) history.replaceState({}, '', path + location.search);
  return `<div class="campaign-layout"><section class="campaign-list"><div class="list-filters"><select id="status-filter" aria-label="Filtrar estado"><option value="all" ${status === 'all' ? 'selected' : ''}>Todas (${data.campaigns.length})</option>${Object.entries(
    { Active: 'Ativas', Paused: 'Pausadas', Killed: 'Finalizadas', Planned: 'Planeadas', Completed: 'Concluídas' },
  )
    .map(
      ([v, l]) =>
        `<option value="${v}" ${status === v ? "selected" : ""}>${l} (${data.campaigns.filter((c) => c.status === v).length})</option>`,
    )
    .join(
      "",
    )}</select></div><input id="campaign-search" type="search" placeholder="Pesquisar campanha…" aria-label="Pesquisar campanha" value="${esc(search)}"><div class="campaign-cards">${
    visible.length
      ? visible
          .map((c) => {
            const t = totals(c, from, to);
            const isSelected = selected === c.id;
            const selectedMenu = isSelected
              ? `<details class="campaign-card-menu"><summary aria-label="Ações de ${esc(c.product)}" title="Ações">···</summary><div class="campaign-card-menu-popover">${button("add-spend", "Registar Daily Status", "", c.id)}${c.status === "Active" ? button("deactivate-campaign", "Desativar", "danger", c.id) : ""}</div></details>`
              : "";
            return `<article class="campaign-card ${isSelected ? "selected" : ""}"><button class="campaign-card-select" data-action="select" data-id="${c.id}" aria-pressed="${isSelected}"><div class="product-link">${thumb(c)}<div><b>${esc(c.product)}</b><small>Início: ${date(c.start)}</small></div>${badge(c.status)}</div><div class="mini-metrics">${[
              ["Spend", money(t.spend)],
              ["Revenue", t.incomplete ? "Por confirmar" : money(t.revenue)],
              ["Profit", t.incomplete ? "Por confirmar" : profit(t.profit)],
              ["ROAS", t.incomplete ? "Por confirmar" : ratio(t.roas)],
            ]
              .map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`)
              .join("")}</div></button>${selectedMenu}</article>`;
          })
          .join("")
      : '<p class="empty-state">Nenhuma campanha encontrada. Ajusta os filtros ou cria uma campanha.</p>'
  }</div></section>${c ? campaignDetail(c) : card("As tuas campanhas", '<p class="empty-state">Sem campanha selecionada ou campanha não encontrada. Escolhe uma campanha da lista.</p>')}</div>`;
}
function expenses() {
  const filtered = data.expenses;
  const transactions = data.expenseTransactions ?? [];
  const expenseById = new Map(filtered.map((expense) => [expense.id, expense]));
  const monthly = data.expenses
      .filter(
        (e) =>
          e.type === "Subscription" && (!e.status || e.status === "active"),
      )
      .reduce((s, e) => s + e.amount / (e.frequency === "Yearly" ? 12 : 1), 0),
    one = transactions
      .filter((transaction) => expenseById.get(transaction.expenseId)?.type === "One-time")
      .reduce((sum, transaction) => sum + transaction.amount, 0),
    realized = transactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const transactionHistory = card(
    "Histórico de cobranças",
    table(
      ["Data", "Despesa", "Categoria", "Valor", "Origem"],
      transactions.map((transaction) => {
        const expense = expenseById.get(transaction.expenseId);
        return row(
          date(transaction.date),
          `<b>${esc(expense?.name || "Despesa removida")}</b>`,
          esc(expense?.category || "—"),
          money(transaction.amount),
          transaction.source === "automatic" ? "Automática" : "Manual",
        );
      }),
    ),
    "data-panel expense-history-table",
  );
  return `<div class="expense-summary">${card("Subscrições · equivalente mensal", `<div class="budget-value">${money(monthly)}</div><p class="muted">Todas as subscrições; valores anuais divididos por 12.</p>`)}${card("Investimento pontual acumulado", `<div class="budget-value">${money(one)}</div><p class="muted">Cobranças pontuais já registadas no histórico.</p>`)}${card("Total realizado", `<div class="budget-value">${money(realized)}</div><p class="muted">Todas as cobranças efetivamente registadas até hoje.</p>`)}</div>${card(
    "Despesas e Subscrições",
    table(
      [
        "Nome / Fornecedor",
        "Categoria",
        "Valor",
        "Data",
        "Tipo",
        "Frequência",
        "Próxima cobrança",
        "Ações",
      ],
      filtered.map((e) =>
        row(
          `<b>${esc(e.name)}</b><small class="cell-subtitle">${esc(e.provider)}</small>`,
          esc(e.category),
          money(e.amount),
          date(e.date),
          e.type === "Subscription"
            ? '<span class="badge subscription">Subscrição</span>'
            : "Pontual",
          e.type === "Subscription"
            ? e.frequency === "Monthly"
              ? "Mensal"
              : "Anual"
            : "—",
          e.type === "Subscription" && (!e.status || e.status === "active")
            ? date(e.nextBilling || e.date)
            : "—",
          `<div class="actions">${button("edit-expense", "Editar", "", e.id)}${e.type === "Subscription" && (!e.status || e.status === "active") ? button("deactivate-expense", "Desativar", "danger", e.id) : e.type === "Subscription" ? '<span class="badge completed">Desativada</span>' : ""}</div>`,
        ),
      ),
    ),
    "data-panel expenses-table",
  )}${transactionHistory}`;
}
function goals() {
  const goals = data.goals ?? [];
  const best = data.goalSummary?.bestDay ?? { date: null, revenueEur: 0 };
  const next = data.goalSummary?.nextGoal ?? goals.find((goal) => goal.status === "active") ?? null;
  const achieved = goals.filter((goal) => goal.status === "achieved").length;
  const progress = next ? Math.min(100, (best.revenueEur / next.targetEur) * 100) : 100;
  const milestones = goals.length
    ? `<div class="goal-roadmap">${goals.map((goal, index) => {
        const complete = goal.status === "achieved";
        return `<article class="goal-milestone ${complete ? "achieved" : index === achieved ? "current" : "locked"}"><div class="goal-marker">${complete ? "✓" : index + 1}</div><div class="goal-card"><span>${complete ? "Objetivo alcançado" : index === achieved ? "Próximo objetivo" : "Próximo marco"}</span><strong>${money(goal.targetEur)} num dia</strong>${complete ? `<p>Alcançado a <b>${date(goal.achievedOn!)}</b> com ${money(goal.achievedValueEur ?? goal.targetEur)} de revenue.</p>` : `<p>${index === achieved ? `Faltam ${money(Math.max(0, goal.targetEur - best.revenueEur))} face ao teu melhor dia.` : "Fica disponível depois do marco anterior."}</p>`}</div></article>`;
      }).join("")}</div>`
    : '<p class="empty-state">Ainda não existem objetivos. Cria o teu primeiro marco de revenue diário.</p>';
  return `<section class="goal-hero"><div><span>Melhor dia de revenue</span><strong>${money(best.revenueEur)}</strong><p>${best.date ? `Registado a ${date(best.date)}.` : "Ainda sem vendas registadas."}</p></div><div class="goal-next"><span>${next ? "A caminho do próximo marco" : "Todos os objetivos alcançados"}</span><strong>${next ? money(next.targetEur) : "Parabéns"}</strong><div class="goal-progress"><i style="width:${progress.toFixed(1)}%"></i></div><small>${progress.toFixed(0)}% concluído</small></div></section>${card("A tua evolução", milestones, "goals-panel")}`;
}
function render() {
  root.innerHTML =
    header() +
    (page === "dashboard"
      ? dashboard()
      : page === "goals"
        ? goals()
      : page === "campaigns"
        ? campaigns()
        : expenses());
  const warnings = [
    ...(data.warnings ?? []),
    ...data.campaigns
      .filter((c) => c.id === selected && page === "campaigns")
      .flatMap((c) => [
        c.notes ?? "",
        ...(c.daily ?? [])
          .filter((d) => d.notes)
          .map((d) => d.date + ": " + d.notes),
      ]),
  ].filter(Boolean);
  if (warnings.length)
    root.insertAdjacentHTML(
      "beforeend",
      card(
        "Notas dos dados",
        `<ul class="data-notes">${warnings.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`,
      ),
    );
  document.title = `${page === "dashboard" ? "Dashboard" : page === "goals" ? "Objetivos" : page === "campaigns" ? "Campanhas" : "Despesas"} — Cortex VPL Server`;
}
function toast(message: string) {
  document.querySelector("#cortex-toast")!.textContent = message;
  setTimeout(() => {
    document.querySelector("#cortex-toast")!.textContent = "";
  }, 4000);
}
async function save(next: CortexData) {
  try {
    await cortexData.save(next);
    data = next;
    render();
    toast("Alteração guardada na demonstração.");
    return true;
  } catch {
    toast(
      "Não foi possível guardar. Verifica o armazenamento do navegador e tenta novamente.",
    );
    return false;
  }
}
function field(
  label: string,
  name: string,
  value = "",
  type = "text",
  extra = "",
) {
  return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
}
function modal(
  title: string,
  fields: string,
  submit: (values: FormData) => Promise<boolean>,
) {
  dialog.innerHTML = `<form id="dialog-form"><header><h2 id="dialog-title">${title}</h2><button type="button" data-close aria-label="Fechar">×</button></header><div class="form-grid">${fields}</div><p class="form-error" role="alert"></p><footer><button type="button" data-close>Cancelar</button><button class="accent" type="submit">Guardar</button></footer></form>`;
  dialog.showModal();
  dialog
    .querySelectorAll("[data-close]")
    .forEach((b) => b.addEventListener("click", () => dialog.close()));
  dialog.querySelector("form")!.onsubmit = async (e) => {
    e.preventDefault();
    const b = dialog.querySelector<HTMLButtonElement>('[type="submit"]')!;
    b.disabled = true;
    try {
      if (await submit(new FormData(e.target as HTMLFormElement)))
        dialog.close();
    } catch (error) {
      dialog.querySelector(".form-error")!.textContent =
        error instanceof Error
          ? error.message
          : "Não foi possível guardar. Revê os valores e tenta novamente.";
    } finally {
      b.disabled = false;
    }
  };
}

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json()) as T & { error?: string; message?: string };
  if (!response.ok) throw new Error(body.error || body.message || "Não foi possível guardar os dados.");
  return body;
}

async function loadProductOptions() {
  const result = await apiRequest<{ products: ProductOption[] }>("/api/products");
  availableProducts = result.products;
}

function productForm() {
  modal(
    "Novo Produto",
    `<label>Loja<select name="store_id" required><option value="">Selecionar loja</option>${(data.stores ?? []).filter(s => s.status === "active").map(s => `<option value="${esc(s.id)}">${esc(s.name)} · ${esc(s.currency)}</option>`).join("")}</select></label>` +
    field("Nome do produto", "name", "", "text", 'required maxlength="100"') +
      field("Shopify Product ID", "shopify_product_id", "", "text", 'required placeholder="15920136061305"') +
      field("URL do fornecedor", "supplier_url", "", "url", "required") +
      field("Custo unitário (€)", "unit_cost_eur", "0", "number", 'required min="0" step=".0001"') +
      field("Shipping por defeito (€)", "default_shipping_eur", "0", "number", 'required min="0" step=".0001"') +
      '<label>Estado<select name="status"><option value="active">Ativo</option><option value="inactive">Inativo</option></select></label>' +
      '<label>Imagem do produto (opcional)<input name="image" type="file" accept="image/*"></label>',
    async (form) => {
      const result = await apiRequest<{ product: ProductOption }>("/api/products", {
        method: "POST",
        body: form,
      });
      availableProducts.push(result.product);
      toast("Produto criado com sucesso.");
      return true;
    },
  );
}

async function newCampaignForm() {
  await loadProductOptions();
  if (!availableProducts.length) {
    toast("Cria primeiro um produto para poderes criar uma campanha.");
    return;
  }
  const productOptions = availableProducts
    .map((product) => `<option value="${esc(product.id)}">${esc(product.name)}</option>`)
    .join("");

  modal(
    "Nova Campanha",
    `<label>Produto<select name="productId" required>${productOptions}</select></label>` +
      field("Nome da campanha", "name", "", "text", 'required maxlength="100"') +
      field("ID externo da campanha (opcional)", "external_campaign_id", "", "text", 'maxlength="100"') +
      field("URL do funil", "funnel_url", "", "url", "required") +
      field("Data de início", "started_on", to, "date", "required") +
      field("Orçamento diário (€)", "daily_budget_eur", "0", "number", 'required min="0" step=".01"') +
      '<label>Estado<select name="status"><option value="active">Ativa</option><option value="planned">Planeada</option></select></label>',
    async (form) => {
      await apiRequest("/api/campaigns/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: String(form.get("productId")),
          name: String(form.get("name")).trim(),
          external_campaign_id: String(form.get("external_campaign_id")).trim(),
          funnel_url: String(form.get("funnel_url")).trim(),
          started_on: String(form.get("started_on")),
          daily_budget_eur: Number(form.get("daily_budget_eur")),
          status: String(form.get("status")),
        }),
      });
      toast("Campanha criada com sucesso.");
      void load();
      return true;
    },
  );
}

function importShopifyOrdersForm() {
  const defaultDate = data.asOf || to;
  modal(
    "Importar orders do Shopify",
    `<label>Loja<select id="import-store" name="storeId" required><option value="">Selecionar loja</option>${(data.stores ?? []).filter(s => s.status === "active").map(s => `<option value="${esc(s.id)}">${esc(s.name)} · ${esc(s.currency)}</option>`).join("")}</select></label>` +
    field("De", "from", defaultDate, "date", "required") +
      field("Até", "to", defaultDate, "date", "required") +
      '<p class="section-note">As orders são importadas apenas da loja escolhida e associadas aos produtos dessa loja. As receitas são convertidas para EUR para os relatórios. As páginas seguintes são carregadas automaticamente.</p>',
    async (form) => {
      const storeId = String(form.get("storeId") ?? "");
      if (!storeId) throw new Error("Seleciona a loja de onde queres importar orders.");
      const start = String(form.get("from"));
      const end = String(form.get("to"));
      if (!start || !end || start > end)
        throw new Error("Seleciona um intervalo de datas válido.");

      let after = "";
      let imported = 0;
      let skipped = 0;
      const withoutCost: string[] = [];
      const missingCost: string[] = [];
      const missingProducts: string[] = [];
      const missingDailyStats = new Set<string>();
      let pages = 0;
      do {
        const query = new URLSearchParams({ from: start, to: end, storeId });
        if (after) query.set("after", after);
        const result = await apiRequest<{
          ShopifyOrders?: unknown[];
          importedCount?: number;
          skippedCount?: number;
          withoutCost?: string[];
          missingCost?: string[];
          missingProducts?: string[];
          missingDailyStats?: { campaignId: string; date: string }[];
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        }>(`/api/shopify/orders?${query.toString()}`);
        imported += result.importedCount ?? result.ShopifyOrders?.length ?? 0;
        skipped += result.skippedCount ?? 0;
        withoutCost.push(...(result.withoutCost ?? []));
        missingCost.push(...(result.missingCost ?? []));
        missingProducts.push(...(result.missingProducts ?? []));
        for (const day of result.missingDailyStats ?? []) missingDailyStats.add(`${day.campaignId}/${day.date}`);
        pages += 1;
        after = result.pageInfo?.hasNextPage
          ? String(result.pageInfo.endCursor || "")
          : "";
        if (pages >= 100 && after)
          throw new Error("A importação excedeu 100 páginas. Reduz o intervalo de datas.");
      } while (after);

      toast(`${imported} encomendas importadas; ${skipped} já existiam.${missingProducts.length ? ` Sem produto associado nesta loja (confirma a loja e o Shopify Product ID): ${missingProducts.join(", ")}.` : ""}${missingCost.length ? ` Não importadas, falta o custo da bundle nos parâmetros: ${missingCost.join(", ")}.` : ""}${withoutCost.length ? ` Sem custos preenchidos: ${withoutCost.join(", ")}.` : ""}${missingDailyStats.size ? ` Falta registar o gasto de publicidade em ${missingDailyStats.size} dia(s) para calcular o lucro desses dias.` : ""}`);
      await load();
      return true;
    },
  );
  dialog.querySelector<HTMLButtonElement>('[type="submit"]')!.textContent =
    "Importar orders";
}

function dailyStatusForm(c: Campaign) {
  const defaultDate = data.asOf || to;
  modal(
    `Fechar dia · ${c.name}`,
    field("Data", "date", defaultDate, "date", `required min="${c.start}"`) +
      field(
        "Ad Spend (€)",
        "ad_spent_eur",
        "0",
        "number",
        'required min="0" max="100000000" step=".01"',
      ) +
      '<p class="section-note">O servidor usa as orders já atribuídas a esta campanha para calcular Revenue, COGS, Profit, ROAS e a média dos últimos três dias.</p>',
    async (form) => {
      const result = await apiRequest<{
        dailyMetrics?: { revenue_eur?: number; profit_eur?: number; roas?: number };
      }>("/api/campaigns/dailystatus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId: c.id,
          date: String(form.get("date")),
          ad_spent_eur: Number(form.get("ad_spent_eur")),
        }),
      });
      const metrics = result.dailyMetrics;
      toast(
        metrics
          ? `Daily Status guardado · Revenue ${money(Number(metrics.revenue_eur || 0))} · Profit ${money(Number(metrics.profit_eur || 0))}`
          : "Daily Status guardado com sucesso.",
      );
      await load();
      return true;
    },
  );
  dialog.querySelector<HTMLButtonElement>('[type="submit"]')!.textContent =
    "Calcular e guardar";
}

function campaignForm(c?: Campaign) {
  modal(
    c ? "Editar Campanha" : "Nova Campanha",
    field("Produto", "product", c?.product, "text", 'required maxlength="80"') +
      field("Loja", "store", c?.store, "text", 'required maxlength="80"') +
      field(
        "Nome da campanha",
        "name",
        c?.name,
        "text",
        'required maxlength="120"',
      ) +
      field("Data de início", "start", c?.start || to, "date", "required") +
      field(
        "Orçamento diário (€)",
        "budget",
        String(c?.budget ?? 50),
        "number",
        'required min="0" max="100000000" step=".01"',
      ) +
      field("URL do funil", "url", c?.url, "url"),
    async (f) => {
      const next = structuredClone(data);
      const values = {
        product: String(f.get("product")).trim(),
        store: String(f.get("store")).trim(),
        name: String(f.get("name")).trim(),
        start: String(f.get("start")),
        budget: Number(f.get("budget")),
        url: String(f.get("url")),
      };
      if (!values.product || !values.store || !values.name) return false;
      if (c) {
        const item = next.campaigns.find((x) => x.id === c.id)!;
        if (item.budget !== values.budget)
          item.history.unshift({
            date: new Date().toISOString(),
            before: item.budget,
            after: values.budget,
          });
        Object.assign(item, values);
      } else {
        selected = crypto.randomUUID();
        next.campaigns.push({
          id: selected,
          ...values,
          status: "Active",
          color: "purple",
          orders: [],
          spend: [],
          history: [],
        });
      }
      return save(next);
    },
  );
}
function expenseForm(e?: Expense) {
  modal(
    e ? "Editar Despesa" : "Nova Despesa",
    field("Nome", "name", e?.name, "text", 'required maxlength="100"') +
      field(
        "Fornecedor",
        "provider",
        e?.provider,
        "text",
        'required maxlength="80"',
      ) +
      field(
        "Categoria",
        "category",
        e?.category,
        "text",
        'required maxlength="80"',
      ) +
      field(
        "Valor (€)",
        "amount",
        String(e?.amount ?? 0),
        "number",
        'required min="0" max="100000000" step=".01"',
      ) +
      field("Data", "date", e?.date || to, "date", "required") +
      `<label>Tipo<select name="type"><option value="One-time">Pontual</option><option value="Subscription" ${e?.type === "Subscription" ? "selected" : ""}>Subscrição</option></select></label><div class="subscription-fields"><label>Frequência<select name="frequency"><option value="Monthly">Mensal</option><option value="Yearly" ${e?.frequency === "Yearly" ? "selected" : ""}>Anual</option></select></label></div>`,
    async (f) => {
      const selectedType = String(f.get("type"));
      const selectedFrequency = String(f.get("frequency") || "Monthly");
      if (data.source) {
        await apiRequest(e ? `/api/expenses/${encodeURIComponent(e.id)}` : "/api/expenses", {
          method: e ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: String(f.get("name")).trim(),
            provider: String(f.get("provider")).trim(),
            category: String(f.get("category")).trim(),
            amount_eur: Number(f.get("amount")),
            date: String(f.get("date")),
            type: selectedType === "Subscription" ? "subscription" : "one_time",
            frequency:
              selectedType === "Subscription"
                ? selectedFrequency === "Yearly"
                  ? "yearly"
                  : "monthly"
                : null,
          }),
        });
        toast(e ? "Despesa atualizada com sucesso." : "Despesa criada com sucesso.");
        await load();
        return true;
      }

      const next = structuredClone(data);
      const v = {
        id: e?.id || crypto.randomUUID(),
        name: String(f.get("name")).trim(),
        provider: String(f.get("provider")).trim(),
        category: String(f.get("category")).trim(),
        amount: Number(f.get("amount")),
        date: String(f.get("date")),
        type: selectedType as Expense["type"],
        frequency: selectedFrequency as Expense["frequency"],
        nextBilling: "",
        status: e?.status || "active",
      };
      if (!v.name || !v.provider || !v.category) return false;
      if (e) next.expenses[next.expenses.findIndex((x) => x.id === e.id)] = v;
      else next.expenses.push(v);
      return save(next);
    },
  );
  const select = dialog.querySelector<HTMLSelectElement>('[name="type"]')!;
  const toggle = () => {
    const sub = select.value === "Subscription";
    dialog.querySelector<HTMLElement>(".subscription-fields")!.hidden = !sub;
    dialog
      .querySelectorAll<HTMLSelectElement>(".subscription-fields select")
      .forEach((i) => (i.disabled = !sub));
  };
  select.onchange = toggle;
  toggle();
}
function goalForm() {
  modal(
    "Novo Objetivo",
    field(
      "Revenue num único dia (€)",
      "target",
      "",
      "number",
      'required min="1" max="100000000" step=".01" placeholder="Ex.: 5000"',
    ),
    async (form) => {
      const target = Number(form.get("target"));
      if (!Number.isFinite(target) || target <= 0) return false;
      await apiRequest("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_eur: target }),
      });
      toast("Objetivo criado com sucesso.");
      await load();
      return true;
    },
  );
}
document.addEventListener("click", (event) => {
  const target = event.target as Node;
  document
    .querySelectorAll<HTMLDetailsElement>(".campaign-card-menu[open]")
    .forEach((menu) => {
      if (!menu.contains(target)) menu.removeAttribute("open");
    });
});
document.addEventListener(
  "toggle",
  (event) => {
    const menu = event.target as HTMLDetailsElement;
    if (!menu.matches(".campaign-card-menu")) return;
    const popover = menu.querySelector<HTMLElement>(
      ".campaign-card-menu-popover",
    );
    if (!popover) return;
    if (!menu.open) {
      popover.style.visibility = "hidden";
      return;
    }
    const trigger = menu.querySelector("summary")!.getBoundingClientRect();
    const width = popover.offsetWidth;
    popover.style.left = `${Math.max(8, Math.min(trigger.right - width, window.innerWidth - width - 8))}px`;
    popover.style.top = `${trigger.bottom + 8}px`;
    popover.style.visibility = "visible";
  },
  true,
);
root.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(
    "[data-action],[data-tab]",
  );
  if (!el) return;
  if (el.dataset.tab) {
    tab = el.dataset.tab;
    render();
    document.querySelector<HTMLElement>(`#tab-${tab}`)?.focus();
    return;
  }
  const c = data?.campaigns.find((c) => c.id === selected),
    action = el.dataset.action,
    id = el.dataset.id;
  if (action === "retry" || action === "refresh") {
    void load();
    return;
  }
  if (action === "select") {
    selected = id!;
    history.pushState({}, "", `/campaigns/${selected}${demoQuery()}`);
    render();
  }
  if (action === "new-product") productForm();
  if (action === "new-campaign") await newCampaignForm();
  if (action === "import-orders") importShopifyOrdersForm();
  if (action === "deactivate-campaign" && c) {
    if (!confirm(`Desativar a campanha ${c.name}?`)) return;
    await apiRequest(`/api/campaigns/${encodeURIComponent(c.id)}/deactivate`, {
      method: "PATCH",
    });
    toast("Campanha desativada.");
    await load();
  }
  if (action === "edit-campaign" && c) campaignForm(c);
  if (action === "orders") {
    tab = "orders";
    render();
  }
  if (action === "new-expense") expenseForm();
  if (action === "new-goal") goalForm();
  if (action === "edit-expense")
    expenseForm(data.expenses.find((e) => e.id === id));
  if (action === "deactivate-expense") {
    const expense = data.expenses.find((e) => e.id === id)!;
    modal(
      "Desativar subscrição",
      `<p>Desativar “${esc(expense.name)}”? A despesa permanece no histórico, mas deixa de contar como cobrança futura.</p>`,
      async () => {
        if (data.source) {
          await apiRequest(`/api/expenses/${encodeURIComponent(expense.id)}/deactivate`, {
            method: "PATCH",
          });
          toast("Subscrição desativada.");
          await load();
          return true;
        }
        const next = structuredClone(data);
        next.expenses.find((item) => item.id === expense.id)!.status = "cancelled";
        return save(next);
      },
    );
    dialog.querySelector('[type="submit"]')!.textContent = "Desativar";
  }
  if (action === "edit-order" && c) {
    const o = c.orders.find((o) => o.id === id)!;
    modal(
      "Editar custos da encomenda",
      field(
        "Custo total dos produtos (€)",
        "productCost",
        o.productCost.toFixed(2),
        "number",
        'required min="0" max="100000000" step=".01"',
      ) +
        field(
          "Transporte (€)",
          "shipping",
          o.shipping.toFixed(2),
          "number",
          'required min="0" max="100000000" step=".01"',
        ),
      async (f) => {
        const next = structuredClone(data),
          order = next.campaigns
            .find((x) => x.id === c.id)!
            .orders.find((x) => x.id === id)!;
        order.productCost = Number(f.get("productCost"));
        order.shipping = Number(f.get("shipping"));
        return save(next);
      },
    );
  }
  if (action === "edit-budget" && c)
    modal(
      "Editar orçamento diário",
      field(
        "Novo orçamento (€)",
        "budget",
        String(c.budget),
        "number",
        'required min="0" max="100000000" step=".01"',
      ),
      async (f) => {
        const next = structuredClone(data),
          item = next.campaigns.find((x) => x.id === c.id)!;
        item.history.unshift({
          date: new Date().toISOString(),
          before: item.budget,
          after: Number(f.get("budget")),
        });
        item.budget = Number(f.get("budget"));
        return save(next);
      },
    );
  if (action === "add-spend" && c && data.source) dailyStatusForm(c);
  if (action === "add-spend" && c && !data.source)
    modal(
      "Registar investimento diário",
      field("Data", "date", to, "date", `required min="${c.start}"`) +
        field(
          "Ad Spend (€)",
          "amount",
          "0",
          "number",
          'required min="0" max="100000000" step=".01"',
        ),
      async (f) => {
        const next = structuredClone(data),
          item = next.campaigns.find((x) => x.id === c.id)!,
          d = String(f.get("date"));
        item.spend = item.spend.filter((s) => s.date !== d);
        item.spend.push({ date: d, amount: Number(f.get("amount")) });
        return save(next);
      },
    );
});
root.addEventListener("change", async (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === "date-from" || el.id === "date-to") {
    const a = (document.querySelector("#date-from") as HTMLInputElement).value,
      b = (document.querySelector("#date-to") as HTMLInputElement).value;
    if (!a || !b || a > b) {
      toast("Seleciona um intervalo de datas válido.");
      el.value = el.id === "date-from" ? from : to;
      return;
    }
    from = a;
    to = b;
    render();
  }
  if (el.id === "status-filter") {
    status = el.value;
    render();
  }
  if (el.id === "campaign-status") {
    const next = structuredClone(data);
    next.campaigns.find((c) => c.id === selected)!.status = el.value as Status;
    await save(next);
  }
});
root.addEventListener("input", (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === "campaign-search") {
    search = el.value;
    const pos = el.selectionStart;
    render();
    const input = document.querySelector<HTMLInputElement>("#campaign-search")!;
    input.focus();
    if (pos !== null) input.setSelectionRange(pos, pos);
  }
});
root.addEventListener("submit", async (e) => {
  const form = e.target as HTMLFormElement;
  if (!form.dataset.spend) return;
  e.preventDefault();
  const next = structuredClone(data),
    c = next.campaigns.find((c) => c.id === selected)!;
  c.spend = c.spend.filter((d) => d.date !== form.dataset.spend);
  c.spend.push({
    date: form.dataset.spend,
    amount: Number(new FormData(form).get("amount")),
  });
  await save(next);
});
root.addEventListener("keydown", (e) => {
  const el = e.target as HTMLElement;
  if (
    el.getAttribute("role") === "tab" &&
    ["ArrowLeft", "ArrowRight"].includes(e.key)
  ) {
    e.preventDefault();
    const tabs = ["overview", "orders", "daily", "budget"];
    tab = tabs[(tabs.indexOf(tab) + (e.key === "ArrowRight" ? 1 : 3)) % 4];
    render();
    document.querySelector<HTMLElement>(`#tab-${tab}`)?.focus();
  }
});
async function load() {
  root.innerHTML =
    '<p class="empty-state" role="status">A carregar o teu workspace…</p>';
  try {
    data = await cortexData.load();
    if (!initialized && data.source) {
      from = data.campaigns.map((c) => c.start).sort()[0] || data.asOf!;
      to = data.asOf!;
      initialized = true;
    }
    const requested = location.pathname.split("/")[2];
    if (requested && data.source) {
      const campaign = data.campaigns.find((item) => item.id === requested);
      if (!campaign) throw new Error("Campanha não encontrada.");
      selected = requested;
      if (status !== 'all' && status !== campaign.status) status = campaign.status;
    }
    render();
    if (
      !data.readOnly &&
      page === "campaigns" &&
      new URLSearchParams(location.search).has("new")
    )
      campaignForm();
  } catch (error) {
    root.innerHTML = card(
      "Não foi possível carregar os dados",
      `<p class="section-note">${esc((error as Error).message)}</p>${button("retry", "Tentar novamente", "accent")}`,
    );
  }
}
void load();

window.addEventListener("popstate", () => {
  selected = location.pathname.split("/")[2] || "";
  void load();
});
