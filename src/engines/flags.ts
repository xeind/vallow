// `fallow flags`: feature flags and environment gates. `feature_flags` lists
// every read; with `--retirement` (3.30+) fallow adds `retirement.flags`, the
// flags that look removable, with their age and reasons.
import { findingId, uniqueIds } from "../core/id.ts"
import { actions, ENGINE } from "./convert.ts"
import { arr, num, obj, parseEnvelope, str, strs } from "./json.ts"
import type { Obj } from "./json.ts"
import type { FlagFinding } from "../core/types.ts"

export function parseFlags(text: string): FlagFinding[] {
  const root = parseEnvelope(text)
  const retirement = new Map<string, Obj>()
  for (const f of arr(obj(root["retirement"])["flags"])) retirement.set(str(obj(f)["flag_name"]), obj(f))

  // One finding per flag name; each read becomes a site.
  const byName = new Map<string, FlagFinding>()
  for (const item of arr(root["feature_flags"])) {
    const o = obj(item)
    const name = str(o["flag_name"])
    const site = { path: str(o["path"]), line: num(o["line"]) }
    const known = byName.get(name)
    if (known) {
      known.sites.push(site)
      continue
    }
    const confidence = str(o["confidence"])
    const r = retirement.get(name)
    const age = r?.["age_days"]
    byName.set(name, {
      id: findingId([ENGINE, "feature-flag", name]),
      engine: ENGINE,
      rule: "feature-flag",
      type: "flag",
      at: site,
      name,
      kind: str(o["kind"]),
      ...(confidence ? { confidence } : {}),
      ...(typeof age === "number" ? { ageDays: age } : {}),
      reasons: strs(r?.["reasons"]),
      sites: [site],
      actions: actions(o["actions"]),
    })
  }
  return uniqueIds([...byName.values()])
}
