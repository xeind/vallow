// Hands findings to a coding agent (pi) in a Rex split beside Vallow. The
// prompt tells the agent to fix them, leave a note, and re-run through the
// session socket, so Vallow itself proves whether the fix worked.
import { execFile } from "node:child_process"
import { basename } from "node:path"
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

/** Quotes a word for a POSIX shell when it needs it. */
function shellWord(w: string): string {
  return /^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replaceAll("'", `'\\''`)}'`
}

/**
 * The command that reaches this Vallow, for the prompt: `node /abs/src/main.ts`
 * under Node, the binary's own path when native. The agent's PATH may hold
 * another vallow (Go v1, an older install), so the prompt never relies on it.
 */
export function vallowCommand(execPath = process.execPath, argv = process.argv): string {
  const script = argv[1]
  const runtime = basename(execPath)
  if (script && (runtime === "node" || runtime.startsWith("node."))) return `${shellWord(execPath)} ${shellWord(script)}`
  return shellWord(execPath)
}

export interface PromptInput {
  /** How the agent runs this Vallow's CLI: see vallowCommand(). */
  command: string
  root: string
  sessionId: string
  delegationId: string
  findings: Finding[]
}

export function delegationPrompt(p: PromptInput): string {
  const one = p.findings.length === 1
  const ids = p.findings.map((f) => f.id)
  const v = p.command
  return [
    `Fix ${one ? "this Vallow finding" : `these ${p.findings.length} Vallow findings`} in ${p.root}:`,
    ...p.findings.map(describe),
    "",
    `Run Vallow's CLI as \`${v}\`, not a \`vallow\` on PATH, which may be another version.`,
    `First run \`${v} skill show\` and follow it; where it says \`vallow\`, use \`${v}\`. The user's Vallow is session ${p.sessionId}; pass that id to every \`session\` command.`,
    `When you are done, leave one note per finding with what you changed: \`${v} session note add ${p.sessionId} --finding <id> --body "<what you changed>"\`.`,
    `Then run \`${v} session rerun ${p.sessionId} --delegation ${p.delegationId}\` and report which of ${ids.join(", ")} it lists as fixed.`,
    "Change only what the finding needs. Do not commit.",
  ].join("\n")
}

/** Vallow's own minimum (src/ui/draw/view.ts MIN_COLUMNS × MIN_ROWS is 40×12); pi gets at least this much. */
const AGENT_MIN = { columns: 60, rows: 15 }

export interface TerminalSize {
  columns: number
  rows: number
}

export type Placement = "right" | "below" | "window"

/**
 * Where pi opens so both it and Vallow stay usable: a split halves Vallow's
 * pane, so split only when half is enough for pi; else a new Rex window.
 * Measured 2026-12-20: after pi split a shared window's Vallow pane, Vallow
 * was 22 columns wide and showed only "terminal too small".
 */
export function placement(size: TerminalSize): Placement {
  if (size.columns >= 2 * AGENT_MIN.columns) return "right"
  if (size.rows >= 2 * AGENT_MIN.rows && size.columns >= AGENT_MIN.columns) return "below"
  return "window"
}

/** The command that opens the agent beside Vallow's pane `anchor`, starting in `root`. */
export function openCommand(anchor: string, root: string, prompt: string, size: TerminalSize): string[] {
  const where = placement(size)
  // `-s` takes a block id too and picks the session holding it (measured: rex 1.0.1).
  const open = where === "window" ? ["rex", "run", "-s", anchor] : ["rex", "split", "-b", anchor, `--split=${where}`]
  return [
    ...open, "--cwd", root, "--focus=false", "--label", "pi: vallow", "--shell=none", "--json",
    "--", "pi", "--model", DELEGATE_MODEL, prompt,
  ]
}

/** Runs argv and returns its stdout; rejects with stderr on a non-zero exit. */
export type Runner = (argv: string[]) => Promise<string>

export const runCommand: Runner = (argv) =>
  new Promise((resolve, reject) => {
    const [file, ...args] = argv
    if (!file) return reject(new Error("empty command"))
    // `rex capture` prints the scrollback too, which can pass the 1 MiB default.
    execFile(file, args, { timeout: 15_000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim() || err.message))
      else resolve(stdout)
    })
  })

/** The new block's id from `rex split --json` or `rex run --json`, checked by hand. */
export function splitBlockId(stdout: string): string {
  let o: unknown
  try {
    o = JSON.parse(stdout)
  } catch {
    throw new Error("rex: reply is not JSON")
  }
  const ids = typeof o === "object" && o !== null && "block_ids" in o ? o.block_ids : undefined
  const first = Array.isArray(ids) ? ids[0] : undefined
  if (typeof first !== "string") throw new Error("rex: no block id in reply")
  return first
}

export type Launch = { pane: string } | { pane: null; prompt: string }

/** Vallow's terminal: the TUI and the session server share the process. */
export function terminalSize(): TerminalSize {
  return { columns: process.stdout.columns ?? 80, rows: process.stdout.rows ?? 24 }
}

/**
 * Opens pi beside Vallow when Vallow runs in Rex (REX_BLOCK set). Outside
 * Rex it returns the prompt for the caller to print or copy.
 */
export async function launchAgent(
  root: string,
  prompt: string,
  env: NodeJS.ProcessEnv,
  run: Runner = runCommand,
  size: TerminalSize = terminalSize(),
): Promise<Launch> {
  const anchor = env["REX_BLOCK"]
  if (!anchor) return { pane: null, prompt }
  return { pane: splitBlockId(await run(openCommand(anchor, root, prompt, size))) }
}
