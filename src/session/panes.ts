// The user's own agents: coding agents already running in other panes of
// Vallow's Rex session. `A` in the TUI lists them and sends one of them the
// user's open comments, so the user keeps working with the agent they chose.
import { basename } from "node:path"
import { cliSentence, runCommand, type Runner } from "./delegate.ts"

export const AGENT_NAMES = ["pi", "claude", "codex", "agy", "opencode"] as const
export type AgentName = (typeof AGENT_NAMES)[number]

export interface AgentPane {
  block: string
  agent: AgentName
  label: string
  /** The agent's working directory; the picker lists panes in the project first. */
  cwd: string
  /**
   * What the agent last reported through Rex (OSC 7501), e.g. "working",
   * "blocked" or "done"; undefined when it reports nothing. A "working"
   * pane is someone's running session.
   */
  state?: string
  /** The agent's own title for its task, when it reports one. */
  title?: string
  /** Its input line: "empty", "draft" (unsent text the user typed) or "unknown" (not found on screen). */
  input: InputState
}

export type InputState = "empty" | "draft" | "unknown"

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function str(o: Record<string, unknown>, key: string): string {
  const v = o[key]
  return typeof v === "string" ? v : ""
}

/**
 * The agent a block's foreground process is, from `rex block call process`.
 * pi runs as node with argv0 "pi"; Claude Code's binary is named after its
 * version, so script, argv0 and the invoked path come before the name
 * (Rex's own order for labelling a process; measured 2026-12-21).
 */
export function agentOf(processReply: unknown): { agent: AgentName; cwd: string } | undefined {
  const fg = isObject(processReply) ? processReply["foreground"] : undefined
  if (!isObject(fg)) return undefined
  for (const key of ["script", "argv0", "invoked_path", "name", "path"]) {
    const word = basename(str(fg, key)).replace(/\.[cm]?js$/, "")
    const agent = AGENT_NAMES.find((a) => a === word)
    if (agent) return { agent, cwd: str(fg, "cwd") }
  }
  return undefined
}

/** The newest status from `rex block call program_status`. */
export function statusOf(reply: unknown): { state?: string; title?: string } {
  const records = isObject(reply) && Array.isArray(reply["records"]) ? reply["records"] : []
  let best: Record<string, unknown> | undefined
  for (const r of records) if (isObject(r) && (!best || str(r, "updated_at") > str(best, "updated_at"))) best = r
  if (!best) return {}
  const out: { state?: string; title?: string } = {}
  if (str(best, "state")) out.state = str(best, "state")
  if (str(best, "title")) out.title = str(best, "title")
  return out
}

/** A rule an agent draws around its input: a run of ─ or ━, or a box edge. */
function isRule(line: string): boolean {
  const t = line.trim()
  return /^[╭╰├┌└]/.test(t) || (/^[─━]/.test(t) && (t.match(/[─━]/g)?.length ?? 0) >= 10)
}

/**
 * The text in an agent's input box on a captured screen: "" when empty,
 * undefined when no box is found. pi and agy draw the input between two
 * full-width rules (measured 2026-12-21); Claude Code draws a box or rules
 * (inferred). Border bars and a leading prompt sign are not text. Pass
 * the screen through visibleText first, so a dim placeholder is not text.
 */
export function inputDraft(screen: string): string | undefined {
  const lines = screen.replace(/\s+$/, "").split("\n")
  const rules: number[] = []
  for (let i = lines.length - 1; i >= 0 && rules.length < 2; i--) if (isRule(lines[i] ?? "")) rules.push(i)
  const [bottom, top] = rules
  if (bottom === undefined || top === undefined) return undefined
  return lines
    .slice(top + 1, bottom)
    .map((l) => l.replace(/^\s*[│┃|]?\s*([>›❯]\s?)?/, "").replace(/\s*[│┃|]\s*$/, "").trim())
    .filter((l) => l !== "")
    .join("\n")
}

/**
 * A styled capture (`rex capture --format vt`) as plain text, without the
 * text drawn faint (SGR 2): agents draw their input placeholder that way,
 * as Claude Code's `Try "refactor <filepath>"` (measured 2026-12-21),
 * while typed text is plain. A cursor-forward (CSI n C) reads as n spaces.
 */
export function visibleText(vt: string): string {
  let out = ""
  let faint = false
  for (let i = 0; i < vt.length; i++) {
    const c = vt[i]
    if (c === "\x1b" && vt[i + 1] === "[") {
      let j = i + 2
      while (j < vt.length && !/[@-~]/.test(vt[j] ?? "")) j++
      const params = vt.slice(i + 2, j)
      const final = vt[j]
      if (final === "m") {
        const ps = (params === "" ? "0" : params).split(/[;:]/)
        for (let k = 0; k < ps.length; k++) {
          const p = ps[k]
          if (p === "38" || p === "48" || p === "58") {
            // a colour: 38;5;n or 38;2;r;g;b, whose numbers are not attributes
            k += ps[k + 1] === "5" ? 2 : ps[k + 1] === "2" ? 4 : 1
          } else if (p === "0" || p === "" || p === "22") faint = false
          else if (p === "2") faint = true
        }
      } else if (final === "C" && !faint) {
        out += " ".repeat(Number(params) || 1)
      }
      i = j
    } else if (c === "\x1b") {
      i++ // a two-byte escape
    } else if (c === "\r") {
      continue
    } else if (c === "\n" || !faint) {
      out += c
    }
  }
  return out
}

async function readInput(block: string, run: Runner): Promise<{ state: InputState; draft: string }> {
  const draft = inputDraft(visibleText(await run(["rex", "capture", "-b", block, "--format", "vt"]).catch(() => "")))
  if (draft === undefined) return { state: "unknown", draft: "" }
  return { state: draft === "" ? "empty" : "draft", draft }
}

/** The agent whose Rex pane runs the caller: its shell inherits REX_BLOCK (measured for pi). */
export async function callerAgent(env: NodeJS.ProcessEnv, run: Runner = runCommand): Promise<AgentName | undefined> {
  const block = env["REX_BLOCK"]
  if (!block) return undefined
  const reply = await run(["rex", "block", "call", "-b", block, "process"]).catch(() => "")
  return agentOf(parseJson(reply))?.agent
}

/** Panes in Vallow's Rex session whose foreground process is a coding agent; [] outside Rex. */
export async function listAgentPanes(env: NodeJS.ProcessEnv = process.env, run: Runner = runCommand): Promise<AgentPane[]> {
  const self = env["REX_BLOCK"]
  if (!self) return []
  const listed = parseJson(await run(["rex", "block", "ls", "-s", self, "--json"]))
  const blocks = isObject(listed) && Array.isArray(listed["blocks"]) ? listed["blocks"] : []
  const panes = await Promise.all(
    blocks.map(async (b): Promise<AgentPane | undefined> => {
      if (!isObject(b)) return undefined
      const block = str(b, "block_id")
      if (!block || block === self) return undefined
      // One round per pane: status and screen are read before we know it is an agent.
      const [proc, status, input] = await Promise.all([
        run(["rex", "block", "call", "-b", block, "process"]).catch(() => ""),
        run(["rex", "block", "call", "-b", block, "program_status"]).then((t) => statusOf(parseJson(t)), () => ({})),
        readInput(block, run),
      ])
      // A block that is not a terminal, or that closed meanwhile, has no process: skip it.
      const found = agentOf(parseJson(proc))
      if (!found) return undefined
      // An unnamed pane reports Rex's default label "shell" (measured 2026-12-21): name it by its folder.
      const named = str(b, "label")
      const label = named && named !== "shell" ? named : basename(found.cwd) || found.agent
      return { block, agent: found.agent, label, cwd: found.cwd, ...status, input: input.state }
    }),
  )
  return panes.filter((p): p is AgentPane => p !== undefined)
}

function quoted(draft: string): string {
  const one = draft.replace(/\s+/g, " ")
  return one.length > 30 ? `${one.slice(0, 29)}…` : one
}

/**
 * Types the prompt into the pane and presses enter. Rex types after any
 * text already in the agent's input, so it sends nothing, and clears
 * nothing, while that input holds a draft or cannot be read; the error is
 * the reason for the user. Rejects too when the pane is gone or runs no agent.
 */
export async function sendComments(block: string, prompt: string, run: Runner = runCommand): Promise<void> {
  const found = agentOf(parseJson(await run(["rex", "block", "call", "-b", block, "process"])))
  if (!found) throw new Error("the pane no longer runs an agent")
  const input = await readInput(block, run)
  if (input.state === "draft") throw new Error(`${found.agent} has an unsent draft ("${quoted(input.draft)}"); send or clear it there first`)
  if (input.state === "unknown") throw new Error(`cannot find ${found.agent}'s input line; use copy prompt instead`)
  // One line: a newline would submit a half-typed message in most agents.
  const line = prompt.replace(/\s*\n\s*/g, " ")
  await run(["rex", "block", "send", "-b", block, "--", line])
  await run(["rex", "block", "send-key", "-b", block, "enter"])
}

export interface CommentsPromptInput {
  /** How the agent runs this Vallow's CLI: see vallowCommand(). */
  command: string
  sessionId: string
  root: string
  open: number
}

/** The one-line message that asks an agent to answer the user's open comments. */
export function commentsPrompt(p: CommentsPromptInput): string {
  const v = p.command
  const id = p.sessionId
  const count = `${p.open} open comment${p.open === 1 ? "" : "s"}`
  return [
    `I left ${count} in Vallow session ${id} (${p.root}).`,
    cliSentence(v),
    `First run \`${v} skill show\` and follow it.`,
    `Read them with \`${v} session note list ${id} --author user --open\`,`,
    `answer each in its thread with \`${v} session note reply ${id} <note-id> --body "<answer>"\`,`,
    `resolve the ones you fixed with \`${v} session note resolve ${id} <note-id>\`,`,
    `then run \`${v} session rerun ${id}\`.`,
  ].join(" ")
}
