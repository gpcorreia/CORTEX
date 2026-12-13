import type { NextFunction, Request, Response } from "express";
import {
  createExpenseWithHistory,
  deactivateExpenseDefinition,
  getExpenseOverview,
  updateExpenseDefinition,
} from "../services/expense.services.js";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const cleanText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

function parseExpenseBody(body: Request["body"]) {
  const name = cleanText(body?.name);
  const provider = cleanText(body?.provider);
  const category = cleanText(body?.category);
  const firstChargeOn = cleanText(body?.date);
  const type = body?.type === "subscription" ? "subscription" : "one_time";
  const amount = Number(body?.amount_eur);
  const frequency = type === "subscription"
    ? body?.frequency === "yearly"
      ? "yearly"
      : "monthly"
    : null;

  if (
    !name || name.length > 100 || !category || category.length > 80 ||
    !Number.isFinite(amount) || amount < 0 || !isoDate.test(firstChargeOn)
  ) return null;

  return {
    name,
    category,
    expense_type: type,
    amount_eur: amount,
    frequency,
    first_charge_on: firstChargeOn,
    notes: provider ? `Fornecedor: ${provider}.` : null,
  } as const;
}

export async function handleExpenseCreation(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const input = parseExpenseBody(req.body);
    if (!input) {
      res.status(400).json({
        message: "Preenche corretamente os dados obrigatórios da despesa.",
      });
      return;
    }

    const expense = await createExpenseWithHistory({
      ...input,
      status: "active",
    });

    res.status(201).json({
      message: `Despesa ${input.name} criada com sucesso.`,
      expense,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleExpenseUpdate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const input = parseExpenseBody(req.body);
    if (!input) {
      res.status(400).json({ error: "Preenche corretamente os dados da despesa." });
      return;
    }
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const expense = await updateExpenseDefinition(id, input);
    res.status(200).json({ message: "Despesa atualizada com sucesso.", expense });
  } catch (error) {
    next(error);
  }
}

export async function handleExpenseDeactivation(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const date = cleanText(req.body?.date) || new Date().toISOString().slice(0, 10);
    if (!isoDate.test(date)) {
      res.status(400).json({ error: "Indica a data no formato YYYY-MM-DD." });
      return;
    }
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const expense = await deactivateExpenseDefinition(id, date);
    res.status(200).json({ message: "Subscrição desativada.", expense });
  } catch (error) {
    next(error);
  }
}

export async function handleGetAllExpenses(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const from = cleanText(req.query.from);
    const to = cleanText(req.query.to);
    if ((from && !isoDate.test(from)) || (to && !isoDate.test(to)) || (from && to && from > to)) {
      res.status(400).json({ error: "Indica um intervalo de datas válido." });
      return;
    }

    const overview = await getExpenseOverview({
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });

    res.status(200).json({
      message: "Despesas recuperadas com sucesso.",
      ...overview,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleExpenseTransactionSync(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const through = cleanText(req.body?.through) || new Date().toISOString().slice(0, 10);
    if (!isoDate.test(through)) {
      res.status(400).json({ error: "Indica through no formato YYYY-MM-DD." });
      return;
    }

    const overview = await getExpenseOverview({ through });
    res.status(200).json({
      message: `${overview.inserted} cobranças novas registadas.`,
      ...overview,
    });
  } catch (error) {
    next(error);
  }
}
