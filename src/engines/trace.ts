// `fallow dead-code --trace`, `--trace-dependency` and `fallow trace --path`:
// the evidence behind a finding, as plain data a client draws as a tree.
import { arr, num, obj, parseEnvelope, str, strs } from "./json.ts"
import type { DependencyTrace, ExportTrace, PathTrace, Trace, TraceTarget } from "./types.ts"

/** The fallow arguments for a trace target (after the global flags). */
export function traceArgs(t: TraceTarget): string[] {
  switch (t.type) {
    case "export":
      return ["dead-code", "--trace", `${t.file}:${t.name}`]
    case "dependency":
      return ["dead-code", "--trace-dependency", t.name]
    case "path":
      return ["trace", "--path", t.from, t.to]
  }
}

export function parseTrace(type: TraceTarget["type"], text: string): Trace {
  const o = parseEnvelope(text)
  switch (type) {
    case "export":
      return parseExportTrace(o)
    case "dependency":
      return parseDependencyTrace(o)
    case "path":
      return parsePathTrace(o)
  }
}

function parseExportTrace(o: Record<string, unknown>): ExportTrace {
  return {
    type: "export",
    file: str(o["file"]),
    exportName: str(o["export_name"]),
    used: o["is_used"] === true,
    fileReachable: o["file_reachable"] === true,
    entryPoint: o["is_entry_point"] === true,
    references: arr(o["direct_references"]).map((r) => ({ file: str(obj(r)["from_file"]), kind: str(obj(r)["kind"]) })),
    reExportChains: arr(o["re_export_chains"]).map((c) => ({
      barrel: str(obj(c)["barrel_file"]),
      exportedAs: str(obj(c)["exported_as"]),
      referenceCount: num(obj(c)["reference_count"]),
    })),
    reason: str(o["reason"]),
  }
}

function parseDependencyTrace(o: Record<string, unknown>): DependencyTrace {
  return {
    type: "dependency",
    name: str(o["package_name"]),
    used: o["is_used"] === true,
    importCount: num(o["import_count"]),
    usedInScripts: o["used_in_scripts"] === true,
    importedBy: strs(o["imported_by"]),
    typeOnlyImportedBy: strs(o["type_only_imported_by"]),
    unusedIn: strs(o["unused_in"]),
  }
}

function parsePathTrace(o: Record<string, unknown>): PathTrace {
  return {
    type: "path",
    from: str(o["from"]),
    to: str(o["to"]),
    reachable: o["reachable"] === true,
    hops: arr(o["path"]).map((h) => ({
      from: str(obj(h)["from"]),
      to: str(obj(h)["to"]),
      line: num(obj(h)["import_line"]),
      typeOnly: obj(h)["type_only"] === true,
      dynamic: obj(h)["dynamic"] === true,
    })),
    reason: str(o["reason"]),
  }
}
