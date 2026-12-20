// Draws a mock Vallow screen from a theme's real roles, in truecolor, so a
// derived theme can be judged by eye before ui wires themes into draw/.
// Usage: node scratch/look/preview_theme.ts nord github-light terminal
import { loadTheme } from "../../src/ui/theme/catalog.ts"
import { onColor, setTheme, signOn, palette, identity, currentTheme } from "../../src/ui/theme/roles.ts"
import { probeAtStart } from "../../src/ui/theme/terminal.ts"
import { ratio, distance, type Hex } from "../../src/ui/theme/contrast.ts"

const rgb = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)).join(";")
const W = Math.min(96, (process.stdout.columns ?? 97) - 1)
let ground = ""

function seg(text: string, fg?: string, bg?: string, bold = false): string {
  const b = bg ?? ground
  return `${bold ? "\x1b[1m" : ""}${fg ? `\x1b[38;2;${rgb(fg)}m` : ""}${b ? `\x1b[48;2;${rgb(b)}m` : ""}${text}\x1b[0m`
}

function line(parts: string[], used: number, bg?: string): string {
  return parts.join("") + seg(" ".repeat(Math.max(0, W - used)), undefined, bg)
}

function draw(): void {
  const p = palette
  const t = currentTheme()
  ground = t.ground === "paint" ? p.background : ""
  const out: string[] = []
  const title = ` ${t.name} (${t.kind}, ground ${t.ground}) `
  out.push(line([seg(title, p.accent, undefined, true)], title.length))
  const tabs = [
    [" Dead Code 12 ", p.areaDead],
    [" Dupes 4 ", p.areaDupes],
    [" Health 3 ", p.areaHealth],
  ] as const
  let used = 0
  const tabParts = tabs.map(([s, c], i) => {
    used += s.length + 1
    return seg(s, c, undefined, i === 0) + seg(" ", undefined)
  })
  out.push(line(tabParts, used))
  out.push(line([seg("─".repeat(W), p.faint)], W))
  const rows: [string, string, string, string?][] = [
    ["unusedFn", "src/lib/util.ts:42", "export"],
    ["formatReport", "src/report/format.ts:118", "export"],
    ["classify", "src/health/classify.ts:7", "export", "bad"],
  ]
  rows.forEach(([name, path, kind, badge], i) => {
    const sel = i === 1
    const bg = sel ? p.selection : undefined
    const fg = sel ? p.onSelection : p.text
    const parts = [seg(sel ? " ▌" : "  ", p.accent, bg), seg(name.padEnd(16), fg, bg, sel), seg(path.padEnd(30), sel ? p.onSelection : p.dim, bg), seg(kind.padEnd(8), p.faint, bg)]
    let u = 2 + 16 + 30 + 8
    // the comment badges as signOn draws them on this row's ground
    for (const [glyph, c] of [
      ["✎2", p.noteUser],
      ["◆1", p.accent],
    ] as const) {
      const s = signOn(c, bg ?? p.background)
      parts.push(seg(` ${glyph} `, s.fg, s.bg ?? bg, true))
      u += 4
    }
    if (badge) {
      parts.push(seg(" critical ", onColor(p.bad), p.bad, true))
      u += 10
    }
    out.push(line(parts, u, bg))
  })
  const stats: [string, string][] = [
    ["Severity", "high"],
    ["Cyclomatic", "24"],
  ]
  for (const [k, v] of stats) out.push(line([seg("  "), seg(k.padEnd(14), p.dim, p.surface), seg(v.padEnd(10), p.text, p.surface)], 26))
  // a thread: the user's comment, the agent's reply, then a resolved thread drawn dim with ✓
  out.push(line([seg("  ✎ you", p.noteUser, undefined, true), seg("  2m ago", p.dim)], 15))
  out.push(line([seg("  │ ", p.noteUser), seg("why is this still exported?", p.text)], 31))
  out.push(line([seg("    ◆ agy", p.accent, undefined, true), seg("  just now", p.dim)], 19))
  out.push(line([seg("    │ ", p.accent), seg("nothing imports it; removed in b.ts", p.text)], 41))
  out.push(line([seg("  ✓ ", p.good), seg("✎ you  resolved · drop the old parser", p.dim)], 42))
  // the composer: a raised field framed in the user's colour, caret in accent
  const draft = " use the shared formatter here"
  out.push(line([seg("  ╭─ comment on useA ", p.noteUser), seg("ctrl+s save · esc keep draft", p.dim)], 48))
  out.push(line([seg("  │", p.noteUser), seg(draft, p.text, p.surface), seg("▏", p.accent, p.surface), seg(" ".repeat(24), undefined, p.surface)], 3 + draft.length + 25))
  out.push(line([seg("  │", p.noteUser), seg(" second line".padEnd(draft.length + 25), p.dim, p.surface)], 3 + draft.length + 25))
  out.push(line([seg("  status: ", p.dim), seg("✎ 3 open", p.noteUser, undefined, true)], 18))
  out.push(line([seg("  "), seg(" ok ", onColor(p.good), p.good, true), seg(" "), seg(" warn ", onColor(p.warn), p.warn, true), seg(" "), seg(" bad ", onColor(p.bad), p.bad, true), seg("  ▲ 2 fixed", p.good), seg("  ⚠ 1 warning", p.warn), seg("  ✗ failed", p.bad)], 2 + 4 + 1 + 6 + 1 + 5 + 11 + 13 + 10))
  out.push(line([seg("─".repeat(W), p.faint)], W))
  const comment = "// keep in sync with v1"
  out.push(line([seg("  12 ", p.faint), seg(comment, p.comment)], 5 + comment.length))
  out.push(
    line(
      [seg("  13 ", p.faint), seg("export ", p.keyword), seg("function ", p.keyword), seg("classify", p.func), seg("(x: ", p.text), seg("Node", p.tag), seg(") { return ", p.text), seg('"dead"', p.string), seg(" ?? ", p.text), seg("42", p.constant), seg(" }", p.text)],
      5 + 7 + 9 + 8 + 4 + 4 + 11 + 6 + 4 + 2 + 2,
    ),
  )
  out.push(line([seg("  clones: "), ...identity.map((c, i) => seg(` copy${i + 1} `, c))], 10 + identity.length * 7))
  out.push(line([seg("  text ", p.text), seg("dim ", p.dim), seg("faint ", p.faint), seg("accent", p.accent)], 24))
  const bg = p.background as Hex
  const num = `  dim/text ${ratio(p.dim as Hex, bg).toFixed(2)}/${ratio(p.text as Hex, bg).toFixed(2)}  dist(dim,text) ${distance(p.dim as Hex, p.text as Hex).toFixed(3)}  dead ${p.areaDead} dupes ${p.areaDupes} health ${p.areaHealth}`
  out.push(line([seg(num, p.dim)], num.length))
  console.log(out.join("\n"))
}

await probeAtStart()
for (const name of process.argv.slice(2)) {
  const t = await loadTheme(name)
  if (!t) {
    console.log(`${name}: not loaded`)
    continue
  }
  setTheme(t)
  draw()
  console.log()
}
