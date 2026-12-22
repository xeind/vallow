import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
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

const emptyFile = () => join(mkdtempSync(join(tmpdir(), "vallow-notes-")), "p.json")
const saved = (path: string) => loadNotes(path).map((n) => n.id)

/** Two sessions open on one project, both started from the same saved notes. */
function twoSessions(...ids: string[]) {
  const path = emptyFile()
  writeFileSync(path, JSON.stringify(ids.map((id) => note(id))))
  const [a, b] = [createStore("/p", "fallow"), createStore("/p", "fallow")]
  keepNotes(a, path)
  keepNotes(b, path)
  return { path, a, b }
}

test("two sessions on one project keep each other's comments", () => {
  const { path, a, b } = twoSessions("old")
  a.dispatch({ type: "note-added", note: note("from-a") })
  b.dispatch({ type: "note-added", note: note("from-b") })
  a.dispatch({ type: "note-added", note: note("again-a") })
  assert.deepEqual(saved(path).sort(), ["again-a", "from-a", "from-b", "old"])
})

test("a delete or a resolve in one session survives a save in the other", () => {
  const { path, a, b } = twoSessions("deleted", "resolved")
  a.dispatch({ type: "note-removed", noteId: "deleted" })
  a.dispatch({ type: "note-resolved", noteId: "resolved", at: "t" })
  b.dispatch({ type: "note-added", note: note("new") })
  assert.deepEqual(loadNotes(path).map((n) => [n.id, n.resolvedAt]), [["resolved", "t"], ["new", undefined]])
})

test("a reply to a comment the other session deleted keeps the comment; a delete takes the other's replies too", () => {
  const { path, a, b } = twoSessions("root", "gone")
  a.dispatch({ type: "note-removed", noteId: "root" })
  b.dispatch({ type: "note-added", note: note("answer", "root") })
  assert.deepEqual(saved(path).sort(), ["answer", "gone", "root"])
  b.dispatch({ type: "note-added", note: note("late", "gone") })
  a.dispatch({ type: "note-removed", noteId: "gone" })
  assert.deepEqual(saved(path).sort(), ["answer", "root"], "no reply points at nothing")
})

test("the merge follows a thread through replies to replies", () => {
  const { path, a, b } = twoSessions("root")
  b.dispatch({ type: "note-added", note: note("reply", "root") })
  const c = createStore("/p", "fallow")
  keepNotes(c, path)
  a.dispatch({ type: "note-removed", noteId: "root" })
  assert.deepEqual(saved(path), [])
  c.dispatch({ type: "note-added", note: note("deep", "reply") })
  assert.deepEqual(saved(path).sort(), ["deep", "reply", "root"], "a new reply keeps its whole thread")
  c.dispatch({ type: "note-removed", noteId: "root" })
  assert.deepEqual(saved(path), [])
})

test("an unreadable notes file is set aside, not overwritten", () => {
  const path = emptyFile()
  writeFileSync(path, "{half a file")
  const store = createStore("/p", "fallow")
  keepNotes(store, path)
  store.dispatch({ type: "note-added", note: note("new") })
  assert.deepEqual(saved(path), ["new"])
  const aside = readdirSync(dirname(path)).filter((f) => f.startsWith("p.json.unreadable-"))
  assert.equal(aside.length, 1)
  assert.equal(readFileSync(join(dirname(path), aside[0] ?? ""), "utf8"), "{half a file")
})

test("a save that failed is made good by the next note change", () => {
  const path = emptyFile()
  const store = createStore("/p", "fallow")
  keepNotes(store, path)
  // a folder where the file goes: the rename onto it fails
  mkdirSync(path)
  writeFileSync(join(path, "x"), "")
  assert.throws(() => store.dispatch({ type: "note-added", note: note("first") }))
  store.dispatch({ type: "focus", findingId: "f1" })
  rmSync(path, { recursive: true })
  store.dispatch({ type: "note-added", note: note("second") })
  assert.deepEqual(saved(path), ["first", "second"])
})
