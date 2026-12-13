import type { NextFunction, Request, Response } from "express";
import {
  createRevenueGoal,
  getGoalOverview,
} from "../services/goal.services.js";

export async function handleGetGoals(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.status(200).json(await getGoalOverview());
  } catch (error) {
    next(error);
  }
}

export async function handleGoalCreation(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const targetEur = Number(req.body?.target_eur);
    if (!Number.isFinite(targetEur) || targetEur <= 0 || targetEur > 100_000_000) {
      res.status(400).json({ error: "Indica um objetivo de revenue válido." });
      return;
    }
    const goal = await createRevenueGoal(Math.round(targetEur * 100) / 100);
    res.status(201).json({ message: "Objetivo criado com sucesso.", goal });
  } catch (error) {
    next(error);
  }
}
