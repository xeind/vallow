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

/** The file's notes, [] when there is no file, or undefined when its text is not a list of notes. */
function parseNotes(path: string): Note[] | undefined {
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return []
    throw e
  }
  try {
    const raw: unknown = JSON.parse(text)
    return Array.isArray(raw) ? raw.filter(isNote) : undefined
  } catch {
    return undefined
  }
}

/** The saved notes; [] when the file is missing or unreadable. */
export function loadNotes(path: string): Note[] {
  try {
    return parseNotes(path) ?? []
  } catch {
    return []
  }
}

/**
 * The file's notes with this session's changes since `base` applied, so
 * another session's comments, resolves and deletes stay.
 */
function mergeNotes(disk: readonly Note[], base: readonly Note[], mine: readonly Note[]): Note[] {
  const before = new Map(base.map((n) => [n.id, n]))
  const now = new Map(mine.map((n) => [n.id, n]))
  const onDisk = new Set(disk.map((n) => n.id))
  const changed = (n: Note): boolean => before.get(n.id) !== n
  let out = disk.flatMap((n) => {
    const own = now.get(n.id)
    if (own) return [changed(own) ? own : n]
    return before.has(n.id) ? [] : [n]
  })
  // A note the other session deleted comes back only under a reply written here.
  const answered = new Set<string>()
  for (const n of mine.filter(changed)) {
    for (let up = n.replyTo; up !== undefined && !answered.has(up); up = now.get(up)?.replyTo) answered.add(up)
  }
  for (const n of mine) if (!onDisk.has(n.id) && (changed(n) || answered.has(n.id))) out.push(n)
  // A delete here takes the replies the other session added, as it does in the store.
  for (;;) {
    const ids = new Set(out.map((n) => n.id))
    const kept = out.filter((n) => n.replyTo === undefined || ids.has(n.replyTo))
    if (kept.length === out.length) return out
    out = kept
  }
}

/** Writes this session's changes since `base` into the file. */
function saveNotes(path: string, base: readonly Note[], mine: readonly Note[]): void {
  mkdirSync(dirname(path), { recursive: true })
  const disk = parseNotes(path)
  if (disk === undefined) renameSync(path, `${path}.unreadable-${Date.now()}`)
  const notes = disk === undefined ? mine : mergeNotes(disk, base, mine)
  // Write then rename, so a crash never leaves half a file; one name per process, so two never share it.
  const draft = `${path}.${process.pid}.tmp`
  writeFileSync(draft, JSON.stringify(notes, null, 2))
  renameSync(draft, path)
}

/** Loads the saved notes into the store, then saves whenever they change. Returns the unsubscribe. */
export function keepNotes(store: Store, path: string): () => void {
  for (const note of loadNotes(path)) {
    if (!store.get().notes.some((n) => n.id === note.id)) store.dispatch({ type: "note-added", note })
  }
  let last = store.get().notes
  // The notes as last saved: it stays behind `last` when a save fails, so the next one catches up.
  let base = last
  return store.subscribe((s) => {
    if (s.notes === last) return
    last = s.notes
    saveNotes(path, base, last)
    base = last
  })
}
