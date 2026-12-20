import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../backend/app.js";
import { config } from "../backend/config.js";

test("Product Research Health is publicly reachable and returns the stable agent payload", async () => {
  const app = createApp(config, async () => []);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/product-research/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 200 });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("Candidate POST reaches payload validation without auth or Origin; admin routes remain protected", async () => {
  const server = createApp(config, async () => []).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api/product-research`;
    // Invalid payloads exercise the real route/controller without writing to Supabase.
    for (const [suffix, headers] of [
      ["", { "Content-Type": "application/json" }],
      ["/", { "Content-Type": "application/json", Origin: "https://external-agent.example", Authorization: "Bearer unused" }],
    ] as const) {
      const response = await fetch(`${base}/candidates${suffix}`, { method: "POST", headers, body: "{}" });
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /runId/);
    }
    assert.equal((await fetch(`${base}/candidates`)).status, 401);
    assert.equal((await fetch(`${base}/send-to-coach`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(base).origin }, body: "{}",
    })).status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
