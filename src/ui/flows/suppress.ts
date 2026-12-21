// Suppress writes the engine's insert to disk; undo takes the same line out
// again. The engine (src/engines/suppress.ts) decides the comment.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { applyInsert } from "../../engines/suppress.ts"
import type { FileEdit, TextInsert } from "../../engines/types.ts"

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

/** The file's text, or "" when it does not exist: how FileEdit spells a new file. */
function current(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : ""
}

/** Writes `from` → `to` under root, only while the file still holds `from`; "" deletes or creates. */
function swap(root: string, edit: FileEdit, from: string, to: string): void {
  const path = join(root, edit.path)
  if (current(path) !== from) throw new Error(`${edit.path} changed since; try again`)
  if (to === "") unlinkSync(path)
  else writeFileSync(path, to)
}

/** Applies engine's ignore edit to the fallow config. */
export function writeConfigEdit(root: string, edit: FileEdit): void {
  swap(root, edit, edit.before, edit.after)
}

/** Puts the config back as it was; a config Vallow created is deleted. */
export function revertConfigEdit(root: string, edit: FileEdit): void {
  swap(root, edit, edit.after, edit.before)
}

/** Writes every edit, or none: each file must still hold `before`. */
export function writeEdits(root: string, edits: readonly FileEdit[]): void {
  const stale = edits.find((e) => current(join(root, e.path)) !== e.before)
  if (stale) throw new Error(`${stale.path} changed since the preview; try again`)
  for (const e of edits) swap(root, e, e.before, e.after)
}

/** Takes back writeEdits, last file first. */
export function revertEdits(root: string, edits: readonly FileEdit[]): void {
  const stale = edits.find((e) => current(join(root, e.path)) !== e.after)
  if (stale) throw new Error(`${stale.path} changed since; not undone`)
  for (const e of [...edits].reverse()) swap(root, e, e.after, e.before)
}
