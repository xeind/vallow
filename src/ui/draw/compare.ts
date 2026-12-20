// Two copies of a clone side by side: equal lines dim, lines that differ
// tinted with the differing words picked out (Hunk's split diff). Reads the
// files through the preview's cache, so it is synchronous and stays current
// after an edit.
import { basename } from "node:path"
import { type Frame, type Rect, text, truncate, widthOf } from "tui"
import { type DiffRow, diffLines } from "../../analysis/clone_diff.ts"
import type { Location } from "../../core/types.ts"
import { ink, mix, palette } from "../theme/roles.ts"
import { loadSource } from "./code.ts"

const WORD = /\w+|\s+|[^\w\s]/g

/** Which characters of a and b differ, by word: [start, end) ranges per side. */
export function wordChanges(a: string, b: string): { left: [number, number][]; right: [number, number][] } {
  const ta = a.match(WORD) ?? []
  const tb = b.match(WORD) ?? []
  const offsets = (ts: string[]) => {
    const out: number[] = []
    let at = 0
    for (const t of ts) {
      out.push(at)
      at += t.length
    }
    return out
  }
  const oa = offsets(ta)
  const ob = offsets(tb)
  const left: [number, number][] = []
  const right: [number, number][] = []
  for (const r of diffLines(ta, tb, 0, 0)) {
    // indentation is not a difference: copies at different depths are still the same code
    if (r.kind === "same" || (!r.left?.text.trim() && !r.right?.text.trim())) continue
    if (r.left) left.push([oa[r.left.line] ?? 0, (oa[r.left.line] ?? 0) + r.left.text.length])
    if (r.right) right.push([ob[r.right.line] ?? 0, (ob[r.right.line] ?? 0) + r.right.text.length])
  }
  return { left, right }
}

function linesOf(root: string, at: Location): string[] | null {
  const src = loadSource(root, at.path)
  return src ? src.lines.slice(Math.max(0, at.line - 1), at.endLine ?? at.line) : null
}

/** How a line reads for matching: fallow finds clones by tokens, so whitespace and indentation do not count. */
const shape = (line: string): string => line.trim().replace(/\s+/g, " ")

/** The two copies as diff rows matched by shape, so equal code faces equal code at any indentation. */
export function alignedRows(left: string[], right: string[], aStart: number, bStart: number): DiffRow[] {
  const own = (cell: DiffRow["left"], lines: string[], start: number) => cell && { line: cell.line, text: lines[cell.line - start] ?? "" }
  return diffLines(left.map(shape), right.map(shape), aStart, bStart).map((r) => {
    const l = own(r.left, left, aStart)
    const rt = own(r.right, right, bStart)
    return { kind: r.kind, ...(l ? { left: l } : {}), ...(rt ? { right: rt } : {}) }
  })
}

export interface CompareOptions {
  root: string
  copies: [Location, Location]
  /** Rows scrolled from the first difference. */
  offset: number
  /** The clone's identity colour, for the tint. */
  tone: `#${string}`
}

/** Draws the header line and the split diff in r. */
export function drawCompare(frame: Frame, r: Rect, o: CompareOptions): void {
  const [a, b] = o.copies
  const left = linesOf(o.root, a)
  const right = linesOf(o.root, b)
  if (!left || !right) {
    text(frame, r.x + 1, r.y, `cannot read ${!left ? a.path : b.path}`, ink(frame, { fg: "dim" }), r)
    return
  }
  const rows = alignedRows(left, right, a.line, b.line)
  const differ = rows.filter((x) => x.kind !== "same").length

  // header: clone-one.ts:1 ↔ clone-two.ts:1 · 1 line differs; when it is
  // too wide, the verdict goes first so the names are what gets cut
  const verdict = differ === 0 ? "identical" : `${differ} line${differ === 1 ? "" : "s"} differ${differ === 1 ? "s" : ""}`
  const names = `${basename(a.path)}:${a.line} ↔ ${basename(b.path)}:${b.line}`
  const vStyle = ink(frame, { fg: differ === 0 ? "good" : "warn" })
  if (widthOf(names) + 3 + widthOf(verdict) <= r.columns - 1) {
    const x = text(frame, r.x + 1, r.y, names, ink(frame, { fg: "accent" }), r)
    text(frame, x, r.y, ` · ${verdict}`, vStyle, r)
  } else {
    const x = text(frame, r.x + 1, r.y, verdict, vStyle, r)
    text(frame, x, r.y, ` · ${truncate(names, Math.max(1, r.columns - 1 - (x - r.x) - 3))}`, ink(frame, { fg: "accent" }), r)
  }

  const body = { x: r.x, y: r.y + 2, columns: r.columns, rows: r.rows - 2 }
  if (body.rows <= 0) return
  const first = Math.max(0, rows.findIndex((x) => x.kind !== "same"))
  const start = Math.max(0, Math.min(first - 2 + o.offset, rows.length - body.rows))
  const half = Math.floor((body.columns - 1) / 2)
  const numW = Math.max(3, String(Math.max(a.endLine ?? a.line, b.endLine ?? b.line)).length)
  const tint = mix(palette.surface, o.tone, 0.22)
  const strong = mix(palette.surface, o.tone, 0.55)

  for (let i = 0; i < body.rows && start + i < rows.length; i++) {
    const row = rows[start + i] as DiffRow
    const y = body.y + i
    const words = row.kind === "changed" && row.left && row.right ? wordChanges(row.left.text, row.right.text) : undefined
    const side = (cx: number, cell: DiffRow["left"], ranges: [number, number][] | undefined) => {
      const clip = { x: cx, y, columns: half, rows: 1 }
      const same = row.kind === "same"
      const bg = same ? undefined : cell ? tint : palette.surface
      if (bg) text(frame, cx, y, " ".repeat(half), ink(frame, { bg: bg as `#${string}` }), clip)
      if (!cell) return
      const on = bg ? { bg: bg as `#${string}` } : {}
      let tx = text(frame, cx, y, `${String(cell.line).padStart(numW)} `, ink(frame, { fg: same ? "faint" : "dim", ...on }), clip)
      if (same || !ranges) {
        text(frame, tx, y, truncate(cell.text, half - numW - 1), ink(frame, { fg: same ? "dim" : "text", ...on }), clip)
        return
      }
      // the words that differ stand on a stronger tint; a narrow side starts
      // the line just before its first difference, so the difference shows
      const room = half - numW - 1
      const firstDiff = ranges[0]?.[0] ?? 0
      const lead = Math.min(8, Math.floor(room / 4))
      let at = firstDiff > room - lead ? Math.max(0, firstDiff - lead) : 0
      if (at > 0) tx = text(frame, tx, y, "…", ink(frame, { fg: "dim", ...on }), clip)
      for (const [rs, e] of ranges) {
        const s = Math.max(rs, at)
        if (e <= s) continue
        tx = text(frame, tx, y, cell.text.slice(at, s), ink(frame, { fg: "text", ...on }), clip)
        tx = text(frame, tx, y, cell.text.slice(s, e), ink(frame, { fg: "text", bg: strong, bold: true }), clip)
        at = e
      }
      text(frame, tx, y, cell.text.slice(at), ink(frame, { fg: "text", ...on }), clip)
    }
    side(body.x, row.left, words?.left)
    text(frame, body.x + half, y, "│", ink(frame, { fg: "faint" }), body)
    side(body.x + half + 1, row.right, words?.right)
  }
}
