// The user's config file: JSON at $VALLOW_CONFIG, else
// $XDG_CONFIG_HOME/vallow/config.json, else ~/.config/vallow/config.json.
//
//   { "keybindings": { "finding.open": ["o", "enter"], "app.quit": "x" },
//     "theme": "nightingale", "motion": "off" }
//
// Parsed by hand (a native build checks casts at run time). A bad entry is
// reported as an issue and skipped; a bad file never stops the app.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export interface Config {
  /** Command id to the keys that replace its defaults. */
  keybindings: Record<string, string[]>
  /** A theme name; wins over the one picked with T. */
  theme?: string
  /** "off" shows each animation's end state at once. VALLOW_MOTION=off wins over it. */
  motion: "on" | "off"
}

export interface ParseOptions {
  /** Known theme names (look's themeNames()); a theme outside it is an issue. */
  themes?: readonly string[]
}

const empty = (): Config => ({ keybindings: {}, motion: "on" })

export function configPath(env: Record<string, string | undefined> = process.env): string {
  if (env["VALLOW_CONFIG"]) return env["VALLOW_CONFIG"]
  const base = env["XDG_CONFIG_HOME"] || join(homedir(), ".config")
  return join(base, "vallow", "config.json")
}

export function parseConfig(text: string, opts: ParseOptions = {}): { config: Config; issues: string[] } {
  const config = empty()
  const issues: string[] = []
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return { config, issues: [`not JSON: ${e instanceof Error ? e.message : String(e)}`] }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { config, issues: ["expected an object"] }
  const o = raw as Record<string, unknown>
  const theme = o["theme"]
  if (theme !== undefined) {
    if (typeof theme !== "string") issues.push("theme: expected a theme name")
    else if (opts.themes && !opts.themes.includes(theme)) issues.push(`theme: unknown theme "${theme}"; one of ${opts.themes.join(", ")}`)
    else config.theme = theme
  }
  const motion = o["motion"]
  if (motion === "off") config.motion = "off"
  else if (motion !== undefined && motion !== "on") issues.push('motion: expected "on" or "off"')
  const bindings = o["keybindings"]
  if (bindings === undefined) return { config, issues }
  if (typeof bindings !== "object" || bindings === null || Array.isArray(bindings)) {
    return { config, issues: ["keybindings: expected an object of command id to keys"] }
  }
  for (const [id, value] of Object.entries(bindings)) {
    const keys = typeof value === "string" ? [value] : Array.isArray(value) ? value : undefined
    if (!keys || keys.some((k) => typeof k !== "string" || k === "")) {
      issues.push(`keybindings.${id}: expected a key or a list of keys`)
      continue
    }
    config.keybindings[id] = keys as string[]
  }
  return { config, issues }
}

/** A missing file is the default config, without an issue. */
export function loadConfig(path: string = configPath(), opts: ParseOptions = {}): { config: Config; issues: string[] } {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") return { config: empty(), issues: [] }
    return { config: empty(), issues: [`${path}: ${e instanceof Error ? e.message : String(e)}`] }
  }
  const { config, issues } = parseConfig(text, opts)
  return { config, issues: issues.map((i) => `${path}: ${i}`) }
}
