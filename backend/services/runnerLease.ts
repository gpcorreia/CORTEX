/**
 * AI work runs inside one Node process (the server, or a CLI/test driver). Other
 * processes that read the same state must not declare that work "interrupted"
 * merely because it is absent from *their* in-memory queue: they first check
 * whether the owning process is still alive.
 */
export interface RunnerLease {
  runnerPid?: number;
}
const running = new Set(["queued", "running", "generating_names", "preparing", "adapting"]);

/** Stamp the current process as owner while a state is in a running status. */
export function stampRunner(state: RunnerLease & { status: string }) {
  if (running.has(state.status)) state.runnerPid = process.pid;
  else delete state.runnerPid;
}

/** True when another, still-alive process owns this running state. */
export function ownedByOtherLiveProcess(state: RunnerLease) {
  const pid = state.runnerPid;
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
