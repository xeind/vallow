// Hand-checked readers for parsed JSON. A native build throws on an
// unchecked `as T` cast where Node does not, so every field goes through one
// of these.
export type Obj = Record<string, unknown>

export function obj(v: unknown): Obj {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {}
}
export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}
export function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : ""
}
export function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0
}
export function strs(v: unknown): string[] {
  return arr(v).map(str).filter((s) => s !== "")
}

/**
 * Parses fallow's stdout. fallow reports its own failures as
 * `{"error":true,"message":…}` on stdout, so those throw here.
 */
export function parseEnvelope(text: string): Obj {
  const root = obj(JSON.parse(text))
  if (root["error"] === true) throw new Error(`fallow: ${str(root["message"]) || "unknown error"}`)
  return root
}
