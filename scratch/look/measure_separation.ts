// For every theme: OKLab distance between dim and text, and the closest pair
// among the three area colours. Usage: node scratch/look/measure_separation.ts
import { loadTheme, themeNames } from "../../src/ui/theme/catalog.ts"
import { distance, type Hex, ratio } from "../../src/ui/theme/contrast.ts"
import type { Palette } from "../../src/ui/theme/roles.ts"

const rows: { name: string; dimText: number; dimR: number; textR: number; areas: number; pair: string }[] = []
for (const name of themeNames) {
  const t = await loadTheme(name)
  if (!t) continue
  const p = t.palette as Record<keyof Palette, Hex>
  const pairs: [string, Hex, string, Hex][] = [
    ["dead", p.areaDead, "dupes", p.areaDupes],
    ["dead", p.areaDead, "health", p.areaHealth],
    ["dupes", p.areaDupes, "health", p.areaHealth],
  ]
  let min = Infinity
  let pair = ""
  for (const [an, a, bn, b] of pairs) {
    const d = distance(a, b)
    if (d < min) {
      min = d
      pair = `${an} ${a} / ${bn} ${b}`
    }
  }
  rows.push({ name, dimText: distance(p.dim, p.text), dimR: ratio(p.dim, p.background), textR: ratio(p.text, p.background), areas: min, pair })
}
const show = (r: (typeof rows)[number]) =>
  `${r.name.padEnd(28)} dim-text ${r.dimText.toFixed(3)} (${r.dimR.toFixed(2)}/${r.textR.toFixed(2)})  areas ${r.areas.toFixed(3)} ${r.pair}`
console.log("-- closest dim/text")
for (const r of [...rows].sort((x, y) => x.dimText - y.dimText).slice(0, 15)) console.log(show(r))
console.log("-- closest areas")
for (const r of [...rows].sort((x, y) => x.areas - y.areas).slice(0, 15)) console.log(show(r))
