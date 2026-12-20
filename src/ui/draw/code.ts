// The code preview: the lines around a finding, coloured by Shiki with the
// palette's syntax roles. Files are read and coloured once per change on
// disk (path + mtime), so a re-run after an edit shows the new code.
import { readFileSync, statSync } from "node:fs"
import { basename, extname, isAbsolute, join } from "node:path"
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript/raw"
import astro from "@shikijs/langs-precompiled/astro"
import css from "@shikijs/langs-precompiled/css"
import json from "@shikijs/langs-precompiled/json"
import tsx from "@shikijs/langs-precompiled/tsx"
import { codeToTokensBase, createShikiPrimitive, type ShikiPrimitive, type ThemedToken } from "@shikijs/primitive"
import { type Frame, type Rect, text, widthOf } from "tui"
import type { Location } from "../../core/types.ts"
import { currentSyntax, ink, mix, palette, themeVersion } from "../theme/roles.ts"

const LANG_OF: Record<string, string> = {
  ".ts": "tsx",
  ".tsx": "tsx",
  ".mts": "tsx",
  ".cts": "tsx",
  ".js": "tsx",
  ".jsx": "tsx",
  ".mjs": "tsx",
  ".cjs": "tsx",
  ".json": "json",
  ".css": "css",
  ".astro": "astro",
}

/** Above this many lines a file is shown plain: colouring it would stall a frame. */
const MAX_COLOURED_LINES = 5000

let shiki: ShikiPrimitive | undefined
/** The highlighter, with the current theme's syntax loaded. */
function highlighter(): ShikiPrimitive {
  const syntax = currentSyntax()
  shiki ??= createShikiPrimitive({ themes: [syntax], langs: [tsx, json, css, astro], engine: createJavaScriptRawEngine() })
  if (!shiki.getLoadedThemes().includes(syntax.name)) shiki.loadTheme(syntax)
  return shiki
}

export interface Source {
  lines: string[]
  /** Coloured tokens per line, when the language is known. */
  tokens?: ThemedToken[][]
}

const cache = new Map<string, { mtimeMs: number; theme: number; source: Source }>()

/** The file's lines and colours, or null when it cannot be read. */
export function loadSource(root: string, path: string): Source | null {
  const full = isAbsolute(path) ? path : join(root, path)
  let mtimeMs: number
  try {
    mtimeMs = statSync(full).mtimeMs
  } catch {
    return null
  }
  const hit = cache.get(full)
  const theme = themeVersion()
  if (hit && hit.mtimeMs === mtimeMs && hit.theme === theme) return hit.source
  let body: string
  try {
    body = readFileSync(full, "utf8")
  } catch {
    return null
  }
  const lines = body.replaceAll("\t", "  ").split("\n")
  const lang = LANG_OF[extname(full).toLowerCase()]
  let tokens: ThemedToken[][] | undefined
  if (lang && lines.length <= MAX_COLOURED_LINES) {
    try {
      tokens = codeToTokensBase(highlighter(), lines.join("\n"), { lang, theme: currentSyntax().name })
    } catch {
      tokens = undefined // a grammar failure costs the colours, not the preview
    }
  }
  const source: Source = tokens ? { lines, tokens } : { lines }
  cache.set(full, { mtimeMs, theme, source })
  return source
}

const FONT_ITALIC = 1
const FONT_BOLD = 2

export interface PreviewOptions {
  root: string
  at: Location
  /** Lines scrolled away from the finding. */
  offset: number
  /** The colour of the bar beside the finding's lines. */
  mark: `#${string}`
  /**
   * A header row that stays on top while the code scrolls: the file, what
   * the top line sits inside, and the lines shown. Given the crumb for a line.
   */
  sticky?: (line: number) => string
}

/** Which lines the preview shows, for a scrollbar: none when the file cannot be read. */
export interface Shown {
  total: number
  /** First line shown, from 1. */
  start: number
  rows: number
  /** Where the code starts on screen, under the sticky header. */
  top: number
}

/** Draws the preview in r. */
export function drawPreview(frame: Frame, area: Rect, o: PreviewOptions): Shown | undefined {
  if (area.rows <= 0 || o.at.path === "") return undefined
  const src = loadSource(o.root, o.at.path)
  if (!src) {
    text(frame, area.x + 1, area.y, `cannot read ${o.at.path}`, ink(frame, { fg: "dim" }), area)
    return undefined
  }
  const sticky = o.sticky && area.rows >= 6
  const r = sticky ? { ...area, y: area.y + 1, rows: area.rows - 1 } : area
  const total = src.lines.length
  const first = Math.max(1, o.at.line)
  // a file that shrank since the run gets no hit line rather than a wrong one
  const last = first > total ? -1 : Math.min(total, Math.max(first, o.at.endLine ?? first))
  const centre = Math.min(total, Math.max(1, first + o.offset))
  const start = Math.max(1, Math.min(centre - Math.floor((r.rows - 1) / 2), total - r.rows + 1))
  const numW = Math.max(4, String(total).length)
  const tint = mix(palette.surface, o.mark, 0.12)

  for (let row = 0; row < r.rows; row++) {
    const n = start + row
    if (n > total) break
    const y = r.y + row
    const inRange = last > 0 && n >= first && n <= last
    const hit = n === first && last > 0
    const line = { x: r.x, y, columns: r.columns, rows: 1 }
    if (hit) text(frame, r.x, y, " ".repeat(r.columns), ink(frame, { bg: tint }), line)
    const bg = hit ? { bg: tint } : {}
    let x = text(frame, r.x, y, inRange ? "▌" : " ", ink(frame, { fg: o.mark, ...bg }), line)
    x = text(frame, x, y, String(n).padStart(numW) + " ", ink(frame, { fg: hit ? "accent" : "faint", bold: hit, ...bg }), line)
    const toks = src.tokens?.[n - 1]
    if (!toks) {
      text(frame, x, y, src.lines[n - 1] ?? "", ink(frame, { fg: "text", ...bg }), line)
      continue
    }
    for (const t of toks) {
      if (x >= r.x + r.columns) break
      const fs = t.fontStyle ?? 0
      const fg = (t.color ?? palette.text) as `#${string}`
      x = text(frame, x, y, t.content, ink(frame, { fg, bold: (fs & FONT_BOLD) !== 0, italic: (fs & FONT_ITALIC) !== 0, ...bg }), line)
    }
  }
  const shown = Math.min(r.rows, total - start + 1)
  if (sticky && o.sticky) {
    const head = { ...area, rows: 1 }
    text(frame, area.x, area.y, " ".repeat(area.columns), ink(frame, { bg: "surface" }), head)
    let x = text(frame, area.x + 1, area.y, basename(o.at.path), ink(frame, { fg: "accent", bg: "surface", bold: true }), head)
    const crumb = o.sticky(start)
    if (crumb) x = text(frame, x, area.y, ` › ${crumb}`, ink(frame, { fg: "text", bg: "surface" }), head)
    const lines = ` ${start}–${start + shown - 1} of ${total} `
    text(frame, Math.max(x + 1, area.x + area.columns - widthOf(lines)), area.y, lines, ink(frame, { fg: "dim", bg: "surface" }), head)
  }
  return { total, start, rows: shown, top: r.y }
}
