// Hands findings to a coding agent (pi) in a Rex split beside Vallow. The
// prompt tells the agent to fix them, leave a note, and re-run through the
// session socket, so Vallow itself proves whether the fix worked.
import { execFile } from "node:child_process"
import type { Finding } from "../core/types.ts"

export const DELEGATE_MODEL = "claude-bridge/claude-sonnet-5-5"

/** What fallow suggests for a finding, in one line, or "" when it has nothing. */
function suggestion(f: Finding): string {
  switch (f.type) {
    case "dead-code":
    case "clone":
    case "flag":
      return f.actions.map((a) => a.description).join("; ")
    case "complexity":
      return `reduce ${f.exceeded} (cyclomatic ${f.cyclomatic}, cognitive ${f.cognitive})`
    case "hotspot":
      return ""
    case "target":
      return f.recommendation
  }
}

function describe(f: Finding): string {
  const symbol = "symbol" in f && f.symbol ? ` \`${f.symbol}\`` : ""
  const copies = f.type === "clone" ? `, copies at ${f.instances.map((l) => `${l.path}:${l.line}`).join(", ")}` : ""
  const hint = suggestion(f)
  return `- ${f.id}: ${f.rule} at ${f.at.path}:${f.at.line}${symbol}${copies}${hint ? `. Suggested: ${hint}` : ""}`
}

export interface PromptInput {
  root: string
  sessionId: string
  delegationId: string
  findings: Finding[]
}

export function delegationPrompt(p: PromptInput): string {
  const one = p.findings.length === 1
  const ids = p.findings.map((f) => f.id)
  return [
    `Fix ${one ? "this Vallow finding" : `these ${p.findings.length} Vallow findings`} in ${p.root}:`,
    ...p.findings.map(describe),
    "",
    `First run \`vallow skill show\` and follow it. The user's Vallow is session ${p.sessionId}; pass that id to every \`vallow session\` command.`,
    `When you are done, leave one note per finding with what you changed: \`vallow session note add ${p.sessionId} --finding <id> --body "<what you changed>"\`.`,
    `Then run \`vallow session rerun ${p.sessionId} --delegation ${p.delegationId}\` and report which of ${ids.join(", ")} it lists as fixed.`,
    "Change only what the finding needs. Do not commit.",
  ].join("\n")
}

/** The command that opens the agent in a split right of `anchor`, starting in `root`. */
export function splitCommand(anchor: string, root: string, prompt: string): string[] {
  return [
    "rex", "split", "-b", anchor, "--split=right", "--cwd", root, "--focus=false",
    "--label", "pi: vallow", "--shell=none", "--json",
    "--", "pi", "--model", DELEGATE_MODEL, prompt,
  ]
}

/** Runs argv and returns its stdout; rejects with stderr on a non-zero exit. */
export type Runner = (argv: string[]) => Promise<string>

export const runCommand: Runner = (argv) =>
  new Promise((resolve, reject) => {
    const [file, ...args] = argv
    if (!file) return reject(new Error("empty command"))
    execFile(file, args, { timeout: 15_000 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim() || err.message))
      else resolve(stdout)
    })
  })

/** The new block's id from `rex split --json`, checked by hand. */
export function splitBlockId(stdout: string): string {
  let o: unknown
  try {
    o = JSON.parse(stdout)
  } catch {
    throw new Error("rex split: reply is not JSON")
  }
  const ids = typeof o === "object" && o !== null && "block_ids" in o ? o.block_ids : undefined
  const first = Array.isArray(ids) ? ids[0] : undefined
  if (typeof first !== "string") throw new Error("rex split: no block id in reply")
  return first
}

export type Launch = { pane: string } | { pane: null; prompt: string }

/**
 * Opens pi beside Vallow when Vallow runs in Rex (REX_BLOCK set). Outside
 * Rex it returns the prompt for the caller to print or copy.
 */
export async function launchAgent(root: string, prompt: string, env: NodeJS.ProcessEnv, run: Runner = runCommand): Promise<Launch> {
  const anchor = env["REX_BLOCK"]
  if (!anchor) return { pane: null, prompt }
  return { pane: splitBlockId(await run(splitCommand(anchor, root, prompt))) }
}
