export {};
interface ResearchCandidate {
  id: string; name: string; brand: string | null; category: string | null; competitor_url: string; advertorial_url: string | null; sales_page_url: string | null; meta_ads_library_url: string | null; image_url: string | null; market: string; language: string | null; price_amount: number | null; price_currency: string | null; reach_value: number | null; reach_source_url: string | null; reach_observed_at: string | null; reach_period_start: string | null; reach_period_end: string | null; reach_scope: string | null; reach_ad_id: string | null; summary: string; selection_reason: string; angles: string[]; evidence: { url: string; note: string }[]; status: string; researched_at: string;
}
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const selected = new Set<string>();
let requestVersion = 0;
let sending = false;
const escape = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
function link(url: string | null, label: string) { try { const u = new URL(url ?? ""); if (!["https:","http:"].includes(u.protocol)) return ""; return `<a href="${escape(u.href)}" target="_blank" rel="noopener noreferrer">${label}</a>`; } catch { return ""; } }
function selection() {
 el<HTMLButtonElement>("agent-send").disabled = sending || selected.size === 0;
 el("selection-count").textContent = String(selected.size);
}
function details(c: ResearchCandidate) {
 el("research-detail-title").textContent = c.name;
 el("research-detail-body").innerHTML = `<p>${escape(c.summary)}</p><h3>Why selected</h3><p>${escape(c.selection_reason)}</p><p>${escape(c.angles.join(" · "))}</p><p>Reach: ${escape(c.reach_value ?? "Indisponível")} · ${escape(c.reach_scope ?? "âmbito desconhecido")}</p>${link(c.reach_source_url,"Fonte do reach")}<p>${escape(c.reach_observed_at)}</p>${c.evidence.map(e=>`<p>${link(e.url,"Evidência")} — ${escape(e.note)}</p>`).join("")}`;
 el<HTMLDialogElement>("research-detail").showModal();
}
function render(candidates: ResearchCandidate[]) {
 el("agent-products").replaceChildren();
 for (const c of candidates) {
  const ad = c as ResearchCandidate & { ad_active?: boolean | null; ad_started_on?: string | null };
  const card = document.createElement("article"); card.className = "discovery-card";
  const reach = c.reach_value === null ? "—" : Intl.NumberFormat("en",{notation:"compact",maximumFractionDigits:1}).format(c.reach_value);
  const started = ad.ad_started_on ? new Date(ad.ad_started_on) : null;
  const days = started ? Math.max(0,Math.floor((new Date(c.researched_at).getTime()-started.getTime())/86400000)) : null;
  const flag = ["NL","BE"].includes(c.market) ? `<span class="market-flag market-flag-${c.market.toLowerCase()}" role="img" aria-label="${c.market}" title="${c.market}"></span>` : escape(c.market);
  card.innerHTML = `<input class="discovery-check" type="checkbox" aria-label="Selecionar ${escape(c.name)}"><div class="discovery-top"><div class="discovery-image">${c.image_url ? `<img src="${escape(c.image_url)}" alt="${escape(c.name)}">` : '<span>Sem imagem</span>'}</div><div class="discovery-info"><h2>${escape(c.name)}</h2><p>${escape(c.category)}</p><div class="discovery-flags">${flag}</div><div class="discovery-reach"><div><small>Reach</small><strong>${reach}</strong></div><span class="discovery-status">${ad.ad_active === true ? "● Active" : ad.ad_active === false ? "Inactive" : "Unknown"}</span></div><small>${escape(c.reach_scope === "ad" ? "EU · single ad" : c.reach_scope === "advertiser" ? "Advertiser" : "Scope unavailable")}</small></div></div><div class="discovery-duration">▢ &nbsp;${days === null ? "Running time unavailable" : `Running for <b>${days} days</b>`} <span>│</span> ${started ? "Since "+started.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}) : "Start date unavailable"}</div><div class="discovery-reason"><span>✧</span><div><b>Why selected</b><p>${escape(c.selection_reason)}</p></div></div><footer>${link(c.sales_page_url ?? c.competitor_url,"View funnel ↗")}${link(c.meta_ads_library_url,"∞ Ad Library")}<button class="discovery-details">Details ›</button></footer>`;
  const checkbox = card.querySelector<HTMLInputElement>("input")!;
  checkbox.checked = selected.has(c.id); card.classList.toggle("is-selected",checkbox.checked);
  checkbox.onchange = () => { checkbox.checked ? selected.add(c.id) : selected.delete(c.id);card.classList.toggle("is-selected",checkbox.checked);selection(); };
  card.querySelector<HTMLButtonElement>("button")!.onclick = () => details(c);
  card.querySelector("img")?.addEventListener("error", event=>{ (event.target as HTMLImageElement).replaceWith(document.createTextNode("Sem imagem")); });
  el("agent-products").append(card);
 }
 el("agent-empty").hidden = candidates.length > 0;
 el("research-day-summary").textContent = `${candidates.length} ${candidates.length === 1 ? "produto para rever" : "produtos para rever"} neste dia`;
 selection();
}
async function refresh() {
 const version = ++requestVersion;
 el("agent-notice").textContent = "A carregar produtos…";
 try {
  const response = await fetch("/api/product-research/candidates?date="+encodeURIComponent(el<HTMLInputElement>("agent-date").value));
  const data = await response.json(); if (!response.ok) throw Error(data.error);
  if(version !== requestVersion) return;
  selected.clear(); render(data.candidates); el("agent-notice").textContent = "";
 } catch(error) { if(version===requestVersion) { render([]);el("agent-notice").textContent = (error as Error).message; } }
}
el<HTMLInputElement>("agent-date").value = new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
el("agent-date").onchange = () => void refresh();
el("agent-refresh").onclick = () => void refresh();
el("agent-send").onclick = async () => {
 if(sending || !selected.size)return;
 const candidateIds=[...selected];sending=true;selection();
 document.querySelectorAll<HTMLInputElement|HTMLButtonElement>('.discovery-check, #agent-date, #agent-refresh').forEach(field=>field.disabled=true);
 el("agent-notice").textContent="A enviar os produtos selecionados para o coach…";
 try {
  const response=await fetch('/api/product-research/send-to-coach',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({candidateIds})});
  const result=await response.json();if(!response.ok)throw Error(result.error??'O envio falhou.');
  candidateIds.forEach(id=>selected.delete(id));
  document.querySelectorAll<HTMLInputElement>('.discovery-check').forEach(box=>{box.checked=false;box.closest('.discovery-card')?.classList.remove('is-selected');});
  el('agent-notice').textContent=`${result.sentCount} enviados para o coach. ${result.skippedCount} já existiam na spreadsheet.`;
 }catch(error){el('agent-notice').textContent=(error as Error).message;}
 finally{sending=false;selection();document.querySelectorAll<HTMLInputElement|HTMLButtonElement>('.discovery-check, #agent-date, #agent-refresh').forEach(field=>field.disabled=false);}
};
el("research-detail-close").onclick = () => el<HTMLDialogElement>("research-detail").close();
function setupJsonImport() {
 const controls = document.querySelector<HTMLElement>(".research-controls");
 if (!controls || document.getElementById("agent-import")) return;
 const button = document.createElement("button");
 button.id = "agent-import";
 button.type = "button";
 button.className = "secondary";
 button.textContent = "Carregar JSON";
 controls.insertBefore(button, el("agent-send"));
 document.body.insertAdjacentHTML("beforeend", `<dialog id="research-import" class="research-import-dialog"><form id="research-import-form"><header><div><h2>Carregar JSON</h2><p>Cole o JSON de candidatos e envie-o para o servidor.</p></div><button type="button" data-import-close aria-label="Fechar">×</button></header><label for="research-json">JSON dos candidatos</label><textarea id="research-json" rows="16" spellcheck="false" placeholder='{"runId":"...","researchedAt":"...","products":[]}' required></textarea><p id="research-import-error" role="alert"></p><footer><button type="button" class="secondary" data-import-close>Cancelar</button><button type="submit" class="primary">Enviar para Product Research</button></footer></form></dialog>`);
 const dialog = el<HTMLDialogElement>("research-import");
 const form = el<HTMLFormElement>("research-import-form");
 const error = el("research-import-error");
 button.onclick = () => { error.textContent = ""; el<HTMLTextAreaElement>("research-json").focus(); dialog.showModal(); };
 dialog.querySelectorAll<HTMLButtonElement>("[data-import-close]").forEach(close => { close.onclick = () => dialog.close(); });
 form.onsubmit = async event => {
  event.preventDefault();
  const submit = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  const raw = el<HTMLTextAreaElement>("research-json").value.trim();
  try {
   const payload = JSON.parse(raw);
   if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw Error("Cole um objeto JSON válido.");
   submit.disabled = true; error.textContent = "A enviar…";
   const response = await fetch("/api/product-research/candidates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
   const result = await response.json().catch(() => ({}));
   if (!response.ok) throw Error(result.error ?? "O servidor rejeitou o JSON.");
   dialog.close(); el("agent-notice").textContent = "JSON recebido pelo servidor. A lista foi atualizada."; await refresh();
  } catch (caught) { error.textContent = (caught as Error).message; }
  finally { submit.disabled = false; }
 };
}
setupJsonImport();
void refresh();
