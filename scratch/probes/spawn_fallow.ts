// Probe: can a scriptc binary run fallow and parse its JSON?
// Usage: spawn_fallow <root>
import { spawnSync } from "node:child_process"

const root = process.argv[2] ?? "."
const t0 = Date.now()
const r = spawnSync("fallow", ["--format", "json", "--quiet", "--root", root], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
})
const ms = Date.now() - t0
const out = typeof r.stdout === "string" ? r.stdout : ""
console.log(`exit=${r.status} ms=${ms} bytes=${out.length} error=${r.error ? String(r.error) : "none"}`)

const parsed: unknown = out ? JSON.parse(out) : null
if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
  const obj = parsed as Record<string, unknown>
  for (const key of Object.keys(obj)) {
    const v = obj[key]
    const size = Array.isArray(v) ? `array(${v.length})` : typeof v
    console.log(`${key}: ${size}`)
  }
} else {
  console.log("no JSON object")
}
