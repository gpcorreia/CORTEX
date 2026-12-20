import type { RequestHandler } from "express";
import path from "node:path";
import { getMediaJob, jobPaths, type JobPaths } from "../services/mediaJobs.js";
import { localProjectFile } from "../services/funnelPreview.js";
export function downloadCaptureFile(
  paths: JobPaths = jobPaths,
): RequestHandler<any> {
  return async (req, res) => {
    try {
      const job = await getMediaJob(String(req.params.id), paths);
      const capture = job?.visualCaptures?.find(
        (c) =>
          String(c.competitor) === req.params.competitor &&
          c.page === req.params.page,
      );
      if (!job?.projectPath || !capture) throw Error("Capture not found");
      const asset = String(req.params.asset || ""),
        view = String(req.params.viewport || "");
      let relative: string;
      if (asset && /^[a-f0-9]{64}\.[a-z0-9]+$/.test(asset))
        relative = path.join(capture.directory, "resources", asset);
      else if (
        ["desktop", "mobile"].includes(view) &&
        [
          "preview.html",
          "original.png",
          "local.png",
          "diff.png",
          "side-by-side.png",
          "comparison.json",
        ].includes(req.params.artifact)
      )
        relative = path.join(capture.directory, view, req.params.artifact);
      else throw Error("Raw archives cannot be served");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; form-action 'none'; base-uri 'none'; sandbox allow-same-origin",
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.sendFile(localProjectFile(job.projectPath, relative));
    } catch {
      res.status(404).end();
    }
  };
}
