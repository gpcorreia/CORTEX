import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

function localEnv(name: string): string {
  if (process.env[name] !== undefined) return process.env[name]!;
  try {
    return parseEnv(readFileSync(path.join(workspaceRoot, ".env"), "utf8"))[name] ?? "";
  } catch {
    return "";
  }
}

export const workspaceRoot = fileURLToPath(new URL("../", import.meta.url));
export const config = {
  host:
    process.env.HOST ??
    (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
  port: Number(localEnv("PORT") || 1000),
  maxConcurrentDownloads: Math.max(
    1,
    Math.min(8, Number(process.env.MAX_CONCURRENT_DOWNLOADS) || 4),
  ),
  dataDir: path.join(workspaceRoot, "data/inputs"),
  publicDir: path.join(workspaceRoot, "backend/public"),
  sheetUrl:
    "https://docs.google.com/spreadsheets/d/1J_hP-_yCvBONsKRhzpvHThImayse4InS8ZazRYV2upE/export?format=csv",
};
