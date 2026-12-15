// Condense an approved visual-adaptation.json into a reusable example for the
// planner: which component each competitor region became and what each field
// held (truncated). Usage: npx tsx scripts/learn-adaptation-example.mts <plan.json> <out.json> [lessons.json]
// lessons.json: [{"page":"content","text":"..."}] observed when reviewing the result.
import { readFile, writeFile } from "node:fs/promises";
const [input, output, lessonsFile] = process.argv.slice(2);
const lessons = lessonsFile ? JSON.parse(await readFile(lessonsFile, "utf8")) : [];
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
const sourceBound = Object.values(plan.pages).flatMap((p: any) => p.operations).filter((o: any) => o.sourceFields).map((o: any) => o.component);
await writeFile(output, JSON.stringify({ product: plan.productName, locale: plan.locale, operations, components, ...(sourceBound.length ? { sourceBound } : {}), lessons }, null, 2) + "\n");
console.log(output, operations.length, "operations,", Object.keys(components).length, "components");
