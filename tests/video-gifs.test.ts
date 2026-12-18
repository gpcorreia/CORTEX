import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { videosToGifs } from "../backend/services/visualComposition.js";

test("competitor videos show their GIF in the video's frame; the Brand & Media edit wins; no GIF keeps the video", () => {
  const d = parseHTML(`<html><body><main>
    <video class="card-video" data-visual-node="a-v1" aria-label="Headrest attempt" preload="none"></video>
    <video data-visual-node="a-v2" poster="x.jpg"></video>
    <video data-visual-node="a-v3"></video>
  </main></body></html>`).document;
  const main = d.querySelector("main")!;
  const node = (id: string, w: number, h: number, style: Record<string, string> = {}) => ({ id: "a-" + id, rect: { width: w, height: h }, style }) as any;
  videosToGifs(
    main,
    {
      occurrences: [
        { node: "a-v1", kind: "video", url: "https://videos.funnelish.com/84651/1789475936-head.mp4#t=0.1" },
        { node: "a-v2", kind: "video", url: "https://videos.funnelish.com/9028/1737466432-missing.mp4" },
        { node: "a-v3", kind: "video", url: "https://videos.funnelish.com/9028/edited.mp4?v=2" },
      ] as any,
      nodes: [node("v1", 548, 548, { "border-radius": "8px", "object-fit": "cover" }), node("v3", 320, 180)],
    },
    {
      videoGifs: {
        "//videos.funnelish.com/84651/1789475936-head.mp4": "content/copy/content-f88b.gif",
        "//videos.funnelish.com/9028/edited.mp4": "content/copy/content-raw.gif",
      },
      assetOverrides: { "//videos.funnelish.com/9028/edited.mp4": "content/generator/content-edit-r1.gif" },
    },
  );
  const first = main.querySelector('[data-visual-node="a-v1"]')!;
  assert.equal(first.tagName, "IMG");
  assert.equal(first.getAttribute("src"), "project:content/copy/content-f88b.gif");
  assert.equal(first.getAttribute("class"), "card-video");
  assert.equal(first.getAttribute("alt"), "Headrest attempt");
  assert.match(first.getAttribute("style")!, /aspect-ratio:548 \/ 548/);
  assert.match(first.getAttribute("style")!, /border-radius:8px/);
  // Without a converted GIF the video (and its poster) stays.
  assert.equal(main.querySelector('[data-visual-node="a-v2"]')!.tagName, "VIDEO");
  // The Brand & Media edit of a GIF wins over the raw conversion.
  assert.equal(main.querySelector('[data-visual-node="a-v3"]')!.getAttribute("src"), "project:content/generator/content-edit-r1.gif");
});
