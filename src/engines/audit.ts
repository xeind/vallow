// `fallow audit --base <ref>`: the same checks as a full run, limited to the
// files a branch changed. Each item fallow attributes to the branch carries
// `introduced: true`; the result lists those ids.
import { uniqueIds } from "../core/id.ts"
import type { Finding, RunResult } from "../core/types.ts"
import { clone, complexity, deadCodeSections, diagnostics } from "./convert.ts"
import { arr, num, obj, parseEnvelope, requireSection, str } from "./json.ts"

export function parseAudit(text: string): RunResult {
  const root = parseEnvelope(text)
  // fallow leaves the sections out when the branch changed no file.
  if (root["changed_files_count"] !== 0) requireSection(root, "dead_code", "duplication", "complexity")
  const pairs: Array<{ finding: Finding; introduced: boolean }> = []
  for (const d of deadCodeSections(obj(root["dead_code"]))) {
    pairs.push({ finding: d.finding, introduced: d.raw["introduced"] === true })
  }
  for (const g of arr(obj(root["duplication"])["clone_groups"])) {
    pairs.push({ finding: clone(g), introduced: obj(g)["introduced"] === true })
  }
  for (const c of arr(obj(root["complexity"])["findings"])) {
    pairs.push({ finding: complexity(c), introduced: obj(c)["introduced"] === true })
  }
  // uniqueIds keeps the order, so the flags still line up with the findings.
  const findings = uniqueIds(pairs.map((p) => p.finding))
  const diags = diagnostics(obj(root["dead_code"])["workspace_diagnostics"])
  return {
    engineVersion: str(root["version"]),
    elapsedMs: num(root["elapsed_ms"]),
    findings,
    ...(diags.length > 0 ? { diagnostics: diags } : {}),
    audit: {
      base: str(root["base_ref"]),
      verdict: str(root["verdict"]),
      changedFiles: num(root["changed_files_count"]),
      introduced: findings.filter((_, i) => pairs[i]?.introduced === true).map((f) => f.id),
    },
  }
}
