// Suppress writes the engine's insert to disk; undo takes the same line out
// again. The engine (src/engines/suppress.ts) decides the comment.
import { readFileSync, writeFileSync } from "node:fs"
import { applyInsert } from "../../engines/suppress.ts"
import type { TextInsert } from "../../engines/types.ts"

export function writeSuppression(edit: TextInsert): void {
  writeFileSync(edit.path, applyInsert(readFileSync(edit.path, "utf8"), edit))
}

/** Removes an inserted comment, if its line still holds it. Keeps CRLF. */
export function removeSuppression(edit: TextInsert): void {
  const source = readFileSync(edit.path, "utf8")
  const eol = source.includes("\r\n") ? "\r\n" : "\n"
  const lines = source.split(eol)
  if (lines[edit.line - 1]?.trim() !== edit.text.trim()) {
    throw new Error(`line ${edit.line} no longer holds the comment`)
  }
  lines.splice(edit.line - 1, 1)
  writeFileSync(edit.path, lines.join(eol))
}
