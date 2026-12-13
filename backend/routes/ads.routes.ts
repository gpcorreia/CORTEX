import { Router } from "express";
import { startAdsWorkflow, adsWorkbookPath } from "../services/ads.service.js";
export function adsRoutes() {
  const router = Router({ mergeParams: true });
  router.post<{ id: string }>("/start", async (req, res) => {
    try {
      await startAdsWorkflow(String(req.params.id), req.body);
      res.status(202).json({ accepted: true });
    } catch (e) {
      res.status(409).json({ error: (e as Error).message });
    }
  });
  router.get<{ id: string }>("/excel", async (req, res) => {
    try {
      res.download(
        await adsWorkbookPath(String(req.params.id)),
        "meta_ads.xlsx",
      );
    } catch (e) {
      res.status(404).json({ error: (e as Error).message });
    }
  });
  return router;
}
