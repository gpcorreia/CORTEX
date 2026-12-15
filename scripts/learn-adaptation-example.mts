// Condense an approved visual-adaptation.json into a reusable example for the
// planner: which component each competitor region became and what each field
// held (truncated). Usage: npx tsx scripts/learn-adaptation-example.mts <plan.json> <out.json>
import { readFile, writeFile } from "node:fs/promises";
const [input, output] = process.argv.slice(2);
const plan = JSON.parse(await readFile(input, "utf8"));
const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&#160;|&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const components: Record<string, any> = {};
for (const ref of Object.values(plan.references || {}) as any[])
  for (const [name, value] of Object.entries(ref.components || {}) as any[])
    components[name] = {
      fields: Object.fromEntries(Object.entries(value.fields || {}).map(([k, v]) => [k, plain(String(v)).slice(0, 110)])),
      images: Object.keys(value.images || {}),
    };
const operations = Object.entries(plan.pages).flatMap(([page, p]: any) =>
  p.operations.map((o: any) => ({ page, kind: o.kind, component: o.component || "", regions: (o.nodes?.desktop || []).length, reason: o.reason })));
await writeFile(output, JSON.stringify({ product: plan.productName, locale: plan.locale, operations, components }, null, 2) + "\n");
console.log(output, operations.length, "operations,", Object.keys(components).length, "components");
