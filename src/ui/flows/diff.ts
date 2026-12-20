// What d runs: the branch's diff of one file against the audit base. Inside
// Rex, Hunk opens in a split beside Vallow; elsewhere git diff goes to $PAGER
// in Vallow's terminal.
import type { EditorLaunch } from "./editor.ts"

export interface DiffEnv {
  REX_BLOCK?: string | undefined
  PAGER?: string | undefined
}

export const DIFF_LABEL = "vallow-diff"

/** `path` is relative to `root`, where the command runs. Inside Rex, the split's --json reply names the new pane. */
export function diffLaunch(env: DiffEnv, root: string, base: string, path: string): EditorLaunch {
  if (env.REX_BLOCK) {
    return {
      argv: [
        "rex", "split", "-b", env.REX_BLOCK, "--split=right", "-c", root, "--label", DIFF_LABEL, "--json",
        "--", "hunk", "diff", base, "--", path,
      ],
      takesTerminal: false,
    }
  }
  // less without -R prints colour codes raw, and git's own pager setup (LESS=FRX)
  // quits at once on a short diff, which Vallow's redraw would then hide.
  const pager = !env.PAGER || env.PAGER === "less" ? "less -R" : env.PAGER
  return {
    argv: ["sh", "-c", `git --no-pager diff --color=always "$1" -- "$2" | ${pager}`, "sh", base, path],
    takesTerminal: true,
  }
}
