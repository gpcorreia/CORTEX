import type { JobPaths } from "./mediaJobs.js";

/**
 * Automatic hand-offs between sections. Empty by default: only the real server
 * (backend/server.ts → enableWorkflowAutomation) fills them, so tests and scripts
 * never start downloads, AI calls or translations by themselves.
 */
export interface WorkflowHooks {
  /** Parameters saved (section 1): start the download. */
  afterInputsSaved?: (id: string, productName: string) => Promise<unknown>;
  /** Download finished and waiting for review (section 2): classify and continue. */
  afterDownload?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** Brand & Media finished every edit, or was skipped (section 3): start the translation. */
  afterMedia?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** A brand step failed (names, logo/master or the batch edit): retry it by itself. */
  brandFailed?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** The download failed (section 2): try it again by itself. */
  downloadFailed?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** The brand name was chosen (section 3): the Cortex product takes it.  */
  brandNamed?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** The Meta file of the Ads session was generated: the Cortex campaign is created or updated. */
  adsExported?: (id: string, paths: JobPaths) => Promise<unknown>;
  /** The text translation failed (section 4): resume it by itself (cached blocks are reused). */
  translationFailed?: (id: string, paths: JobPaths) => Promise<unknown>;
}

export const workflowHooks: WorkflowHooks = {};

/** Runs a hook outside the caller's flow: its failure never undoes the step that just finished. */
export function fireHook<A extends unknown[]>(
  name: keyof WorkflowHooks,
  ...args: A
) {
  const hook = workflowHooks[name] as ((...a: A) => Promise<unknown>) | undefined;
  if (!hook) return;
  setImmediate(() => {
    Promise.resolve()
      .then(() => hook(...args))
      .catch((error) =>
        console.error(`Automação (${name}) parou:`, (error as Error).message),
      );
  });
}
