import type { NextFunction, Request, Response } from "express";
import { competitorsFromProducts, type Product } from "../services/research.js";

export class CompetitorController {
  constructor(private readonly products: () => Promise<Product[]>) {}

  getCompetitors = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const competitors = competitorsFromProducts(await this.products());
      res.json(competitors.map(({ adsUrl }) => ({ link: adsUrl })));
    } catch (error) {
      next(error);
    }
  };
}
