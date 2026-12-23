/** One-off Dentiva driver. Never imported by the server; no workflow hooks/automation.
 * prepare --accept-capture-limitations: back up, integrate source/media/map, emit exact blocks.
 * render --reviewed-source: consume translations.json, write ONLY content preview/translation.
 * verify --approve-local: real verifyPages(all six), then approveTranslation.
 * save: existing funnel 1307362, Stripe 5785158 only; no products/duplication/publish.
 * Run phases separately with npx tsx scripts/replace-dentiva-sales.mts <phase> <flags>.
 * Main supplies evidence/{asset-overrides,map,translations}.json; no generation here.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile, mkdir, cp, access, open, unlink, appendFile } from 'node:fs/promises';
import sharp from 'sharp';
import { parseHTML } from 'linkedom';
import { atomicWrite } from '../backend/services/atomicWrite.js';
import { saveInputs, validateInputs, brandInputs } from '../backend/services/inputs.js';
import { jobPaths, type MediaJob } from '../backend/services/mediaJobs.js';
import type { BrandState } from '../backend/services/branding.js';
import { savePageCapture, type PageCapture, type CapturedPage } from '../backend/services/funnelCapture.js';
import { pageItems, snapshotDigest, validatePageMap, readPageMaps, writePageMaps } from '../backend/services/pageReader.js';
import { buildTranslationContext } from '../backend/services/translationContext.js';
import { assetKey, localProjectFile, validateBlock } from '../backend/services/funnelPreview.js';
import { renderComposedPage } from '../backend/services/templateComposition.js';
import { localizePeople } from '../backend/services/pageMap.js';
import { expiredDeadlines, translationQaNotes } from '../backend/services/funnelQa.js';
import { verifyPages } from '../backend/services/pageVerification.js';
import { codexTask } from '../backend/services/codexTask.js';
import { approveTranslation, readApprovedTranslation, type TranslationState, type ApprovedTranslationVersion } from '../backend/services/siteTranslation.js';
import { openFunnelish, closeFunnelish, isLoggedIn } from '../backend/services/funnelishBrowser.js';
import { captureToken, funnelishApi, getPage } from '../backend/services/funnelishApi.js';
import { saveApprovedPages, funnelPageRefs, type SaveRecord } from '../backend/services/funnelishSave.js';
import { loadLibrary } from '../backend/services/funnelishLibrary.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID = '850959881a205b64e7a094a2';
const PROJECT = path.join(ROOT, 'projects/teeth-paste-nl-nl');
const CAPTURE = path.join(PROJECT, 'funil/sales-replacement/2026-12-21T18-06-32-616Z');
const EVIDENCE = path.join(ROOT, 'tmp/new-dentiva-evidence');
const BACKUP = path.join(CAPTURE, 'replacement-backup');
const AUDIT = path.join(CAPTURE, 'replacement-audit.json');
const STATE = path.join(ROOT, `data/translations/${ID}.json`);
const MEDIA = path.join(ROOT, `data/workflows/${ID}.json`);
const BRAND = path.join(ROOT, `data/branding/${ID}.json`);
const SAVE = path.join(PROJECT, 'funil/funnelish-save.json');
const APPROVED = path.join(PROJECT, 'funil/approved-version.json');
const URL = 'https://www.velvero.co.nz/dentiva/sls';
const FUNNEL = 1307362, STRIPE = 5785158, STEP = 4785165;
const phase = process.argv[2];
const flag = (name: string) => process.argv.includes(name);
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const json = async <T = any,>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8'));
const write = (file: string, value: unknown) => atomicWrite(file, JSON.stringify(value, null, 2) + '\n');
const exists = (file: string) => access(file).then(() => true, () => false);
function requireThat(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }
const hashFile = async (file: string) => sha(await readFile(file));
interface Audit {
  version: 1; prepared?: boolean; rendered?: boolean; verified?: boolean; saved?: boolean;
  protected: Record<string, string>; baseline: ApprovedTranslationVersion;
  protectedAssets: Record<string, string>; evidenceHashes?: Record<string, string>;
  fingerprint?: string; blocksHash?: string; renderedHash?: string; [key: string]: unknown;
}
async function log(event: string, detail: unknown) {
  await appendFile(path.join(CAPTURE, 'replacement.jsonl'), JSON.stringify({ at: new Date().toISOString(), phase, event, detail }) + '\n');
}
async function protectedCheck(a: Audit) {
  for (const [file, hash] of Object.entries({ ...a.protected, ...a.protectedAssets }))
    requireThat(await hashFile(localProjectFile(PROJECT, file)) === hash, `Protected bytes changed: ${file}`);
}
async function idle() {
  const media = await json<MediaJob>(MEDIA), brand = await json<BrandState>(BRAND), translation = await json<TranslationState>(STATE);
  requireThat(media.status === 'approved' && brand.status === 'completed', 'Download must be approved and branding completed.');
  requireThat(!['queued', 'running'].includes(translation.status), 'Translation is busy.');
  requireThat(!['queued', 'running'].includes(media.triage?.status ?? ''), 'Media triage is busy.');
  const funnelState = path.join(ROOT, `data/funnels/${ID}.json`);
  if (await exists(funnelState)) requireThat(!['queued', 'running', 'logging_in'].includes((await json(funnelState)).status), 'Funnel setup is busy.');
  requireThat(path.resolve(media.projectPath || '') === PROJECT, 'Unexpected project.');
}
async function snapshot() {
  requireThat(!await exists(BACKUP), 'Backup already exists without audit: inspect/recover manually.');
  const state = await json<TranslationState>(STATE), baseline = await json<ApprovedTranslationVersion>(APPROVED);
  requireThat(state.status === 'completed' && state.fingerprint === baseline.fingerprint && baseline.pages.length === 6, 'Expected six approved pages.');
  const a: Audit = { version: 1, baseline, protected: {}, protectedAssets: {} };
  const files = [MEDIA, BRAND, STATE, APPROVED, SAVE,
    path.join(PROJECT, 'inputs.json'), path.join(PROJECT, 'run/parameters.json'),
    path.join(ROOT, `data/inputs/${ID}.json`), path.join(ROOT, `data/funnels/${ID}.json`),
    path.join(PROJECT, 'funil/page-map.json'), path.join(PROJECT, 'funil/page-verification.json'),
    path.join(PROJECT, 'funil/visual-adaptation.json'), path.join(PROJECT, 'run/product-profile.json')];
  for (const page of baseline.pages) {
    const file = localProjectFile(PROJECT, page.output), hash = await hashFile(file);
    requireThat(hash === baseline.previewHashes[page.output], `Unapproved HTML: ${page.output}`);
    if (page.page !== 'content') a.protected[page.output] = hash;
    files.push(file);
  }
  requireThat(Object.keys(a.protected).length === 5, 'Expected five protected HTML files.');
  // Preserve all old translation assets: covers CSS, backgrounds, fonts and shared media.
  for (const file of new Set(Object.values(state.assets))) {
    a.protectedAssets[file] = await hashFile(localProjectFile(PROJECT, file));
    files.push(localProjectFile(PROJECT, file));
  }
  for (const file of files) if (await exists(file)) {
    const target = path.join(BACKUP, path.relative(ROOT, file));
    await mkdir(path.dirname(target), { recursive: true }); await cp(file, target);
  }
  for (const dir of ['funil/copy/competitor-1/content', 'funil/traducao', 'funil/composition'])
    if (await exists(path.join(PROJECT, dir))) await cp(path.join(PROJECT, dir), path.join(BACKUP, path.relative(ROOT, PROJECT), dir), { recursive: true });
  await write(AUDIT, a); // Backup completed before any runtime mutation.
  return a;
}
async function assertEvidence(a: Audit) {
  for (const [file, hash] of Object.entries(a.evidenceHashes || {}))
    requireThat(await hashFile(file) === hash, `Evidence changed since prepare: ${file}; prepare again.`);
}
async function context(a: Audit) {
  await assertEvidence(a); await protectedCheck(a);
  const ctx = await buildTranslationContext(ID, jobPaths);
  requireThat(ctx.fingerprint === a.fingerprint, 'Context changed; prepare again before translating.');
  const content = ctx.pages.find(p => p.competitor === 1 && p.page === 'content');
  requireThat(content && !content.fixed, 'Missing composed content.');
  return { ctx, content };
}
async function prepare() {
  requireThat(flag('--accept-capture-limitations'), 'prepare requires --accept-capture-limitations after source inspection.');
  const manifest = await json(path.join(CAPTURE, 'manifest.json'));
  const capture = await json<PageCapture>(path.join(CAPTURE, 'editorial-derived.json'));
  requireThat(manifest.url === URL && capture.url === URL, 'Unexpected capture URL.');
  for (const view of ['desktop', 'mobile']) {
    requireThat(manifest.views?.[view] && manifest.views[view].missing?.length === 0, `${view}: missing resources; inspect capture.`);
    await access(path.join(CAPTURE, view, 'snapshot.json'));
  }
  const overrides = await json<Record<string, string>>(path.join(EVIDENCE, 'asset-overrides.json'));
  requireThat(Object.keys(overrides).length > 0, 'No exact asset overrides supplied.');
  for (const [url, output] of Object.entries(overrides)) {
    requireThat(typeof output === 'string' && manifest.resources.some((r: any) => r.url === url && r.file), `Override lacks archived provenance: ${url}`);
    await access(localProjectFile(PROJECT, output));
  }
  const raw = await json(path.join(EVIDENCE, 'map.json'));
  const a = await exists(AUDIT) ? await json<Audit>(AUDIT) : await snapshot();
  if (flag('--revise-render') && a.rendered && !a.verified && !a.saved) {
    await log('rework-before-approval', { reason: 'Correct media localization found by visual review; protected original baseline retained.' });
    a.rendered = false; delete a.renderedHash; delete a.translationsHash;
  }
  requireThat(!a.rendered && !a.verified && !a.saved, 'Cannot re-prepare after render. Inspect audit and use a new reviewed revision.');
  await protectedCheck(a);
  const source: CapturedPage = { competitor: 1, page: 'content', directory: CAPTURE, capture: { ...capture, visualArchive: CAPTURE, requestedUrl: URL } };
  // Fresh keys from the actual archive; never tmp/items.json (known stale keys).
  const items = await pageItems(source, PROJECT, ID);
  requireThat(items.length === 286, `Unexpected source inventory: ${items.length}, expected 286; inspect before proceeding.`);
  const checked = validatePageMap(raw.pages?.find((p: any) => p.page === 'content') ?? raw, items, 'content', await snapshotDigest(CAPTURE));
  requireThat(!checked.errors.length, checked.errors.join('\n'));
  const maps = await readPageMaps(PROJECT); requireThat(maps, 'Existing page map missing.');
  for (const person of raw.people || []) {
    requireThat(typeof person.source === 'string' && typeof person.target === 'string', 'Invalid person alias.');
    const old = maps.people.find(p => p.source === person.source);
    requireThat(!old || old.target === person.target, `Conflicting existing alias: ${person.source}`);
  }
  const media = await json<MediaJob>(MEDIA), brand = await json<BrandState>(BRAND);
  for (const [url, output] of Object.entries(overrides)) {
    const resource = manifest.resources.find((r: any) => r.url === url && r.file);
    const original = path.relative(PROJECT, path.join(CAPTURE, resource.file)).replaceAll('\\', '/');
    requireThat(await hashFile(localProjectFile(PROJECT, original)) === resource.sha256, `Source hash mismatch: ${url}`);
    const meta = await sharp(localProjectFile(PROJECT, output), { animated: true }).metadata();
    const hash = await hashFile(localProjectFile(PROJECT, output));
    const identity = 'dentiva-replacement-' + sha(url).slice(0, 20);
    // Append scoped provenance rather than mutating an existing shared selection.
    const imported = { id: identity, page: 'content' as const, role: 'section' as const, sourceUrl: url,
      sources: [{ competitor: 1, url }], competitor: 1, original, optimized: output, downloadedOriginal: original, downloadedHash: resource.sha256,
      hash: resource.sha256, width: meta.width || 0, height: meta.pageHeight || meta.height || 0, format: meta.format || path.extname(output).slice(1),
      animated: (meta.pages || 1) > 1, frameCount: meta.pages || 1, selected: true, action: 'keep' as const, output, status: 'completed' as const };
    const oldAsset = media.assets.find(x => x.id === identity);
    if (oldAsset) Object.assign(oldAsset, imported); else media.assets.push(imported);
    const existing = brand.selection.find(x => x.path === original && x.sourceUrls?.includes(url));
    const selection = { path: original, source: original, sourceUrls: [url], sourceHash: resource.sha256, hash: resource.sha256,
      animated: (meta.pages || 1) > 1, frameCount: meta.pages || 1, format: meta.format || 'webp', action: 'keep' as const, output, status: 'completed' as const };
    if (existing) Object.assign(existing, selection); else brand.selection.push(selection);
    await log('asset-provenance', { url, original, output, sourceHash: resource.sha256, outputHash: hash });
  }
  const record = await json(path.join(PROJECT, 'inputs.json'));
  const inputs = validateInputs({ ...record.inputs, competitors: record.inputs.competitors.map((c: any, i: number) => i === 0 ? { ...c, salesPageUrl: URL } : c) });
  await saveInputs(jobPaths.inputsDir, ID, inputs, record.productName, jobPaths.projectsDir);
  await savePageCapture(PROJECT, 1, 'content', source.capture);
  media.inputHash = sha(JSON.stringify(inputs)); media.downloadHash = sha(JSON.stringify({ competitors: inputs.competitors, locale: inputs.locale }));
  media.inputsChanged = false; media.updatedAt = new Date().toISOString();
  const entry = { competitor: 1, page: 'content', directory: path.relative(PROJECT, CAPTURE), status: manifest.status,
    visualValidated: manifest.visualValidated, missingResources: Object.values(manifest.views).reduce((n: number, v: any) => n + (v.missing?.length || 0), 0), views: manifest.views };
  media.visualCaptures = [...(media.visualCaptures || []).filter(x => x.directory !== entry.directory), entry];
  brand.inputHash = sha(JSON.stringify(brandInputs(inputs))); brand.updatedAt = new Date().toISOString();
  await write(MEDIA, media); await write(BRAND, brand);
  maps.pages['1/content'] = checked.map; // Preserve advertorial map and ALL existing people aliases.
  for (const person of raw.people || []) {
    requireThat(typeof person.source === 'string' && typeof person.target === 'string', 'Invalid person alias.');
    const old = maps.people.find(p => p.source === person.source);
    requireThat(!old || old.target === person.target, `Conflicting existing alias: ${person.source}`);
    if (!old && items.some(i => i.text.includes(person.source))) maps.people.push(person);
  }
  await writePageMaps(PROJECT, maps);
  const ctx = await buildTranslationContext(ID, jobPaths);
  const content = ctx.pages.find(p => p.competitor === 1 && p.page === 'content'); requireThat(content, 'No content composed.');
  await mkdir(EVIDENCE, { recursive: true });
  await write(path.join(EVIDENCE, 'translation-blocks.json'), content.capture.blocks);
  a.evidenceHashes = {};
  for (const file of [path.join(EVIDENCE, 'asset-overrides.json'), path.join(EVIDENCE, 'map.json'), path.join(CAPTURE, 'manifest.json'), path.join(CAPTURE, 'editorial-derived.json'), ...Object.values(overrides).map(f => localProjectFile(PROJECT, f))]) a.evidenceHashes[file] = await hashFile(file);
  a.fingerprint = ctx.fingerprint; a.blocksHash = sha(JSON.stringify(content.capture.blocks)); a.prepared = true;
  a.captureLimitations = { accepted: true, status: manifest.status, visualValidated: manifest.visualValidated, views: manifest.views, limitations: manifest.limitations,
    knownIssue: 'Unused legacy CSS /public/img/check_input.svg 404; source fidelity inspected by main. Capture status remains unchanged.' };
  a.productClarification = 'User confirmed current adhesive gel/cream master is the same actual product. New sales page is authoritative for text/instructions; retain current master. No source overrides.';
  await protectedCheck(a); await write(AUDIT, a); await log('prepared', { fingerprint: a.fingerprint, blocks: content.capture.blocks.length, captureStatus: manifest.status });
  console.log('Prepared. Translate exact translation-blocks.json fields into translations.json [{id,source,translation}]. Review source facts/conflicts before render --reviewed-source.');
}
async function render(a: Audit) {
  requireThat(a.prepared && !a.verified && !a.saved, 'Requires prepare; cannot render an approved/saved replacement.');
  requireThat(flag('--reviewed-source'), 'render requires --reviewed-source: main reviewed the authoritative source and same-product clarification.');
  const { ctx, content } = await context(a);
  requireThat(sha(JSON.stringify(content.capture.blocks)) === a.blocksHash, 'Exact translation blocks changed.');
  const supplied = await json<{ id: string; source: string; translation: string }[]>(path.join(EVIDENCE, 'translations.json'));
  requireThat(Array.isArray(supplied), 'translations.json must be an array.');
  const byId = new Map<string, { source: string; translation: string }>();
  for (const t of supplied) { requireThat(!byId.has(t.id), `Duplicate translation: ${t.id}`); byId.set(t.id, t); }
  requireThat(byId.size === content.capture.blocks.length, 'Translation count must match exact composed blocks.');
  const maps = await readPageMaps(PROJECT); requireThat(maps, 'Missing maps.');
  const translations: Record<string, string> = {};
  for (const block of content.capture.blocks) {
    const t = byId.get(block.id);
    requireThat(t && t.source === block.source && typeof t.translation === 'string' && t.translation.trim(), `Missing/mismatched source: ${block.id}`);
    validateBlock(block, t.translation);
    let value = localizePeople(t.translation, maps.people);
    if (/garanz|prova|trial|refund|money.back|rembours/i.test(block.source)) {
      const days = block.source.match(/\b(\d+)\s*(?:giorni|days|dagen|jours|dias|tage)\b/i)?.[1];
      if (days) value = value.replace(/\b\d+(?=\s*(?:dagen|days|jours|dias|tage)\b)/gi, days);
    }
    validateBlock(block, value); translations[block.id] = value;
  }
  const state = await json<TranslationState>(STATE);
  requireThat(state.pages.length === 6, 'Expected six existing state pages.');
  const assets = { ...state.assets };
  const addAsset = async (key: string, file: string) => {
    requireThat(!assets[key] || assets[key] === file, `Asset key collision: ${key}`);
    await access(localProjectFile(PROJECT, file)); assets[key] = file;
    return `/api/workflows/${ID}/translation/assets/${key}`;
  };
  for (const [key, file] of Object.entries(content.capture.localAssets || {})) await addAsset(key, file);
  const media: Record<string, string> = {};
  const overrides = await json<Record<string, string>>(path.join(EVIDENCE, 'asset-overrides.json'));
  // Match exact source URL; composed local project refs already include branding overrides.
  for (const ref of content.capture.media) {
    if (!ref.url) continue;
    let output: string | undefined;
    if (ref.url.startsWith('project:')) output = ref.url.slice(8);
    else if (overrides[ref.url]) output = overrides[ref.url];
    else if (/logo/i.test(ref.url) && ctx.brand?.approvedAt && ctx.brand.logo) output = ctx.brand.logo;
    else {
      const asset = ctx.media.assets.find(a => [a.sourceUrl, ...(a.sources || []).map(s => s.url)].includes(ref.url));
      requireThat(asset, `No exact local media provenance: ${ref.url}`);
      const selected = ctx.brand?.selection.find(s => s.hash === asset.hash || s.hash === asset.downloadedHash);
      output = selected ? selected.status === 'completed' ? selected.output : undefined : asset.optimized || asset.original;
    }
    requireThat(output, `No completed output for ${ref.id}: ${ref.url}`);
    media[ref.id] = await addAsset(assetKey(output), output);
  }
  const output = a.baseline.pages.find(p => p.competitor === 1 && p.page === 'content')?.output;
  requireThat(output, 'Missing baseline sales output.');
  let html = renderComposedPage(content.capture, translations, ctx.inputs.locale, media);
  // Custom source blocks (press/comparison) can keep their materialized original
  // URL even after normal media refs were replaced. Resolve by the exact archived
  // content hash, never image order or a filename guess.
  const manifest = await json(path.join(CAPTURE, 'manifest.json'));
  const rewritten: string[] = [];
  for (const [url, file] of Object.entries(overrides)) {
    const resource = manifest.resources.find((r: any) => r.url === url);
    if (!resource) continue;
    const destination = await addAsset(assetKey(file), file);
    const names = [resource.file, resource.frozenFile, resource.replayFile].filter(Boolean).map((f: string) => path.basename(f));
    for (const [key, existing] of Object.entries(assets)) if (existing !== file && names.includes(path.basename(existing))) {
      const old = `/api/workflows/${ID}/translation/assets/${key}`;
      if (html.includes(old)) { html = html.replaceAll(old, destination); rewritten.push(url); }
    }
  }
  const dom = parseHTML(html).document;
  const sourceMap = maps.pages['1/content'];
  const sourceItems = await pageItems(ctx.captured.find(p => p.competitor === 1 && p.page === 'content')!, PROJECT, ID);
  const blockId = (n: number) => sourceMap.keys[n - 1]?.slice(2, sourceMap.keys[n - 1].lastIndexOf('#'));
  let widgetMoves = 0, pressMoves = 0;
  for (const view of ['desktop', 'mobile']) {
    const root = dom.querySelector(`[data-visual-layout="${view}"]`)!;
    for (const section of sourceMap.sections.filter(s => s.role === 'feature')) {
      const feature = [...root.querySelectorAll('[data-source-section]')].find(e => e.getAttribute('data-source-section') === section.name);
      if (!feature) throw Error(`Missing feature component ${section.name}/${view}`);
      const buttons = section.texts.filter(n => sourceItems[n - 1]?.button);
      for (const [index, n] of buttons.slice(0, 2).entries()) {
        const id = blockId(n), field = feature.querySelector(`[data-funnel-block="${id}"]`);
        const slot = feature.querySelector(index ? '.btn-sub-headline' : '.btn-headline');
        if (!field || !slot) throw Error(`Missing source CTA field ${n}/${view}`);
        slot.innerHTML = field.innerHTML; slot.setAttribute('data-funnel-block', id!); field.remove(); widgetMoves++;
      }
      const id = blockId(section.caption), caption = feature.querySelector(`[data-funnel-block="${id}"]`);
      const sample = [...feature.querySelectorAll('p')].find(e => !e.hasAttribute('data-funnel-block') && /BESTEL SNEL|STUKS OP VOORRAAD|geld.?terug.?garantie/i.test(e.textContent || ''));
      if (caption && sample) {
        caption.setAttribute('style', 'font-size:12px!important;line-height:1.5!important;text-align:center;margin:4px 0');
        sample.replaceWith(caption); widgetMoves++;
      }
    }
    // The source press strip precedes the features. Preserve that order even
    // though the library stores its four feature components inside the hero row.
    const firstFeatureIndex = sourceMap.sections.findIndex(s => s.role === 'feature');
    for (const section of sourceMap.sections.slice(0, firstFeatureIndex).filter(s => s.role === 'press')) {
      const id = section.items.filter(n => sourceMap.kinds[n - 1] === 'text').map(blockId).find(Boolean);
      if (!id) continue;
      const field = root.querySelector(`[data-funnel-block="${id}"],[data-funnel-text~="${id}"]`);
      const scope = field?.closest('[data-composition-scope]');
      const sectionElement = field?.closest('section.section');
      const wrapper = sectionElement?.parentElement;
      const firstFeature = root.querySelector('[data-composition-role="feature"]')?.closest('.element-wrapper');
      if (!scope || !wrapper || !firstFeature) throw Error(`Cannot preserve press order/${view}`);
      const clone = scope.cloneNode(true) as Element;
      const identity = sectionElement!.getAttribute('data-eid');
      let keep = clone.querySelector(`section[data-eid="${identity}"]`)!.parentElement!;
      while (keep !== clone) {
        keep.setAttribute('style', (keep.getAttribute('style') || '') + ';height:auto!important;min-height:0!important;margin:0!important;padding:0!important');
        const parent = keep.parentElement!;
        for (const sibling of [...parent.children]) if (sibling !== keep && sibling.tagName !== 'STYLE' && sibling.tagName !== 'LINK') sibling.remove();
        keep = parent;
      }
      clone.setAttribute('style', 'height:auto!important;min-height:0!important;width:100%');
      wrapper.remove(); firstFeature.before(clone); pressMoves++;
    }
    // Replace the library's sample thumbnails with the two actual source slides.
    const hero = root.querySelector('.image-slider');
    if (hero) {
      const sourceImages = await json(path.join(EVIDENCE, 'used-images.json'));
      const heroFile = overrides[sourceImages[22].url], galleryFile = overrides[sourceImages[8].url];
      requireThat(heroFile && galleryFile, 'Reviewed hero/gallery assets missing.');
      const slides = [await addAsset(assetKey(heroFile), heroFile), await addAsset(assetKey(galleryFile), galleryFile)];
      const thumbs = [...hero.querySelectorAll('.is-thumbs-wrapper img')];
      hero.setAttribute('style', (hero.getAttribute('style') || '') + ';height:auto!important;display:flex!important;flex-direction:column!important');
      hero.querySelector('.is-thumbs-wrapper')?.setAttribute('style', 'display:flex!important;height:auto!important;margin-top:8px');
      hero.querySelector('.is-thumbnails')?.setAttribute('style', 'display:flex!important;width:100%;height:auto!important;gap:8px');
      thumbs.forEach((thumb, i) => {
        const holder = thumb.closest('.is-thumbnail') || thumb;
        if (!slides[i]) { holder.setAttribute('style', 'display:none!important'); return; }
        holder.setAttribute('style', 'display:block!important;width:64px!important;height:64px!important;flex:0 0 64px'); holder.setAttribute('data-img', slides[i]);
        thumb.setAttribute('src', slides[i]); thumb.setAttribute('style', 'object-fit:contain');
        thumb.classList.remove('lazyload', 'lazyloading'); thumb.classList.add('lazyloaded');
        thumb.setAttribute('style', 'object-fit:contain;opacity:1!important;visibility:visible!important;display:block!important;filter:none!important;width:100%;height:100%');
        for (const attr of ['srcset', 'data-src', 'data-srcset']) thumb.removeAttribute(attr);
      });
    }
    // Repeated source CTA IDs can survive the source cut in a stray location.
    // The four feature CTAs above are already in their actual components; leave
    // one closing CTA, in its mapped closing section, rather than a detached one.
    for (const scope of [...root.querySelectorAll('[data-composition-scope^="source-content-"]')]) {
      for (const button of [...scope.querySelectorAll('.btn,.btn-v2')]) {
        if (!/Tijdelijk: 50% KORTING/.test(button.textContent || '')) continue;
        (button.closest('.btn-container') || button).remove();
      }
    }
    for (const section of sourceMap.sections.filter(s => s.role === 'cta')) {
      const id = blockId(section.title), title = root.querySelector(`[data-funnel-block="${id}"],[data-funnel-text~="${id}"]`);
      const column = title?.closest('.row-column');
      const example = root.querySelector('[data-composition-role="feature"] .btn-headline');
      const sourceButton = example?.closest('.element-wrapper');
      if (!column || !sourceButton) throw Error(`Missing closing CTA component/${view}`);
      const wrapper = dom.createElement('div');
      const ownerScope = example!.closest('[data-composition-scope]')?.getAttribute('data-composition-scope');
      if (ownerScope) wrapper.setAttribute('data-composition-scope', ownerScope);
      wrapper.setAttribute('data-replacement-closing-cta', 'true');
      wrapper.appendChild(sourceButton.cloneNode(true));
      const caption = section.caption && column.querySelector(`[data-funnel-block="${blockId(section.caption)}"]`);
      if (caption) caption.before(wrapper); else column.appendChild(wrapper);
    }
  }
  html = '<!doctype html>\n' + dom.documentElement.outerHTML;
  await write(path.join(EVIDENCE, 'assembly-review.json'), { rewritten, widgetMoves, pressMoves, reason: 'Correct source CTA slots and source order, preserving all translated blocks.' });
  const notes = translationQaNotes({ locale: ctx.inputs.locale, pages: [{ page: 'content', blocks: content.capture.blocks.map(b => ({ id: b.id, source: b.source, translation: translations[b.id] })) }],
    keep: [ctx.compositionProduct.productName, ctx.brand?.brandName || ''].filter(Boolean), sourceBrand: ctx.compositionProduct.sourceBrand });
  await write(path.join(EVIDENCE, 'replacement-qa.json'), { sourceReviewed: true, productClarification: a.productClarification,
    sourceConflicts: await exists(path.join(EVIDENCE, 'source-conflicts.json')) ? await json(path.join(EVIDENCE, 'source-conflicts.json')) : [],
    notes, expiredDeadlines: expiredDeadlines(html), captureLimitations: a.captureLimitations });
  await protectedCheck(a);
  await atomicWrite(localProjectFile(PROJECT, output), html);
  await write(path.join(PROJECT, 'funil/traducao/competitor-1/content.json'), { locale: ctx.inputs.locale, url: URL,
    blocks: content.capture.blocks.map(b => ({ ...b, translation: translations[b.id] })) });
  state.pages = a.baseline.pages.map(p => ({ ...p })); state.assets = assets;
  state.fingerprint = ctx.fingerprint; state.status = 'awaiting_review'; state.approvedAt = null;
  delete state.previewHashes; delete state.verification;
  state.message = 'Dentiva: só sales page substituída; aguarda verificação/revisão local.';
  state.notes = [...new Set([...state.notes, ...content.capture.limitations, ...notes, String(a.productClarification)])];
  state.updatedAt = new Date().toISOString();
  await write(STATE, state);
  a.rendered = true; a.renderedHash = sha(html); a.translationsHash = await hashFile(path.join(EVIDENCE, 'translations.json'));
  await protectedCheck(a); await write(AUDIT, a); await log('rendered', { output, hash: a.renderedHash, notes });
  console.log('Rendered ONLY content; five protected pages/assets unchanged. Review preview, then verify --approve-local (real AI verification and local approval).');
}
async function verify(a: Audit) {
  requireThat(a.rendered && !a.saved, 'Requires rendered replacement.');
  requireThat(flag('--approve-local'), 'verify requires --approve-local after human/main preview review; runs real AI verification then approval.');
  const { ctx } = await context(a);
  const state = await json<TranslationState>(STATE);
  const content = state.pages.find(p => p.page === 'content'); requireThat(content, 'Missing content output.');
  requireThat(await hashFile(localProjectFile(PROJECT, content.output)) === a.renderedHash, 'Rendered content changed.');
  requireThat(await hashFile(path.join(EVIDENCE, 'translations.json')) === a.translationsHash, 'Translations changed after render.');
  const maps = await readPageMaps(PROJECT); requireThat(maps, 'Missing page maps.');
  // Existing global report is intentionally replaced, but all six final HTML files are read only.
  const report = await verifyPages({ root: ROOT, project: PROJECT, id: ID, pages: state.pages, assets: state.assets,
    maps, captured: ctx.captured, task: codexTask, progress: async message => { console.log(message); await log('verification-progress', message); } });
  state.verification = { status: 'passed', checkedAt: report.checkedAt };
  state.status = 'awaiting_review'; state.updatedAt = new Date().toISOString();
  if (report.usage) state.usage = { inputTokens: (state.usage?.inputTokens || 0) + report.usage.inputTokens,
    cachedInputTokens: (state.usage?.cachedInputTokens || 0) + report.usage.cachedInputTokens, outputTokens: (state.usage?.outputTokens || 0) + report.usage.outputTokens };
  await protectedCheck(a); await write(STATE, state);
  const approved = await approveTranslation(ID, jobPaths);
  requireThat(approved.pages.length === 6, 'Approval lost pages.');
  await protectedCheck(a); a.verified = true; a.approvedAt = approved.approvedAt;
  await write(AUDIT, a); await log('verified-and-approved', { fingerprint: approved.fingerprint, approvedAt: approved.approvedAt });
  console.log('All six verified; replacement approved locally. save targets existing Stripe sales page only.');
}
async function save(a: Audit) {
  requireThat(a.verified, 'Requires verified local approval.');
  const { ctx } = await context(a);
  const approved = await readApprovedTranslation(ID, jobPaths);
  const state = await json<TranslationState>(STATE), before = await json<SaveRecord>(SAVE);
  requireThat(before.funnelId === FUNNEL && approved.fingerprint === a.fingerprint, 'Unexpected funnel/approval.');
  const previous = before.pages[`content:${STRIPE}`];
  requireThat(previous?.revision && previous.stepId === STEP, 'Missing known Stripe base revision.');
  const session = await openFunnelish({ root: ROOT });
  try {
    requireThat(await isLoggedIn(session.page), 'Funnelish login required; driver does not start login/configuration.');
    const api = funnelishApi(await captureToken(session));
    const refs = await funnelPageRefs(api, FUNNEL);
    const contentRefs = refs.filter(r => r.page === 'content' && !/shopify/i.test(r.name));
    requireThat(contentRefs.length === 1 && contentRefs[0].pageId === STRIPE && contentRefs[0].stepId === STEP, 'Unexpected sales variants; refusing save.');
    let recordFile = SAVE;
    if (contentRefs[0].lastRevision !== previous.revision) {
      // The user explicitly requested replacing this sales page. A more recent
      // published/editor revision is backed up and reviewed, never overwritten
      // by the generic workflow's default retry or by a blanket force switch.
      const expected = process.argv.find(arg => arg.startsWith('--replace-current-sales-revision='))?.slice('--replace-current-sales-revision='.length);
      requireThat(expected === contentRefs[0].lastRevision, 'Stripe base changed since last recorded save; inspect/back up the exact revision before replacement.');
      const reviewed = await json(path.join(CAPTURE, 'remote-current-before-replacement.json'));
      requireThat(reviewed.last_revision_id === expected, 'Current sales revision has no reviewed backup.');
      const current = await getPage(api, FUNNEL, STEP, STRIPE);
      requireThat(current.last_revision_id === expected && current.config === reviewed.config && current.published_revision_id === reviewed.published_revision_id,
        'The reviewed sales revision changed; refusing replacement.');
      recordFile = path.join(CAPTURE, 'selective-save-record.json');
      requireThat(!await exists(recordFile), 'Selective save already attempted; inspect its revision before retrying.');
      await write(recordFile, { ...before, approved: { fingerprint: approved.fingerprint, approvedAt: approved.approvedAt, competitor: 1 }, pages: {}, completedAt: null });
      await log('explicit-sales-replacement-base', { recorded: previous.revision, reviewed: expected, backup: 'remote-current-before-replacement.json', scope: STRIPE });
    }
    const allBefore = await Promise.all(refs.map(async r => ({ ...r, remote: await getPage(api, FUNNEL, r.stepId, r.pageId) })));
    await write(path.join(CAPTURE, `remote-before-${Date.now()}.json`), allBefore);
    await protectedCheck(a);
    let result: SaveRecord | undefined;
    try {
      result = await saveApprovedPages(session, api, { projectPath: PROJECT, recordFile, funnelId: FUNNEL, approved, assets: state.assets,
        productName: ctx.compositionProduct.productName, brandColour: ctx.compositionProduct.colour, library: loadLibrary(ROOT) },
        path.join(CAPTURE, 'funnelish-save'), message => { console.log(message); }, ['content']);
    } finally {
      // Saver resets pages on new fingerprint. Restore outside scope even on partial failure.
      const partial = await json<SaveRecord>(recordFile);
      requireThat(partial.funnelId === FUNNEL, 'Unexpected save record during reconciliation.');
      for (const [key, entry] of Object.entries(before.pages)) if (entry.page !== 'content') partial.pages[key] = entry;
      partial.completedAt = refs.every(r => partial.pages[`${r.page}:${r.pageId}`]?.skipped || partial.pages[`${r.page}:${r.pageId}`]?.verification?.ok) ? new Date().toISOString() : null;
      await write(SAVE, partial); result = partial;
    }
    const saved = result?.pages[`content:${STRIPE}`];
    requireThat(saved?.verification?.ok && !saved.skipped && saved.sourceHash === a.renderedHash, 'Stripe save not verified against new content.');
    for (const ref of allBefore) {
      const now = await getPage(api, FUNNEL, ref.stepId, ref.pageId);
      requireThat(now.published_revision_id === ref.remote.published_revision_id, `Published revision changed: ${ref.pageId}`);
      if (ref.pageId !== STRIPE) requireThat(now.last_revision_id === ref.remote.last_revision_id, `Protected remote page changed: ${ref.pageId}`);
    }
    await protectedCheck(a);
    requireThat(result?.completedAt, 'Merged save record is incomplete; monitor state not updated.');
    const funnelStateFile = path.join(ROOT, `data/funnels/${ID}.json`);
    const funnelState = await json(funnelStateFile);
    requireThat(funnelState.productId === ID && String(funnelState.funnel?.funnelId) === String(FUNNEL), 'Unexpected monitor funnel; refusing state update.');
    const completedAt = new Date().toISOString();
    await write(funnelStateFile, { ...funnelState,
      status: 'completed',
      message: 'Dentiva: só a sales page Stripe substituída e verificada; restantes páginas preservadas. Sem publicação.',
      saved: { completedAt: result.completedAt, approvedAt: result.approved.approvedAt,
        pages: Object.values(result.pages).map(p => ({ name: p.name, revision: p.revision, ok: !!p.verification?.ok,
          skipped: p.skipped, editorUrl: p.editorUrl, previewUrl: p.previewUrl })) },
      finishedAt: completedAt, updatedAt: completedAt });
    a.saved = true; a.savedRevision = saved.revision;
    await write(AUDIT, a); await log('saved', { funnelId: FUNNEL, stepId: STEP, pageId: STRIPE, base: previous.revision, revision: saved.revision });
    console.log('Saved and verified ONLY Stripe sales page 5785158 in existing funnel 1307362; protected remote revisions unchanged; no publication/products/duplication.');
  } finally { await closeFunnelish(session); }
}
async function main() {
  requireThat(['prepare', 'render', 'verify', 'save'].includes(phase), 'Usage: replace-dentiva-sales.mts prepare|render|verify|save [phase flags]; see header.');
  requireThat(path.resolve(jobPaths.root) === ROOT, 'Unexpected configured workspace root.');
  // Exclusive script lock is not a server lock: operator must keep this workflow idle.
  const lockFile = path.join(CAPTURE, 'replacement-driver.lock');
  const lock = await open(lockFile, 'wx');
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, phase, at: new Date().toISOString() }));
    await idle();
    if (phase === 'prepare') await prepare();
    else {
      const a = await json<Audit>(AUDIT); await protectedCheck(a);
      if (phase === 'render') await render(a);
      else if (phase === 'verify') await verify(a);
      else await save(a);
    }
  } finally { await lock.close(); await unlink(lockFile); }
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
