import type { NextFunction, Request, Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { env } from "../configs/env.js";

function equalSecret(actual: string, expected: string) {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function requireProductResearchAgent(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  const configured = env.productResearchApiKey;
  if (!configured) {
    res.status(503).json({ error: "Product Research agent não está configurado." });
    return;
  }
  const header = _req.get("authorization") ?? "";
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() ?? "";
  if (!token || !equalSecret(token, configured)) {
    res.status(401).json({ error: "Credenciais do Product Research agent inválidas." });
    return;
  }
  next();
}
