// `fallow inspect --file <path>`: one file's exports, importers and findings
// in one query. fallow nests a sub-report per kind of evidence under
// `evidence.<name>.data`.
import { uniqueIds } from "../core/id.ts"
import type { Finding } from "../core/types.ts"
import { clone, complexity, deadCodeSections } from "./convert.ts"
import { arr, num, obj, parseEnvelope, str, strs } from "./json.ts"
import type { Inspection } from "./types.ts"

export function parseInspection(text: string): Inspection {
  const root = parseEnvelope(text)
  const identity = obj(root["identity"])
  const evidence = obj(root["evidence"])
  const data = (name: string) => obj(obj(evidence[name])["data"])
  const trace = data("trace_file")
  const complexityData = data("complexity")

  const findings: Finding[] = [
    ...deadCodeSections(data("dead_code")).map((d) => d.finding),
    ...arr(data("duplication")["clone_groups"]).map(clone),
    ...arr(complexityData["findings"]).map(complexity),
  ]
  const summary = obj(complexityData["summary"])
  return {
    file: str(identity["file"]) || str(obj(root["target"])["file"]),
    reachable: identity["is_reachable"] === true,
    entryPoint: identity["is_entry_point"] === true,
    exportCount: num(identity["export_count"]),
    importCount: num(identity["import_count"]),
    importedByCount: num(identity["imported_by_count"]),
    exports: arr(trace["exports"]).map((e) => ({
      name: str(obj(e)["name"]),
      typeOnly: obj(e)["is_type_only"] === true,
      referenceCount: num(obj(e)["reference_count"]),
    })),
    importedBy: strs(trace["imported_by"]),
    findings: uniqueIds(findings),
    ...("functions_analyzed" in summary
      ? {
          health: {
            functions: num(summary["functions_analyzed"]),
            aboveThreshold: num(summary["functions_above_threshold"]),
            cyclomaticLimit: num(summary["max_cyclomatic_threshold"]),
            cognitiveLimit: num(summary["max_cognitive_threshold"]),
          },
        }
      : {}),
  }
}
