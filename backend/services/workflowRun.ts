import { mkdir, appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite } from "./atomicWrite.js";

export type WorkflowSession = "parameters" | "download" | "branding-media" | "translation" | "finish" | "ads";

function safeSession(session: WorkflowSession) {
  return session;
}

export async function runDirectory(project: string) {
  const directory = path.join(project, "run");
  await mkdir(directory, { recursive: true });
  return directory;
}

export async function writeRunParameters(project: string, value: unknown) {
  const directory = await runDirectory(project);
  await atomicWrite(path.join(directory, "parameters.json"), JSON.stringify(value, null, 2) + "\n");
}

export async function logWorkflowEvent(
  project: string,
  session: WorkflowSession,
  event: "started" | "progress" | "completed" | "failed" | "recovery-needed" | "recovered",
  message: string,
  details?: Record<string, unknown>,
) {
  const directory = await runDirectory(project);
  const entry = {
    at: new Date().toISOString(),
    session: safeSession(session),
    event,
    message: message.slice(0, 1000),
    ...(details ? { details } : {}),
  };
  await appendFile(path.join(directory, `${safeSession(session)}.jsonl`), JSON.stringify(entry) + "\n");
}

export async function readWorkflowLog(project: string, session: WorkflowSession) {
  try { return await readFile(path.join(project, "run", `${safeSession(session)}.jsonl`), "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return ""; throw error; }
}
