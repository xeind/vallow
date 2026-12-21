// The session socket's wire format: one JSON object per line each way.
// A client sends a SessionRequest and reads one SessionReply per request.
// Replies carry `text` for people and `data` for agents (`--json`), so the
// client never has to check the shape of `data` by hand.
import type { MarkTone } from "../core/types.ts"

export const MARK_TONES: readonly MarkTone[] = ["info", "warning", "error", "dim"]

export type SessionRequest =
  | { op: "get" }
  /** introduced: only what the branch added, in an audit run. */
  | { op: "findings"; introduced?: true }
  | { op: "navigate"; findingId: string }
  /** agentName: which agent writes it ("agy", "pi"…), shown to the user. */
  | { op: "note-add"; findingId: string; body: string; agentName?: string }
  /** author and open filter the list; open keeps notes whose thread is not resolved. */
  | { op: "note-list"; author?: "user" | "agent"; open?: true }
  | { op: "note-rm"; noteId: string }
  /** An agent's answer in the thread of noteId. */
  | { op: "note-reply"; noteId: string; body: string; agentName?: string }
  | { op: "note-resolve"; noteId: string }
  | { op: "note-reopen"; noteId: string }
  /** delegation: the run settles that delegation (the agent's own re-run). */
  | { op: "rerun"; delegation?: string }
  | { op: "delegate"; findingIds: string[] }
  | { op: "mark-add"; findingId: string; tone: MarkTone; label?: string }
  | { op: "mark-clear"; findingId?: string }
  /** left and right: 1-based instance numbers of a clone; 1 and 2 by default. */
  | { op: "compare"; findingId: string; left: number; right: number }

export type SessionReply = { ok: true; data: unknown; text: string } | { ok: false; error: string }

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function nonEmpty(o: Record<string, unknown>, key: string): string | undefined {
  const v = o[key]
  return typeof v === "string" && v.trim() !== "" ? v : undefined
}

function instanceNumber(v: unknown, fallback: number): number | undefined {
  if (v === undefined) return fallback
  return typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : undefined
}

/** Checks a request line by hand; returns the error text when it is not valid. */
export function parseRequest(line: string): SessionRequest | string {
  let o: unknown
  try {
    o = JSON.parse(line)
  } catch {
    return "request is not JSON"
  }
  if (!isObject(o)) return "request is not an object"
  switch (o["op"]) {
    case "findings":
      return o["introduced"] === true ? { op: "findings", introduced: true } : { op: "findings" }
    case "get":
      return { op: o["op"] }
    case "note-list": {
      const author = o["author"]
      if (author !== undefined && author !== "user" && author !== "agent") return "note-list author must be user or agent"
      const req: Extract<SessionRequest, { op: "note-list" }> = { op: "note-list" }
      if (author !== undefined) req.author = author
      if (o["open"] === true) req.open = true
      return req
    }
    case "note-reply": {
      const noteId = nonEmpty(o, "noteId")
      const body = nonEmpty(o, "body")
      if (!noteId) return "note-reply needs noteId"
      if (!body) return "note-reply needs a non-empty body"
      const agentName = nonEmpty(o, "agentName")
      return agentName ? { op: "note-reply", noteId, body, agentName } : { op: "note-reply", noteId, body }
    }
    case "note-resolve":
    case "note-reopen": {
      const noteId = nonEmpty(o, "noteId")
      return noteId ? { op: o["op"], noteId } : `${o["op"]} needs noteId`
    }
    case "rerun": {
      const delegation = nonEmpty(o, "delegation")
      return delegation ? { op: "rerun", delegation } : { op: "rerun" }
    }
    case "delegate": {
      const ids = o["findingIds"]
      if (!Array.isArray(ids) || ids.length === 0) return "delegate needs findingIds"
      const findingIds: string[] = []
      for (const id of ids) {
        if (typeof id !== "string" || id.trim() === "") return "delegate findingIds must be non-empty strings"
        findingIds.push(id)
      }
      return { op: "delegate", findingIds }
    }
    case "navigate": {
      const findingId = nonEmpty(o, "findingId")
      return findingId ? { op: "navigate", findingId } : "navigate needs findingId"
    }
    case "note-add": {
      const findingId = nonEmpty(o, "findingId")
      const body = nonEmpty(o, "body")
      if (!findingId) return "note-add needs findingId"
      if (!body) return "note-add needs a non-empty body"
      const agentName = nonEmpty(o, "agentName")
      return agentName ? { op: "note-add", findingId, body, agentName } : { op: "note-add", findingId, body }
    }
    case "mark-add": {
      const findingId = nonEmpty(o, "findingId")
      if (!findingId) return "mark-add needs findingId"
      const tone = MARK_TONES.find((t) => t === (o["tone"] ?? "info"))
      if (!tone) return `mark-add tone must be one of ${MARK_TONES.join(", ")}`
      const label = nonEmpty(o, "label")
      return label ? { op: "mark-add", findingId, tone, label } : { op: "mark-add", findingId, tone }
    }
    case "mark-clear": {
      const findingId = nonEmpty(o, "findingId")
      return findingId ? { op: "mark-clear", findingId } : { op: "mark-clear" }
    }
    case "compare": {
      const findingId = nonEmpty(o, "findingId")
      if (!findingId) return "compare needs findingId"
      const left = instanceNumber(o["left"], 1)
      const right = instanceNumber(o["right"], 2)
      if (left === undefined || right === undefined) return "compare left and right are instance numbers from 1"
      return { op: "compare", findingId, left, right }
    }
    case "note-rm": {
      const noteId = nonEmpty(o, "noteId")
      return noteId ? { op: "note-rm", noteId } : "note-rm needs noteId"
    }
    default:
      return `unknown op: ${String(o["op"])}`
  }
}

/** Checks a reply line by hand. */
export function parseReply(line: string): SessionReply {
  let o: unknown
  try {
    o = JSON.parse(line)
  } catch {
    return { ok: false, error: "reply is not JSON" }
  }
  if (!isObject(o)) return { ok: false, error: "reply is not an object" }
  if (o["ok"] === true && typeof o["text"] === "string") return { ok: true, data: o["data"], text: o["text"] }
  if (o["ok"] === false && typeof o["error"] === "string") return { ok: false, error: o["error"] }
  return { ok: false, error: "reply has no ok/text or ok/error" }
}
