import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { keepNotes, loadNotes, notesPath } from "./notes_file.ts"
import { createStore } from "./store.ts"

const note = (id: string, replyTo?: string) => ({
  id, author: "user" as const, findingId: "f1", body: `body ${id}`, createdAt: "2026-12-21", ...(replyTo ? { replyTo } : {}),
})

test("notes survive a restart: saved on change, loaded into a new store", () => {
  const path = join(mkdtempSync(join(tmpdir(), "vallow-notes-")), "n", "p.json")
  const first = createStore("/p", "fallow")
  keepNotes(first, path)
  first.dispatch({ type: "note-added", note: note("user-1") })
  first.dispatch({ type: "note-added", note: note("agent-1", "user-1") })
  first.dispatch({ type: "note-resolved", noteId: "agent-1", at: "t" })

  const second = createStore("/p", "fallow")
  keepNotes(second, path)
  assert.deepEqual(second.get().notes.map((n) => [n.id, n.replyTo, n.resolvedAt]), [["user-1", undefined, "t"], ["agent-1", "user-1", undefined]])
  second.dispatch({ type: "note-removed", noteId: "user-1" })
  assert.deepEqual(loadNotes(path), [])
})

test("a broken or foreign file loads as no notes and keeps the good entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "vallow-notes-"))
  writeFileSync(join(dir, "bad.json"), "{not json")
  assert.deepEqual(loadNotes(join(dir, "bad.json")), [])
  assert.deepEqual(loadNotes(join(dir, "missing.json")), [])
  const named = { ...note("named"), author: "agent", agentName: "agy" }
  writeFileSync(join(dir, "mixed.json"), JSON.stringify([note("ok"), { id: 3 }, "x", named, { ...named, id: "bad", agentName: 7 }]))
  assert.deepEqual(loadNotes(join(dir, "mixed.json")).map((n) => [n.id, n.agentName]), [["ok", undefined], ["named", "agy"]])
})

test("each project gets its own file, inside the VALLOW_STATE folder when set", () => {
  const env = { VALLOW_STATE: "/s" }
  assert.notEqual(notesPath("/a", env), notesPath("/b", env))
  assert.ok(notesPath("/a", env).startsWith("/s/notes/"))
  assert.ok(notesPath("/a", { XDG_STATE_HOME: "/x" }).startsWith("/x/vallow/notes/"))
})

test("only note changes write the file", () => {
  const path = join(mkdtempSync(join(tmpdir(), "vallow-notes-")), "p.json")
  const store = createStore("/p", "fallow")
  keepNotes(store, path)
  store.dispatch({ type: "focus", findingId: "f1" })
  assert.throws(() => readFileSync(path))
})
