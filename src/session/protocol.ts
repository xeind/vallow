// The session socket's wire format: one JSON object per line each way.
// A client sends a SessionRequest and reads one SessionReply per request.
// Replies carry `text` for people and `data` for agents (`--json`), so the
// client never has to check the shape of `data` by hand.
import type { MarkTone } from "../core/types.ts"

export const MARK_TONES: readonly MarkTone[] = ["info", "warning", "error", "dim"]

export type SessionRequest =
  | { op: "get" }
  | { op: "findings" }
  | { op: "navigate"; findingId: string }
  | { op: "note-add"; findingId: string; body: string }
  | { op: "note-list" }
  | { op: "note-rm"; noteId: string }
  | { op: "rerun" }
  | { op: "mark-add"; findingId: string; tone: MarkTone; label?: string }
  | { op: "mark-clear"; findingId?: string }

export type SessionReply = { ok: true; data: unknown; text: string } | { ok: false; error: string }

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function nonEmpty(o: Record<string, unknown>, key: string): string | undefined {
  const v = o[key]
  return typeof v === "string" && v.trim() !== "" ? v : undefined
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
    case "get":
    case "findings":
    case "note-list":
    case "rerun":
      return { op: o["op"] }
    case "navigate": {
      const findingId = nonEmpty(o, "findingId")
      return findingId ? { op: "navigate", findingId } : "navigate needs findingId"
    }
    case "note-add": {
      const findingId = nonEmpty(o, "findingId")
      const body = nonEmpty(o, "body")
      if (!findingId) return "note-add needs findingId"
      if (!body) return "note-add needs a non-empty body"
      return { op: "note-add", findingId, body }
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
