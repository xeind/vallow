// Side-by-side diff of two copies of a duplicated block, so the user sees
// what differs between them before deciding to extract it.
import { readFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import type { Location } from "../core/types.ts"

export interface DiffRow {
  /** same: both sides equal; changed: a pair that differs; left/right: a line on one side only. */
  kind: "same" | "changed" | "left" | "right"
  left?: { line: number; text: string }
  right?: { line: number; text: string }
}

/** Line diff by longest common subsequence; a run of removals next to a run of additions pairs up as "changed". */
export function diffLines(a: string[], b: string[], aStart = 1, bStart = 1): DiffRow[] {
  const n = a.length
  const m = b.length
  // lcs[i][j]: length of the common subsequence of a[i..] and b[j..]
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    const row = lcs[i] ?? []
    const below = lcs[i + 1] ?? []
    for (let j = m - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const rows: DiffRow[] = []
  const lefts: DiffRow["left"][] = []
  const rights: DiffRow["right"][] = []
  const flush = (): void => {
    const k = Math.max(lefts.length, rights.length)
    for (let x = 0; x < k; x++) {
      const left = lefts[x]
      const right = rights[x]
      rows.push({ kind: left && right ? "changed" : left ? "left" : "right", ...(left ? { left } : {}), ...(right ? { right } : {}) })
    }
    lefts.length = 0
    rights.length = 0
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    const ai = a[i]
    const bj = b[j]
    if (i < n && j < m && ai === bj) {
      flush()
      rows.push({ kind: "same", left: { line: aStart + i, text: ai ?? "" }, right: { line: bStart + j, text: bj ?? "" } })
      i++
      j++
    } else if (j >= m || (i < n && (lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0))) {
      lefts.push({ line: aStart + i, text: ai ?? "" })
      i++
    } else {
      rights.push({ line: bStart + j, text: bj ?? "" })
      j++
    }
  }
  flush()
  return rows
}

async function linesOf(root: string, at: Location): Promise<string[]> {
  const text = await readFile(isAbsolute(at.path) ? at.path : join(root, at.path), "utf8")
  return text.split(/\r?\n/).slice(at.line - 1, at.endLine ?? at.line)
}

/** The diff between two clone instances, read from disk. Throws when a file cannot be read. */
export async function cloneDiff(root: string, a: Location, b: Location): Promise<DiffRow[]> {
  const [left, right] = await Promise.all([linesOf(root, a), linesOf(root, b)])
  return diffLines(left, right, a.line, b.line)
}
