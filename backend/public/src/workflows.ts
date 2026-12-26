export {};
const el = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const labels: Record<string, string> = {
  queued:'Na fila',
  running: "Em execução",
  pending_validation: "Aguarda validação",
  needs_attention: "Precisa de atenção",
  ready: "Pronto para iniciar",
  awaiting_implementation: "Etapas futuras",
  completed: "Concluído",
  skipped: "Dispensado",
  planned: "Por implementar",
  blocked: "Bloqueado",
  failed: "Erro",
  partial: "Conclusão parcial",
  pending: "Pendente",
};
function badge(status: string) {
  return `<span class="wf-badge wf-${escape(status)}">${escape(labels[status] ?? status)}</span>`;
}
const id = /^\/workflows\/([a-f0-9]{24})\/?$/.exec(location.pathname)?.[1];
let items: any[] = [],
  page = 1,
  busy = false,
  timer: ReturnType<typeof setTimeout> | undefined;
let pipelineView='active',syncedAt:string|null=null,syncBusy=false;
const dateLabel=(value:string)=>value?new Intl.DateTimeFormat('pt-PT',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'Ainda sem sincronização';
async function api(url: string, body?: unknown) {
  const response = await fetch(
    url,
    body === undefined
      ? undefined
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? "Pedido falhou.");
  return data;
}
function renderList() {
  const search = el<HTMLInputElement>("search").value.toLowerCase(),
    filter = el<HTMLSelectElement>("filter").value;
  const active=items.filter(w=>w.active!==false),archived=items.filter(w=>w.active===false);
  el('active-count').textContent=String(active.length);el('archived-count').textContent=String(archived.length);
  const filtered = items.filter(
    (w) =>
      (pipelineView==='archived'?w.active===false:w.active!==false)&&
      w.productName.toLowerCase().includes(search) &&
      (filter === "all" || w.status === filter),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  page = Math.min(page, pages);
  el("metrics").innerHTML = [
    ["EM EXECUÇÃO", active.filter((w) => w.status === "running").length],
    [
      "À TUA ESPERA",
      active.filter((w) => ['pending_validation','needs_attention'].includes(w.status)).length,
    ],
    ["NA PIPELINE", active.length],
  ]
    .map(
      ([label, value]) =>
        `<div class="wf-stat"><p>${label}</p><strong>${value}</strong><span>${label==='EM EXECUÇÃO'?'Processos a correr agora':label==='À TUA ESPERA'?'Revisões e pontos de atenção':'Produtos ativos neste monitor'}</span></div>`,
    )
    .join("");
  el("content").innerHTML = filtered.length
    ? `<div class="wf-monitor"><header><div><span class="wf-live-dot"></span><strong>${pipelineView==='active'?'Pipeline ativa':'Workflows concluídos'}</strong></div><span>${filtered.length} produtos · ${pipelineView==='active'?'monitor em direto':'histórico preservado'}</span></header><div class="wf-monitor-grid">${filtered
        .slice((page - 1) * 20, page * 20)
        .map(
          (w) =>
            `<article class="wf-product-card ${w.status==='running'?'is-running':''}"><div class="wf-product-top"><span class="wf-product-icon">${escape(w.productName.slice(0,2).toUpperCase())}</span>${badge(w.status)}</div><a class="wf-product-link" href="/workflows/${escape(w.id)}"><h2>${escape(w.productName)}</h2><p>${escape(w.locale||'Mercado por definir')} · ${w.active===false?'Concluído e desativado':escape(w.currentStep)}</p></a><p class="wf-product-description">${escape(w.description||'Preenche os parâmetros para começar.')}</p><ol class="wf-stage-track" aria-label="Etapas do workflow">${['Inputs','Download','Media','Tradução','Funil','Ads'].map((name,i)=>{const s=w.stages?.find((s:any)=>s.id===i+1);return `<li class="stage-${escape(s?.status??'blocked')}" title="${escape(name)}: ${escape(labels[s?.status]??'Por iniciar')}"><span></span><small>${name}</small></li>`;}).join('')}</ol><div class="wf-progress-label"><span>${w.active===false?'Execução encerrada':'Progresso das etapas'}</span><b>${w.progress}%</b></div><div class="wf-progress" role="progressbar" aria-label="Progresso de ${escape(w.productName)}" aria-valuenow="${Number(w.progress)||0}" aria-valuemin="0" aria-valuemax="100"><span style="width:${Math.max(0,Math.min(100,Number(w.progress)||0))}%"></span></div><footer><small>${w.updatedAt?'Atualizado '+escape(dateLabel(w.updatedAt)):'Aprovado pelo coach'}</small><a href="/workflows/${escape(w.id)}">${w.active===false?'Ver histórico':'Abrir workflow'} ↗</a></footer><button type="button" class="wf-lifecycle" data-lifecycle-id="${escape(w.id)}" data-active="${w.active===false}" data-name="${escape(w.productName)}" ${w.status==='running'?'disabled':''}>${w.active===false?'Reativar workflow':'Terminar e arquivar'}</button></article>`,
        )
        .join("")}</div></div>`
    : `<div class="wf-empty"><span>◇</span><h2>${search||filter!=='all'?'Nenhum resultado':pipelineView==='active'?'A tua próxima operação começa aqui':'Sem workflows concluídos'}</h2><p>${pipelineView==='active'?'Sincroniza os produtos aprovados pelo coach para os adicionar à pipeline.':'Os workflows concluídos ficam guardados aqui e podem ser reativados.'}</p></div>`;
  el("range").textContent = filtered.length
    ? `${(page - 1) * 20 + 1}–${Math.min(page * 20, filtered.length)} de ${filtered.length}`
    : "0 workflows";
  el<HTMLButtonElement>("previous").disabled = page === 1;
  el<HTMLButtonElement>("next").disabled = page === pages;
}
function action(name: string, label: string, style = "primary") {
  return `<button type="button" data-action="${name}" class="${style} text-sm">${label}</button>`;
}
let activeStep = 1;
function parkParameters() {
 const panel = document.getElementById("parameter-panel");
 const storage = document.getElementById("parameter-storage");
 if (panel && storage) storage.append(panel);
}
function selectStep(step: number) {
 activeStep = step;
 document.querySelectorAll<HTMLElement>("[data-step-panel]").forEach(panel => {
  panel.hidden = Number(panel.dataset.stepPanel) !== step;
 });
 document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach(button => {
  const active = Number(button.dataset.step) === step;
  button.setAttribute("aria-selected", String(active));
  button.tabIndex = active ? 0 : -1;
 });
 if (step === 1) document.dispatchEvent(new Event("workflow-parameters-open"));
}
function connectStepPanels() {
 const sections = el("content").querySelectorAll<HTMLElement>(".wf-step-body > section");
 sections.forEach((section, index) => {
  section.dataset.stepPanel = String(index + 1);
  section.id = "workflow-step-" + (index + 1);
  section.setAttribute("role", "tabpanel");
  section.setAttribute("aria-labelledby", "workflow-tab-" + (index + 1));
 });
 const slot = sections[0];
 const panel = document.getElementById("parameter-panel");
 if (slot && panel) slot.append(panel);
 selectStep(activeStep);
}
document.addEventListener("workflow-select-step", event => selectStep((event as CustomEvent<number>).detail));
document.addEventListener("workflow-parameters-saved", () => void load());
el("content").addEventListener("click", event => {
 const target = (event.target as HTMLElement).closest<HTMLElement>("[data-step], [data-edit-parameters]");
 if (target) selectStep(target.hasAttribute("data-edit-parameters") ? 1 : Number(target.dataset.step));
});
el("content").addEventListener("keydown", event => {
 const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-step]");
 if (!button || !["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
 event.preventDefault();
 const buttons = Array.from(el("content").querySelectorAll<HTMLButtonElement>("[data-step]"));
 const index = buttons.indexOf(button);
 const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
 selectStep(Number(buttons[next].dataset.step)); buttons[next].focus();
});
function renderDetail(w: any) {
  parkParameters();
  el("heading").textContent = w.productName;
  el("subtitle").textContent =
    `${w.locale} · ${w.currency} · ${w.createBrand ? "Com branding" : "Sem branding"}`;
  const b = w.brand;
  const busyBrand = [
    "queued",
    "generating_names",
    "preparing",
    "adapting",
  ].includes(b?.status);
  const preview = (kind: string, label: string) =>
    `<figure><div class="alpha-preview"><img src="/api/workflows/${id}/artifacts/${kind}?revision=${b.revision}" alt="${label}" class="w-full h-60 object-contain p-5"></div><figcaption class="text-xs text-slate-500 mt-2">${label}</figcaption></figure>`;
  el("content").innerHTML =
    `<div class="flex flex-wrap items-center gap-3 mb-5">${badge(w.status)}<span class="text-xs text-slate-500">${w.progress}% do percurso · sem execução automática das etapas futuras</span><button class="secondary ml-auto" data-edit-parameters>1 · Editar parâmetros</button></div>
<div class="wf-graph" role="tablist" aria-label="Sessões do workflow">${w.stages.map((s: any) => `<button type="button" role="tab" id="workflow-tab-${s.id}" aria-controls="workflow-step-${s.id}" data-step="${s.id}" class="wf-node wf-node-${s.status}"><span class="wf-number">${s.id}</span><h2 class="font-semibold text-sm mt-3">${escape(s.name)}</h2><span class="text-xs text-slate-500 block mt-2">${escape(labels[s.status] ?? s.status)}</span></button>`).join("")}</div>
${w.inputError ? `<div class="wf-card border-amber-300 my-5"><p>${escape(w.inputError)}</p><button data-edit-parameters class="secondary">Corrigir os inputs</button></div>` : ""}
<div class="wf-step-body mt-6"><section id="parameters-slot"><h2 class="sr-only">1 · Parâmetros</h2></section><section class="wf-card"><div class="flex flex-wrap items-center justify-between gap-3"><h2 class="font-semibold text-lg">2 · Download e seleção</h2>${badge(w.stages[1].status)}</div><p class="text-sm text-slate-500 mt-3">${escape(w.media?.summary ?? "Inicia a recolha. Este passo não usa IA.")}</p>
${w.projectPath ? `<p class="text-xs text-slate-500 mt-4 break-all">${escape(w.projectPath)}</p><div class="grid md:grid-cols-2 gap-3 mt-4"><div class="rounded-lg bg-slate-50 p-4"><p class="text-sm font-medium">Advertorial</p><p class="text-xs text-slate-500 mt-1">copy → generator</p></div><div class="rounded-lg bg-slate-50 p-4"><p class="text-sm font-medium">Sales page · content</p><p class="text-xs text-slate-500 mt-1">copy → generator</p></div></div>` : ""}
${w.media?.limitations?.length ? `<details class="text-sm mt-4 text-amber-800"><summary>${w.media.limitations.length} fontes com falhas</summary><ul class="mt-2 space-y-2 break-all">${w.media.limitations.map((n: string) => `<li>${escape(n)}</li>`).join("")}</ul></details>` : ""}
${w.media?.visualCaptures?.length ? `<div class="mt-4 space-y-3">${w.media.visualCaptures.map((c:any)=>`<div class="rounded-lg border p-3"><p class="text-sm">Concorrente ${c.competitor} · ${escape(c.page)} · ${escape(c.status)} · ${c.missingResources} recursos em falta</p><div class="flex gap-4 mt-2">${['desktop','mobile'].map(v=>`<a class="text-sm underline" target="_blank" rel="noopener" href="/api/workflows/${id}/download/capture/${c.competitor}/${c.page}/${v}/preview.html">Original local · ${v}</a>`).join('')}</div></div>`).join('')}</div>` : ''}
<div class="flex flex-wrap gap-3 mt-5">${!w.media || w.media.status === "failed" || w.media.inputsChanged ? action("start", "Iniciar download") : ""}${w.media && w.media.status !== "running" && !busyBrand && !b?.approvedAt ? action("rescan", "Procurar imagens em falta", "secondary") : ""}</div>
${w.media?.triage ? `<div class="rounded-lg border ${w.media.triage.status === "failed" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-slate-50"} p-5 mt-5"><p class="font-medium text-sm">Seleção automática do generator</p><p class="text-sm text-slate-600 mt-2">${escape(w.media.triage.message)}</p>${w.media.triage.moved?.length ? `<ul class="text-xs text-slate-600 mt-3 space-y-1 break-all">${w.media.triage.moved.map((m: any) => `<li>${escape(m.path)} · ${[m.product ? "produto" : "", m.foreignText ? "texto por traduzir" : ""].filter(Boolean).join(" + ")}</li>`).join("")}</ul>` : ""}${w.media.triage.usage ? `<p class="text-xs text-slate-500 mt-2">Subscrição · ${w.media.triage.usage.inputTokens.toLocaleString("pt-PT")} tokens de entrada · ${w.media.triage.usage.outputTokens.toLocaleString("pt-PT")} de saída</p>` : ""}</div>` : ""}
${w.media?.status === "awaiting_review" && !w.media.inputsChanged && !["queued", "running"].includes(w.media.triage?.status) ? `<div class="rounded-lg bg-amber-50 border border-amber-200 p-5 mt-5"><p class="font-medium text-sm">Pending validation</p><p class="text-sm text-slate-600 mt-2">${w.createBrand ? "A seleção automática não avançou. Coloca as imagens a editar nas pastas generator das páginas fornecidas. Coloca uma imagem estática do produto ou das bundles do concorrente na pasta brand para servir de referência ao product master." : "Confirma os downloads. Sem branding, as imagens e o produto são mantidos sem IA."}</p><p class="text-xs text-slate-500 mt-2">${w.selectionCount} imagens nas pastas generator. Atualiza após organizar os ficheiros.</p><div class="mt-4">${action("validate", w.createBrand ? "Validar seleção e ver marcas" : "OK — confirmar downloads")}</div></div>` : ""}</section>
<section class="wf-card"><div class="flex flex-wrap justify-between items-center gap-3"><h2 class="font-semibold text-lg">3 · Branding e imagens</h2>${badge(w.stages[2].status)}</div><p class="text-sm text-slate-500 mt-3">${escape(w.stages[2].description)}</p>
${w.createBrand && !busyBrand && !b?.approvedAt && (!b || ["awaiting_name_choice", "awaiting_brand_creation"].includes(b.status)) && !w.media?.inputsChanged && (["awaiting_review", "approved"].includes(w.media?.status) || b?.status === "awaiting_brand_creation") ? `<div class="rounded-lg border border-slate-200 bg-slate-50 p-5 mt-5"><label for="custom-brand-name" class="label">Já escolheste o nome da marca?</label><p class="text-sm text-slate-500 mt-2">Escreve uma ou duas palavras fáceis de pronunciar. Guardar o nome não usa IA nem pede sugestões.</p><input id="custom-brand-name" class="field w-full mt-3" maxlength="44" autocomplete="off" placeholder="Ex.: Artroviva Care" value="${escape(b?.nameSource === "user" ? b.brandName : "")}"><div class="mt-3"><button type="button" class="secondary text-sm" data-action="custom-name" data-validate="${w.media.status === "awaiting_review"}">Guardar nome (sem IA)</button></div>${b?.status === "awaiting_brand_creation" ? `<p class="font-medium mt-4">Nome escolhido: ${escape(b.brandName)}™</p><p class="text-sm text-slate-500 mt-2">O servidor pedirá o logo e o product master à IA e comporá estas bundles a partir do master marcado.</p>${w.bundles?.length ? `<p class="text-sm mt-4">Bundles dos parâmetros: <strong>${w.bundles.map((x: any) => escape(String(x.quantity)) + " un.").join(" · ")}</strong>. A criação começa sozinha quando o download estiver validado.</p><input id="quantities" type="hidden" value="${escape(w.bundles.map((x: any) => x.quantity).join(", "))}">` : `<label for="quantities" class="label mt-4">Quantidades das bundles</label><input id="quantities" class="field w-full" placeholder="Ex.: 1, 2, 3" value="${escape(b.bundleQuantities?.join(", ") ?? "")}">`}<div class="mt-3">${w.media?.status === "approved" ? action("create-brand", "Criar logo, master e bundles") : `<button type="button" class="primary text-sm" disabled>Criar logo, master e bundles</button><p class="text-xs text-amber-700 mt-2">${w.media?.status === "running" || ["queued", "running"].includes(w.media?.triage?.status) ? "O download ou a seleção automática ainda está a correr. As imagens novas entram no generator e o botão fica ativo sozinho; já podes escrever as quantidades." : "Valida primeiro a seleção de imagens no passo 2."}</p>`}</div>` : ""}</div>` : ""}
${b?.status === "failed" && b?.brandName && !b?.approvedAt && !w.brandInputsChanged ? `<div class="rounded-lg border border-amber-200 bg-amber-50 p-5 mt-5"><p class="font-medium">A marca escolhida foi preservada: ${escape(b.brandName)}™</p><p class="text-sm text-slate-600 mt-2">A criação dos ficheiros falhou, mas não precisas de escolher a marca novamente.</p><div class="mt-4">${action("reset-branding", "Recuperar esta marca", "secondary")}</div></div>` : ""}
${b?.usage ? `<p class="text-xs text-slate-500 mt-3">Subscrição · ${b.usage.inputTokens.toLocaleString("pt-PT")} tokens de entrada · ${b.usage.outputTokens.toLocaleString("pt-PT")} de saída</p>` : ""}
${b?.status === "awaiting_name_choice" && !w.brandInputsChanged ? `<div class="mt-5"><h3 class="font-semibold">Escolhe a marca</h3><p class="text-sm text-slate-500 mt-2">A escolha apenas guarda o nome. No passo seguinte indicas as quantidades antes de criar o logo, o product master e as bundles.</p><div class="grid md:grid-cols-3 gap-4 mt-4">${(b.nameOptions ?? []).map((option: any) => `<article class="rounded-lg border border-slate-200 p-5"><p class="text-xs text-teal-700">${option.kind === "product_adaptation" ? "Adaptação do nome do produto" : "Nome relacionado com o produto"}</p><h4 class="text-xl font-semibold mt-3">${escape(option.name)}™</h4><p class="text-sm text-slate-500 mt-2">${escape(option.reason)}</p><button type="button" class="primary text-sm mt-4" data-action="choose-name" data-option-id="${escape(option.id)}">Escolher esta marca</button></article>`).join("")}</div></div>` : ""}
${b?.qualityWarning ? `<div class="bg-amber-50 border border-amber-200 rounded-lg p-5 mt-5"><p class="font-medium">A IA assinalou problemas de qualidade</p><p class="text-sm mt-2">Consulta as notas e revê o logo e o produto. A aprovação usa estes ficheiros mesmo com os problemas indicados.</p></div>` : ""}
${b?.status === "failed" && b?.draftAvailable && !w.brandInputsChanged ? `<div class="mt-4">${action("review-draft", "Rever logo e produto guardados", "secondary")}<p class="text-xs text-slate-500 mt-2">Abre os ficheiros para aprovação, sem voltar a gerar imagens.</p></div>` : ""}
${b?.logo && b?.master ? `<h3 class="font-semibold mt-5">${escape(b.brandName)}™</h3><div class="grid sm:grid-cols-2 gap-5 mt-4">${preview("logo", "Logo")}${preview("master", "Produto master")}</div>` : ""}
${b?.status === "awaiting_approval" && !w.brandInputsChanged ? `<div class="bg-amber-50 border border-amber-200 rounded-lg p-5 mt-5"><h3 class="font-medium">Aprovação do logo, master e bundles</h3><p class="text-sm text-slate-600 mt-2">Revê os artefactos acima. Só a tua aprovação permite ao servidor enviar toda a seleção do generator para uma única edição de IA.</p><input id="quantities" type="hidden" value="${escape(b.bundleQuantities.join(", "))}"><div class="mt-4">${action("approve-brand", "Aprovar e iniciar Media")}</div></div>` : ""}
${b?.status === "ready_for_media" && !w.brandInputsChanged ? `<div class="bg-emerald-50 border border-emerald-200 rounded-lg p-5 mt-5"><h3 class="font-medium">Logo, master e bundles aprovados</h3><p class="text-sm text-slate-600 mt-2">A seleção está pronta para a edição das imagens. A edição só começa quando clicares no botão.</p><input id="quantities" type="hidden" value="${escape(b.bundleQuantities.join(", "))}"><div class="mt-4">${action("approve-brand", "Iniciar edição das imagens")}</div></div>` : ""}
${b?.status === "completed" && b?.approvedAt && b.selection?.some((a: any) => a.status !== "completed") ? `<div class="rounded-lg border border-amber-200 bg-amber-50 p-5 mt-5"><p class="font-medium text-sm">Imagens por editar</p><p class="text-sm text-slate-600 mt-2">O workflow continuou sem elas. Podes tentar de novo agora ou tratá-las no fim.</p><ul class="text-xs text-slate-600 mt-2 break-all">${b.selection.filter((a: any) => a.status !== "completed").map((a: any) => `<li>${escape(a.path)}${a.error ? " · " + escape(a.error) : ""}</li>`).join("")}</ul><div class="mt-3">${action("retry-adaptations", "Tentar de novo só estas imagens", "secondary")}</div></div>` : ""}
${["failed", "needs_attention"].includes(b?.status) && b?.mode !== "batch" ? `<div class="mt-4">${b.approvedAt ? action("retry-adaptations", "Retomar apenas as imagens pendentes", "secondary") : b.brandName ? "" : action("retry-brand", "Ver três opções de marca", "secondary")}</div>` : ""}
${w.media?.status === "approved" && w.createBrand && (!b || w.brandInputsChanged) ? `<div class="mt-4">${action("validate", "Validar seleção e ver marcas")}</div>` : ""}
${b?.bundles?.length ? `<div class="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5">${b.bundles.map((pack: any) => preview("pack-" + pack.quantity, `${pack.quantity} unidade(s)`)).join("")}</div>` : ""}
${
  b?.selection?.length && b.approvedAt
    ? `<div class="mt-5"><h3 class="font-medium">Aplicação às imagens · ${b.selection.filter((a: any) => a.status === "completed").length}/${b.selection.length}</h3><p class="text-xs text-slate-500 mt-2">Imagens estáticas primeiro; GIFs e WebP animados no fim. A retoma reutiliza os resultados concluídos.</p><ul class="mt-3 space-y-3 text-sm">${[
        ...b.selection,
      ]
        .sort((a: any, c: any) => Number(a.animated) - Number(c.animated))
        .map(
          (a: any) =>
            `<li class="break-all"><span class="font-medium">${escape(a.path.split("/").pop())}</span> · ${a.animated ? "Animação" : "Imagem"} · ${a.status === "completed" ? "Concluída" : "Pendente"}${a.error ? `<p class="text-xs text-amber-800 mt-1">${escape(a.error)}</p>` : ""}</li>`,
        )
        .join("")}</ul></div>`
    : ""
}
${b?.notes?.length ? `<details class="mt-4 text-sm text-slate-500"><summary>Notas e limitações</summary><ul class="space-y-2 mt-3">${b.notes.map((n: string) => `<li>${escape(n)}</li>`).join("")}</ul></details>` : ""}
</section>${translationPanel(w)}${funnelPanel(w)}${adsPanel(w)}</div>`;
  connectStepPanels();
}
let adsDraft: Record<string,string> = {};
function adsPanel(w: any) {
  // The funnel section 5 created gives the Website URL (its advertorial step) without typing it.
  const funnel=w.funnelSetup?.funnel, advertorialStep=funnel?.steps?.find((s:any)=>/advertorial/i.test(s.name||s.path||""));
  const funnelUrl=funnel?.url?(advertorialStep?.path?funnel.url.replace(/\/$/,"")+"/"+advertorialStep.path:funnel.url):"";
  const state=w.ads, fields={websiteUrl:funnelUrl,...state?.inputs,...adsDraft},running=state?.status==="running";
  const campaign=w.cortex&&Object.values(w.cortex.campaigns||{})[0] as any;
  const cortexLine=w.cortex?`<p class="text-sm mt-3 ${w.cortex.error?"text-rose-700":"text-slate-600"}">${w.cortex.error?escape(w.cortex.error):campaign?`Campanha no Cortex: <strong>${escape(campaign.name)}</strong> (ativa), ligada ao produto ${escape(w.cortex.productName||"")}. Gerar o ficheiro da Meta outra vez atualiza a mesma campanha.`:`Produto no Cortex: <strong>${escape(w.cortex.productName||"")}</strong>. A campanha é criada quando o ficheiro da Meta for gerado.`}</p>`:"";
  const operations=[["Source Validation",state?.validation],["Creative Generation",state?.images],["Creative Strategy Translation",state?.translation],["Meta XLSX Generation",state?.excel]];
  const input=(key:string,label:string,type:string,value:string)=>`<div><label class="label" for="ads-${key}">${label}</label><input id="ads-${key}" data-ads-field="${key}" class="field w-full" type="${type}" value="${escape(value)}" ${key==="dailyBudget"?'min="0.01" step="0.01"':''} ${running?'disabled':''}></div>`;
  return `<section class="wf-card"><div class="flex flex-wrap justify-between gap-3"><h2 class="font-semibold text-lg">6 · Ads</h2>${badge(state?.status??"ready")}</div>
    <p class="text-sm text-slate-500 mt-3">Conta de destino: ${escape(w.adsAccount.currency)} · ${escape(w.adsAccount.timeZone)}. Originais numerados em ads/copy e textos em ads/creative_strategy.md. Se ads/generator já tiver imagens, a geração é ignorada e os ficheiros existentes são preservados.</p>
  <div class="grid gap-4 sm:grid-cols-2 mt-5">${input("startDate","Start Date","date",fields.startDate??"")}${input("startTime","Start Time","time",fields.startTime??"00:00")}${input("dailyBudget",`Daily Budget (${escape(w.adsAccount.currency)})`,"number",fields.dailyBudget??"100")}${input("websiteUrl","Website URL · advertorial","url",fields.websiteUrl??"")}</div>
  ${cortexLine}
  <div class="mt-5"><button type="button" class="primary text-sm" data-action="start-ads" ${running||!w.projectPath?'disabled':''}>Start Ads Workflow</button></div>
    <div class="mt-5 space-y-3" aria-live="polite">${operations.map(([label,operation])=>`<div class="text-sm"><span class="font-medium">${label}</span> · ${operation?.skipped?"Ignorado · Imagens existentes preservadas":escape(labels[operation?.status??"pending"]??operation?.status)}${operation?.total?` · ${operation.completed}/${operation.total}`:""}${operation?.errors?.length?`<ul class="text-amber-800 mt-2">${operation.errors.map((e:string)=>`<li>${escape(e)}</li>`).join("")}</ul>`:""}</div>`).join("")}</div>
  ${state?.startedAt?`<p class="text-xs text-slate-500 mt-3">Duração: ${Math.max(0,Math.round((Date.parse(state.finishedAt??new Date().toISOString())-Date.parse(state.startedAt))/1000))} s</p>`:""}
  ${state?.xlsx&&state.excel?.status==="completed"?`<div class="mt-5"><a class="primary text-sm" href="/api/workflows/${id}/ads/excel">Descarregar Meta XLSX</a></div>`:""}
  </section>`;
}
el("content").addEventListener("input", event=>{
  const field=event.target as HTMLInputElement;
  if(field.dataset.adsField)adsDraft[field.dataset.adsField]=field.value;
});
function translationPanel(w: any) {
  const info = w.translation,
    state = info?.state,
    enabled =
      w.media?.status === "approved" &&
      !w.media?.inputsChanged &&
      (!w.createBrand || w.brand?.status === "completed"),
    brandingIncomplete =
      w.createBrand && w.brand?.status !== "completed";
  return `<section class="wf-card"><div class="flex flex-wrap justify-between gap-3"><h2 class="font-semibold text-lg">4 · Translation e revisão local</h2>${badge(w.stages.find((s: any) => s.id === 4)?.status ?? "blocked")}</div>
  <p class="text-sm text-slate-500 mt-3">${escape(info?.inputError || state?.message || "Tradução integral dos textos das duas páginas, com reconstrução local da estrutura recolhida.")}</p>
  ${brandingIncomplete ? `<div class="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4"><p class="text-sm font-medium text-amber-900">Conclui Brand & Media primeiro.</p><p class="text-sm text-amber-800 mt-1">A tradução fica disponível quando o logo, master, bundles e imagens selecionadas estiverem concluídos.</p></div>` : ""}
  <p class="text-xs text-slate-500 mt-3">${info?.capturedPages ?? 0} páginas recolhidas · ${info?.textBlocks ?? 0} blocos · ${(info?.characters ?? 0).toLocaleString("pt-PT")} caracteres. A IA recebe apenas texto; blocos repetidos e concluídos são reutilizados.</p>
  ${state ? `<p class="text-xs text-slate-500 mt-2">${state.translatedBlocks}/${state.uniqueBlocks} blocos únicos concluídos · ${state.cachedBlocks} reutilizados${state.usage ? ` · ${state.usage.inputTokens.toLocaleString("pt-PT")} tokens de entrada · ${state.usage.outputTokens.toLocaleString("pt-PT")} de saída` : ""}</p>` : ""}
  ${state?.verification ? `<p class="text-sm mt-3 ${state.verification.status==='failed'?'text-amber-800':'text-slate-600'}">Verificação das páginas: ${state.verification.status==='passed'?'concluída — conteúdo, comentários, imagens e layout verificados':state.verification.status==='running'?'em curso':'há erros por corrigir; envio para o Funnelish bloqueado'}.</p>` : ''}
  ${enabled && ((info?.capturedPages ?? 0) < (w.competitorCount ?? 1) * 2 || info?.inputError?.includes("Falta a estrutura")) ? `<div class="mt-4">${action("collect-funnel", "Recolher estrutura em falta (sem IA)", "secondary")}</div>` : ""}
  ${enabled && !info?.inputError && !["running","queued"].includes(state?.status) ? `<div class="mt-4">${action("translate-site", state?.status === "failed" ? "Retomar páginas pendentes" : state ? "Gerar novamente as páginas" : "Estou pronto — iniciar tradução")}</div>` : ""}
  ${state && !info?.stale && ["awaiting_review", "completed"].includes(state.status) ? `<div class="mt-5 grid gap-3 sm:grid-cols-2">${state.pages.map((p: any) => `<a class="secondary text-sm" href="/api/workflows/${id}/translation/preview/${p.competitor}/${p.page}" target="_blank" rel="noopener">${escape(({advertorial:"Advertorial",content:"Sales Page",checkout:"Checkout","upsell-thank-you":"Upsell Thank You","upsell-purchase":"Upsell Purchase","thank-you":"Thank You Page"} as Record<string,string>)[p.page] ?? p.page)} · Concorrente ${p.competitor}</a>${p.page === "content" && w.payments === "both" ? `<a class="secondary text-sm" href="/api/workflows/${id}/translation/preview/${p.competitor}/content?store=shopify" target="_blank" rel="noopener">Sales Page Shopify (com bundles) · Concorrente ${p.competitor}</a>` : ""}`).join("")}</div>` : ""}
  ${state?.notes?.length ? `<details class="mt-4 text-sm text-amber-800"><summary>Notas da tradução e limitações da versão local</summary><ul class="mt-2 space-y-2">${state.notes.map((n: string) => `<li class="break-all">${escape(n)}</li>`).join("")}</ul></details>` : ""}
  ${(state?.status === "awaiting_review" || info?.previewsChanged) && !info?.stale && !info?.inputError ? `<div class="mt-5">${action("approve-translation", "Aprovar site")}<p class="text-xs text-slate-500 mt-2">Confirma quando o site estiver pronto (as seis páginas, já traduzidas, em desktop e mobile). Ao aprovar, a secção 5 começa sozinha: duplica e configura o funil no Funnelish. Não publica.</p></div>` : ""}
  </section>`;
}
function funnelPanel(w: any) {
  const setup = w.funnelSetup, stage = w.stages.find((s: any) => s.id === 5), funnel = setup?.funnel;
  const busyFunnel = ["queued", "running", "logging_in"].includes(setup?.status);
  return `<section class="wf-card"><div class="flex flex-wrap justify-between gap-3"><h2 class="font-semibold text-lg">5 · Funnels</h2>${badge(stage?.status ?? "blocked")}</div>
  <p class="text-sm text-slate-500 mt-3">${escape(stage?.description ?? "")}</p>
  ${funnel ? `<div class="mt-4 text-sm space-y-1"><p><span class="font-medium">${escape(funnel.name)}</span> · <a class="underline" href="https://app.funnelish.com/funnels/${escape(funnel.funnelId)}/steps" target="_blank" rel="noopener">abrir no Funnelish</a> · ${escape(funnel.url)}</p>${funnel.steps?.length ? `<ul class="text-xs text-slate-500">${funnel.steps.map((st: any) => `<li>${escape(st.name)} · /${escape(funnel.path)}/${escape(st.path)}</li>`).join("")}</ul>` : ""}</div>` : ""}
  ${setup?.saved?.pages?.length ? `<div class="mt-3 text-sm"><p class="font-medium">Páginas gravadas no Funnelish (por publicar)</p><ul class="text-xs space-y-1 mt-1">${setup.saved.pages.map((p: any) => `<li>${p.skipped ? "–" : p.ok ? "✓" : "✗"} ${escape(p.name)}${p.skipped ? ` · não enviada (${escape(p.skipped)})` : ""} · revisão ${escape(p.revision ?? "—")} · <a class="underline" href="${escape(p.editorUrl)}" target="_blank" rel="noopener">editor</a>${p.previewUrl ? ` · <a class="underline" href="${escape(p.previewUrl)}" target="_blank" rel="noopener">pré-visualização</a>` : ""}</li>`).join("")}</ul></div>` : ""}
  ${stage?.status !== "blocked" && !busyFunnel && stage?.status !== "completed" ? `<div class="flex flex-wrap gap-3 mt-4">${setup?.status === "needs_login" ? action("login-funnelish", "Ligar ao Funnelish") : action("start-funnel", setup ? "Retomar" : "Duplicar e configurar funil")}${setup?.status === "failed" ? action("login-funnelish", "Ligar ao Funnelish", "secondary") : ""}</div>` : ""}
  </section>`;
}
async function load() {
  if (timer) clearTimeout(timer);
  if (busy) return;
  try {
    if (id) {
      const view = await api("/api/workflows/" + id);
      if(view.projectOnly){
        parkParameters();el('heading').textContent=view.productName;
        el('content').innerHTML=`<section class="wf-card"><h2>Projeto preservado</h2><p class="text-slate-500 mt-3">Os ficheiros deste produto estão guardados. O registo original de parâmetros não está na pipeline; não iniciámos downloads nem recriámos a marca.</p><p class="mt-3 text-sm">${escape(view.projectPath)}</p><p class="mt-3 text-sm">É necessário recuperar o registo de origem antes de retomar as etapas pelo monitor.</p></section>`;
      }else if (view.parametersPending) {
        parkParameters();
        el("heading").textContent = view.productName;
        el("content").innerHTML = '<div class="wf-graph" role="tablist" aria-label="Sessões do workflow"><button class="wf-node" type="button" role="tab" data-step="1" id="workflow-tab-1" aria-controls="workflow-step-1"><span class="wf-number">1</span><h2>Parâmetros</h2><span>Por preencher</span></button></div><div class="wf-step-body mt-6"><section id="parameters-slot"></section></div>';
        connectStepPanels();
      } else {
        // The page refreshes while something runs: keep what the user is typing.
        const typed = ["quantities", "custom-brand-name"].map((key) => {
          const input = document.getElementById(key) as HTMLInputElement | null;
          return { key, value: input?.type === "hidden" ? undefined : input?.value, focused: document.activeElement === input };
        });
        renderDetail(view);
        for (const t of typed) {
          const input = document.getElementById(t.key) as HTMLInputElement | null;
          if (!input || input.type === "hidden" || t.value === undefined) continue;
          input.value = t.value;
          if (t.focused) input.focus();
        }
      }

      if(view.active===false){
        const where=view.lifecycle?.archivedPath?` A pasta do produto está em <b>${escape(view.lifecycle.archivedPath)}</b>.`:' O histórico e os ficheiros foram preservados.';
        el('content').insertAdjacentHTML('afterbegin',`<div class="wf-archive-notice">Este workflow está terminado e desativado.${where} <button type="button" class="wf-lifecycle" data-lifecycle-id="${escape(id)}" data-active="true" data-name="${escape(view.productName)}">Reativar workflow</button></div>`);
        el('content').querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLSelectElement>('button[data-action],input,select,button[type="submit"],#save,#start-workflow').forEach(e=>e.disabled=true);
      }else if(!view.projectOnly&&!view.parametersPending){
        // Until the whole workflow is automatic, the user finishes it here.
        const busyNow=["running","queued"].includes(view.status);
        el('content').insertAdjacentHTML('afterbegin',`<div class="wf-finish-bar"><span>Terminaste este produto? A pasta passa para o arquivo partilhado (cortex_archive).</span><button type="button" class="wf-lifecycle" data-lifecycle-id="${escape(id)}" data-active="false" data-name="${escape(view.productName)}" ${busyNow?'disabled title="Aguarda pelo fim da operação em curso"':''}>Terminar e arquivar</button></div>`);
      }
      if (["running","queued"].includes(view.status))
        timer = setTimeout(() => void load(), 2500);
    } else {
      const data=await api("/api/workflows");items=data.workflows;syncedAt=data.syncedAt;
      el('sync-status').textContent=syncedAt?'Spreadsheet sincronizada em '+dateLabel(syncedAt):'Sincroniza os aprovados para carregar a pipeline';
      if(data.syncError)el('notice').textContent=data.syncError;
      renderList();
      timer = setTimeout(() => void load(), 5000);
    }
  } catch (e) {
    el("notice").textContent = (e as Error).message;
  }
}
el("refresh").onclick = () => void load();
el('sync-approved').onclick=async()=>{
  if(syncBusy)return;syncBusy=true;
  const button=el<HTMLButtonElement>('sync-approved');button.disabled=true;button.textContent='A sincronizar…';
  el('notice').textContent='A consultar as aprovações do coach…';
  try{
    const result=await api('/api/workflows/sync',{});
    el('notice').textContent=result.added.length?`${result.added.length} novos produtos na pipeline: ${result.added.map((p:any)=>p.name).join(', ')}.`:'Pipeline atualizada. Não há novos produtos aprovados por importar.';
    page=1;pipelineView='active';updateViewTabs();await load();
  }catch(error){el('notice').textContent=(error as Error).message;}
  finally{syncBusy=false;button.disabled=false;button.textContent='↓ Sincronizar aprovados';}
};
function updateViewTabs(){document.querySelectorAll<HTMLButtonElement>('[data-pipeline-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pipelineView===pipelineView)));}
document.querySelectorAll<HTMLButtonElement>('[data-pipeline-view]').forEach(b=>b.onclick=()=>{pipelineView=b.dataset.pipelineView!;page=1;updateViewTabs();renderList();});
el('content').addEventListener('click',async(event)=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-lifecycle-id]');
  if(!button||button.disabled)return;
  const activate=button.dataset.active==='true',name=button.dataset.name||'este produto',label=button.textContent;
  if(!confirm(activate?`Reativar ${name}? A pasta volta do arquivo para projects/.`:`Terminar ${name}? O workflow fica desativado e a pasta do produto é movida para D:\\CORTEX_ARCHIVE.`))return;
  button.disabled=true;button.textContent=activate?'A trazer a pasta…':'A arquivar… (pode demorar)';
  el('notice').textContent=activate?'A trazer a pasta do arquivo…':'A mover a pasta para o arquivo. Pastas grandes demoram alguns minutos.';
  try{const result=await api(`/api/workflows/${button.dataset.lifecycleId}/lifecycle`,{active:activate});el('notice').textContent=result.warning||(activate?'Workflow reativado.':result.archivedPath?`Terminado. Pasta arquivada em ${result.archivedPath}.`:'Terminado.');await load();}
  catch(error){el('notice').textContent=(error as Error).message;button.disabled=false;button.textContent=label;}
});
el("search").oninput = () => {
  page = 1;
  renderList();
};
el("filter").onchange = () => {
  page = 1;
  renderList();
};
el("previous").onclick = () => {
  page--;
  renderList();
};
el("next").onclick = () => {
  page++;
  renderList();
};
el("content").onclick = async (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
    "[data-action]",
  );
  if (!button || !id || busy) return;
  const name = button.dataset.action;
  let endpoint = "",
    body: unknown = {};
  if (name === "start") endpoint = "/start";
  if (name === "start-ads") {
    endpoint="/ads/start";
    body=Object.fromEntries(["startDate","startTime","dailyBudget","websiteUrl"].map(key=>[key,el<HTMLInputElement>("ads-"+key).value]));
  }
  if (name === "rescan") {
    endpoint = "legacy";
    body = { rescan: true };
  }
  if (name === "validate") endpoint = "/validate-media";
  if (name === "retry-brand") endpoint = "/branding/retry";
  if (name === "reset-branding") endpoint = "/branding/reset";
  if (name === "custom-name") {
    const field = el<HTMLInputElement>("custom-brand-name");
    if (!field.value.trim()) {
      el("notice").textContent = "Escreve o nome da marca.";
      field.focus();
      return;
    }
    endpoint =
      button.dataset.validate === "true"
        ? "/validate-media"
        : "/branding/custom-name";
    body = { brandName: field.value.trim() };
  }
  if (name === "create-brand") {
    endpoint = "/branding/create";
    const value = el<HTMLInputElement>("quantities").value;
    body = {
      quantities: value
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number),
    };
  }
  if (name === "review-draft") endpoint = "/branding/review-draft";
  if (name === "regenerate-names") endpoint = "/branding/regenerate-names";
  if (name === "choose-name") {
    endpoint = "/branding/choose-name";
    body = { optionId: button.dataset.optionId };
  }
  if (name === "retry-adaptations") endpoint = "/branding/retry-adaptations";
  if (name === "start-funnel") endpoint = "/funnel/start";
  if (name === "login-funnelish") endpoint = "/funnel/login";
  if (name === "collect-funnel") endpoint = "/translation/collect";
  if (name === "translate-site") endpoint = "/translation/start";
  if (name === "approve-translation") endpoint = "/translation/approve";
  if (name === "approve-brand") {
    endpoint = "/branding/approve";
    const value = el<HTMLInputElement>("quantities").value;
    body = {
      quantities: value
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number),
    };
  }
  if (!endpoint) return;
  busy = true;
  button.disabled = true;
  el("notice").textContent = "";
  try {
    await api(
      endpoint === "legacy"
        ? `/api/workflow/${id}/download`
        : `/api/workflows/${id}${endpoint}`,
      body,
    );
  } catch (e) {
    el("notice").textContent = (e as Error).message;
  } finally {
    busy = false;
    await load();
  }
};
if (id) {
  el('sync-approved').hidden=true;
  el("list-tools").hidden = true;
  el("pagination").hidden = true;
  el("back").hidden = false;
}
void load();
