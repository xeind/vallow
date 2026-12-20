// Runs probeAtStart as Vallow does, then listens 1 s in raw mode and records
// every byte that arrives after it: anything here would reach tui as keys.
// Usage: node scratch/look/probe_leak.ts <out.json>
import { writeFileSync } from "node:fs"
import { probeAtStart } from "../../src/ui/theme/terminal.ts"

const out = process.argv[2] ?? "/tmp/probe_leak.json"
const t0 = performance.now()
const colors = await probeAtStart()
const ms = performance.now() - t0
let after = ""
process.stdin.setRawMode(true)
process.stdin.on("data", (d: Buffer) => {
  after += d.toString("latin1")
})
process.stdin.resume()
setTimeout(() => {
  process.stdin.setRawMode(false)
  writeFileSync(out, JSON.stringify({ ms: Math.round(ms), answered: colors !== undefined, slots: colors?.ansi.filter(Boolean).length ?? 0, after: JSON.stringify(after) }))
  process.exit(0)
}, 1000)
