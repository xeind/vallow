// How badge colours (accent ◆, warn, bad ✗, noteUser ✎) read on the selected
// row's ground, per theme: the themes where one falls under 3:1.
// Usage: node scratch/look/measure_badges.ts
import { loadTheme, themeNames } from "../../src/ui/theme/catalog.ts"
import { type Hex, ratio } from "../../src/ui/theme/contrast.ts"
import type { Palette } from "../../src/ui/theme/roles.ts"

let under = 0
for (const name of themeNames) {
  const t = await loadTheme(name)
  if (!t) continue
  const p = t.palette as Record<keyof Palette, Hex>
  const low = (["accent", "warn", "bad", "good", "noteUser"] as const)
    .map((r) => [r, ratio(p[r], p.selection)] as const)
    .filter(([, v]) => v < 3)
  if (low.length) {
    under++
    console.log(`${name.padEnd(28)} ${low.map(([r, v]) => `${r} ${v.toFixed(2)}`).join("  ")}  (onSelection ${ratio(p.onSelection, p.selection).toFixed(2)})`)
  }
}
console.log(`${under} of ${themeNames.length} themes have a badge colour under 3:1 on selection`)
