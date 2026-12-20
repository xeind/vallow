// The edit that silences one finding: fallow's own `fallow-ignore` comment,
// inserted above the finding. This module returns the edit; ux applies it.
import type { Action, Finding } from "../core/types.ts"
import type { SuppressResult, TextInsert } from "./types.ts"

function actionsOf(f: Finding): Action[] {
  return "actions" in f ? f.actions : []
}

/**
 * The comment to insert and whether it covers the whole file. The finding's
 * own `suppress-line` or `suppress-file` action carries the text. Complexity
 * findings keep no actions, so they get the one comment fallow always offers
 * for them.
 */
function pickComment(f: Finding): { comment: string; fileLevel: boolean } | undefined {
  const acts = actionsOf(f)
  const line = acts.find((a) => a.type === "suppress-line" && a.comment)
  const file = acts.find((a) => a.type === "suppress-file" && a.comment)
  // A finding with no line can only take the file-level comment.
  const first = f.at.line > 0 ? (line ?? file) : file
  if (first?.comment) return { comment: first.comment, fileLevel: first === file }
  if (f.type === "complexity") return { comment: "// fallow-ignore-next-line complexity", fileLevel: false }
  return undefined
}

/**
 * The insert that suppresses `finding`. `path` is the finding's file as an
 * absolute path and `source` its current text. Nothing is written.
 */
export function suppressEdit(finding: Finding, path: string, source: string): SuppressResult {
  if (path.endsWith(".json")) return { ok: false, reason: "JSON has no comments; add the finding to the fallow config instead" }
  const pick = pickComment(finding)
  if (!pick) return { ok: false, reason: "fallow offers no suppression for this finding" }
  const lines = source.split("\n")
  if (pick.fileLevel) return { ok: true, edit: { path, line: 1, text: pick.comment } }
  const line = finding.at.line
  if (line > lines.length) return { ok: false, reason: "the file changed since the report; run again first" }
  const target = lines[line - 1] ?? ""
  const indent = target.slice(0, target.length - target.trimStart().length)
  return { ok: true, edit: { path, line, text: indent + pick.comment } }
}

/** `source` with the edit's line inserted. Keeps the file's line ending. */
export function applyInsert(source: string, edit: TextInsert): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n"
  const lines = source.split(eol)
  lines.splice(edit.line - 1, 0, edit.text)
  return lines.join(eol)
}
