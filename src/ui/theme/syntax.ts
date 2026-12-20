// The code preview's TextMate themes. Nightingale's is built from its syntax
// roles; a Shiki theme keeps its own token colours, each rescued to read on
// the theme's ground.
import { type Hex, parseHex, rescue } from "./contrast.ts"
import { nightingale } from "./nightingale.ts"
import type { Palette } from "./roles.ts"

export interface TokenRule {
  scope?: string | string[]
  settings: { foreground?: string; fontStyle?: string }
}

export interface SyntaxTheme {
  name: string
  type: "dark" | "light"
  colors: Record<string, string>
  tokenColors: TokenRule[]
}

export const SYNTAX_THEME_NAME = "vallow"

export function buildSyntax(p: Palette, name = SYNTAX_THEME_NAME, type: "dark" | "light" = "dark"): SyntaxTheme {
  return {
    name,
    type,
    colors: { "editor.foreground": p.text, "editor.background": "#000000" },
    tokenColors: [
      { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: p.comment, fontStyle: "italic" } },
      { scope: ["keyword", "storage", "storage.type", "storage.modifier", "keyword.operator.new", "keyword.control"], settings: { foreground: p.keyword } },
      { scope: ["string", "punctuation.definition.string", "string.template"], settings: { foreground: p.string } },
      { scope: ["entity.name.function", "support.function", "meta.function-call entity.name.function"], settings: { foreground: p.func } },
      { scope: ["entity.name.tag", "support.class.component", "entity.name.type", "support.type", "entity.other.attribute-name"], settings: { foreground: p.tag } },
      { scope: ["constant", "constant.numeric", "constant.language", "variable.other.constant", "support.constant"], settings: { foreground: p.constant } },
      { scope: ["punctuation", "meta.brace", "keyword.operator"], settings: { foreground: p.dim } },
      { scope: ["support.type.property-name.json"], settings: { foreground: p.func } },
    ],
  }
}

export const syntaxTheme: SyntaxTheme = buildSyntax(nightingale)

export function scopesOf(rule: { scope?: unknown }): string[] {
  const s = rule.scope
  if (typeof s === "string") return s.split(",").map((x) => x.trim()).filter(Boolean)
  if (Array.isArray(s)) return s.filter((x): x is string => typeof x === "string")
  return []
}

/** Comments may sit lower, at 3:1, as the comment role does. */
export function isCommentRule(rule: TokenRule): boolean {
  const scopes = scopesOf(rule)
  return scopes.length > 0 && scopes.every((s) => s.startsWith("comment") || s.startsWith("punctuation.definition.comment"))
}

/**
 * A Shiki theme's token rules with every foreground rescued on `p.background`:
 * 4.5:1, comments 3:1. Token backgrounds are dropped so the ground shows.
 */
export function rescueSyntax(tokenColors: unknown, p: Palette, name: string, type: "dark" | "light"): SyntaxTheme {
  const bg = p.background as Hex
  const rules: TokenRule[] = []
  for (const raw of Array.isArray(tokenColors) ? tokenColors : []) {
    if (typeof raw !== "object" || raw === null) continue
    const r = raw as { scope?: unknown; settings?: unknown }
    const s = typeof r.settings === "object" && r.settings !== null ? (r.settings as Record<string, unknown>) : {}
    const rule: TokenRule = { settings: {} }
    const scopes = scopesOf(r)
    if (scopes.length > 0) rule.scope = scopes
    const fg = typeof s["foreground"] === "string" ? parseHex(s["foreground"], bg) : undefined
    if (fg) rule.settings.foreground = rescue(fg, [bg], isCommentRule(rule) ? 3 : 4.5)
    if (typeof s["fontStyle"] === "string") rule.settings.fontStyle = s["fontStyle"]
    if (rule.settings.foreground || rule.settings.fontStyle !== undefined) rules.push(rule)
  }
  return { name, type, colors: { "editor.foreground": p.text, "editor.background": p.background }, tokenColors: rules }
}
