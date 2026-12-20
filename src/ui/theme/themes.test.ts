// Every shipped theme meets the contrast rules in docs/v2/ux/look.md ("Roles"),
// and the terminal probe parses what terminals answer.
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { themeNames as shikiNames } from "@shikijs/themes"
import { loadTheme, themeKind, themeNames } from "./catalog.ts"
import { distance, type Hex, ratio } from "./contrast.ts"
import { fromTerminal, MIN_DISTANCE, type TerminalColors } from "./derive.ts"
import { currentTheme, identity, nightingaleTheme, onColor, palette, type Palette, setTheme, type Theme, themeVersion } from "./roles.ts"
import { isCommentRule } from "./syntax.ts"
import { createPaletteWatcher, parseReply, PALETTE_QUERY } from "./terminal.ts"

after(() => setTheme(nightingaleTheme))

const ansi = (list: string): Hex[] => list.split(" ").map((c) => `#${c}` as Hex)

/** Recorded or published palettes the `terminal` theme must handle. */
const TERMINALS: Record<string, TerminalColors> = {
  // measured in Rex 2026-12-20: OSC 4 answered, OSC 10/11 not
  rex: { ansi: ansi("1d1f21 cc6666 b5bd68 f0c674 81a2be b294bb 8abeb7 c5c8c6 666666 d54e53 b9ca4a e7c547 7aa6da c397d8 70c0b1 eaeaea") },
  "xterm-light": { fg: "#000000", bg: "#ffffff", ansi: ansi("000000 cd0000 00cd00 cdcd00 0000ee cd00cd 00cdcd e5e5e5 7f7f7f ff0000 00ff00 ffff00 5c5cff ff00ff 00ffff ffffff") },
  // a light ground whose ANSI 0 is dark: the ground must come from OSC 11
  "solarized-light": { fg: "#657b83", bg: "#fdf6e3", ansi: ansi("073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5 002b36 cb4b16 586e75 657b83 839496 6c71c4 93a1a1 fdf6e3") },
  silent: { ansi: [] },
}

/** Each broken rule as "role ratio < min". */
function violations(t: Theme): string[] {
  const p = t.palette as Record<keyof Palette, Hex>
  const out: string[] = []
  const need = (what: string, fg: Hex, bg: Hex, min: number) => {
    const r = ratio(fg, bg)
    if (r < min) out.push(`${what} ${r.toFixed(2)} < ${min}`)
  }
  const bg = p.background
  for (const role of ["text", "dim"] as const) {
    need(role, p[role], bg, 4.5)
    need(`${role} on surface`, p[role], p.surface, 4.5)
  }
  for (const role of ["accent", "good", "warn", "bad", "keyword", "string", "func", "tag", "constant", "areaDead", "areaDupes", "areaHealth"] as const) {
    need(role, p[role], bg, 4.5)
  }
  need("comment", p.comment, bg, 3)
  need("faint", p.faint, bg, 1.35)
  need("surface", p.surface, bg, 1.12)
  need("selection", p.selection, bg, 1.3)
  need("onSelection", p.onSelection, p.selection, 4.5)
  setTheme(t)
  for (const role of ["accent", "good", "warn", "bad", "dim", "areaDead", "areaDupes", "areaHealth"] as const) {
    need(`onColor(${role})`, onColor(p[role]), p[role], 4.5)
  }
  // nightingale keeps Go v1's clone colours: its func and tag are 0.046 apart
  if (t !== nightingaleTheme) {
    const apart = (what: string, list: Hex[]) => {
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const d = distance(list[i] as Hex, list[j] as Hex)
          if (d < MIN_DISTANCE) out.push(`${what} ${i},${j} ${d.toFixed(3)} apart`)
        }
    }
    apart("areas and bad", [p.areaDead, p.areaDupes, p.areaHealth, p.bad])
    apart("identity", t.identity as Hex[])
    if (t.identity.length < 2) out.push(`identity has ${t.identity.length} colour`)
  }
  const code = t.syntax.colors["editor.foreground"] as Hex
  need("code foreground", code, bg, 4.5)
  for (const rule of t.syntax.tokenColors) {
    const fg = rule.settings.foreground as Hex | undefined
    if (fg) need(`code ${JSON.stringify(rule.scope ?? "default")}`, fg, bg, isCommentRule(rule) ? 3 : 4.5)
  }
  return out
}

test("the catalog lists nightingale, terminal and every @shikijs/themes theme", () => {
  assert.deepEqual([...themeNames].sort(), ["nightingale", "terminal", ...shikiNames].sort())
  assert.equal(themeNames[0], "nightingale")
})

test("every Shiki theme meets the contrast rules and paints its ground", async () => {
  const failed: string[] = []
  for (const name of shikiNames) {
    const t = await loadTheme(name)
    assert.ok(t, name)
    assert.equal(t.ground, "paint", name)
    assert.equal(t.kind, themeKind(name), `${name}: catalog kind`)
    assert.equal(t.syntax.name, `vallow-${name}`)
    for (const v of violations(t)) failed.push(`${name}: ${v}`)
  }
  assert.deepEqual(failed, [])
})

test("the check reports a palette that breaks the rules", () => {
  const bad = { ...nightingaleTheme, palette: { ...nightingaleTheme.palette, warn: "#3a2a10", selection: "#181616" } }
  const v = violations(bad)
  assert.ok(v.some((x) => x.startsWith("warn ")), v.join("; "))
  assert.ok(v.some((x) => x.startsWith("selection ")), v.join("; "))
  setTheme(nightingaleTheme)
})

test("nightingale meets the contrast rules and keeps the terminal's ground", () => {
  assert.deepEqual(violations(nightingaleTheme), [])
  assert.equal(nightingaleTheme.ground, "terminal")
})

test("the terminal theme meets the contrast rules for each recorded palette", () => {
  const failed: string[] = []
  for (const [name, colors] of Object.entries(TERMINALS)) {
    const t = fromTerminal(colors)
    assert.equal(t.ground, "terminal")
    for (const v of violations(t)) failed.push(`${name}: ${v}`)
  }
  assert.deepEqual(failed, [])
  assert.equal(fromTerminal(TERMINALS["solarized-light"] ?? { ansi: [] }).kind, "light")
  assert.equal(fromTerminal(TERMINALS["rex"] ?? { ansi: [] }).palette.background, "#1d1f21")
})

test("setTheme changes palette and identity in place, and bumps nothing when the theme is the same", async () => {
  const nord = await loadTheme("nord")
  assert.ok(nord)
  setTheme(nightingaleTheme)
  const v = themeVersion()
  setTheme(nightingaleTheme)
  assert.equal(themeVersion(), v)
  setTheme(nord)
  assert.equal(themeVersion(), v + 1)
  assert.equal(currentTheme().name, "nord")
  assert.equal(palette.text, nord.palette.text)
  assert.deepEqual([...identity], nord.identity)
  setTheme(nightingaleTheme)
  assert.equal(palette.accent, "#85a8da")
  assert.equal(identity[0], "#85a8da")
})

test("loadTheme returns undefined for an unknown name", async () => {
  assert.equal(await loadTheme("no-such-theme"), undefined)
  assert.equal(themeKind("no-such-theme"), undefined)
})

test("parseReply reads BEL and ST endings and 4- and 2-digit channels", () => {
  assert.deepEqual(parseReply("4;0;rgb:1d1d/1f1f/2121"), { slot: 0, color: "#1d1f21" })
  assert.deepEqual(parseReply("\x1b]11;rgb:ff/80/00\x07"), { slot: "bg", color: "#ff8000" })
  assert.deepEqual(parseReply("\x1b]10;rgb:ffff/ffff/ffff\x1b\\"), { slot: "fg", color: "#ffffff" })
  assert.deepEqual(parseReply("4;15;rgb:eaea/eaea/eaea"), { slot: 15, color: "#eaeaea" })
  assert.equal(parseReply("4;16;rgb:00/00/00"), undefined)
  assert.equal(parseReply("[4;600;800t"), undefined)
  assert.equal(parseReply("52;c;aGVsbG8="), undefined)
  assert.equal(parseReply("11;?"), undefined)
})

test("the watcher applies a changed palette while the terminal theme is on", async () => {
  const writes: string[] = []
  let redraws = 0
  setTheme(fromTerminal(TERMINALS["rex"] ?? { ansi: [] }))
  const w = createPaletteWatcher({ write: (s) => writes.push(s), changed: () => redraws++, debounceMs: 0 })
  w.reprobe()
  w.reprobe() // debounced: one query
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual(writes, [PALETTE_QUERY])
  assert.equal(w.take("11;rgb:ffff/ffff/ffff"), true)
  assert.equal(w.take("10;rgb:0000/0000/0000"), true)
  assert.equal(w.take("4;15;rgb:eeee/eeee/eeee"), true)
  assert.equal(redraws, 1)
  assert.equal(currentTheme().kind, "light")
  assert.equal(palette.background, "#ffffff")
  assert.equal(w.take("[?62;22c"), false)
  w.stop()
  setTheme(nightingaleTheme)
})
