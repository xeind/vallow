// Comments outlive the process: each project's notes are saved to a file
// and loaded on the next start. Notes point at finding ids, which stay
// stable across runs (findingId), so a thread finds its finding again.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { findingId } from "./id.ts"
import type { Store } from "./store.ts"
import type { Note } from "./types.ts"

/** Beside state.json: $VALLOW_STATE is that folder, as in src/config/state.ts. */
export function notesPath(root: string, env: Record<string, string | undefined> = process.env): string {
  const dir = env["VALLOW_STATE"] || join(env["XDG_STATE_HOME"] || join(homedir(), ".local", "state"), "vallow")
  return join(dir, "notes", `${findingId([root])}.json`)
}

function isNote(v: unknown): v is Note {
  if (v === null || typeof v !== "object") return false
  const o = v as Record<string, unknown>
  const optional = (k: string): boolean => o[k] === undefined || typeof o[k] === "string"
  return (
    typeof o["id"] === "string" &&
    (o["author"] === "user" || o["author"] === "agent") &&
    typeof o["findingId"] === "string" &&
    typeof o["body"] === "string" &&
    typeof o["createdAt"] === "string" &&
    optional("replyTo") &&
    optional("resolvedAt") &&
    optional("agentName")
  )
}

/** The saved notes; [] when the file is missing or unreadable. */
export function loadNotes(path: string): Note[] {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, "utf8"))
  } catch {
    return []
  }
  return Array.isArray(raw) ? raw.filter(isNote) : []
}

/** Loads the saved notes into the store, then saves whenever they change. Returns the unsubscribe. */
export function keepNotes(store: Store, path: string): () => void {
  for (const note of loadNotes(path)) {
    if (!store.get().notes.some((n) => n.id === note.id)) store.dispatch({ type: "note-added", note })
  }
  let last = store.get().notes
  return store.subscribe((s) => {
    if (s.notes === last) return
    last = s.notes
    mkdirSync(dirname(path), { recursive: true })
    // Write then rename, so a crash never leaves half a file.
    writeFileSync(`${path}.tmp`, JSON.stringify(s.notes, null, 2))
    renameSync(`${path}.tmp`, path)
  })
}
