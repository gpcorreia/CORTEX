// Duplicate the template funnel for a product and set domain + path.
// Name: "<MERCADO> - <Marca> - <DD/MM de amanhã>", path: marca em minúsculas;
// depois retira dos paths dos passos os números acrescentados pela duplicação.
// Usage: npx tsx scripts/funnelish-duplicate.mts <productId> [--dry-run]
// One run per click; no automatic retries. Screenshots in projects/<p>/funil/funnelish-log/<timestamp>/.
import path from "node:path";
import { mkdir, readFile } from "node:fs/promises";
import { readInputs } from "../backend/services/inputs.js";
import { jobPaths } from "../backend/services/mediaJobs.js";
import { openFunnelish, closeFunnelish } from "../backend/services/funnelishBrowser.js";
import { funnelName, funnelPath, duplicateAndConfigure, cleanStepPaths, readFunnelRecord, saveFunnelRecord } from "../backend/services/funnelishFunnel.js";

const [id, flag] = process.argv.slice(2);
if (!id) throw Error("Indica o productId.");
const record = await readInputs(jobPaths.inputsDir, id, jobPaths.projectsDir);
if (!record?.projectPath) throw Error("Produto não encontrado.");
const brand = JSON.parse(await readFile(path.join(jobPaths.root, "data/branding", id + ".json"), "utf8")).brandName;
if (!brand) throw Error("Marca ainda não escolhida.");
const name = funnelName(record.inputs.locale, brand);
const target = { name, path: funnelPath(brand) };
const previous = await readFunnelRecord(record.projectPath);
console.log(JSON.stringify({ product: path.basename(record.projectPath), ...target, previous: previous?.funnelId ?? null }));
if (previous?.configuredAt && previous.stepsCleanedAt) {
  console.log("Este produto já tem um funil configurado:", previous.funnelId, previous.name, "— nada a fazer.");
  process.exit(0);
}
if (flag === "--dry-run") process.exit(0);

const logDir = path.join(record.projectPath, "funil", "funnelish-log", new Date().toISOString().replace(/[:.]/g, "-"));
await mkdir(logDir, { recursive: true });
const session = await openFunnelish();
try {
  const log = async (step: string) => {
    await session.page.screenshot({ path: path.join(logDir, step + ".png") });
    console.log("passo", step);
  };
  let result = previous?.configuredAt ? previous : await duplicateAndConfigure(session, target, log);
  if (!previous?.configuredAt) await saveFunnelRecord(record.projectPath, result);
  const steps = await cleanStepPaths(session, result.funnelId, log);
  result = { ...result, steps, stepsCleanedAt: new Date().toISOString() };
  await saveFunnelRecord(record.projectPath, result);
  console.log("OK", JSON.stringify(result));
} catch (error) {
  await session.page.screenshot({ path: path.join(logDir, "erro.png") }).catch(() => undefined);
  console.log("ERRO", (error as Error).message, "— screenshots em", logDir);
  process.exitCode = 1;
} finally {
  await closeFunnelish(session);
}
