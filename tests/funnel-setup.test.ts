import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startFunnelSetup, getFunnelSetup, loginFunnelish, funnelSetupIdle, type FunnelSetupDeps } from "../backend/services/funnelSetup.js";
import { funnelName, cleanStepPath } from "../backend/services/funnelishFunnel.js";
import {FunnelishLoginRequiredError} from '../backend/services/funnelishBrowser.js';

const ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), "funnel-setup-"));
  const projectPath = path.join(root, "projects", "creme-nl-nl");
  await mkdir(projectPath, { recursive: true });
  const paths = { root, inputsDir: path.join(root, "data/inputs"), projectsDir: path.join(root, "projects"), stateDir: path.join(root, "data/workflows") } as any;
  const calls: string[] = [];
  let loggedIn = true, fail = false, verified = true;
  const approval = { fingerprint: "f", approvedAt: "t" };
  const session = { page: { screenshot: async () => undefined } } as any;
  const deps: FunnelSetupDeps = {
    open: async () => { calls.push("open"); return session; },
    close: async () => { calls.push("close"); },
    loggedIn: async () => loggedIn,
    waitForLogin: async () => { calls.push("wait-login"); loggedIn = true; return true; },
    configure: async (_s, target) => {
      calls.push("configure:" + target.name);
      if (fail) throw Error("Botão 'Duplicate funnel' não encontrado.");
      return { funnelId: "42", name: target.name, url: "https://www.louvidian.com/" + target.path, domain: "www.louvidian.com", path: target.path, templateFunnelId: "1300866", duplicatedAt: "t", configuredAt: "t" };
    },
    cleanSteps: async () => { calls.push("clean"); return [{ id: "1", name: "Advertorial", path: "advertorial" }]; },
    target: async () => ({ projectPath, target: { name: "NL - Creme - 17/12", path: "creme" } }),
    approved: async () => approval,
    savePages: async (_s, input) => {
      calls.push("save:" + input.funnelId);
      input.log("Advertorial: gravada (revisão R1).");
      const record = {
        funnelId: input.funnelId, approved: { ...approval, competitor: 1 }, assets: {},
        pages: { "advertorial:1": { name: "Advertorial", revision: "R1", editorUrl: "e", previewUrl: "p", verification: { ok: verified, checks: {}, at: "t", screenshots: [] } } },
        completedAt: verified ? "t" : null, updatedAt: "t",
      } as any;
      await writeFile(path.join(projectPath, "funil", "funnelish-save.json"), JSON.stringify(record));
      return record;
    },
  };
  return { paths, deps, calls, projectPath, approval, setLogin: (v: boolean) => (loggedIn = v), setFail: (v: boolean) => (fail = v), setVerified: (v: boolean) => (verified = v) };
}

test("funnel name uses market, brand and the next day; step paths lose duplication numbers", () => {
  assert.equal(funnelName("nl-NL", "Kalmera", new Date(2026, 11, 16, 1)), "NL - Kalmera - 17/12");
  assert.equal(funnelName("nl-NL", "Kalmera", new Date(2026, 11, 31)), "NL - Kalmera - 01/01");
  assert.equal(cleanStepPath("thank-you-page1-1782411752924892-1796731171286737-1797381439548816"), "thank-you-page1");
  assert.equal(cleanStepPath("Upsell-Checkout-1-1796731171272969-1797381439531698"), "Upsell-Checkout-1");
});

test("section 5 runs to the end by itself and records the funnel", async () => {
  const t = await setup();
  const started = await startFunnelSetup(ID, t.paths, t.deps);
  assert.equal(started?.status, "queued");
  await funnelSetupIdle();
  const state = await getFunnelSetup(ID, t.paths);
  assert.equal(state?.status, "completed");
  assert.deepEqual(t.calls, ["open", "configure:NL - Creme - 17/12", "clean", "save:42", "close"]);
  assert.equal(state?.saved?.pages[0].revision, "R1");
  assert.match(state!.message, /gravadas e verificadas/);
  const record = JSON.parse(await readFile(path.join(t.projectPath, "funil", "funnelish.json"), "utf8"));
  assert.equal(record.funnelId, "42");
  assert.ok(record.stepsCleanedAt);
  // Already done: a new start does not open Funnelish again.
  t.calls.length = 0;
  assert.equal((await startFunnelSetup(ID, t.paths, t.deps))?.status, "completed");
  await funnelSetupIdle();
  assert.deepEqual(t.calls, []);
  // A new approval of the site in section 4 saves the pages again (no new duplication).
  t.approval.approvedAt = "t2";
  assert.equal((await startFunnelSetup(ID, t.paths, t.deps))?.status, "queued");
  await funnelSetupIdle();
  assert.deepEqual(t.calls, ["open", "save:42", "close"]);
  assert.equal((await getFunnelSetup(ID, t.paths))?.status, "completed");
});

test("expired login stops for the user and the login resumes the setup", async () => {
  const t = await setup();
  t.setLogin(false);
  await startFunnelSetup(ID, t.paths, t.deps);
  await funnelSetupIdle();
  assert.equal((await getFunnelSetup(ID, t.paths))?.status, "needs_login");
  assert.ok(!t.calls.some((c) => c.startsWith("configure")));
  await loginFunnelish(ID, t.paths, t.deps);
  await funnelSetupIdle();
  assert.equal((await getFunnelSetup(ID, t.paths))?.status, "completed");
});

test('a session that expires during navigation requests login instead of a generic click failure',async()=>{
 const t=await setup();t.deps.configure=async()=>{throw new FunnelishLoginRequiredError();};
 await startFunnelSetup(ID,t.paths,t.deps);await funnelSetupIdle();
 assert.equal((await getFunnelSetup(ID,t.paths))?.status,'needs_login');
 assert.ok(!t.calls.some(c=>c.startsWith('save:')));
});

test("a failure stops with the reason and is not retried automatically", async () => {
  const t = await setup();
  t.setFail(true);
  await startFunnelSetup(ID, t.paths, t.deps);
  await funnelSetupIdle();
  const state = await getFunnelSetup(ID, t.paths);
  assert.equal(state?.status, "failed");
  assert.match(state!.message, /Duplicate funnel/);
  assert.equal(t.calls.filter((c) => c.startsWith("configure")).length, 1);
  // Retomar: the button starts it once more.
  t.setFail(false);
  await startFunnelSetup(ID, t.paths, t.deps);
  await funnelSetupIdle();
  assert.equal((await getFunnelSetup(ID, t.paths))?.status, "completed");
});

test("section 5 is not complete while a saved page fails verification", async () => {
  const t = await setup();
  t.setVerified(false);
  await startFunnelSetup(ID, t.paths, t.deps);
  await funnelSetupIdle();
  const state = await getFunnelSetup(ID, t.paths);
  assert.equal(state?.status, "failed");
  assert.match(state!.message, /verificação encontrou diferenças em: Advertorial/);
  // Resuming does not duplicate or configure again: only the save step runs.
  t.setVerified(true);
  t.calls.length = 0;
  await startFunnelSetup(ID, t.paths, t.deps);
  await funnelSetupIdle();
  assert.deepEqual(t.calls, ["open", "save:42", "close"]);
  assert.equal((await getFunnelSetup(ID, t.paths))?.status, "completed");
});

test("a start that cannot begin is recorded with its reason, for the Retomar button", async () => {
  const t = await setup();
  t.deps.target = async () => { throw Error("A versão aprovada ficou desatualizada; é necessária nova revisão."); };
  const state = await startFunnelSetup(ID, t.paths, t.deps);
  assert.equal(state?.status, "failed");
  assert.match(state!.message, /não começou: A versão aprovada ficou desatualizada/);
  assert.equal((await getFunnelSetup(ID, t.paths))?.status, "failed");
  assert.deepEqual(t.calls, []);
});

test("concurrent progress notifications cannot overwrite the completed state", async () => {
  const t = await setup();
  const savePages = t.deps.savePages;
  t.deps.savePages = async (session, input) => {
    for (let i = 0; i < 40; i++) input.log(`Progress ${i}`);
    return savePages(session, input);
  };
  await startFunnelSetup(ID, t.paths, t.deps);
  await funnelSetupIdle();
  const state = await getFunnelSetup(ID, t.paths);
  assert.equal(state?.status, "completed");
  assert.match(state!.message, /gravadas e verificadas/);
  const stored = JSON.parse(await readFile(path.join(t.paths.root, "data/funnels", ID + ".json"), "utf8"));
  assert.equal(stored.status, "completed");
});
