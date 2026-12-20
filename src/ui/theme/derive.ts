// Themes from outside: a Shiki (VS Code) editor theme, or the terminal's own
// palette. Both fill the same roles, then rescue them to the contrast rules
// in docs/v2/ux/look.md ("Roles").
import { chroma, distance, type Hex, hueDistance, isDark, mixHex, parseHex, ratio, rescue, turnHue } from "./contrast.ts"
import { nightingale } from "./nightingale.ts"
import type { Palette, Theme } from "./roles.ts"
import { buildSyntax, rescueSyntax, scopesOf } from "./syntax.ts"

type Picked = "areaDead" | "areaDupes" | "areaHealth" | "noteUser"
/** Raw role colours before the contrast rules. Areas and noteUser are picked after, from the settled roles. */
type Draft = Record<Exclude<keyof Palette, Picked>, Hex>

/** Colours closer than this in OKLab read as one: nord's keyword and constant are 0.0 apart. */
export const MIN_DISTANCE = 0.06

/** Panel colours need more room than clone colours: nord's two blues, 0.085 apart, read as one tab colour (measured on screen). */
export const AREA_DISTANCE = 0.1

/** dim closer to text than this reads as text: nord 0.052, ayu-light 0.039 (measured on screen). */
export const DIM_DISTANCE = 0.1

/**
 * The three panel colours, chosen together: the first triple in preference
 * order whose colours and `bad` are all AREA_DISTANCE apart, else the triple
 * with the widest closest pair. Picking one at a time let Dead Code take
 * nord's blue and leave Dupes only a second blue.
 */
function pickAreas(health: Hex[], dead: Hex[], dupes: Hex[], bad: Hex): [Hex, Hex, Hex] {
  let best: [Hex, Hex, Hex] = [health[0] as Hex, dead[0] as Hex, dupes[0] as Hex]
  let bestGap = -1
  for (const h of health)
    for (const de of dead)
      for (const du of dupes) {
        const set = [h, de, du, bad]
        let gap = Infinity
        for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) gap = Math.min(gap, distance(set[i] as Hex, set[j] as Hex))
        if (gap >= AREA_DISTANCE) return [h, de, du]
        if (gap > bestGap) {
          best = [h, de, du]
          bestGap = gap
        }
      }
  return best
}

/**
 * Secondary text: the theme's own when it is dimmer than text and apart from it,
 * else text faded toward the ground as far as the 4.5 rule allows. Many themes
 * set descriptionForeground to the foreground itself (catppuccin, one-dark-pro).
 */
function dimOf(dim: Hex, text: Hex, grounds: Hex[]): Hex {
  const own = rescue(dim, grounds, 4.5)
  const bg = grounds[0] as Hex
  if (distance(own, text) >= DIM_DISTANCE && ratio(own, bg) < ratio(text, bg)) return own
  for (let t = 0.4; t > 0.001; t -= 0.05) {
    const c = mixHex(text, bg, t)
    if (grounds.every((g) => ratio(c, g) >= 4.5)) return c
  }
  return text
}

/** Up to five clone colours, each far enough from the others. */
function distinctIdentity(p: Record<keyof Palette, Hex>): Hex[] {
  const out: Hex[] = []
  for (const c of [p.func, p.keyword, p.constant, p.tag, p.string, p.warn, p.good, p.accent, p.bad]) {
    if (out.length < 5 && out.every((t) => distance(c, t) >= MIN_DISTANCE)) out.push(c)
  }
  return out
}

/**
 * How far the ✎ colour sits from what it could be mistaken for. From the
 * agent's ◆ (accent), its twin badge, by hue: lightness alone let
 * github-light's navy read as its blue. From a status by distance, and a
 * little by hue: gruvbox's yellow is 0.11 from its warn but one hue, while
 * nightingale's pink is 0.046 in hue from bad and still reads apart.
 */
export const NOTE_RULES = { hueFromAccent: 0.08, fromStatus: 0.1, hueFromStatus: 0.03 } as const

/** 1 or more when every NOTE_RULES threshold holds; below 1, how close the worst one comes. */
export function noteScore(c: Hex, accent: Hex, statuses: Hex[]): number {
  // a grey has no hue to share: against one, only the distance counts (min-light's accent is grey)
  const hue = (a: Hex, b: Hex, min: number) => (isGrey(a) || isGrey(b) ? Infinity : hueDistance(a, b) / min)
  return Math.min(
    isGrey(accent) || isGrey(c) ? distance(c, accent) / NOTE_RULES.fromStatus : hue(c, accent, NOTE_RULES.hueFromAccent),
    ...statuses.map((s) => Math.min(distance(c, s) / NOTE_RULES.fromStatus, hue(c, s, NOTE_RULES.hueFromStatus))),
  )
}

const isGrey = (c: Hex) => chroma(c) < 0.03

/** The user's comment colour: the first candidate that meets NOTE_RULES, else the one that comes closest. */
function pickNoteUser(candidates: Hex[], accent: Hex, statuses: Hex[]): Hex {
  let best = candidates[0] ?? accent
  for (const c of candidates) {
    if (noteScore(c, accent, statuses) >= 1) return c
    if (noteScore(c, accent, statuses) > noteScore(best, accent, statuses)) best = c
  }
  return best
}

/** Applies the Roles table's rules, in an order where each ground is final before what sits on it. */
function settle(d: Draft): Palette {
  const bg = d.background
  const surface = rescue(d.surface, [bg], 1.12)
  const selection = rescue(d.selection, [bg], 1.3)
  const on = (c: Hex) => rescue(c, [bg], 4.5)
  const r = {
    good: on(d.good),
    warn: on(d.warn),
    bad: on(d.bad),
    keyword: on(d.keyword),
    string: on(d.string),
    func: on(d.func),
    tag: on(d.tag),
    constant: on(d.constant),
    accent: on(d.accent),
  }
  // the three panels must not share a colour, nor look like an error
  const [areaHealth, areaDead, areaDupes] = pickAreas(
    [r.good, r.string, r.tag, r.func],
    [r.constant, r.warn, r.tag, r.accent, r.string],
    [r.keyword, r.func, r.tag, r.accent, r.constant, r.string],
    r.bad,
  )
  // the user's comments: a syntax hue that is neither the agent's accent nor a status; failing that,
  // nightingale's pink, then the accent turned round the hue circle (rose-pine-dawn has no free hue)
  const turned = [1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6].map((t) => on(turnHue(r.accent, t)))
  const noteUser = pickNoteUser(
    [r.keyword, r.tag, r.constant, r.string, r.func, on(nightingale.noteUser as Hex), ...turned].map((c) => rescue(c, [surface], 3)),
    r.accent,
    [r.good, r.warn, r.bad],
  )
  const text = rescue(d.text, [bg, surface], 4.5)
  return {
    noteUser,
    ...r,
    background: bg,
    surface,
    selection,
    text,
    dim: dimOf(d.dim, text, [bg, surface]),
    faint: rescue(d.faint, [bg], 1.35),
    onSelection: rescue(d.onSelection, [selection], 4.5),
    comment: rescue(d.comment, [bg], 3),
    areaDead,
    areaDupes,
    areaHealth,
  }
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x)

/** Defaults when a theme names no status colour at all. */
const STATUS = {
  dark: { good: "#89c471", warn: "#ff9e3b", bad: "#e14c4c" },
  light: { good: "#1a7f37", warn: "#9a6700", bad: "#cf222e" },
} as const

/**
 * A Shiki theme JSON (`@shikijs/themes/<name>`'s default export) as Vallow roles.
 * Checked by hand: anything missing falls back as look.md's mapping table says.
 */
export function fromShiki(json: unknown, name: string): Theme {
  const t = isRecord(json) ? json : {}
  const colors = isRecord(t["colors"]) ? t["colors"] : {}
  const kind: "dark" | "light" = t["type"] === "light" ? "light" : "dark"
  const tokenColors = Array.isArray(t["tokenColors"]) ? t["tokenColors"] : []

  const raw = (key: string, ground: Hex): Hex | undefined => {
    const v = colors[key]
    return typeof v === "string" ? parseHex(v, ground) : undefined
  }
  const background = raw("editor.background", "#000000") ?? (kind === "light" ? "#ffffff" : "#1e1e1e")
  const first = (keys: string[], ground: Hex = background): Hex | undefined => {
    for (const k of keys) {
      const c = raw(k, ground)
      if (c) return c
    }
    return undefined
  }
  // longest selector that equals the target scope or is a dot prefix of it
  const scope = (targets: string[]): Hex | undefined => {
    let best: Hex | undefined
    let len = -1
    for (const rule of tokenColors) {
      if (!isRecord(rule) || !isRecord(rule["settings"])) continue
      const fg = rule["settings"]["foreground"]
      if (typeof fg !== "string") continue
      for (const sel of scopesOf(rule))
        for (const target of targets)
          if ((target === sel || target.startsWith(`${sel}.`)) && sel.length > len) {
            const c = parseHex(fg, background)
            if (c) {
              best = c
              len = sel.length
            }
          }
    }
    return best
  }

  const fg = typeof t["fg"] === "string" ? parseHex(t["fg"], background) : undefined
  const text = first(["editor.foreground"]) ?? fg ?? (kind === "light" ? "#000000" : "#d4d4d4")
  const func = scope(["entity.name.function"])
  // focusBorder comes last: many themes set it near the ground (look.md, "From a Shiki theme")
  const accent =
    [first(["textLink.foreground"]), first(["button.background"]), func, first(["focusBorder"])].find(
      (c): c is Hex => c !== undefined && ratio(c, background) >= 3,
    ) ??
    func ??
    text
  const fallback = STATUS[kind]
  const good = first(["terminal.ansiGreen", "gitDecoration.addedResourceForeground"]) ?? scope(["string"]) ?? fallback.good
  const warn = first(["terminal.ansiYellow", "editorWarning.foreground"]) ?? scope(["constant.numeric"]) ?? fallback.warn
  const bad = first(["terminal.ansiRed", "editorError.foreground"]) ?? scope(["invalid"]) ?? fallback.bad
  const keyword = scope(["keyword.control", "keyword", "storage.type"]) ?? accent
  const string = scope(["string.quoted", "string"]) ?? good
  const constant = scope(["constant.numeric", "constant.language"]) ?? warn
  const surface = first(["editorWidget.background", "sideBar.background"]) ?? background
  const palette = settle({
    background,
    text,
    dim: first(["descriptionForeground", "editorLineNumber.activeForeground"]) ?? mixHex(text, background, 0.4),
    faint: first(["panel.border", "editorGroup.border"]) ?? mixHex(text, background, 0.82),
    surface,
    selection: first(["list.activeSelectionBackground", "editor.selectionBackground"]) ?? mixHex(background, accent, 0.3),
    onSelection: first(["list.activeSelectionForeground"], surface) ?? text,
    accent,
    good,
    warn,
    bad,
    keyword,
    string,
    func: func ?? accent,
    tag: scope(["entity.name.tag", "entity.name.type"]) ?? func ?? accent,
    constant,
    comment: scope(["comment"]) ?? mixHex(text, background, 0.4),
  })
  const identity = distinctIdentity(palette as Record<keyof Palette, Hex>)
  return { name, kind, ground: "paint", palette, identity, syntax: rescueSyntax(tokenColors, palette, `vallow-${name}`, kind) }
}

/** What the terminal said about its colours. Any of it may be missing. */
export interface TerminalColors {
  fg?: Hex
  bg?: Hex
  /** ANSI 0–15, by index. */
  ansi: (Hex | undefined)[]
}

/** The terminal's own palette as roles (look.md, "The terminal theme"). Missing slots take nightingale's colour. */
export function fromTerminal(tc: TerminalColors): Theme {
  const n = nightingale as Record<keyof Palette, Hex>
  const a = (i: number, or: Hex): Hex => tc.ansi[i] ?? or
  const background = tc.bg ?? a(0, n.background)
  const text = tc.fg ?? a(7, n.text)
  const kind = isDark(background) ? "dark" : "light"
  const accent = a(4, n.accent)
  const palette = settle({
    background,
    text,
    dim: mixHex(text, background, 0.4),
    faint: mixHex(text, background, 0.82),
    surface: mixHex(background, text, 0.06),
    selection: mixHex(background, accent, 0.3),
    onSelection: text,
    accent,
    func: accent,
    good: a(2, n.good),
    string: a(2, n.string),
    warn: a(3, n.warn),
    constant: a(3, n.constant),
    bad: a(1, n.bad),
    keyword: a(5, n.keyword),
    tag: a(6, n.tag),
    comment: a(8, n.comment),
  })
  const identity = distinctIdentity(palette as Record<keyof Palette, Hex>)
  return { name: "terminal", kind, ground: "terminal", palette, identity, syntax: buildSyntax(palette, "vallow-terminal", kind) }
}
