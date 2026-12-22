// Finding ids: short, stable across re-runs, and safe for a native build
// (FNV-1a by hand instead of node:crypto).

function fnv1a(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

/**
 * An id from the parts that name a finding. Leave line numbers out where a
 * symbol names the finding, so editing above it does not change its id.
 */
export function findingId(parts: Array<string | number | undefined>): string {
  return fnv1a(parts.map((p) => (p === undefined ? "" : String(p))).join("\u0000"))
}

/** Makes repeated ids unique in order: the second "ab12cd34" becomes "ab12cd34-2". */
export function uniqueIds<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const n = (seen.get(item.id) ?? 0) + 1
    seen.set(item.id, n)
    return n === 1 ? item : { ...item, id: `${item.id}-${n}` }
  })
}

/**
 * A new note's id, "user-1f3a9c02". Random, not counted: a count gives out a
 * deleted note's id again, and two sessions on one project count alike.
 */
export function newNoteId(author: "user" | "agent"): string {
  return `${author}-${Math.floor(Math.random() * 2 ** 32).toString(16).padStart(8, "0")}`
}
