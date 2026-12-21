// The overlays that show a change before it is written: "ignore in
// .fallowrc" (the scopes, and the config edit of the highlighted one) and
// "fix with fallow" (fallow's plans and the files they change). Each edit is
// a unified diff: removed lines on a red tint, added on a green one, two
// lines of context around each change, the rest folded.
import { center, type Frame, text, widthOf } from "tui"
import { diffLines } from "../../analysis/clone_diff.ts"
import type { FileEdit } from "../../engines/types.ts"
import type { FixView, IgnoreOption } from "../state.ts"
import { ink, mix, palette } from "../theme/roles.ts"
import { type Entrance, entering, overlayBorder } from "./chrome.ts"
import { fit } from "./list.ts"
import { drawPanel } from "./panel.ts"

const CONTEXT = 2

interface Line {
  text: string
  style: "head" | "text" | "dim" | "add" | "del" | "fold" | "pick" | "warn"
}

/** An edit as unified diff lines, unchanged runs folded to CONTEXT lines around each change. */
export function diffOf(e: FileEdit): Line[] {
  const head: Line = { text: e.after === "" ? `${e.path} (deleted)` : e.before === "" ? `${e.path} (new file)` : e.path, style: "head" }
  const split = (t: string) => (t === "" ? [] : t.split("\n"))
  const rows = diffLines(split(e.before), split(e.after))
  const changed = rows.map((r) => r.kind !== "same")
  const near = (i: number) => changed.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some(Boolean)
  const out: Line[] = [head]
  let folded = 0
  rows.forEach((r, i) => {
    if (r.kind === "same" && !near(i)) {
      folded++
      return
    }
    if (folded > 0) out.push({ text: `⋯ ${folded} unchanged line${folded === 1 ? "" : "s"}`, style: "fold" })
    folded = 0
    if (r.kind === "same") out.push({ text: `  ${r.left?.text ?? ""}`, style: "dim" })
    if (r.left && r.kind !== "same") out.push({ text: `- ${r.left.text}`, style: "del" })
    if (r.right && r.kind !== "same") out.push({ text: `+ ${r.right.text}`, style: "add" })
  })
  if (folded > 0 && out.length > 1) out.push({ text: `⋯ ${folded} unchanged line${folded === 1 ? "" : "s"}`, style: "fold" })
  return out
}

export function ignoreLines(p: { options: readonly IgnoreOption[]; index: number; loading: boolean }): Line[] {
  if (p.loading) return [{ text: "reading the fallow config…", style: "dim" }]
  if (p.options.length === 0) return [{ text: "fallow has no config entry for this finding", style: "dim" }]
  const index = Math.max(0, Math.min(p.index, p.options.length - 1))
  const opts: Line[] = p.options.map((o, i) => ({ text: `${o.scope}  ${o.summary}`, style: i === index ? "pick" : "text" }))
  const chosen = p.options[index]
  return [...opts, { text: "", style: "text" }, ...(chosen ? diffOf(chosen.edit) : [])]
}

export function fixLines(f: FixView): Line[] {
  if (f.loading) return [{ text: "fallow plans the fix… (it copies the project, about a second)", style: "dim" }]
  if (f.plans.length === 0) return [{ text: "fallow has no fix for this finding", style: "dim" }]
  const plans: Line[] = f.plans.map((p) => {
    const what = `${p.type.replaceAll("_", " ")}${p.name ? ` ${p.name}` : ""}`
    return p.status === "skipped" ? { text: `${what} · skipped: ${p.skipReason ?? "no reason given"}`, style: "warn" } : { text: what, style: "text" }
  })
  const others: Line[] = f.others > 0 ? [{ text: `also ${f.others} more of fallow's fixes in ${f.edits.length === 1 ? "this file" : "these files"}`, style: "warn" }] : []
  return [...plans, ...others, ...f.edits.flatMap((e) => [{ text: "", style: "text" } as Line, ...diffOf(e)])]
}

/** The overlay: a large centred box; lines past its height end in "… N more lines". */
export function drawEdits(frame: Frame, title: string, lines: readonly Line[], enter?: Entrance): void {
  const screen = frame.rect
  const want = lines.reduce((m, l) => Math.max(m, widthOf(l.text)), widthOf(title) + 4) + 4
  const columns = Math.min(screen.columns - 2, Math.max(40, Math.min(100, want)))
  const rows = Math.min(screen.rows - 2, lines.length + 2)
  if (columns < 12 || rows < 3) return
  const r = entering(screen, center(screen, columns, rows), enter)
  for (let y = r.y; y < r.y + r.rows; y++) text(frame, r.x, y, " ".repeat(r.columns), ink(frame, {}), r)
  const inner = drawPanel(frame, r, { border: overlayBorder(enter), title: [{ text: title, style: ink(frame, { fg: "accent", bold: true }) }] })
  const shown = lines.length > inner.rows ? lines.slice(0, inner.rows - 1) : lines
  const add = mix(palette.surface, palette.good, 0.25)
  const del = mix(palette.surface, palette.bad, 0.25)
  shown.forEach((l, i) => {
    const y = inner.y + i
    const row = { ...inner, y, rows: 1 }
    const bg = l.style === "add" ? add : l.style === "del" ? del : l.style === "pick" ? (palette.selection as `#${string}`) : undefined
    if (bg) text(frame, inner.x, y, " ".repeat(inner.columns), ink(frame, { bg }), row)
    const fg = l.style === "head" ? "accent" : l.style === "dim" || l.style === "fold" ? "dim" : l.style === "warn" ? "warn" : l.style === "pick" ? "onSelection" : "text"
    text(frame, inner.x + 1, y, fit(l.text, inner.columns - 2), ink(frame, { fg, ...(bg ? { bg } : {}), bold: l.style === "head" || l.style === "pick" }), row)
  })
  if (shown.length < lines.length)
    text(frame, inner.x + 1, inner.y + inner.rows - 1, `… ${lines.length - shown.length} more lines`, ink(frame, { fg: "dim" }), inner)
}
