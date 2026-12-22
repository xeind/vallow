// The header, the status line and the help overlay.
import { realpathSync } from "node:fs"
import { homedir } from "node:os"
import { center, type Frame, type Rect, text, truncate, widthOf } from "tui"
import { fixedIds } from "../../core/session.ts"
import type { Session } from "../../core/types.ts"
import { ink, mix, palette } from "../theme/roles.ts"
import { fixedAt } from "../motion/fixed.ts"
import type { Motion } from "../motion/motion.ts"
import { waveCells } from "../motion/wave.ts"
import { fit } from "./list.ts"
import { count } from "./model.ts"
import { drawPanel, drawScrollbar } from "./panel.ts"
import type { HelpEntry } from "../commands.ts"
import type { GoneSummary } from "./thread.ts"
import type { Toast } from "../state.ts"

const WAVE_CELLS = 6

const linked = new Map<string, boolean>()
/** True when `/name` is a link to `/private/name`, as macOS has for tmp, var and etc. */
function privateLink(name: string): boolean {
  let hit = linked.get(name)
  if (hit === undefined) {
    try {
      hit = realpathSync(`/${name}`) === `/private/${name}`
    } catch {
      hit = false
    }
    linked.set(name, hit)
  }
  return hit
}

/**
 * The project path as the user knows it: `~` for home, and `/tmp/x` for
 * macOS's `/private/tmp/x`, so `--root /tmp/x` and a start after `cd /tmp/x`
 * read the same at every width (review-6 P28). Display only.
 */
export function shownPath(p: string): string {
  const home = homedir()
  if (home && p.startsWith(home)) return `~${p.slice(home.length)}`
  const m = /^\/private\/([^/]+)(\/.*)?$/.exec(p)
  return m?.[1] && privateLink(m[1]) ? `/${m[1]}${m[2] ?? ""}` : p
}

const seconds = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

export interface HeaderContext {
  session: Session
  motion: Motion
  /** Wall clock in ms, for the elapsed time of a run. */
  now: number
  watching: boolean
  /** In a branch review, whether the lists hold only what the branch introduced (i toggles). */
  introducedOnly: boolean
}

/** One row: the project on the left, the run on the right. */
export function drawHeader(frame: Frame, r: Rect, c: HeaderContext): void {
  const s = c.session
  const x = text(frame, r.x + 1, r.y, "◆ vallow", ink(frame, { fg: "accent", bold: true }), r)

  // the right side is laid out from the right edge, piece by piece; a piece
  // with a drop rank goes when the row is short, the highest rank first
  const pieces: { text: string; style: number; drop?: number }[] = []
  if (c.watching) pieces.push({ text: "◉ watching   ", style: ink(frame, { fg: "accent" }) })
  const run = s.run
  if (run.state === "running") {
    const elapsed = Math.max(0, c.now - run.startedAt)
    // motion's loop also brings the next frame, so the elapsed time moves with the wave
    for (const cell of waveCells(c.motion.loop(frame), WAVE_CELLS))
      pieces.push({ text: cell.glyph, style: ink(frame, { fg: mix(palette.faint, palette.accent, 0.25 + 0.75 * cell.level) }) })
    pieces.push({ text: ` running fallow ${seconds(elapsed)}`, style: ink(frame, { fg: "dim" }) })
  } else if (run.state === "failed") {
    pieces.push({ text: "✗ fallow failed", style: ink(frame, { fg: "bad", bold: true }) })
  }
  const audit = s.result?.audit
  if (audit) {
    // a branch review: what the branch did against its base, coloured by fallow's verdict
    if (run.state === "running") pieces.push({ text: "   ", style: ink(frame, {}) })
    const [mark, role] = audit.verdict === "fail" ? ["✗", "bad" as const] : audit.verdict === "warn" ? ["!", "warn" as const] : ["✓", "good" as const]
    const n = audit.introduced.length
    pieces.push({ text: `vs ${audit.base || "merge base"} · `, style: ink(frame, { fg: "dim" }), drop: 1 })
    pieces.push({ text: `${mark} ${audit.verdict}`, style: ink(frame, { fg: role, bold: true }) })
    pieces.push({ text: " · ", style: ink(frame, { fg: "dim" }) })
    pieces.push({ text: `${count(n)} introduced`, style: ink(frame, { fg: n > 0 ? role : "dim", bold: n > 0 }) })
    // what the lists hold: i switches between the branch's findings and every finding
    pieces.push({ text: c.introducedOnly ? " · listing introduced" : " · listing all", style: ink(frame, { fg: c.introducedOnly ? "dim" : "warn" }), drop: 1 })
    pieces.push({ text: ` · ${audit.changedFiles} file${audit.changedFiles === 1 ? "" : "s"}`, style: ink(frame, { fg: "dim" }), drop: 2 })
  } else if (run.state === "done" && s.result) {
    const n = s.result.findings.length
    pieces.push({ text: "✓", style: ink(frame, { fg: "good" }) })
    pieces.push({ text: ` ${count(n)} finding${n === 1 ? "" : "s"} · ${seconds(run.durationMs)}`, style: ink(frame, { fg: "dim" }) })
  }
  // fallow could not read everything: counts are a floor, and nothing reads as fixed
  const degraded = (s.result?.diagnostics ?? []).filter((d) => d.degradesAnalysis).length
  if (degraded > 0) {
    pieces.push({ text: `   ⚠ ${degraded}`, style: ink(frame, { fg: "warn", bold: true }) })
    pieces.push({ text: ` warning${degraded === 1 ? "" : "s"}: analysis incomplete`, style: ink(frame, { fg: "warn" }), drop: 1 })
  }

  const fixed = fixedIds(s).length
  const f = fixedAt(c.motion.fixed, frame, fixed)
  if (f.shown > 0 || f.glow > 0.01) {
    const fg = mix(palette.good, palette.onSelection, f.glow * 0.8)
    const bg = mix(palette.surface, palette.good, 0.18 + 0.3 * f.glow)
    pieces.push({ text: "   ", style: ink(frame, {}) })
    pieces.push({ text: ` ▲ ${f.shown} fixed `, style: ink(frame, { fg, bg, bold: true }) })
  }
  if (s.result?.engineVersion) pieces.push({ text: `   fallow ${s.result.engineVersion}`, style: ink(frame, { fg: "faint" }), drop: 3 })

  // the project path keeps at least PATH_MIN columns
  const PATH_MIN = 12
  const width = () => pieces.reduce((n, p) => n + widthOf(p.text), 0)
  for (let rank = 3; rank >= 1 && x + 2 + PATH_MIN + 2 + width() > r.x + r.columns - 1; rank--) {
    for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i]?.drop === rank) pieces.splice(i, 1)
  }
  const w = width()
  const pathW = r.x + r.columns - 1 - w - 2 - (x + 2)
  if (pathW > 0) text(frame, x + 2, r.y, fit(shownPath(s.root), pathW), ink(frame, { fg: "dim" }), r)
  let rx = Math.max(x + 2, r.x + r.columns - 1 - w)
  for (const p of pieces) rx = text(frame, rx, r.y, p.text, p.style, r)
}

const TOAST_ROLE: Record<Toast["tone"], "text" | "good" | "bad"> = { info: "text", success: "good", error: "bad" }

export interface StatusContext {
  session: Session
  hints: HelpEntry[]
  /** The toast to show, already filtered for age; undefined for none. */
  toast: Toast | undefined
  /** A badge before the hints when keys go somewhere else: "actions", "filter", "keys". */
  mode: string
  /** The user's comment threads still waiting for an answer: "✎ 3 open" while any wait. */
  open?: number
  /** Threads on findings that left the result: always named, so their answers stay reachable. */
  gone?: GoneSummary
}

/** Key hints on the left; the newest toast or the run's error on the right. */
export function drawStatus(frame: Frame, r: Rect, c: StatusContext): void {
  const run = c.session.run
  const [msg, role] = c.toast
    ? [c.toast.text.split("\n")[0] ?? "", TOAST_ROLE[c.toast.tone]]
    : run.state === "failed"
      ? [run.error.split("\n")[0] ?? "", "bad" as const]
      : ["", "text" as const]
  const end = r.x + r.columns - 1
  let x = r.x + 1
  // the mode badge never drops: it says where keys go
  if (c.mode) x = text(frame, x, r.y, ` ${c.mode} `, ink(frame, { fg: "surface", bg: "accent", bold: true }), r) + 1
  // In a mode its keys are the only way on (review-4 P20, review-6 G1): the
  // counts, which describe the list, give way before any key loses its label,
  // then the hints pack tighter. In the list the counts always show, and the
  // toast keeps up to half the line but never the room of the first three
  // keys and `?`.
  const msgFull = widthOf(msg)
  const counts = (c.open ? widthOf(`✎ ${count(c.open)} open`) + 2 : 0) + (c.gone ? widthOf(c.gone.short) + (c.gone.degraded ? 16 : 0) + 2 : 0)
  let showCounts = true
  let tight = false
  let hints: HelpEntry[]
  if (c.mode) {
    const own = c.hints.filter((h) => !EVERYWHERE.has(h.id)).map((h) => h.id)
    // every key of the mode still there, each with its label
    const whole = (hs: HelpEntry[]) => own.every((id) => hs.some((h) => h.id === id && h.label))
    const tries: [boolean, boolean][] = [[true, false], [false, false], [false, true]]
    const fitWith = ([withCounts, tighter]: [boolean, boolean]) => fitHints(c.hints, Math.max(0, end - x - (withCounts ? counts : 0)), true, tighter)
    const pick = tries.find((t) => whole(fitWith(t))) ?? [false, true]
    ;[showCounts, tight] = pick
    hints = fitWith(pick)
  } else {
    const room = Math.max(0, end - x - counts)
    const core = c.hints.filter((h, i) => i < 3 || lasting(h)).reduce((n, h) => n + hintWidth(h), 0)
    const reserve = msgFull === 0 ? 0 : Math.max(0, Math.min(msgFull + 2, Math.floor(r.columns / 2), room - core))
    hints = fitHints(c.hints, room - reserve)
  }
  if (showCounts && c.open) x = text(frame, x, r.y, `✎ ${count(c.open)} open`, ink(frame, { fg: "warn", bold: true }), r) + 2
  if (showCounts && c.gone) {
    x = text(frame, x, r.y, c.gone.short, ink(frame, { fg: c.gone.answered > 0 ? "good" : "warn", bold: true }), r)
    if (c.gone.degraded) x = text(frame, x, r.y, " · may come back", ink(frame, { fg: "dim" }), r)
    x += 2
  }
  for (const h of hints) {
    const keys = h.keys[0] ?? ""
    x = text(frame, x, r.y, tight ? keys : ` ${keys} `, ink(frame, { fg: "accent", bg: "surface", bold: true }), r)
    x = text(frame, x, r.y, h.label ? (tight ? ` ${h.label} ` : ` ${h.label}  `) : " ", ink(frame, { fg: "dim" }), r)
  }
  const msgW = Math.min(msgFull, Math.floor(r.columns / 2), end - x - 1)
  // a toast cut to a stub says nothing: below 8 columns it waits for room
  if (msgW >= Math.min(8, msgFull)) text(frame, end - msgW, r.y, truncate(msg, msgW), ink(frame, { fg: role }), r)
}

/** Columns a hint takes: " r " " reply  " normally; "r" " reply " packed tight. */
const hintWidth = (h: HelpEntry, tight = false): number =>
  widthOf(h.keys[0] ?? "") + (tight ? (h.label ? widthOf(h.label) + 2 : 1) : 2 + (h.label ? widthOf(h.label) + 3 : 1))
/** Commands that work in every mode; in a mode they make room for its own keys first. */
const EVERYWHERE = new Set(["help.open", "app.quit", "app.interrupt"])
/** Keys that lead to every other key: they drop last. */
const lasting = (h: HelpEntry): boolean => h.keys.some((k) => k === "?" || k === "esc")

/**
 * The hints that fit in `room` columns, in table order; the lowest place
 * drops first, `?` and `esc` last. In a mode its own keys outrank the rest:
 * `?` and `q` go, labels shorten to a word ("esc back"), then go.
 */
export function fitHints(hints: readonly HelpEntry[], room: number, inMode = false, tight = false): HelpEntry[] {
  const width = (hs: readonly HelpEntry[]) => hs.reduce((n, h) => n + hintWidth(h, tight), 0)
  const firstWord = (h: HelpEntry): HelpEntry => ({ ...h, label: h.label.split(" ")[0] ?? "" })
  let list = [...hints]
  if (inMode) {
    if (width(list) > room) list = list.filter((h) => !EVERYWHERE.has(h.id))
    if (width(list) > room) list = list.map(firstWord)
    const bare = [...list.keys()].reverse().sort((a, b) => Number(lasting(list[a] as HelpEntry)) - Number(lasting(list[b] as HelpEntry)))
    for (const i of bare) if (width(list) > room) list[i] = { ...(list[i] as HelpEntry), label: "" }
  } else if (width(list) > room) list = list.map((h) => (h.keys[0] === "esc" ? firstWord(h) : h))
  const keep = new Set(list)
  const used = () => width([...keep])
  const order = [...list.filter((h) => !lasting(h)).reverse(), ...list.filter(lasting).reverse()]
  for (const h of order) {
    if (used() <= room) break
    keep.delete(h)
  }
  return list.filter((h) => keep.has(h))
}

interface HelpLine {
  kind: "group" | "entry" | "gap"
  keys: string
  label: string
}

interface HelpPlan {
  rect: Rect
  /** Columns of lines; one column that scrolls when the columns do not fit the screen. */
  columns: HelpLine[][]
  keyW: number
  colW: number
  /** Rows of lines the box shows. */
  visible: number
  /** How far the one column can scroll; 0 when everything shows. */
  maxScroll: number
}

/** Where the help overlay goes and how it splits: columns while they fit, else one scrolling column. */
export function planHelp(screen: Rect, entries: HelpEntry[]): HelpPlan {
  const groups: string[] = []
  for (const e of entries) if (!groups.includes(e.group)) groups.push(e.group)
  const blocks: HelpLine[][] = groups.map((g) => [
    { kind: "group", keys: "", label: g },
    ...entries.filter((e) => e.group === g).map((e): HelpLine => ({ kind: "entry", keys: e.keys.join(" "), label: e.label })),
  ])
  const keyW = entries.reduce((m, e) => Math.max(m, widthOf(e.keys.join(" "))), 0) + 2
  const labelW = entries.reduce((m, e) => Math.max(m, widthOf(e.label)), 0)
  const colW = keyW + labelW
  const maxRows = Math.max(1, screen.rows - 6)

  // fill columns block by block; a group never splits
  const columns: HelpLine[][] = [[]]
  for (const b of blocks) {
    let col = columns[columns.length - 1] ?? []
    if (col.length > 0 && col.length + 1 + b.length > maxRows) columns.push((col = []))
    if (col.length > 0) col.push({ kind: "gap", keys: "", label: "" })
    col.push(...b)
  }
  const fits = columns.length * (colW + 4) + 2 <= screen.columns - 2 && columns.every((c) => c.length <= maxRows)
  const plan = fits ? columns : [blocks.flatMap((b, i): HelpLine[] => (i > 0 ? [{ kind: "gap", keys: "", label: "" }, ...b] : b))]
  const tall = plan.reduce((m, c) => Math.max(m, c.length), 0)
  const w = Math.min(screen.columns - 2, Math.max(36, plan.length * (colW + 4) + 2))
  const h = Math.min(screen.rows - 2, tall + 4)
  const visible = Math.max(1, h - 3)
  return { rect: center(screen, w, h), columns: plan, keyW, colW, visible, maxScroll: Math.max(0, tall - visible) }
}

/** How an overlay comes in: rows below its place, and how much of its colour shows (motion's overlay). */
export interface Entrance {
  offset: number
  level: number
}

/** An overlay's border colour as it comes in: the accent, toward the ground until it settles. */
export function overlayBorder(e: Entrance | undefined): `#${string}` {
  return e ? mix(palette.accent, palette.background, 0.4 * (1 - e.level)) : (palette.accent as `#${string}`)
}

/** `r` moved down by the entrance's offset, kept on screen. */
export function entering(screen: Rect, r: Rect, e: Entrance | undefined): Rect {
  const y = Math.min(r.y + Math.round(e?.offset ?? 0), screen.y + screen.rows - r.rows)
  return { ...r, y: Math.max(r.y, y) }
}

/** The help overlay, built from the command table, grouped; it scrolls by `scroll` rows when it does not fit. */
export function drawHelp(frame: Frame, entries: HelpEntry[], scroll = 0, enter?: Entrance): void {
  const p = planHelp(frame.rect, entries)
  const r = entering(frame.rect, p.rect, enter)
  const top = Math.max(0, Math.min(scroll, p.maxScroll))
  for (let y = r.y; y < r.y + r.rows; y++) text(frame, r.x, y, " ".repeat(r.columns), ink(frame, {}), r)
  const more = p.maxScroll > 0 ? `${top < p.maxScroll ? "j ↓ more" : "k ↑ back"} · ` : ""
  const inner = drawPanel(frame, r, {
    border: overlayBorder(enter),
    title: [{ text: "Keys", style: ink(frame, { fg: "accent", bold: true }) }],
    footer: [{ text: `${more}esc close`, style: ink(frame, { fg: "dim" }) }],
  })
  p.columns.forEach((col, ci) => {
    const x0 = inner.x + 2 + ci * (p.colW + 4)
    const box = { x: x0, y: inner.y + 1, columns: Math.min(p.colW + 2, inner.x + inner.columns - x0), rows: Math.min(p.visible, inner.rows - 1) }
    col.slice(top, top + box.rows).forEach((l, i) => {
      const y = box.y + i
      if (l.kind === "group") text(frame, box.x, y, l.label.toUpperCase(), ink(frame, { fg: "dim", bold: true }), box)
      if (l.kind === "entry") {
        text(frame, box.x, y, l.keys, ink(frame, { fg: "accent" }), box)
        text(frame, box.x + p.keyW, y, l.label, ink(frame, { fg: "text" }), box)
      }
    })
  })
  const tall = p.columns[0]?.length ?? 0
  if (p.maxScroll > 0) drawScrollbar(frame, r.x + r.columns - 1, inner.y + 1, p.visible, tall, top + 1, p.visible, palette.accent as `#${string}`)
}

