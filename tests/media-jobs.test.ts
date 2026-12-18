import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, unlink, access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  startDownload,
  getMediaJob,
  approveMedia,
  type JobPaths,
  type MediaDependencies,
} from "../backend/services/mediaJobs.js";
import { saveInputs } from "../backend/services/inputs.js";
import { workspaceRoot } from "../backend/config.js";
import {
  downloadMedia,
  imageAllowed,
  imageFormat,
  mediaFormat,
} from "../backend/services/mediaCollector.js";
test("Three competitors collect six pages into one project, merging identical media and keeping provenance", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "multi-competitor-"));
  const paths: JobPaths = {
    root: workspaceRoot,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "state"),
    projectsDir: path.join(root, "projects"),
  };
  const visited: string[] = [];
  const deps: MediaDependencies = {
    discover: async (url) => {
      visited.push(url);
      return {
        title: "Soap",
        heading: "Soap",
        assets: [{ ...candidate, url: url + "/hero.gif" }],
      };
    },
    download: (project, page, candidates, progress) =>
      downloadMedia(
        project,
        page,
        candidates,
        progress,
        (async (url) =>
          new Response(
            Buffer.from(
              "GIF89a" +
                (String(url).includes("competitor1") ? String(url) : "shared"),
            ),
            { headers: { "content-type": "image/gif" } },
          )) as typeof fetch,
      ),
  };
  try {
    const competitors = [1, 2, 3].map((n) => ({
      advertorialUrl: `https://competitor${n}.com/article`,
      salesPageUrl: `https://competitor${n}.com/product`,
    }));
    await saveInputs(paths.inputsDir, id, {
      competitors,
      createBrand: false,
      productImage: null,
      locale: "nl-NL",
      currency: "EUR",
    });
    await startDownload(id, paths, deps, "Multi Soap");
    const job = await waitFor(paths);
    assert.equal(visited.length, 6);
    assert.equal(job.assets.length, 4);
    assert.equal(path.basename(job.projectPath!), "multi-soap-nl-nl");
    assert.ok(
      job.assets.every((a) => a.original.startsWith(a.page + "/copy/")),
    );
    const shared = job.assets.find(
      (a) => a.page === "advertorial" && a.competitor === 2,
    )!;
    assert.deepEqual(
      shared.sources?.map((s) => s.competitor),
      [2, 3],
    );
    assert.equal(job.usage, null);
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
});
const id = "a".repeat(24),
  bytes = Buffer.from("GIF89a-fixture"),
  candidate = {
    url: "https://example.com/large.gif",
    role: "section" as const,
    width: 800,
    height: 800,
  };
async function waitFor(paths: JobPaths) {
  for (let i = 0; i < 100; i++) {
    const job = await getMediaJob(id, paths);
    if (job?.status === "awaiting_review") return job;
    if (job?.status === "failed") throw Error(job.summary);
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error("Timeout");
}
test("Download skips an omitted advertorial and still collects the sales page", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "optional-advertorial-"));
  const paths: JobPaths = {
    root: workspaceRoot,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "state"),
    projectsDir: path.join(root, "projects"),
  };
  const visited: string[] = [];
  const deps: MediaDependencies = {
    discover: async (url) => {
      visited.push(url);
      return { title: "Seat pillow", heading: "Seat pillow", assets: [] };
    },
    download: async () => ({ assets: [], failures: [] }),
  };
  try {
    await saveInputs(paths.inputsDir, id, {
      competitors: [
        { advertorialUrl: null, salesPageUrl: "https://example.com/product" },
      ],
      createBrand: false,
      productImage: null,
      locale: "nl-NL",
      currency: "EUR",
    });
    await startDownload(id, paths, deps, "Seat pillow");
    await waitFor(paths);
    assert.deepEqual(visited, ["https://example.com/product"]);
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
});
test("Collector rejects scripts/small icons, accepts explicit video and deduplicates bytes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "collector-"));
  try {
    assert.equal(
      imageAllowed({ ...candidate, url: "https://example.com/a.js" }),
      false,
    );
    assert.equal(imageAllowed({ ...candidate, width: 24 }), false);
    assert.equal(
      imageAllowed({
        ...candidate,
        url: "https://example.com/movie.mp4",
        kind: "video",
      }),
      true,
    );
    assert.equal(imageFormat(Buffer.from("<html>")), null);
    assert.equal(
      mediaFormat(Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisommp42")])),
      "mp4",
    );
    const result = await downloadMedia(
      root,
      "content",
      [
        candidate,
        candidate,
        { ...candidate, url: "https://example.com/b.gif" },
      ],
      () => {},
      (async () =>
        new Response(bytes, {
          headers: { "content-type": "image/gif" },
        })) as typeof fetch,
    );
    assert.equal(result.assets.length, 1);
    assert.deepEqual(
      await readFile(path.join(root, result.assets[0].original)),
      bytes,
    );
  } finally {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }
});
test("Download uses no AI even with branding enabled; manual deletions are respected on OK", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "review-"));
  const paths: JobPaths = {
    root: workspaceRoot,
    inputsDir: path.join(root, "inputs"),
    stateDir: path.join(root, "state"),
    projectsDir: path.join(root, "projects"),
  };
  const deps: MediaDependencies = {
    discover: async () => ({
      title: "Soap",
      heading: "Soap",
      assets: [candidate],
    }),
    download: (project, page, candidates, progress) =>
      downloadMedia(
        project,
        page,
        candidates,
        progress,
        (async () =>
          new Response(bytes, {
            headers: { "content-type": "image/gif" },
          })) as typeof fetch,
      ),
  };
  try {
    await saveInputs(paths.inputsDir, id, {
      competitors: [
        {
          advertorialUrl: "https://example.com/a",
          salesPageUrl: "https://example.com/b",
        },
      ],
      createBrand: true,
      locale: "nl-NL",
      currency: "EUR",
      productImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG1sAAAAASUVORK5CYII=',
    });
    await startDownload(id, paths, deps, "Test Soap");
    const job = await waitFor(paths);
    assert.equal(path.basename(job.projectPath!), "test-soap-nl-nl");
    assert.equal(job.usage, null);
    for (const dir of [
      "brand",
      "ads/copy",
      "ads/generator",
      "advertorial/copy",
      "advertorial/generator",
      "content/copy",
      "content/generator",
    ])
      await access(path.join(job.projectPath!, dir));
    await assert.rejects(() => access(path.join(root, "tmp")));
    await unlink(path.join(job.projectPath!, job.assets[0].original));
    const approved = await approveMedia(id, paths);
    assert.equal(approved.status, "approved");
    assert.equal(approved.assets.length, 1);
    assert.equal(approved.assets[0].page, "content");
    assert.equal(approved.usage, null);
    assert.deepEqual(
      await readFile(path.join(job.projectPath!, approved.assets[0].original)),
      bytes,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
