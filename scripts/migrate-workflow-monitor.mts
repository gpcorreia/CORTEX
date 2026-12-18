import { readFile, mkdir, copyFile, access } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { listWorkflows } from "../backend/services/workflowMonitor.js";
import {
  readPipeline,
  syncPipeline,
  updatePipeline,
} from "../backend/services/workflowPipeline.js";
import { loadResearch } from "../backend/services/research.js";
import { config, workspaceRoot } from "../backend/config.js";

// One-off, user-authorized cleanup. Never runs at startup or on subsequent imports.
const existing = await listWorkflows();
const snapshot = await readPipeline();
if (snapshot.maintenance?.initialCleanupAt)
  throw Error(
    "A limpeza inicial já foi aplicada. Usa os controlos individuais do monitor.",
  );
const backup = path.join(
  workspaceRoot,
  "tmp/workflow-monitor-backups",
  new Date().toISOString().replaceAll(":", "-"),
);
await mkdir(backup, { recursive: true });
await import("node:fs/promises").then((fs) =>
  fs.writeFile(
    path.join(backup, "before.json"),
    JSON.stringify({ snapshot, workflows: existing }, null, 2),
  ),
);
const preserved = existing.filter((w) =>
  /bladder|erect|inhal|veloma/i.test(w.productName),
);
const running = existing.filter(
  (w) => w.status === "running" && !preserved.includes(w),
);
if (running.length)
  throw Error(
    "Há operações em curso: " + running.map((w) => w.productName).join(", "),
  );
const synced = await syncPipeline(() => loadResearch(config.sheetUrl));
const archived: string[] = [],
  active: string[] = [];
await updatePipeline((state) => {
  const now = new Date().toISOString();
  for (const w of existing) {
    const keep = preserved.some((p) => p.id === w.id);
    state.lifecycle[w.id] = {
      active: keep,
      updatedAt: now,
      ...(!keep ? { completedAt: now } : {}),
      reason: keep
        ? "Mantido ativo por indicação do utilizador."
        : "Concluído e desativado por indicação do utilizador; histórico preservado.",
    };
    (keep ? active : archived).push(w.productName);
  }
});
const project = "veloma-antifungal-soap-nl-nl";
await access(path.join(workspaceRoot, "projects", project));
const velomaId = createHash("sha256")
  .update("existing-project:" + project)
  .digest("hex")
  .slice(0, 24);
await updatePipeline((state) => {
  state.projects[velomaId] = {
    name: "Veloma · Antifungal Soap",
    projectPath: path.join(workspaceRoot, "projects", project),
    locale: "nl-NL",
  };
  state.lifecycle[velomaId] = {
    active: true,
    updatedAt: new Date().toISOString(),
    reason:
      "Projeto existente mantido ativo por indicação do utilizador; parâmetros não inventados.",
  };
  state.maintenance = { initialCleanupAt: new Date().toISOString() };
});
console.log(
  JSON.stringify({ archived, active, velomaId, sync: synced, backup }, null, 2),
);
