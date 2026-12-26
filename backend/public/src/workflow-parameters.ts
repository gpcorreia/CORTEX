export {};
interface Product {
  id: string;
  name: string;
  approved: boolean;
  tested: boolean;
  fields: Record<string, string>;
}

interface Inputs {
  storeId?: string;
  competitors: CompetitorInput[];
  advertorialUrl?: string;
  salesPageUrl?: string;
  createBrand: boolean;
  symbol?: boolean;
  sameProduct?: boolean;
  productImage: string | null;
  locale: string;
  currency: string;
  bundles?: Bundle[];
  upsell?: { price: number; compareAtPrice: number };
  payments?: string;
  bundleUnit?: { name?: string; pieces?: number };
  product?: { shopifyProductId?: string; unitCostEur?: number; defaultShippingEur?: number; bundleCostsEur?: Record<string, number>; status?: string };
}
interface Bundle {
  quantity: number | string;
  price: number | string;
  compareAtPrice: number | string;
  tag?: string;
  /** Product + shipping, saved apart in product.bundleCostsEur. */
  cost?: number | string;
}
interface CompetitorInput {
  advertorialUrl: string | null;
  salesPageUrl: string;
}
const el = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const dialog = el<HTMLElement>("parameter-panel"),
  form = el<HTMLFormElement>("inputs");
let products: Product[] = [],
  selected: Product | null = null,
  productImage: string | null = null,
  busy = false;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let inputsDirty = false;
function competitorValues(): CompetitorInput[] {
  return [
    ...form.querySelectorAll<HTMLFieldSetElement>("[data-competitor]"),
  ].map((group) => {
    const fields = group.querySelectorAll<HTMLInputElement>("input");
    return {
      advertorialUrl: fields[0].value.trim() || null,
      salesPageUrl: fields[1].value,
    };
  });
}
function markDirty() {
  inputsDirty = true;
  el<HTMLButtonElement>("start-workflow").disabled = true;
  const csvStatus = document.getElementById("shopify-csv-status");
  if (csvStatus) csvStatus.textContent = "Guarda os parâmetros para atualizar o CSV Shopify.";
}
function renderCompetitors(values: CompetitorInput[]) {
  el<HTMLInputElement>("advertorial").value = values[0].advertorialUrl ?? "";
  el<HTMLInputElement>("sales").value = values[0].salesPageUrl;
  const container = el("additional-competitors");
  container.replaceChildren();
  values.slice(1).forEach((value, i) => {
    const group = document.createElement("fieldset");
    group.dataset.competitor = "";
    group.className = "border border-slate-200 rounded-lg p-4 mb-4";
    const legend = document.createElement("legend");
    legend.className = "text-sm font-semibold px-1";
    legend.textContent = `Concorrente ${i + 2}`;
    group.append(legend);
    for (const [key, label] of [
      ["advertorialUrl", "Link do advertorial (opcional)"],
      ["salesPageUrl", "Link da sales page"],
    ] as const) {
      const input = document.createElement("input");
      input.id = `${key}-${i + 2}`;
      input.type = "url";
      input.required = key === "salesPageUrl";
      input.value = value[key] ?? "";
      input.placeholder = "https://…";
      input.className = "field w-full mb-4";
      const title = document.createElement("label");
      title.htmlFor = input.id;
      title.className = "label";
      title.textContent = label;
      group.append(title, input);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remover concorrente";
    remove.className = "text-sm text-rose-700";
    remove.onclick = () => {
      const current = competitorValues();
      current.splice(i + 1, 1);
      renderCompetitors(current);
      markDirty();
    };
    group.append(remove);
    container.append(group);
  });
  el<HTMLButtonElement>("add-competitor").disabled = values.length >= 3;
}
// Bundles of the checkout step (parameters sheet since 2026-12-20).
const moneyText = (v: number | string | undefined) => (v === undefined || v === "" ? "" : String(v).replace(".", ","));
function renderBundles(values: Bundle[]) {
  const rows = el("bundle-rows");
  rows.replaceChildren();
  values.forEach((value, i) => {
    const row = document.createElement("div");
    row.dataset.bundle = "";
    row.className = "grid grid-cols-[4.5rem_1fr_1fr] sm:grid-cols-[4.5rem_1fr_1fr_1.3fr_1fr_auto] gap-2 items-end";
    const cell = (key: keyof Bundle, label: string, placeholder: string, mode = "decimal") => {
      const wrap = document.createElement("div");
      const input = document.createElement("input");
      input.id = `bundle-${key}-${i}`;
      input.dataset.key = key;
      input.className = "field w-full";
      input.inputMode = mode;
      input.placeholder = placeholder;
      input.value = key === "price" || key === "compareAtPrice" || key === "cost" ? moneyText(value[key]) : String(value[key] ?? "");
      const title = document.createElement("label");
      title.htmlFor = input.id;
      title.className = "label text-xs";
      title.textContent = label;
      wrap.append(title, input);
      return wrap;
    };
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕";
    remove.title = "Remover bundle";
    remove.className = "text-rose-700 px-2 pb-2";
    remove.onclick = () => {
      const current = bundleValues();
      current.splice(i, 1);
      renderBundles(current);
      markDirty();
    };
    row.append(
      cell("quantity", "Qtd.", "3", "numeric"),
      cell("price", "Preço de venda", "49,95"),
      cell("compareAtPrice", "Preço riscado", "180"),
      cell("tag", "Tag (opcional)", "2+1 GRATIS", "text"),
      cell("cost", "Custo total (€)", "7,34"),
      remove,
    );
    rows.append(row);
  });
  el<HTMLButtonElement>("add-bundle").disabled = values.length >= 6;
}
function bundleValues(): Bundle[] {
  return [...el("bundle-rows").querySelectorAll<HTMLElement>("[data-bundle]")].map((row) => {
    const get = (key: string) => row.querySelector<HTMLInputElement>(`[data-key="${key}"]`)!.value.trim();
    return { quantity: get("quantity"), price: get("price"), compareAtPrice: get("compareAtPrice"), tag: get("tag"), cost: get("cost") };
  });
}
el("add-bundle").onclick = () => {
  const values = bundleValues();
  if (values.length >= 6) return;
  values.push({ quantity: "", price: "", compareAtPrice: "", tag: "" });
  renderBundles(values);
  markDirty();
};
el("add-competitor").onclick = () => {
  const values = competitorValues();
  if (values.length >= 3) return;
  values.push({ advertorialUrl: "", salesPageUrl: "" });
  renderCompetitors(values);
  markDirty();
};
// The bundle cards (and what one unit is called on them) exist only on the Shopify page.
function showBundleUnit() {
  el("bundle-unit").hidden = el<HTMLSelectElement>("payments").value === "stripe";
}
el("payments").addEventListener("change", showBundleUnit);
async function loadWorkflow(id: string) {
  const view = await api("/api/workflows/" + id);
  if (selected?.id !== id || !dialog.isConnected) return;
  el("workflow").hidden = false;
  const button = el<HTMLButtonElement>("start-workflow");
  button.disabled = inputsDirty || Boolean(view.inputError);
  button.textContent = "Continuar para Download";
  message(
    "workflow-status",
    view.inputError ||
      "Parâmetros guardados. Podes iniciar agora ou voltar mais tarde.",
  );
  const csvStatus = document.getElementById("shopify-csv-status");
  if (csvStatus && !inputsDirty)
    csvStatus.textContent = view.shopifyCsv?.message || "A preparar o CSV Shopify.";
  if (pollTimer) clearTimeout(pollTimer);
  if (!inputsDirty && (view.shopifyCsv?.status === "pending" ||
      (view.shopifyCsv?.status === "pending_database" && !view.cortex?.error)))
    pollTimer = setTimeout(() => { if (!dialog.hidden) void loadWorkflow(id); }, 2500);
}
function photoRequirement() {
  const branding = el<HTMLInputElement>("branding").checked;
  const same = el<HTMLInputElement>("same-product").checked;
  el("same-product-wrap").hidden = !branding;
  el("brand-symbol-wrap").hidden = !branding;
  const required = branding && !same && !productImage;
  el<HTMLInputElement>("image").required = required;
  el("photo-requirement").textContent = branding && same
    ? "Opcional: usamos o produto do concorrente. Só alteramos a marca e o texto quando necessário."
    : branding
    ? "Obrigatória com branding"
    : "Opcional, sem branding";
}
async function api(url: string, options?: RequestInit) {
  const r = await fetch(url, options);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? "Pedido falhou.");
  return data;
}
function message(id: string, text: string) {
  el(id).textContent = text;
}
function safeLink(value: string) {
  try {
    const u = new URL(value);
    return ["https:", "http:"].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}
function showImage() {
  photoRequirement();
  el("image-wrap").hidden = !productImage;
  const img = el<HTMLImageElement>("preview");
  if (productImage) img.src = productImage;
  else img.removeAttribute("src");
}
async function openProduct(p: Product) {
  if (busy) return;
  selected = p;
  form.reset();
  renderCompetitors([{ advertorialUrl: "", salesPageUrl: "" }]);
  renderBundles([1, 2, 3].map((quantity) => ({ quantity, price: "", compareAtPrice: "", tag: "" })));
  el<HTMLSelectElement>("payments").value = "stripe";
  el<HTMLInputElement>("bundle-unit-name").value = "";
  el<HTMLInputElement>("bundle-unit-pieces").value = "";
  showBundleUnit();
  el<HTMLInputElement>("upsell-price").value = "";
  el<HTMLInputElement>("upsell-compare").value = "";
  el<HTMLInputElement>("upsell-cost").value = "";
  el<HTMLInputElement>("product-shopify-id").value = "";
  el<HTMLInputElement>("product-unit-cost").value = "";
  el<HTMLInputElement>("product-shipping").value = "";
  el<HTMLSelectElement>("product-status").value = "active";
  el<HTMLSelectElement>("cortex-store").value = "";
  inputsDirty = false;
  if (pollTimer) clearTimeout(pollTimer);
  el("workflow").hidden = true;
  productImage = null;
  showImage();
  message("product-title", p.name);
  message("form-status", "A recuperar inputs guardados…");
  el<HTMLButtonElement>("save").disabled = true;
  dialog.hidden = false;
  try {
    const status = await api("/api/status");
    if (status.inputSchema !== 10)
      throw new Error(
        "O servidor está desatualizado. Não foram guardados inputs.",
      );
    const [record, stores] = await Promise.all([api(`/api/inputs/${p.id}`), api("/api/stores").catch(() => ({ stores: [] }))]);
    const storeSelect = el<HTMLSelectElement>("cortex-store");
    storeSelect.innerHTML = '<option value="">Automática pela moeda (produto novo)</option>';
    for (const store of stores.stores ?? []) if (store.status === "active") storeSelect.add(new Option(`${store.name} · ${store.currency}`, store.id));
    if (selected?.id !== p.id || !dialog.isConnected) return;
    if (record) {
      const v = record.inputs as Inputs;
      renderCompetitors(
        v.competitors ?? [
          {
            advertorialUrl: v.advertorialUrl ?? "",
            salesPageUrl: v.salesPageUrl ?? "",
          },
        ],
      );
      el<HTMLInputElement>("branding").checked = v.createBrand;
      el<HTMLInputElement>("brand-symbol").checked = v.symbol ?? true;
      el<HTMLInputElement>("same-product").checked = v.sameProduct === true;
      el<HTMLSelectElement>("locale").value = v.locale;
      el<HTMLSelectElement>("currency").value = v.currency ?? "";
      storeSelect.value = v.storeId ?? "";
      // Saved before this choice existed: both variants were sent.
      el<HTMLSelectElement>("payments").value = v.payments ?? "both";
      el<HTMLInputElement>("bundle-unit-name").value = v.bundleUnit?.name ?? "";
      el<HTMLInputElement>("bundle-unit-pieces").value = String(v.bundleUnit?.pieces ?? "");
      showBundleUnit();
      const costs = v.product?.bundleCostsEur ?? {};
      if (v.bundles?.length) renderBundles(v.bundles.map((b) => ({ ...b, cost: costs[String(b.quantity)] })));
      el<HTMLInputElement>("upsell-cost").value = v.bundles?.some((b) => Number(b.quantity) === 1) ? "" : moneyText(costs["1"]);
      el<HTMLInputElement>("upsell-price").value = moneyText(v.upsell?.price);
      el<HTMLInputElement>("upsell-compare").value = moneyText(v.upsell?.compareAtPrice);
      el<HTMLInputElement>("product-shopify-id").value = v.product?.shopifyProductId ?? "";
      el<HTMLInputElement>("product-unit-cost").value = moneyText(v.product?.unitCostEur);
      el<HTMLInputElement>("product-shipping").value = moneyText(v.product?.defaultShippingEur);
      el<HTMLSelectElement>("product-status").value = v.product?.status ?? "active";
      productImage = v.productImage;
      showImage();
      await loadWorkflow(p.id);
    }
    message(
      "form-status",
      record
        ? record.inputs.currency
          ? "Inputs anteriores recuperados."
          : "Este registo antigo não tem moeda. Escolhe a moeda e guarda novamente."
        : "",
    );
    el<HTMLButtonElement>("save").disabled = false;
  } catch (e) {
    message("form-status", (e as Error).message);
  }
}
el("close").onclick = () => {
  if (!busy) {
    document.dispatchEvent(new CustomEvent("workflow-select-step", { detail: 2 }));
    selected = null;
  }
};
dialog.addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
  else selected = null;
});
el("remove-image").onclick = () => {
  markDirty();
  productImage = null;
  el<HTMLInputElement>("image").value = "";
  showImage();
};
el("image").addEventListener("change", async () => {
  const file = el<HTMLInputElement>("image").files?.[0];
  if (!file) return;
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  ) {
    message("form-status", "Usa PNG, JPEG ou WebP até 5 MB.");
    el<HTMLInputElement>("image").value = "";
    return;
  }
  const button = el<HTMLButtonElement>("save");
  button.disabled = true;
  try {
    productImage = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () =>
        reject(new Error("Não foi possível ler a imagem."));
      reader.readAsDataURL(file);
    });
    showImage();
    message("form-status", "");
  } catch (e) {
    message("form-status", (e as Error).message);
  } finally {
    button.disabled = false;
  }
});
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!selected || busy) return;
  busy = true;
  const button = el<HTMLButtonElement>("save");
  button.disabled = true;
  message("form-status", "A validar aprovação e guardar…");
  try {
    const filled = bundleValues().filter((b) => b.quantity || b.price || b.compareAtPrice || b.cost);
    const bundles = filled.map(({ cost: _cost, ...b }) => b);
    if (!bundles.length) throw new Error("Indica pelo menos uma bundle (quantidade, preço de venda e preço riscado).");
    const upsellPrice = el<HTMLInputElement>("upsell-price").value.trim(),
      upsellCompare = el<HTMLInputElement>("upsell-compare").value.trim();
    // One unit has one cost: the bundle of 1, when it exists, also covers the upsell.
    const upsellCost = el<HTMLInputElement>("upsell-cost").value.trim();
    const bundleCostsEur = {
      ...(upsellCost ? { "1": upsellCost } : {}),
      ...Object.fromEntries(filled.filter((b) => b.cost || Number(b.quantity) === 1).map((b) => [String(Number(b.quantity)), b.cost])),
    };
    await api(`/api/inputs/${selected.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        competitors: competitorValues(),
        createBrand: el<HTMLInputElement>("branding").checked,
        symbol: el<HTMLInputElement>("brand-symbol").checked,
        sameProduct: el<HTMLInputElement>("same-product").checked,
        productImage,
        locale: el<HTMLSelectElement>("locale").value,
        currency: el<HTMLSelectElement>("currency").value,
        storeId: el<HTMLSelectElement>("cortex-store").value,
        bundles,
        payments: el<HTMLSelectElement>("payments").value,
        bundleUnit: { name: el<HTMLInputElement>("bundle-unit-name").value.trim(), pieces: el<HTMLInputElement>("bundle-unit-pieces").value.trim() },
        upsell: upsellPrice || upsellCompare ? { price: upsellPrice, compareAtPrice: upsellCompare } : null,
        product: {
          shopifyProductId: el<HTMLInputElement>("product-shopify-id").value.trim(),
          unitCostEur: el<HTMLInputElement>("product-unit-cost").value.trim(),
          defaultShippingEur: el<HTMLInputElement>("product-shipping").value.trim(),
          bundleCostsEur,
          status: el<HTMLSelectElement>("product-status").value,
        },
      }),
    });
    message(
      "form-status",
      "Parâmetros guardados. O download começa sozinho; depois a IA escolhe as imagens para o generator numa única chamada e propõe as marcas.",
    );
    inputsDirty = false;
    await loadWorkflow(selected.id);
    document.dispatchEvent(new Event("workflow-parameters-saved"));
  } catch (e) {
    message("form-status", (e as Error).message);
  } finally {
    busy = false;
    button.disabled = false;
  }
});
form.addEventListener("input", markDirty);
el("start-workflow").onclick = () => { if (!busy && !inputsDirty) document.dispatchEvent(new CustomEvent("workflow-select-step", { detail: 2 })); };
el("branding").addEventListener("change", photoRequirement);
el("same-product").addEventListener("change", photoRequirement);
el("not-now").onclick = () => {
  if (!busy) {
    document.dispatchEvent(new CustomEvent("workflow-select-step", { detail: 2 }));
    selected = null;
  }
};

const workflowParameterId = /^\/workflows\/([a-f0-9]{24})/.exec(location.pathname)?.[1];
let initialized = false;
let initializing = false;
async function openWorkflowParameters() {
 if (!workflowParameterId || initialized || initializing) return;
 initializing = true;
 try {
  const record = await api("/api/inputs/" + workflowParameterId);
  let product: Product;
  if (record) {
   product = { id: workflowParameterId, name: record.productName ?? "Produto", approved: true, tested: false, fields: {} };
  } else {
   const data = await api("/api/workflows/"+workflowParameterId);
   product = {id:workflowParameterId,name:data.productName,approved:data.active!==false,tested:false,fields:{}};
   if (!product) throw Error("O produto precisa de aprovação do coach.");
  }
  await openProduct(product);
  initialized = !el<HTMLButtonElement>("save").disabled;
 } catch(error) { message("form-status", (error as Error).message); }
 finally { initializing = false; }
}
document.addEventListener("workflow-parameters-open", () => void openWorkflowParameters());
if (workflowParameterId) void openWorkflowParameters();
