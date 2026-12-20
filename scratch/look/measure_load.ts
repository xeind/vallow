// Cold and warm loadTheme time for a few themes, and how much each role moved
// in rescue across all 65. Run: node scratch/look/measure_load.ts
import { themeNames } from "@shikijs/themes"
import { loadTheme } from "../../src/ui/theme/catalog.ts"

for (const name of ["nord", "github-light", "solarized-light"]) {
  const t0 = performance.now()
  await loadTheme(name)
  const t1 = performance.now()
  await loadTheme(name)
  console.log(name, "cold", (t1 - t0).toFixed(1), "ms, warm", (performance.now() - t1).toFixed(2), "ms")
}
const t0 = performance.now()
for (const n of themeNames) await loadTheme(n)
console.log("all", themeNames.length, (performance.now() - t0).toFixed(0), "ms")
