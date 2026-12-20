import type { RequestHandler } from "express";
import path from "node:path";
import { readFile } from "node:fs/promises";
import {
  listWorkflows,
  workflowView,
  startWorkflow,
  validateWorkflowMedia,
} from "../services/workflowMonitor.js";
import {
  approveBrand,
  prepareBrand,
  chooseBrandName,
  reviewBrandDraft,
  saveCustomBrandName,
  createBrandFromChosenName,
  resetBranding,
  safeFile,
} from "../services/branding.js";
import type { Product } from "../services/research.js";
import { startFunnelSetup, loginFunnelish } from "../services/funnelSetup.js";
import {readPipeline,syncPipeline,lifecycleFor,setWorkflowLifecycle} from '../services/workflowPipeline.js';
import {archiveProject,restoreProject} from '../services/projectArchive.js';

type Handler = (id: string) => Promise<unknown>;

export function workflowIdGuard(): RequestHandler {
  return (req, res, next) => {
    if (!/^[a-f0-9]{24}$/.test(String(req.params.id))) {
      res.status(400).json({ error: "Identificador inválido." });
      return;
    }
    next();
  };
}

export function createMonitorController(provider: () => Promise<Product[]>) {
  const refresh =
    (task: Handler, status = 202): RequestHandler<any> =>
    async (req, res) => {
      try {
        await task(req.params.id);
        res.status(status).json(await workflowView(req.params.id));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    };

  return {
    sync: (async (_req,res,next)=>{try{res.json(await syncPipeline(provider));}catch(error){next(error);}}) as RequestHandler<any>,
    lifecycle: (async(req,res,next)=>{try{
      if(typeof req.body?.active!=='boolean'){res.status(400).json({error:'Indica se o workflow deve ficar ativo.'});return;}
      const state=await readPipeline();
      if(!state.products.some(p=>p.id===req.params.id)&&!state.projects[req.params.id]&&!await workflowView(req.params.id)){res.status(404).json({error:'Workflow não encontrado.'});return;}
      const view=await workflowView(req.params.id);
      if(!req.body.active&&['running','queued'].includes(view?.executionStatus??'')){res.status(409).json({error:'Aguarda pelo fim da operação em execução ou na fila antes de concluir.'});return;}
      // Finishing moves the product's folder to the archive (D:\CORTEX_ARCHIVE);
      // reactivating brings it back first. Either move fails before the state changes.
      if(!req.body.active){const archived=await archiveProject(req.params.id);res.json({...await setWorkflowLifecycle(req.params.id,false,undefined,archived?.archivedPath),warning:archived?.warning||''});return;}
      const restored=await restoreProject(req.params.id);
      res.json({...await setWorkflowLifecycle(req.params.id,true),warning:restored?.warning||''});
    }catch(error){next(error);}}) as RequestHandler<any>,
    list: (async (_req, res, next) => {
      try {
        const workflows = await listWorkflows();
        let state=await readPipeline();
        let syncError:string|undefined;
        if(!state.syncedAt)try{await syncPipeline(provider);state=await readPipeline();}catch(error){syncError=(error as Error).message;}
        const approved = state.products.filter(p => p.approved);
        const names=new Set(workflows.map(w=>w.productName.trim().toLowerCase()));
        for (const p of approved) if (!workflows.some(w => w.id === p.id)&&!names.has(p.name.trim().toLowerCase())) {
          const lifecycle=lifecycleFor(state,p.id,p);
          workflows.push({ id: p.id, productName: p.name, status: lifecycle?.active===false?'completed':"ready",active:lifecycle?.active!==false,lifecycle,progress: 0, currentStep: "Parâmetros",description:'Aprovado pelo coach. Preenche os parâmetros para começar.',stages:[],locale: "",createBrand:false,executionStatus:'ready',projectPath:null, updatedAt: state.syncedAt??'' });
          names.add(p.name.trim().toLowerCase());
        }
        for(const [id,p] of Object.entries(state.projects))if(!workflows.some(w=>w.id===id)){
          const lifecycle=lifecycleFor(state,id);
          workflows.push({id,productName:p.name,status:lifecycle?.active===false?'completed':'needs_attention',active:lifecycle?.active!==false,lifecycle,progress:0,currentStep:'Recuperar parâmetros',description:'Projeto existente preservado. Faltam os parâmetros originais no monitor.',stages:[],locale:p.locale,createBrand:false,executionStatus:'needs_attention',projectPath:p.projectPath,updatedAt:lifecycle?.updatedAt??''});
        }
        res.json({ workflows, syncedAt:state.syncedAt,syncError });
      } catch (error) {
        next(error);
      }
    }) as RequestHandler<any>,
    get: (async (req, res, next) => {
      try {
        const view = await workflowView(req.params.id);
        if (!view) {
          const state=await readPipeline();
          const project=state.projects[req.params.id];
          const product = state.products.find(p => p.id === req.params.id && p.approved)??(!project?(await provider()).find(p=>p.id===req.params.id&&p.approved):undefined);
          if (product||project) { res.json({ id: req.params.id, productName: product?.name??project!.name,projectPath:project?.projectPath,projectOnly:!!project&&!product,parametersPending: true,active:lifecycleFor(state,req.params.id,product)?.active!==false }); return; }
          res.status(404).json({ error: "Workflow não encontrado." });
          return;
        }
        res.json(view);
      } catch (error) {
        next(error);
      }
    }) as RequestHandler<any>,
    start: (async (req, res) => {
      try {
        const product = (await provider()).find(
          (item) => item.id === req.params.id,
        );
        if (!product?.approved) {
          res.status(403).json({
            error: "O produto precisa de aprovação do coach.",
          });
          return;
        }
        res
          .status(202)
          .json(await startWorkflow(req.params.id, product.name));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    validateMedia: (async (req, res) => {
      try {
        res.status(202).json(
          await validateWorkflowMedia(
            req.params.id,
            undefined,
            undefined,
            req.body?.brandName,
          ),
        );
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    retryBranding: refresh((id) => prepareBrand(id)),
    resetBranding: refresh((id) => resetBranding(id), 200),
    saveCustomBrandName: (async (req, res) => {
      try {
        await saveCustomBrandName(req.params.id, req.body?.brandName);
        res.json(await workflowView(req.params.id));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    createBrand: (async (req, res) => {
      try {
        await createBrandFromChosenName(
          req.params.id,
          undefined,
          undefined,
          req.body?.quantities,
        );
        res.status(202).json(await workflowView(req.params.id));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    chooseBrandName: (async (req, res) => {
      try {
        await chooseBrandName(req.params.id, req.body?.optionId);
        res.status(202).json(await workflowView(req.params.id));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    regenerateNames: refresh((id) =>
      prepareBrand(id, undefined, undefined, true),
    ),
    approveBrand: (async (req, res) => {
      try {
        await approveBrand(req.params.id, req.body?.quantities);
        res.status(202).json(await workflowView(req.params.id));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    reviewDraft: refresh((id) => reviewBrandDraft(id), 200),
    retryAdaptations: (async (req, res) => {
      try {
        const view = await workflowView(req.params.id);
        await approveBrand(
          req.params.id,
          view?.brand?.bundleQuantities,
          undefined,
          undefined,
          true,
        );
        res.status(202).json(await workflowView(req.params.id));
      } catch (error) {
        res.status(409).json({ error: (error as Error).message });
      }
    }) as RequestHandler<any>,
    startFunnel: refresh((id) => startFunnelSetup(id)),
    loginFunnelish: refresh((id) => loginFunnelish(id)),
    artifact: (async (req, res) => {
      try {
        const view = await workflowView(req.params.id);
        if (!view?.projectPath || !view.brand)
          throw Error("Artefacto indisponível.");
        const file =
          req.params.kind === "logo"
            ? view.brand.logo
            : req.params.kind === "master"
              ? view.brand.master
              : view.brand.bundles.find(
                  (bundle) => `pack-${bundle.quantity}` === req.params.kind,
                )?.path;
        if (!file) throw Error("Artefacto indisponível.");
        const full = safeFile(view.projectPath, file);
        await readFile(full);
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
        );
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.sendFile(path.resolve(full));
      } catch {
        res.status(404).json({ error: "Artefacto indisponível." });
      }
    }) as RequestHandler<any>,
  };
}
