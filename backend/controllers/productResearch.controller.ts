import { resolveStore, assertProductStoreChange } from "../repositories/store.repository.js";
import { readCortexLink } from "../services/cortexSync.js";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";
import { competitorsFromProducts, type Product } from "../services/research.js";
import { readInputs, saveInputs, validateInputs } from "../services/inputs.js";
import { getMediaJob } from "../services/mediaJobs.js";
import { isBrandBusy } from "../services/branding.js";
import { getCompetitorsUrls, getProductResearchCandidates, ingestProductResearchCandidates, productResearchImageStore } from "../repositories/product.repository.js";
import { payloadHash, validateCandidatePayload } from "../services/productResearchCandidates.js";
import { cacheCandidateImages } from "../services/productResearchImages.js";
import { getCoachCandidates } from "../repositories/product.repository.js";
import { sendToCoach } from "../services/sendToCoach.js";
import {assertWorkflowActive} from '../services/workflowPipeline.js';
import { fireHook } from "../services/workflowHooks.js";

type ControllerRequest = Request<any>;
const WORKFLOW_ID = /^[a-f0-9]{24}$/;

export class ProductResearchController {
  private readonly startedAt = new Date().toISOString();

  constructor(private readonly settings: typeof config, private readonly products: () => Promise<Product[]>) {}

  getStatus = (_req: ControllerRequest, res: Response) => {
    res.json({ app: "ecomm-workspace", inputSchema: 10, maxCompetitors: 3, mediaMode: "download-review-only", pid: process.pid, startedAt: this.startedAt, dataDir: this.settings.dataDir, publicDir: this.settings.publicDir, inputFields: ["competitors", "productImage", "createBrand", "symbol", "sameProduct", "locale", "currency", "bundles", "upsell", "product"] });
  };

  getResearch = async (_req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const products = await this.products();
      res.json({ products, competitors: competitorsFromProducts(products), syncedAt: new Date().toISOString() });
    } catch (error) { next(error); }
  };

  getInputs = async (req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const workflowId = String(req.params.id);
      if (!WORKFLOW_ID.test(workflowId)) { res.status(400).json({ error: "Identificador inválido." }); return; }
      res.json(await readInputs(this.settings.dataDir, workflowId));
    } catch (error) { next(error); }
  };

  saveInputs = async (req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const workflowId = String(req.params.id);
      await assertWorkflowActive(workflowId);
      if (WORKFLOW_ID.test(workflowId) && ((await getMediaJob(workflowId))?.status === "running" || isBrandBusy(workflowId))) { res.status(409).json({ error: "Brand & Media está em execução. Aguarda antes de alterar os inputs." }); return; }
      const product = (await this.products()).find((item) => item.id === workflowId);
      if (!product?.approved) { res.status(403).json({ error: "O produto não está aprovado pelo coach. Atualiza a lista." }); return; }
      // Saved parameters start the download by themselves (when automation is enabled).
      try {
        const inputs = validateInputs(req.body);
        if (inputs.storeId) {
          await resolveStore({ storeId: inputs.storeId, currency: inputs.currency });
          const link = await readCortexLink(product.id);
          if (link?.productId) await assertProductStoreChange(link.productId, inputs.storeId);
        }
        res.json(await saveInputs(this.settings.dataDir, product.id, inputs, product.name));
        fireHook("afterInputsSaved", product.id, product.name);
      }
      catch (error) { res.status(400).json({ error: (error as Error).message }); }
    } catch (error) { next(error); }
  };

  getCompetitorsUrls = async (_req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const competitorsUrls = await getCompetitorsUrls();
      res.json({ competitorsUrls });
    } catch (error) {
      next(error);
    }
  };

  receiveCandidates = async (req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const payload = validateCandidatePayload(req.body);
      // The hash identifies the payload as received; images are copied afterwards.
      const hash = payloadHash(payload);
      const result = await ingestProductResearchCandidates(await cacheCandidateImages(payload, productResearchImageStore), hash);
      res.status(200).json(result);
    } catch (error) {
      const typed = error as Error & { code?: string };
      if (typed.code === "RUN_ID_CONFLICT") { res.status(409).json({ error: typed.message }); return; }
      if (typed.message.includes("deve") || typed.message.includes("obrigatório") || typed.message.includes("inválido") || typed.message.includes("products")) { res.status(400).json({ error: typed.message }); return; }
      next(error);
    }
  };

  listCandidates = async (req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const sort = String(req.query.sort ?? "recent");
      if (!(["recent", "reach_asc", "reach_desc"] as string[]).includes(sort)) { res.status(400).json({ error: "Ordenação inválida." }); return; }
      const date = req.query.date === undefined ? undefined : String(req.query.date);
      if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) { res.status(400).json({ error: "Data inválida." }); return; }
      res.json({ candidates: await getProductResearchCandidates(sort as "recent" | "reach_asc" | "reach_desc", date) });
    } catch (error) { next(error); }
  };

  sendToCoach = async (req: ControllerRequest, res: Response, next: NextFunction) => {
    try {
      const ids: unknown = req.body?.candidateIds;
      if (!Array.isArray(ids) || !ids.length || ids.length>50 || ids.some(id=>typeof id!=="string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))) {
        res.status(400).json({error:"Seleciona entre 1 e 50 produtos válidos."}); return;
      }
      const candidates = await getCoachCandidates([...new Set(ids as string[])]);
      res.json(await sendToCoach(candidates));
    } catch(error) { next(error); }
  };
}
