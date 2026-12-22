// What Vallow remembers between runs, as Hunk does: per project the panel,
// folds, filter and compare choice; per machine whether the first-run hint
// was shown and the theme picked with T. Unlike config.json, Vallow writes
// this file itself. A missing or broken file is the empty state.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import type { Panel } from "../core/types.ts"

export interface ProjectState {
  panel: Panel
  expanded: string[]
  filter: string
  compare?: { findingId: string; pair: number }
  /** Unsent comment texts, by the id of the finding or note they answer. */
  drafts?: Record<string, string>
}

export interface UiState {
  hintSeen: boolean
  theme?: string
  /** By project root. */
  projects: Record<string, ProjectState>
  /** The agent pane A last sent comments to, by project root. */
  agentPanes?: Record<string, string>
}

/** $VALLOW_STATE is a directory (tests point it at a fresh one). */
export function statePath(env: Record<string, string | undefined> = process.env): string {
  if (env["VALLOW_STATE"]) return join(env["VALLOW_STATE"], "state.json")
  const base = env["XDG_STATE_HOME"] || join(homedir(), ".local", "state")
  return join(base, "vallow", "state.json")
}

const PANELS: readonly string[] = ["dead-code", "dupes", "health"]
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x)
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [])

/** The string values of an object, or undefined when it has none. */
function texts(x: unknown): Record<string, string> | undefined {
  if (!isRecord(x)) return undefined
  const kept = Object.entries(x).filter((e): e is [string, string] => typeof e[1] === "string")
  return kept.length ? Object.fromEntries(kept) : undefined
}

function project(x: unknown): ProjectState | undefined {
  if (!isRecord(x) || typeof x["panel"] !== "string" || !PANELS.includes(x["panel"])) return undefined
  const p: ProjectState = {
    panel: x["panel"] as Panel,
    expanded: strings(x["expanded"]),
    filter: typeof x["filter"] === "string" ? x["filter"] : "",
  }
  const c = x["compare"]
  if (isRecord(c) && typeof c["findingId"] === "string" && typeof c["pair"] === "number") {
    p.compare = { findingId: c["findingId"], pair: c["pair"] }
  }
  const drafts = texts(x["drafts"])
  if (drafts) p.drafts = drafts
  return p
}

export function loadState(path: string): UiState {
  const state: UiState = { hintSeen: false, projects: {} }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return state
  }
  if (!isRecord(raw)) return state
  state.hintSeen = raw["hintSeen"] === true
  if (typeof raw["theme"] === "string") state.theme = raw["theme"]
  const projects = raw["projects"]
  if (isRecord(projects)) {
    for (const [root, value] of Object.entries(projects)) {
      const p = project(value)
      if (p) state.projects[root] = p
    }
  }
  const panes = texts(raw["agentPanes"])
  if (panes) state.agentPanes = panes
  return state
}

/**
 * Reads the file again and applies `change`, so two Vallows on different
 * projects do not undo each other's choices. Writes through a temporary
 * file, so a crash never leaves half a file.
 */
export function updateState(path: string, change: (s: UiState) => UiState): void {
  const next = change(loadState(path))
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`)
  renameSync(tmp, path)
}
