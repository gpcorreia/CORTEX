import { createCampaign, updateWorkflowCampaign } from "../repositories/campaign.repository.js";
import { insertWorkflowProduct, productResearchImageStore, updateWorkflowProduct } from "../repositories/product.repository.js";
import type { CortexRepository } from "./cortexSync.js";

/** The real Cortex tables (Supabase). Only the server's automation uses it; tests pass fakes. */
export const supabaseCortex: CortexRepository = {
  insertProduct: (fields, store) => insertWorkflowProduct(fields, store),
  updateProduct: (id, fields, store) => updateWorkflowProduct(id, fields, store),
  uploadImage: (objectPath, bytes, contentType) => productResearchImageStore.upload(objectPath, bytes, contentType),
  insertCampaign: async ({ productId, ...fields }) =>
    (await createCampaign({ productId, external_campaign_id: null, ...fields })).id,
  updateCampaign: (id, fields) => updateWorkflowCampaign(id, fields),
};
