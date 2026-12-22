// "Mark a false positive once": the edit that adds a finding to the project's
// fallow config. An existing config is edited as text, never parsed and
// written back, so a .jsonc file keeps its comments and layout. Port of
// vallow.nvim lua/vallow/ignore.lua. This module returns the edit; ux writes it.
import { readFile, realpath } from "node:fs/promises"
import { basename, dirname } from "node:path"
import type { Finding } from "../core/types.ts"
import { configPath } from "./run.ts"
import type { IgnoreResult, IgnoreScope } from "./types.ts"

const CONFIG_JSON = ".fallowrc.json"

/** The config an ignore edits, or why Vallow cannot edit the one fallow reads. */
export type ConfigFile = { path: string; text: string } | { refused: string }

/** Index of the bracket closing the one at `open`, skipping strings and comments. -1 when unbalanced. */
export function matchBracket(text: string, open: number): number {
  const closer = text[open] === "{" ? "}" : text[open] === "[" ? "]" : ""
  if (closer === "") return -1
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      i = endOfString(text, i)
    } else if (c === "/" && text[i + 1] === "/") {
      i = endOfLine(text, i)
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2)
      i = end < 0 ? text.length : end + 1
    } else if (c === "{" || c === "[") {
      depth++
    } else if (c === "}" || c === "]") {
      depth--
      if (depth === 0) return c === closer ? i : -1
    }
  }
  return -1
}

function endOfString(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\\") i++
    else if (text[i] === '"') return i
  }
  return text.length
}

function endOfLine(text: string, from: number): number {
  const nl = text.indexOf("\n", from)
  return nl < 0 ? text.length : nl
}

/** Index of the last character in text[from, to) that is code: not blank, not in a comment. -1 when none. */
function lastCode(text: string, from: number, to: number): number {
  let last = -1
  for (let i = from; i < to; i++) {
    const c = text[i] ?? ""
    if (c === '"') {
      const end = Math.min(endOfString(text, i), to - 1)
      last = end
      i = end
    } else if (c === "/" && text[i + 1] === "/") {
      i = Math.min(endOfLine(text, i), to) - 1
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2)
      i = end < 0 ? to : end + 1
    } else if (!/\s/.test(c)) {
      last = i
    }
  }
  return last
}

/** Index of the "[" of the member `key`, searched from `from`. -1 when absent. */
function arrayAt(text: string, key: string, from = 0): number {
  const m = new RegExp(`"${key}"\\s*:\\s*\\[`).exec(text.slice(from))
  return m ? from + m.index + m[0].length - 1 : -1
}

function indentOf(text: string, at: number): string {
  const bol = text.lastIndexOf("\n", at - 1) + 1
  return /^[ \t]*/.exec(text.slice(bol, at + 1))?.[0] ?? ""
}

/** Put `entry` (JSON text) last in the array whose "[" is at `open`. Undefined when unbalanced. */
function insertInto(text: string, open: number, entry: string, eol: string): string | undefined {
  const close = matchBracket(text, open)
  if (close < 0) return undefined
  const body = text.slice(open + 1, close)
  if (body.includes(entry)) return text
  const closeIndent = indentOf(text, close)
  const indent = closeIndent + "  "
  const last = lastCode(text, open + 1, close)
  if (last < 0) return `${text.slice(0, open + 1)}${eol}${indent}${entry}${eol}${closeIndent}${text.slice(close)}`
  const sep = text[last] === "," ? "" : ","
  const gap = body.includes("\n") ? eol + indent : " "
  return `${text.slice(0, last + 1)}${sep}${gap}${entry}${text.slice(last + 1)}`
}

/** Put `"key": [entry]` last in the top-level object. Undefined when there is none. */
function insertKey(text: string, key: string, entry: string, eol: string): string | undefined {
  const open = text.indexOf("{")
  const close = open < 0 ? -1 : matchBracket(text, open)
  if (close < 0) return undefined
  const closeIndent = indentOf(text, close)
  const indent = closeIndent + "  "
  const member = `"${key}": [${eol}${indent}  ${entry}${eol}${indent}]`
  const last = lastCode(text, open + 1, close)
  if (last < 0) return `${text.slice(0, open + 1)}${eol}${indent}${member}${eol}${closeIndent}${text.slice(close)}`
  const sep = text[last] === "," ? "" : ","
  return `${text.slice(0, last + 1)}${sep}${eol}${indent}${member}${text.slice(last + 1)}`
}

function addToArray(text: string, key: string, entry: string, eol: string): string | undefined {
  const open = arrayAt(text, key)
  return open >= 0 ? insertInto(text, open, entry, eol) : insertKey(text, key, entry, eol)
}

/** Add `name` to the ignoreExports rule for `file`, adding the rule and the key when missing. */
function addExport(text: string, file: string, name: string, eol: string): string | undefined {
  const rules = arrayAt(text, "ignoreExports")
  const rule = `{ "file": ${JSON.stringify(file)}, "exports": [${JSON.stringify(name)}] }`
  if (rules < 0) return insertKey(text, "ignoreExports", rule, eol)
  const close = matchBracket(text, rules)
  if (close < 0) return undefined
  const m = new RegExp(`"file"\\s*:\\s*${JSON.stringify(file).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).exec(text.slice(rules))
  const at = m ? rules + m.index + m[0].length : -1
  if (at >= 0 && at < close) {
    const exports = arrayAt(text, "exports", at)
    if (exports >= 0 && exports < close) return insertInto(text, exports, JSON.stringify(name), eol)
  }
  return insertInto(text, rules, rule, eol)
}

interface Target {
  key: string
  /** Text to add to the array `key`, or the export rule when `key` is ignoreExports. */
  entry: string
  file?: string
  summary: string
}

function targetOf(finding: Finding, scope: IgnoreScope): Target | { reason: string } {
  if (finding.type !== "dead-code") return { reason: "only dead-code findings can go in the fallow config" }
  switch (scope) {
    case "export": {
      if (!finding.symbol || !finding.rule.startsWith("unused-") || finding.rule.includes("dependenc"))
        return { reason: "this finding is not an export" }
      return {
        key: "ignoreExports",
        entry: finding.symbol,
        file: finding.at.path,
        summary: `ignore export ${finding.symbol} in ${finding.at.path}`,
      }
    }
    case "file":
      if (finding.at.path === "") return { reason: "this finding has no file" }
      return { key: "ignoreFindings", entry: JSON.stringify(finding.at.path), summary: `ignore findings in ${finding.at.path}` }
    case "dependency":
      if (!finding.symbol || !finding.rule.includes("dependenc")) return { reason: "this finding is not a dependency" }
      return { key: "ignoreDependencies", entry: JSON.stringify(finding.symbol), summary: `ignore dependency ${finding.symbol}` }
  }
}

/**
 * The config edit that ignores `finding` in `scope`. `existing` is what
 * readConfig found, or undefined when the project has no config, in
 * which case `.fallowrc.json` is created. Nothing is written.
 */
export function ignoreEdit(finding: Finding, scope: IgnoreScope, existing?: ConfigFile): IgnoreResult {
  if (existing && "refused" in existing) return { ok: false, reason: existing.refused }
  const target = targetOf(finding, scope)
  if ("reason" in target) return { ok: false, reason: target.reason }
  if (!existing) {
    const value =
      target.key === "ignoreExports"
        ? [{ file: target.file, exports: [target.entry] }]
        : [JSON.parse(target.entry) as string]
    const after = `${JSON.stringify({ [target.key]: value }, null, 2)}\n`
    return { ok: true, summary: target.summary, edit: { path: CONFIG_JSON, before: "", after } }
  }
  const { path, text: before } = existing
  const eol = before.includes("\r\n") ? "\r\n" : "\n"
  const after =
    target.key === "ignoreExports" && target.file !== undefined
      ? addExport(before, target.file, target.entry, eol)
      : addToArray(before, target.key, target.entry, eol)
  if (after === undefined) return { ok: false, reason: `cannot find where to insert in ${path}` }
  if (after === before) return { ok: false, reason: `already in ${path}` }
  return { ok: true, summary: target.summary, edit: { path, before, after } }
}

/**
 * The config fallow reads for `root`, or undefined when it reads none.
 * fallow is asked, because it also reads TOML and parent folders, and a new
 * .fallowrc.json beside either would replace all their settings.
 */
export async function readConfig(root: string, command = "fallow"): Promise<ConfigFile | undefined> {
  try {
    const path = await configPath(command, root)
    if (path === undefined) return undefined
    const name = basename(path)
    const here = dirname(path) === (await realpath(root))
    if (!here || name.endsWith(".toml")) return { refused: `fallow reads ${here ? name : path} here; add the entry there by hand` }
    return { path: name, text: await readFile(path, "utf8") }
  } catch (e) {
    return { refused: e instanceof Error ? e.message : String(e) }
  }
}
