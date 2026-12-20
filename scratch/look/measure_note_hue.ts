// For the ✎ colour: each candidate's hue distance (OKLab without lightness)
// to the nearest of accent, good, warn and bad, per theme.
// Usage: node scratch/look/measure_note_hue.ts [theme…]
import { loadTheme } from "../../src/ui/theme/catalog.ts"
import { type Hex, hueDistance } from "../../src/ui/theme/contrast.ts"
import { fromTerminal } from "../../src/ui/theme/derive.ts"
import type { Palette } from "../../src/ui/theme/roles.ts"

const rex = "1d1f21 cc6666 b5bd68 f0c674 81a2be b294bb 8abeb7 c5c8c6 666666 d54e53 b9ca4a e7c547 7aa6da c397d8 70c0b1 eaeaea".split(" ").map((c) => `#${c}` as Hex)
for (const name of process.argv.slice(2)) {
  const t = name === "rex" ? fromTerminal({ ansi: rex }) : await loadTheme(name)
  if (!t) continue
  const p = t.palette as Record<keyof Palette, Hex>
  const score = (c: Hex) => Math.min(...[p.accent, p.good, p.warn, p.bad].map((m) => hueDistance(c, m)))
  const cells = (["keyword", "tag", "constant", "string", "func", "noteUser"] as const).map((r) => `${r} ${p[r]} ${score(p[r]).toFixed(3)}`)
  console.log(`${name.padEnd(22)} ${cells.join("  ")}`)
}
