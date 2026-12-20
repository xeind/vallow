import assert from "node:assert/strict"
import { test } from "node:test"
import { findingId, uniqueIds } from "./id.ts"
import { createSession, fixedIds, openUserThreads, reduce, threadRoot } from "./session.ts"
import type { DeadCodeFinding, RunResult } from "./types.ts"

function unused(symbol: string, line: number): DeadCodeFinding {
  return {
    id: findingId(["fallow", "unused-export", "src/a.ts", symbol]),
    engine: "fallow",
    rule: "unused-export",
    type: "dead-code",
    at: { path: "src/a.ts", line },
    symbol,
    actions: [],
  }
}

function result(...findings: DeadCodeFinding[]): RunResult {
  return { engineVersion: "3.33.1", elapsedMs: 10, findings }
}

test("a finding keeps its id when lines above it change", () => {
  assert.equal(unused("foo", 3).id, unused("foo", 40).id)
  assert.notEqual(unused("foo", 3).id, unused("bar", 3).id)
})

test("uniqueIds numbers repeats in order and leaves the first alone", () => {
  const ids = uniqueIds([{ id: "x" }, { id: "y" }, { id: "x" }, { id: "x" }]).map((i) => i.id)
  assert.deepEqual(ids, ["x", "y", "x-2", "x-3"])
})

test("fixed counts what left since the first run, not since the last", () => {
  let s = createSession("/p", "fallow")
  s = reduce(s, { type: "run-started", at: 0 })
  s = reduce(s, { type: "run-finished", at: 50, result: result(unused("a", 1), unused("b", 2), unused("c", 3)) })
  assert.deepEqual(fixedIds(s), [])
  s = reduce(s, { type: "run-finished", at: 90, result: result(unused("b", 2), unused("c", 3)) })
  s = reduce(s, { type: "run-finished", at: 120, result: result(unused("c", 3)) })
  assert.deepEqual(fixedIds(s).sort(), [unused("a", 0).id, unused("b", 0).id].sort())
})

test("a run reports its duration and a failed run keeps the last result", () => {
  let s = reduce(createSession("/p", "fallow"), { type: "run-started", at: 100 })
  s = reduce(s, { type: "run-finished", at: 340, result: result(unused("a", 1)) })
  assert.deepEqual(s.run, { state: "done", finishedAt: 340, durationMs: 240 })
  s = reduce(s, { type: "run-failed", at: 400, error: "fallow: not found" })
  assert.equal(s.run.state, "failed")
  assert.equal(s.result?.findings.length, 1)
})

test("focus drops when its finding is fixed and survives when it is not", () => {
  let s = reduce(createSession("/p", "fallow"), { type: "run-finished", at: 1, result: result(unused("a", 1), unused("b", 2)) })
  s = reduce(s, { type: "focus", findingId: unused("b", 0).id })
  s = reduce(s, { type: "run-finished", at: 2, result: result(unused("b", 9)) })
  assert.equal(s.focus, unused("b", 0).id)
  s = reduce(s, { type: "run-finished", at: 3, result: result() })
  assert.equal(s.focus, undefined)
})

test("marks: same id replaces, clear by finding or all, and a fixed finding drops its marks", () => {
  const mark = (id: string, findingId: string) => ({ id, findingId, tone: "warning" as const, createdAt: "2026-12-20" })
  const a = unused("a", 1).id
  const b = unused("b", 2).id
  let s = reduce(createSession("/p", "fallow"), { type: "run-finished", at: 1, result: result(unused("a", 1), unused("b", 2)) })
  s = reduce(s, { type: "mark-added", mark: mark("m1", a) })
  s = reduce(s, { type: "mark-added", mark: { ...mark("m1", a), label: "again" } })
  s = reduce(s, { type: "mark-added", mark: mark("m2", b) })
  assert.deepEqual(s.marks.map((m) => [m.id, m.label]), [["m1", "again"], ["m2", undefined]])
  s = reduce(s, { type: "run-finished", at: 2, result: result(unused("b", 2)) })
  assert.deepEqual(s.marks.map((m) => m.id), ["m2"])
  s = reduce(s, { type: "mark-added", mark: mark("m3", b) })
  s = reduce(s, { type: "marks-cleared", findingId: a })
  assert.equal(s.marks.length, 2)
  s = reduce(s, { type: "marks-cleared" })
  assert.equal(s.marks.length, 0)
})

test("delegations: settle against the last run once, and survive later runs", () => {
  const a = unused("a", 1).id
  const b = unused("b", 2).id
  let s = reduce(createSession("/p", "fallow"), { type: "run-finished", at: 1, result: result(unused("a", 1), unused("b", 2)) })
  const d = { id: "d-1", findingIds: [a, b], agent: "pi", pane: null, startedAt: 1 }
  s = reduce(s, { type: "delegated", delegation: d })
  s = reduce(s, { type: "delegated", delegation: { ...d, pane: "block:x" } })
  assert.equal(s.delegations.length, 1)
  assert.equal(s.delegations[0]?.pane, "block:x")
  s = reduce(s, { type: "run-finished", at: 2, result: result(unused("b", 2)) })
  s = reduce(s, { type: "delegation-settled", id: "d-1", at: 3 })
  assert.deepEqual(s.delegations[0]?.outcome, { at: 3, fixed: [a], remaining: [b] })
  const settled = reduce(s, { type: "delegation-settled", id: "d-1", at: 9 })
  assert.equal(settled, s)
  assert.equal(reduce(s, { type: "delegation-settled", id: "nope", at: 9 }), s)
  s = reduce(s, { type: "run-finished", at: 4, result: result() })
  assert.equal(s.delegations.length, 1)
})

test("a degraded run counts nothing as fixed, sets no baseline and settles no delegation", () => {
  const broken = { code: "source-parse-degraded", message: "src/b.ts did not parse", path: "src/b.ts", degradesAnalysis: true }
  const warn = { ...broken, code: "note", degradesAnalysis: false }
  const degraded = (r: RunResult): RunResult => ({ ...r, diagnostics: [broken] })
  let s = reduce(createSession("/p", "fallow"), { type: "run-finished", at: 1, result: degraded(result(unused("a", 1))) })
  assert.equal(s.baseline, undefined)
  s = reduce(s, { type: "run-finished", at: 2, result: result(unused("a", 1), unused("b", 2)) })
  s = reduce(s, { type: "delegated", delegation: { id: "d-1", findingIds: [unused("b", 0).id], agent: "pi", pane: null, startedAt: 2 } })
  s = reduce(s, { type: "run-finished", at: 3, result: degraded(result()) })
  assert.deepEqual(fixedIds(s), [])
  s = reduce(s, { type: "delegation-settled", id: "d-1", at: 3 })
  assert.equal(s.delegations[0]?.outcome, undefined)
  s = reduce(s, { type: "run-finished", at: 4, result: { ...result(unused("a", 1)), diagnostics: [warn] } })
  assert.deepEqual(fixedIds(s), [unused("b", 0).id])
  s = reduce(s, { type: "delegation-settled", id: "d-1", at: 4 })
  assert.deepEqual(s.delegations[0]?.outcome?.fixed, [unused("b", 0).id])
})

test("a suppressed finding leaves the report without counting as fixed; undo counts it again", () => {
  const a = unused("a", 1).id
  let s = reduce(createSession("/p", "fallow"), { type: "run-finished", at: 1, result: result(unused("a", 1), unused("b", 2)) })
  s = reduce(s, { type: "suppressed", findingId: a })
  s = reduce(s, { type: "suppressed", findingId: a })
  assert.deepEqual(s.suppressed, [a])
  s = reduce(s, { type: "run-finished", at: 2, result: result(unused("b", 2)) })
  assert.deepEqual(fixedIds(s), [])
  s = reduce(s, { type: "unsuppressed", findingId: a })
  assert.deepEqual(fixedIds(s), [a])
})

test("threads: a reply resolves its root; open user threads leave the list when resolved", () => {
  const note = (id: string, author: "user" | "agent", replyTo?: string) => ({
    id, author, findingId: "f", body: id, createdAt: "2026-12-20", ...(replyTo ? { replyTo } : {}),
  })
  let s = createSession("/p", "fallow")
  for (const n of [note("u1", "user"), note("a1", "agent", "u1"), note("u2", "user", "a1"), note("u3", "user"), note("a9", "agent")]) {
    s = reduce(s, { type: "note-added", note: n })
  }
  assert.deepEqual(openUserThreads(s).map((n) => n.id), ["u1", "u3"])
  assert.equal(threadRoot(s.notes, "u2")?.id, "u1")
  s = reduce(s, { type: "note-resolved", noteId: "u2", at: "t1" })
  assert.equal(s.notes.find((n) => n.id === "u1")?.resolvedAt, "t1")
  assert.equal(s.notes.find((n) => n.id === "u2")?.resolvedAt, undefined)
  assert.deepEqual(openUserThreads(s).map((n) => n.id), ["u3"])
  s = reduce(s, { type: "note-reopened", noteId: "a1" })
  assert.ok(!("resolvedAt" in (s.notes.find((n) => n.id === "u1") ?? {})))
  assert.equal(reduce(s, { type: "note-resolved", noteId: "nope", at: "t" }), s)
})

test("removing a note removes its replies, and a degraded run keeps marks", () => {
  const note = (id: string, replyTo?: string) => ({ id, author: "user" as const, findingId: "f", body: id, createdAt: "t", ...(replyTo ? { replyTo } : {}) })
  let s = createSession("/p", "fallow")
  for (const n of [note("r"), note("c1", "r"), note("c2", "c1"), note("other")]) s = reduce(s, { type: "note-added", note: n })
  s = reduce(s, { type: "note-removed", noteId: "r" })
  assert.deepEqual(s.notes.map((n) => n.id), ["other"])

  const a = unused("a", 1).id
  s = reduce(s, { type: "run-finished", at: 1, result: result(unused("a", 1)) })
  s = reduce(s, { type: "mark-added", mark: { id: "m1", findingId: a, tone: "info", createdAt: "t" } })
  const broken = { code: "source-parse-degraded", message: "x", degradesAnalysis: true }
  s = reduce(s, { type: "run-finished", at: 2, result: { ...result(), diagnostics: [broken] } })
  assert.equal(s.marks.length, 1)
  s = reduce(s, { type: "run-finished", at: 3, result: result() })
  assert.equal(s.marks.length, 0)
})

test("notes are added and removed by id", () => {
  const note = { id: "n1", author: "agent" as const, findingId: "f", body: "dead since v2", createdAt: "2026-12-20" }
  let s = reduce(createSession("/p", "fallow"), { type: "note-added", note })
  assert.equal(s.notes.length, 1)
  s = reduce(s, { type: "note-removed", noteId: "n1" })
  assert.equal(s.notes.length, 0)
})
