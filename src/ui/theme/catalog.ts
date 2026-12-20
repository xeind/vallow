// Every theme Vallow ships, by name: nightingale (the default), `terminal`,
// and the 65 @shikijs/themes editor themes, loaded when first asked for.
import { fromShiki, fromTerminal } from "./derive.ts"
import { nightingaleTheme, type Theme } from "./roles.ts"
import { shikiThemes } from "./shiki_catalog.ts"
import { terminalColors } from "./terminal.ts"

export const DEFAULT_THEME = "nightingale"

export const themeNames: readonly string[] = [DEFAULT_THEME, "terminal", ...shikiThemes.map((t) => t.name)]

/** Dark or light, without loading the theme; undefined for `terminal` before its colours are known, and for an unknown name. */
export function themeKind(name: string): "dark" | "light" | undefined {
  if (name === DEFAULT_THEME) return "dark"
  if (name === "terminal") {
    const c = terminalColors()
    return c ? fromTerminal(c).kind : undefined
  }
  return shikiThemes.find((t) => t.name === name)?.kind
}

const loaded = new Map<string, Theme>()

/**
 * The theme for `name`, ready for setTheme. Undefined for an unknown name,
 * and for `terminal` while the terminal has not said its colours.
 */
export async function loadTheme(name: string): Promise<Theme | undefined> {
  if (name === DEFAULT_THEME) return nightingaleTheme
  if (name === "terminal") {
    const c = terminalColors()
    return c ? fromTerminal(c) : undefined
  }
  const hit = loaded.get(name)
  if (hit) return hit
  const entry = shikiThemes.find((t) => t.name === name)
  if (!entry) return undefined
  const theme = fromShiki((await entry.load()).default, name)
  loaded.set(name, theme)
  return theme
}
