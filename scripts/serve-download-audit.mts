import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
const root = path.resolve(
  process.argv[2] || "tmp/download-audit-liviara-final",
);
const port = Number(process.argv[3] || 1005);
const server = createServer(async (req, res) => {
  try {
    if (req.url === "/") {
      const links = [];
      for (const page of ["advertorial", "content"]) {
        const latest = JSON.parse(
          await readFile(path.join(root, page + "-latest.json"), "utf8"),
        );
        const revision = path.basename(latest.directory);
        const manifest=JSON.parse(await readFile(path.join(latest.directory,'manifest.json'),'utf8'));
        for (const view of ["desktop", "mobile"])
          links.push(
            `<li>${page} ${view}: <a href="/${page}/${revision}/${view}/preview.html">Preview</a> · <a href="/${page}/${revision}/${view}/side-by-side.png">Comparação</a> · <a href="/${page}/${revision}/${view}/diff.png">Diferenças</a></li>`,
          );
        for(const [view,data] of Object.entries(manifest.views) as [string,any][])
          for(const state of data.states??[])if(state.name)links.push(`<li>${page} ${view} ${state.name}: <a href="/${page}/${revision}/${view}/${state.name}/preview.html">Estado editorial</a> · <a href="/${page}/${revision}/${view}/${state.name}/side-by-side.png">Comparação</a></li>`);
      }
      res.setHeader("content-type", "text/html");
      res.end(
        '<!doctype html><meta charset="utf-8"><title>Auditoria Download</title><h1>Original capturado — revisão isolada</h1><ul>' +
          links.join("") +
          "</ul>",
      );
      return;
    }
    const relative = decodeURIComponent((req.url || "").slice(1).split("?")[0]);
    if (
      !/^(advertorial|content)\/[a-zA-Z0-9T_.-]+\/(?:resources\/[a-f0-9]+\.[a-z0-9]+|(?:desktop|mobile)\/(?:state-\d+\/)?(?:preview\.html|original\.png|local\.png|diff\.png|side-by-side\.png|comparison\.json))$/.test(
        relative,
      )
    ) {
      res.writeHead(404).end();
      return;
    }
    const data = await readFile(path.join(root, relative)),
      ext = path.extname(relative);
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; form-action 'none'; sandbox allow-same-origin",
    );
    res.setHeader(
      "content-type",
      ext === ".html"
        ? "text/html"
        : ext === ".css"
          ? "text/css"
          : ext === ".json"
            ? "application/json"
            : ext === ".woff2"
              ? "font/woff2"
              : ext === ".woff"
                ? "font/woff"
                : ext === ".svg"
                  ? "image/svg+xml"
                  : "image/" + ext.slice(1),
    );
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(`Read-only review: http://127.0.0.1:${port}`),
);
