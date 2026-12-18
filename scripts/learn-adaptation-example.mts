// Condense an approved visual-adaptation.json into a reusable example for the
// planner (same logic the server runs on approval: recordApprovedAdaptation).
// Usage: npx tsx scripts/learn-adaptation-example.mts <plan.json> <out.json> [lessons.json]
// lessons.json: [{"page":"content","text":"..."}] observed when reviewing the result.
import { readFile, writeFile } from "node:fs/promises";
import { learnAdaptationExample } from "../backend/services/visualPlanner.js";
const [input, output, lessonsFile] = process.argv.slice(2);
const lessons = lessonsFile ? JSON.parse(await readFile(lessonsFile, "utf8")) : [];
const example = learnAdaptationExample(JSON.parse(await readFile(input, "utf8")), lessons);
await writeFile(output, JSON.stringify(example, null, 2) + "\n");
console.log(output, example.operations.length, "operations,", Object.keys(example.components).length, "components");
