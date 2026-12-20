import { themeNames } from "@shikijs/themes"
import { loadTheme } from "../../src/ui/theme/catalog.ts"
const sizes: Record<number, string[]> = {}
for (const n of themeNames) { const t = await loadTheme(n); if (!t) continue; (sizes[t.identity.length] ??= []).push(n) }
for (const [k, v] of Object.entries(sizes)) console.log(k, v.length, k < "5" ? v.join(" ") : "")
const nord = await loadTheme("nord"); console.log("nord areas", nord?.palette.areaDead, nord?.palette.areaDupes, nord?.palette.areaHealth, "identity", nord?.identity.join(" "))
