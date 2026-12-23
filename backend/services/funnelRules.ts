import { readFile } from "node:fs/promises";
import path from "node:path";

export const FUNNEL_RULES_FILE = "funnelish-library/LICOES.md";
type Phase = "reading" | "composition" | "review";

/** Use the active rules for this phase, excluding the product history. */
export async function readFunnelRules(root: string, phase: Phase) {
  const document = await readFile(path.join(root, FUNNEL_RULES_FILE), "utf8");
  return ["shared", phase].map(section => {
    const open = "<!-- funnel-rules:" + section + " -->";
    const close = "<!-- /funnel-rules:" + section + " -->";
    const start = document.indexOf(open);
    const end = document.indexOf(close, start + open.length);
    const rules = start >= 0 && end >= 0 ? document.slice(start + open.length, end).trim() : "";
    if (!rules || document.indexOf(open, start + open.length) !== -1)
      throw Error('Bloco de regras "' + section + '" em falta, vazio ou duplicado em ' + FUNNEL_RULES_FILE + ".");
    return rules;
  }).join("\n\n");
}
