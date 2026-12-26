import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { orderRevenueInEur } from "../backend/services/orderCurrency.js";

test("NOK revenue converts to EUR with a dated reference rate and reuses the saved rate", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "order-fx-")); let calls = 0;
  const request: typeof fetch = async input => {
    calls++; const url = new URL(String(input));
    assert.equal(url.pathname, "/v2/providers/ecb/rate/NOK/EUR");
    assert.equal(url.searchParams.get("date"), "2026-12-25");
    return Response.json({ date: "2026-12-24", base: "NOK", quote: "EUR", rate: 0.1 });
  };
  try {
    const converted = await orderRevenueInEur("1299", "NOK", "2026-12-25", request, dir);
    assert.equal(converted.revenue_eur, 129.9); assert.match(converted.notes!, /1299 NOK.*2026-12-24/);
    assert.equal((await orderRevenueInEur("500", "NOK", "2026-12-25", request, dir)).revenue_eur, 50);
    assert.deepEqual(await orderRevenueInEur("29.95", "EUR", "2026-12-25", request, dir), { revenue_eur: 29.95 });
    assert.equal(calls, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test("missing, future or wrong-currency rates never get stored as EUR revenue", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "order-fx-fail-"));
  try {
    for (const body of [{ date: "2026-12-26", base: "NOK", quote: "EUR", rate: 1 }, { date: "2026-12-24", base: "USD", quote: "EUR", rate: 1 }, { date: "2026-12-24", base: "NOK", quote: "EUR", rate: 0 }])
      await assert.rejects(orderRevenueInEur("100", "NOK", "2026-12-25", async () => Response.json(body), dir), /Câmbio.*inválido/);
    await assert.rejects(orderRevenueInEur("100", "NOK", "2026-12-25", async () => new Response(null, { status: 503 }), dir), /Não foi possível converter/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
