// The header, the status line and the help overlay.
import { homedir } from "node:os"
import { center, type Frame, type Rect, text, truncate, widthOf } from "tui"
import { fixedIds } from "../../core/session.ts"
import type { Session } from "../../core/types.ts"
import { ink, mix, palette } from "../theme/roles.ts"
import { type FixedMotion, fixedAt } from "../motion/fixed.ts"
import { waveCells } from "../motion/wave.ts"
import { fit } from "./list.ts"
import { drawPanel } from "./panel.ts"
import type { HelpEntry } from "../commands.ts"
import type { Toast } from "../state.ts"

const WAVE_CELLS = 6

const tilde = (p: string): string => {
  const home = homedir()
  return home && p.startsWith(home) ? `~${p.slice(home.length)}` : p
}

const seconds = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

export interface HeaderContext {
  session: Session
  fixed: FixedMotion
  /** Wall clock in ms, for the elapsed time of a run. */
  now: number
  watching: boolean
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
    for (const cell of waveCells(frame.time / 1000, WAVE_CELLS))
      pieces.push({ text: cell.glyph, style: ink(frame, { fg: mix(palette.faint, palette.accent, 0.25 + 0.75 * cell.level) }) })
    pieces.push({ text: ` running fallow ${seconds(elapsed)}`, style: ink(frame, { fg: "dim" }) })
  } else if (run.state === "failed") {
    pieces.push({ text: "✗ fallow failed", style: ink(frame, { fg: "bad", bold: true }) })
  }
  const audit = s.result?.audit
  if (audit) {
    // a branch review: what the branch did against its base, coloured by fallow's verdict
    if (run.state === "running") pieces.push({ text: "   ", style: 0 })
    const [mark, role] = audit.verdict === "fail" ? ["✗", "bad" as const] : audit.verdict === "warn" ? ["!", "warn" as const] : ["✓", "good" as const]
    const n = audit.introduced.length
    pieces.push({ text: `vs ${audit.base || "merge base"} · `, style: ink(frame, { fg: "dim" }) })
    pieces.push({ text: `${mark} ${audit.verdict}`, style: ink(frame, { fg: role, bold: true }) })
    pieces.push({ text: " · ", style: ink(frame, { fg: "dim" }) })
    pieces.push({ text: `${n} introduced`, style: ink(frame, { fg: n > 0 ? role : "dim", bold: n > 0 }) })
    pieces.push({ text: ` · ${audit.changedFiles} file${audit.changedFiles === 1 ? "" : "s"}`, style: ink(frame, { fg: "dim" }), drop: 1 })
  } else if (run.state === "done" && s.result) {
    const n = s.result.findings.length
    pieces.push({ text: "✓", style: ink(frame, { fg: "good" }) })
    pieces.push({ text: ` ${n} finding${n === 1 ? "" : "s"} · ${seconds(run.durationMs)}`, style: ink(frame, { fg: "dim" }) })
  }

  const fixed = fixedIds(s).length
  const f = fixedAt(c.fixed, frame, fixed)
  if (f.shown > 0 || f.glow > 0.01) {
    const fg = mix(palette.good, palette.onSelection, f.glow * 0.8)
    const bg = mix(palette.surface, palette.good, 0.18 + 0.3 * f.glow)
    pieces.push({ text: "   ", style: 0 })
    pieces.push({ text: ` ▲ ${f.shown} fixed `, style: ink(frame, { fg, bg, bold: true }) })
  }
  if (s.result?.engineVersion) pieces.push({ text: `   fallow ${s.result.engineVersion}`, style: ink(frame, { fg: "faint" }), drop: 2 })

  // the project path keeps at least PATH_MIN columns
  const PATH_MIN = 12
  const width = () => pieces.reduce((n, p) => n + widthOf(p.text), 0)
  for (let rank = 2; rank >= 1 && x + 2 + PATH_MIN + 2 + width() > r.x + r.columns - 1; rank--) {
    for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i]?.drop === rank) pieces.splice(i, 1)
  }
  const w = width()
  const pathW = r.x + r.columns - 1 - w - 2 - (x + 2)
  if (pathW > 0) text(frame, x + 2, r.y, fit(tilde(s.root), pathW), ink(frame, { fg: "dim" }), r)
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
}

/** Key hints on the left; the newest toast or the run's error on the right. */
export function drawStatus(frame: Frame, r: Rect, c: StatusContext): void {
  const run = c.session.run
  const [msg, role] = c.toast
    ? [c.toast.text.split("\n")[0] ?? "", TOAST_ROLE[c.toast.tone]]
    : run.state === "failed"
      ? [run.error.split("\n")[0] ?? "", "bad" as const]
      : ["", "text" as const]
  const msgW = Math.min(widthOf(msg), Math.floor(r.columns / 2))
  const limit = r.x + r.columns - (msgW > 0 ? msgW + 3 : 1)
  let x = r.x + 1
  if (c.mode) x = text(frame, x, r.y, ` ${c.mode} `, ink(frame, { fg: "surface", bg: "accent", bold: true }), r) + 1
  for (const h of c.hints) {
    const keys = h.keys[0] ?? ""
    const w = widthOf(keys) + 2 + widthOf(h.label) + 3
    if (x + w > limit) break
    x = text(frame, x, r.y, ` ${keys} `, ink(frame, { fg: "accent", bg: "surface", bold: true }), r)
    x = text(frame, x, r.y, ` ${h.label}  `, ink(frame, { fg: "dim" }), r)
  }
  if (msgW > 0) text(frame, r.x + r.columns - 1 - msgW, r.y, truncate(msg, msgW), ink(frame, { fg: role }), r)
}

interface HelpLine {
  kind: "group" | "entry" | "gap"
  keys: string
  label: string
}

/** The help overlay, built from the command table, grouped; two columns when one does not fit. */
export function drawHelp(frame: Frame, entries: HelpEntry[]): void {
  const groups: string[] = []
  for (const e of entries) if (!groups.includes(e.group)) groups.push(e.group)
  const blocks: HelpLine[][] = groups.map((g) => [
    { kind: "group", keys: "", label: g },
    ...entries.filter((e) => e.group === g).map((e): HelpLine => ({ kind: "entry", keys: e.keys.join(" "), label: e.label })),
  ])
  const keyW = entries.reduce((m, e) => Math.max(m, widthOf(e.keys.join(" "))), 0) + 2
  const labelW = entries.reduce((m, e) => Math.max(m, widthOf(e.label)), 0)
  const colW = keyW + labelW
  const maxRows = frame.rect.rows - 6

  // fill columns block by block; a group never splits
  const columns: HelpLine[][] = [[]]
  for (const b of blocks) {
    let col = columns[columns.length - 1] ?? []
    if (col.length > 0 && col.length + 1 + b.length > maxRows) columns.push((col = []))
    if (col.length > 0) col.push({ kind: "gap", keys: "", label: "" })
    col.push(...b)
  }
  const tall = columns.reduce((m, c) => Math.max(m, c.length), 0)
  const w = Math.min(frame.rect.columns - 2, Math.max(36, columns.length * (colW + 4) + 2))
  const h = Math.min(frame.rect.rows - 2, tall + 4)
  const r = center(frame.rect, w, h)
  for (let y = r.y; y < r.y + r.rows; y++) text(frame, r.x, y, " ".repeat(r.columns), 0, r)
  const inner = drawPanel(frame, r, {
    border: palette.accent as `#${string}`,
    title: [{ text: "Keys", style: ink(frame, { fg: "accent", bold: true }) }],
    footer: [{ text: "esc close", style: ink(frame, { fg: "dim" }) }],
  })
  columns.forEach((col, ci) => {
    const x0 = inner.x + 2 + ci * (colW + 4)
    const box = { x: x0, y: inner.y + 1, columns: Math.min(colW + 2, inner.x + inner.columns - x0), rows: inner.rows - 1 }
    col.forEach((l, i) => {
      const y = box.y + i
      if (l.kind === "group") text(frame, box.x, y, l.label.toUpperCase(), ink(frame, { fg: "dim", bold: true }), box)
      if (l.kind === "entry") {
        text(frame, box.x, y, l.keys, ink(frame, { fg: "accent" }), box)
        text(frame, box.x + keyW, y, l.label, ink(frame, { fg: "text" }), box)
      }
    })
  })
}

