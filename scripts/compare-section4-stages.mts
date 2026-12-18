import { parseHTML } from "linkedom";
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  editorialTypographyCss,
  editorialTypographyPolicy,localPoppinsFontCss,
} from "../backend/services/editorialTypography.js";
import {
  inspectVisual,
  settlePage,
  compareImages,
  normalizeNativeSelectPaint,
  progressiveScroll,
} from "../backend/services/originalCapture.js";
const root = path.resolve("tmp/section4-visual-integration"),
  run = process.argv[2] || "iteration-4-1200",
  stages = (
    process.argv[3] || "template,source,branding,translation,final"
  ).split(","),
  pages = (
    process.argv[4] ||
    "advertorial,content,checkout,upsell-thank-you,upsell-purchase,thank-you"
  ).split(",");
const jobs = stages.flatMap((stage) =>
  pages.flatMap((page) =>
    ["desktop", "mobile"].map((view) => ({ stage, page, view })),
  ),
);
let next = 0;
const report: any[] = [];
const b = await chromium.launch({ channel: "chrome" });
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
const geometry = (reference: any, local: any) => {
  const fontMap = new Map(
    [
      ...parseHTML(local.html).document.querySelectorAll("[data-font-aliases]"),
    ].flatMap((e) =>
      Object.entries(
        JSON.parse(e.getAttribute("data-font-aliases") || "{}"),
      ).map(([name, alias]) => [
        String(alias).toLowerCase(),
        name.toLowerCase(),
      ]),
    ),
  );
  const logicalFont = (value: string) =>
    (value || "")
      .split(",")
      .map((f) => {
        const key = f.trim().replace(/["']/g, "").toLowerCase();
        return fontMap.get(key) || key;
      })
      .join(",");
  const byText = new Map<string, any[]>();
  for (const n of local.nodes)
    if (
      n.rect.width > 0 &&
      n.rect.height > 0 &&
      ["P", "H1", "H2", "H3", "LI", "SUMMARY"].includes(n.tag)
    ) {
      const key = normalize(n.text);
      byText.set(key, [...(byText.get(key) || []), n]);
    }
  const rows: any[] = [];
  for (const n of reference.nodes)
    if (
      n.rect.width > 0 &&
      n.rect.height > 0 &&
      ["P", "H1", "H2", "H3", "LI", "SUMMARY"].includes(n.tag) &&
      n.text.length > 10
    ) {
      const candidates = byText.get(normalize(n.text));
      if (!candidates?.length) {
        rows.push({
          text: n.text.slice(0, 160),
          cause: "text/component changed or missing",
          reference: n.rect,
        });
        continue;
      }
      const match = candidates.sort(
          (a, b) =>
            Math.abs(a.rect.y - n.rect.y) * 10 +
            Math.abs(a.rect.x - n.rect.x) -
            (Math.abs(b.rect.y - n.rect.y) * 10 +
              Math.abs(b.rect.x - n.rect.x)),
        )[0],
        styleKeys = [
          "font-family",
          "font-size",
          "font-weight",
          "line-height",
          "text-align",
          "color",
          "padding",
          "margin",
        ];
      const styles = Object.fromEntries(
        styleKeys
          .filter((k) =>
            k === "font-family"
              ? logicalFont(n.style[k]) !== logicalFont(match.style[k])
              : n.style[k] !== match.style[k],
          )
          .map((k) => [k, [n.style[k], match.style[k]]]),
      );
      const delta = Object.fromEntries(
        ["x", "y", "width", "height"].map((k) => [
          k,
          Math.round((match.rect[k] - n.rect[k]) * 100) / 100,
        ]),
      );
      if (
        Object.values(delta).some((v) => Math.abs(v as number) > 1) ||
        Object.keys(styles).length
      )
        rows.push({
          text: n.text.slice(0, 160),
          node: match.id,
          reference: n.rect,
          local: match.rect,
          delta,
          styles,
        });
    }
  return rows;
};
try {
  await Promise.all(
    [0, 1].map(async () => {
      while (next < jobs.length) {
        const job = jobs[next++],
          { stage, page, view } = job,
          dir = path.join(root, "comparisons", run, stage, page, view);
        await mkdir(dir, { recursive: true });
        try {
          const existing = JSON.parse(
            await readFile(path.join(dir, "comparison.json"), "utf8"),
          );
          report.push(existing);
          console.log("Reusing", stage, page, view);
          continue;
        } catch {}
        const c = await b.newContext({
          viewport: {
            width: view === "desktop" ? 1200 : 390,
            height: view === "desktop" ? 1000 : 844,
          },
          deviceScaleFactor: 1,
          locale: "en-US",
          colorScheme: "light",
        });
        try {
          await c.route("**/translation/assets/*", async (route) => {
            const response = await route.fetch();
            const type = response.headers()["content-type"] || "";
            if (/image\/(gif|webp)/.test(type)) {
              const bytes = await response.body(),
                meta = await sharp(bytes).metadata();
              if ((meta.pages || 1) > 1) {
                await route.fulfill({
                  response,
                  body: await sharp(bytes, { pages: 1 }).png().toBuffer(),
                  headers: {
                    ...response.headers(),
                    "content-type": "image/png",
                  },
                });
                return;
              }
            }
            await route.fulfill({ response });
          });
          const p = await c.newPage(),
            failures: string[] = [];
          p.on("response", (r) => {
            if (r.status() >= 400) failures.push(r.url() + " " + r.status());
          });
          await p.goto(`http://127.0.0.1:1006/previews/${stage}/${page}.html`, {
            waitUntil: "load",
          });
          await progressiveScroll(p);
          const settled = await settlePage(p);
          await normalizeNativeSelectPaint(p);
          const snapshot = await inspectVisual(p);
          await p.screenshot({
            path: path.join(dir, "local.png"),
            fullPage: true,
            animations: "disabled",
          });
          await writeFile(
            path.join(dir, "snapshot.json"),
            JSON.stringify(snapshot),
          );
          const family =
            stage === "template" || !["advertorial", "content"].includes(page)
              ? "template"
              : stage === "source"
                ? "competitor"
                : "manual";
          const name =
              family +
              "-" +
              (page === "content" && family === "template"
                ? "sales-page"
                : page),
            pointer = JSON.parse(
              await readFile(path.join(root, name + "-1200.json"), "utf8"),
            );
          let reference = JSON.parse(
            await readFile(
              path.join(pointer.directory, view, "snapshot.json"),
              "utf8",
            ),
          );
          const rawReferenceFile = path.join(
            pointer.directory,
            view,
            "original.png",
          );
          let referenceFile = rawReferenceFile;
          let typographyProjection: unknown;
          if (family === "manual") {
            const targets =
              JSON.parse(
                await readFile(
                  path.join(root, "typography-reference-map.json"),
                  "utf8",
                ),
              )[page]?.[view] || {};
            const refPage = await c.newPage();
            try {
              await refPage.goto(
                "http://127.0.0.1:1006/" +
                  path.relative(root, pointer.directory).replaceAll("\\", "/") +
                  "/" +
                  view +
                  "/preview.html",
                { waitUntil: "load" },
              );
              await refPage.evaluate((targets) => {
                for (const [id, type] of Object.entries(targets)) {
                  document
                    .querySelector(`[data-visual-node="${id}"]`)
                    ?.setAttribute("data-editorial-type", String(type));
                }
              }, targets);
              await refPage.addStyleTag({ content: (await localPoppinsFontCss())+editorialTypographyCss });
              await progressiveScroll(refPage);
              await settlePage(refPage);
              reference = await inspectVisual(refPage);
              referenceFile = path.join(
                dir,
                "reference-approved-typography.png",
              );
              await refPage.screenshot({
                path: referenceFile,
                fullPage: true,
                animations: "disabled",
              });
              await writeFile(
                path.join(dir, "reference-approved-typography-snapshot.json"),
                JSON.stringify(reference),
              );
              typographyProjection = {
                ...editorialTypographyPolicy,
                reason:
                  "User-approved editorial typography; raw public screenshots preserved separately",
                targets: Object.keys(targets).length,
              };
            } finally {
              await refPage.close();
            }
            const rawDir = path.join(dir, "raw-reference");
            await mkdir(rawDir, { recursive: true });
            await compareImages(
              rawReferenceFile,
              path.join(dir, "local.png"),
              rawDir,
            );
          }
          const changes = geometry(reference, snapshot),
            diff = await compareImages(
              referenceFile,
              path.join(dir, "local.png"),
              dir,
            );
          const originalMeta = await sharp(referenceFile).metadata(),
            localMeta = await sharp(path.join(dir, "local.png")).metadata();
          const cropDir = path.join(dir, "sections");
          await mkdir(cropDir, { recursive: true });
          for (
            let y = 0, index = 0;
            y < Math.max(originalMeta.height!, localMeta.height!);
            y += 1000, index++
          ) {
            for (const [type, file, meta] of [
              ["reference", referenceFile, originalMeta],
              ["local", path.join(dir, "local.png"), localMeta],
            ] as const) {
              if (y >= meta.height!) continue;
              await sharp(file)
                .extract({
                  left: 0,
                  top: y,
                  width: meta.width!,
                  height: Math.min(1000, meta.height! - y),
                })
                .png()
                .toFile(path.join(cropDir, index + "-" + type + ".png"));
            }
          }
          const r = {
            ...job,
            reference: pointer.url,
            referenceDirectory: pointer.directory,
            typographyProjection,
            comparisonReferenceFile: referenceFile,
            animationPolicy:
              "CSS animations disabled; animated asset responses decoded as first frame only in the comparison browser; preview/original bytes unchanged",
            comparison:
              family === "template"
                ? "equivalent template"
                : "intentional adaptation: compare body geometry/components and document changes",
            height: [reference.height, snapshot.height],
            overflow: snapshot.overflow,
            settled,
            failures,
            geometry: changes,
            ...diff,
          };
          await writeFile(
            path.join(dir, "comparison.json"),
            JSON.stringify(r, null, 2),
          );
          report.push(r);
          await writeFile(
            path.join(root, "comparisons", run, "report.json"),
            JSON.stringify(report, null, 2),
          );
          console.log(
            JSON.stringify({
              stage,
              page,
              view,
              height: r.height,
              ratio: r.ratio,
              geometry: changes.length,
              failures: failures.length,
            }),
          );
        } finally {
          await c.close();
        }
      }
    }),
  );
} finally {
  await b.close();
}
