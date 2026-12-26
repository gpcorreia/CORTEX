import { listStores } from "../repositories/store.repository.js";
import { Router } from "express";
import multer from "multer";
import type { config } from "../config.js";
import type { Product } from "../services/research.js";
import { ProductResearchController } from "../controllers/productResearch.controller.js";
import { CompetitorController } from "../controllers/competitor.controller.js";
import { getOrdersfromShopify } from "../controllers/orders.controller.js";
import { getCommerce } from "../controllers/commerce.controller.js";
import { handleCampaignCreation, handleCampaignDeactivation, handleCampaingDailyStatus } from "../controllers/campaign.controller.js";
import { getProducts, handleProductCreation } from "../controllers/product.controllers.js";
import { handleExpenseCreation, handleExpenseDeactivation, handleExpenseTransactionSync, handleExpenseUpdate, handleGetAllExpenses } from "../controllers/expense.controller.js";
import { handleSignup, handleLogin, handleLogout } from "../controllers/auth.controller.js";
import { protectAdmin } from "../middlewares/auth.middleware.js";
import { handleGetGoals, handleGoalCreation } from "../controllers/goal.controller.js";

// settings/provider stay in the signature because createApp supplies the same
// API-route factory dependencies used by the existing application routes.
export function apiRoutes(
  _settings: typeof config,
  _provider: () => Promise<Product[]>,
) {

  const router = Router();
  const upload = multer({ dest: "tmp/product-uploads" });
  const controller = new ProductResearchController(_settings, _provider);
  const competitorController = new CompetitorController(_provider);
 
  // User Authentication
  router.post("/signup", handleSignup);
  router.post("/login", handleLogin);
  router.post("/logout", handleLogout);

  // Public liveness endpoint for the external Product Research agent.
  // Keep the response deliberately stable so the agent can verify transport
  // without needing an admin session or depending on application internals.
  router.get("/product-research/health", (_req, res) => {
    res.status(200).json({ status: 200 });
  });

  router.get("/product-research/competitors-urls", controller.getCompetitorsUrls);
  // Public ingestion endpoint for the external AI; payload validation stays in the controller.
  router.post("/product-research/candidates", controller.receiveCandidates);

  router.use(protectAdmin);


  router.get("/status", controller.getStatus);
  router.get("/commerce", getCommerce);
  router.get("/stores", async (_req, res) => { res.json({ stores: await listStores() }); });
  router.get("/research", controller.getResearch);
  router.get("/competitors", competitorController.getCompetitors);
  router.get("/product-research/candidates", controller.listCandidates);
  router.post("/product-research/send-to-coach", controller.sendToCoach);
  router.get("/inputs/:id", controller.getInputs);
  router.post("/inputs/:id", controller.saveInputs);
  router.get("/shopify/orders", getOrdersfromShopify);

  // Products
  router.get("/products", getProducts);
  router.post("/products", upload.single("image"), handleProductCreation);

  // Campaigns
  router.post("/campaigns/create", handleCampaignCreation);
  router.patch("/campaigns/:id/deactivate", handleCampaignDeactivation);
  router.post("/campaigns/dailystatus", handleCampaingDailyStatus);
  
  // Expenses
  router.post("/expenses", handleExpenseCreation);
  router.patch("/expenses/:id", handleExpenseUpdate);
  router.patch("/expenses/:id/deactivate", handleExpenseDeactivation);
  router.get("/expenses", handleGetAllExpenses);
  router.post("/expenses/transactions/sync", handleExpenseTransactionSync);

  // Goals
  router.get("/goals", handleGetGoals);
  router.post("/goals", handleGoalCreation);


  // Product Research exclusions will be added as a separate authenticated
  // integration route once the agent payload and storage contract are defined.

  return router;
}
