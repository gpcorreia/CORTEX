import type { RequestHandler } from "express";
import { readFile } from "node:fs/promises";
import {
  approveTranslation,
  collectMissingFunnel,
  getTranslationState,
  startTranslation,
} from "../services/siteTranslation.js";
import { workflowView } from "../services/workflowMonitor.js";
import { localProjectFile } from "../services/funnelPreview.js";
import { getMediaJob, jobPaths, type JobPaths } from "../services/mediaJobs.js";
import { codexTask } from "../services/codexTask.js";
import { startFunnelSetup } from "../services/funnelSetup.js";

const action =
  (task: (id: string) => Promise<unknown>, status = 200, paths:JobPaths=jobPaths): RequestHandler<any> =>
  async (req, res) => {
    try {
      await task(req.params.id);
      res.status(status).json(await workflowView(req.params.id,paths));
    } catch (error) {
      res.status(409).json({ error: (error as Error).message });
    }
  };

export function createTranslationController(paths=jobPaths,task=codexTask,onApproved:(id:string)=>Promise<unknown>=id=>startFunnelSetup(id,paths)) {
  return {
    start: action(id=>startTranslation(id,paths,task), 202,paths),
    // Site approved (section 4): section 5 (Funnels) starts by itself. Its failure never undoes the approval.
    approve: action(async id=>{await approveTranslation(id,paths);await onApproved(id).catch(()=>undefined);},200,paths),
    collect: action(id=>collectMissingFunnel(id,paths),200,paths),
    preview: (async (req, res) => {
      try {
        const view = await workflowView(req.params.id,paths);
        const state = await getTranslationState(req.params.id,paths);
        const page = state?.pages.find(
          (item) =>
            String(item.competitor) === req.params.competitor &&
            item.page === req.params.page,
        );
        if (
          !view?.projectPath ||
          !page ||
          !["awaiting_review", "completed"].includes(state!.status) ||
          view.translation.stale
        )
          throw Error("Pré-visualização indisponível.");
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; img-src 'self' data: https:; font-src 'self' https:; style-src 'self' 'unsafe-inline' https:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-same-origin",
        );
        res.setHeader("X-Content-Type-Options", "nosniff");
        const savedHtml = await readFile(
          localProjectFile(view.projectPath, page.output),
          "utf8",
        );
        res.type("html").send(savedHtml);
      } catch {
        res.status(404).json({ error: "Pré-visualização indisponível." });
      }
    }) as RequestHandler<any>,
    asset: (async (req, res) => {
      try {
        // A page may request hundreds of CSS/font/image resources. Do not
        // rebuild the entire visual composition once per resource request.
        const view = await getMediaJob(req.params.id,paths);
        const state = await getTranslationState(req.params.id,paths);
        const file = state?.assets[req.params.asset];
        if (
          !view?.projectPath ||
          !file ||
          !/^[a-f0-9]{24}$/.test(req.params.asset)
        )
          throw Error("Imagem indisponível.");
        res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.sendFile(localProjectFile(view.projectPath, file));
      } catch {
        res.status(404).end();
      }
    }) as RequestHandler<any>,
  };
}

