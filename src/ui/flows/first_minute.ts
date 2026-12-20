// What the screen says when there is nothing to list: fallow missing, not a
// project, fallow failed, or a clean project. Each state names the next step
// as command ids, so ui draws the user's own keys for them.
import { existsSync } from "node:fs"
import { join } from "node:path"
import { isDegraded, type Session } from "../../core/types.ts"

export const INSTALL_FALLOW = "npm install -g fallow"

export type FirstScreenKind = "fallow-missing" | "no-project" | "failed" | "clean"

export interface FirstScreen {
  kind: FirstScreenKind
  title: string
  lines: string[]
  /** Command ids for the next step, most likely first. */
  next: string[]
}

export function hasPackageJson(root: string): boolean {
  return existsSync(join(root, "package.json"))
}

/**
 * The state to show instead of an empty list, or undefined when the run
 * found something, has not finished yet, or was degraded. A failed re-run over an
 * earlier result still says so, so the user knows the list is stale.
 */
export function firstScreen(s: Session, packageJson: boolean): FirstScreen | undefined {
  if (s.run.state === "failed") {
    const missing = /spawn (\S+) ENOENT/.exec(s.run.error)
    if (missing) {
      return {
        kind: "fallow-missing",
        title: `fallow not found at ${missing[1]}`,
        lines: [`Install it with ${INSTALL_FALLOW}, or pass its path with --fallow <path>.`],
        next: ["run.rerun", "app.quit"],
      }
    }
    return {
      kind: "failed",
      title: "fallow failed",
      lines: [s.run.error, s.result ? "The list below is from the last run that worked." : "Fix the cause, then run again."],
      next: ["run.rerun", "app.quit"],
    }
  }
  if (s.run.state !== "done" || !s.result || s.result.findings.length > 0) return undefined
  if (!packageJson) {
    return {
      kind: "no-project",
      title: "no package.json here",
      lines: [`${s.root} is not a JavaScript or TypeScript project, so fallow had nothing to check.`, "Start Vallow in a project folder, or pass --root <dir>."],
      next: ["app.quit"],
    }
  }
  // Findings may be missing; ui lists the warnings instead of calling it clean.
  if (isDegraded(s.result)) return undefined
  return {
    kind: "clean",
    title: "clean",
    lines: ["fallow found no dead code, duplicates or health issues."],
    next: ["watch.toggle", "run.rerun"],
  }
}
