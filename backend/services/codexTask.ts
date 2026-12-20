import { spawn } from "node:child_process";
import { findCodex, subscriptionEnvironment, cliStatus } from "./codexCli.js";
export interface TokenUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}
export async function codexTask(
  prompt: string,
  cwd: string,
  schema: string,
  writable: boolean,
  progress: (message: string) => void = () => {},
  images: string[] = [],
  timeoutMinutes = 10,
) {
  const timeoutMs = timeoutMinutes * 60 * 1000;
  const auth = await cliStatus();
  if (!auth.subscriptionReady) throw new Error(auth.message);
  const executable = await findCodex();
  return await new Promise<{ result: any; usage: TokenUsage | null }>(
    (resolve, reject) => {
      const child = spawn(
        executable,
        [
          "exec",
          "--json",
          "--skip-git-repo-check",
          "--ephemeral",
          "--sandbox",
          writable ? "workspace-write" : "read-only",
          "-c",
          'forced_login_method="chatgpt"',
          "-c",
          "sandbox_workspace_write.network_access=false",
          // Bound tool transcripts in worker history; preserve full prompts and schemas.
          "-c",
          "tool_output_token_limit=4000",
          "-c",
          'model_verbosity="low"',
          "--output-schema",
          schema,
          // Optional screenshots attached to the prompt (read-only evidence).
          ...images.map((image) => "--image=" + image),
          "-",
        ],
        {
          cwd,
          windowsHide: true,
          env: subscriptionEnvironment(),
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let buffer = "",
        last = "",
        reason = "",
        stderr = "",
        failed = false,
        usage: TokenUsage | null = null;
      let settled = false;
      const timeout = setTimeout(() => {
        settled = true;
        child.kill();
        reject(new Error(`A tarefa Codex excedeu o tempo limite de ${timeoutMinutes} minutos.`));
      }, timeoutMs);
      const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        action();
      };
      child.stdin.on("error", () => {});
      child.stdin.end(prompt);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (data) => {
        buffer += data.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          try {
            const event = JSON.parse(line);
            if (
              event.type === "item.completed" &&
              event.item?.type === "agent_message"
            ) {
              last = String(event.item.text);
              
            }
            if (event.type === "turn.completed" && event.usage) {
              usage = {
                inputTokens:
                  (usage?.inputTokens ?? 0) + event.usage.input_tokens,
                cachedInputTokens:
                  (usage?.cachedInputTokens ?? 0) +
                  (event.usage.cached_input_tokens ?? 0),
                outputTokens:
                  (usage?.outputTokens ?? 0) + event.usage.output_tokens,
              };
            }
            if (event.type === "turn.failed") {
              failed = true;
              reason = String(event.error?.message ?? reason);
            }
            if (event.type === "error" && event.message) reason = String(event.message);
          } catch {}
        }
      });
      // Keep only the tail: it carries the CLI's own error (limits, login) when it exits early.
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (data) => { stderr = (stderr + data).slice(-2000); });
      child.on("error", () => finish(() => reject(new Error("Não foi possível iniciar o processo Codex."))));
      child.on("close", (code, signal) => {
        if (buffer.trim()) {
          try {
            const event = JSON.parse(buffer);
            if (event.type === "item.completed" && event.item?.type === "agent_message")
              last = String(event.item.text);
          } catch { /* incomplete output is handled below */ }
        }
        if (failed || code !== 0) {
          const detail = (reason || stderr.trim().split("\n").filter(Boolean).pop() || "").slice(0, 400);
          finish(() => reject(new Error("Falhou a tarefa Codex (" + (signal ?? code) + ")." + (detail ? " " + detail : ""))));
          return;
        }
        try {
          finish(() => resolve({ result: JSON.parse(last), usage }));
        } catch {
          finish(() => reject(
            new Error(
              "O Codex terminou sem resultado. Não foi gasto processamento em novas tentativas.",
            ),
          ));
        }
      });
    },
  );
}
