// The user's own agents: coding agents already running in other panes of
// Vallow's Rex session. `A` in the TUI lists them and sends one of them the
// user's open comments, so the user keeps working with the agent they chose.
import { basename } from "node:path"
import { runCommand, type Runner } from "./delegate.ts"

export const AGENT_NAMES = ["pi", "claude", "codex", "agy", "opencode"] as const
export type AgentName = (typeof AGENT_NAMES)[number]

export interface AgentPane {
  block: string
  agent: AgentName
  label: string
}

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
 * version, so argv0 and the invoked path come first (measured 2026-12-21).
 */
export function agentOf(processReply: unknown): { agent: AgentName; cwd: string } | undefined {
  const fg = isObject(processReply) ? processReply["foreground"] : undefined
  if (!isObject(fg)) return undefined
  for (const key of ["argv0", "invoked_path", "name", "path"]) {
    const word = basename(str(fg, key))
    const agent = AGENT_NAMES.find((a) => a === word)
    if (agent) return { agent, cwd: str(fg, "cwd") }
  }
  return undefined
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
      // A block that is not a terminal, or that closed meanwhile, has no process: skip it.
      const found = agentOf(parseJson(await run(["rex", "block", "call", "-b", block, "process"]).catch(() => "")))
      if (!found) return undefined
      // An unnamed pane reports Rex's default label "shell" (measured 2026-12-21): name it by its folder.
      const named = str(b, "label")
      const label = named && named !== "shell" ? named : basename(found.cwd) || found.agent
      return { block, agent: found.agent, label }
    }),
  )
  return panes.filter((p): p is AgentPane => p !== undefined)
}

/** Types the prompt into the pane and presses enter. Rejects when the pane is gone. */
export async function sendComments(block: string, prompt: string, run: Runner = runCommand): Promise<void> {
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
    `Run Vallow's CLI as \`${v}\`, not a \`vallow\` on PATH. First run \`${v} skill show\` and follow it.`,
    `Read them with \`${v} session note list ${id} --author user --open\`,`,
    `answer each in its thread with \`${v} session note reply ${id} <note-id> --body "<answer>"\`,`,
    `resolve the ones you fixed with \`${v} session note resolve ${id} <note-id>\`,`,
    `then run \`${v} session rerun ${id}\`.`,
  ].join(" ")
}
