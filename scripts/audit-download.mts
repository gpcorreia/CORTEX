import { captureOriginalSite } from "../backend/services/originalCapture.js";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(process.argv[2] || "tmp/download-audit-liviara");
await mkdir(root, { recursive: true });
const pages = process.argv[3]
  ? [["page", process.argv[3]]]
  : [
      ["advertorial", "https://www.mooinatuurlijk.com/a193-se-leak/z"],
      ["content", "https://www.mooinatuurlijk.com/a193-se-leak/sp"],
    ];
for (const [name, url] of pages) {
  const directory = path.join(
    root,
    name,
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  console.log("Capturing", name, url, directory);
  const result = await captureOriginalSite(url, { directory });
  console.log(
    JSON.stringify(
      {
        name,
        directory,
        status: result.report.status,
        limitations: result.report.limitations,
        views: result.report.views,
      },
      null,
      2,
    ),
  );
  if (result.capture)
    await writeFile(
      path.join(directory, "editorial-derived.json"),
      JSON.stringify(result.capture),
    );
  await writeFile(
    path.join(root, name + "-latest.json"),
    JSON.stringify({ directory, status: result.report.status }, null, 2),
  );
}
