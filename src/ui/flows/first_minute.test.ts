import assert from "node:assert/strict"
import { test } from "node:test"
import { createStore } from "../../core/store.ts"
import type { Finding } from "../../core/types.ts"
import { firstScreen } from "./first_minute.ts"

const finding: Finding = {
  id: "x", engine: "fake", rule: "unused-export", type: "dead-code", at: { path: "a.ts", line: 1 }, actions: [],
}

function session(findings: Finding[] | undefined, error?: string) {
  const store = createStore("/p", "fake")
  if (findings) store.dispatch({ type: "run-finished", at: 1, result: { engineVersion: "1", elapsedMs: 1, findings } })
  if (error !== undefined) store.dispatch({ type: "run-failed", at: 2, error })
  return store.get()
}

test("fallow missing: names the path and the install command, r retries", () => {
  const s = firstScreen(session(undefined, "fallow: spawn /nonexistent ENOENT"), true)
  assert.equal(s?.kind, "fallow-missing")
  assert.equal(s?.title, "fallow not found at /nonexistent")
  assert.match(s?.lines[0] ?? "", /npm install -g fallow/)
  assert.deepEqual(s?.next, ["run.rerun", "app.quit"])
})

test("fallow failed: its message, and a note when an older list stays on screen", () => {
  assert.deepEqual(firstScreen(session(undefined, "fallow: bad flag --x"), true)?.lines, [
    "fallow: bad flag --x",
    "Fix the cause, then run again.",
  ])
  assert.equal(firstScreen(session([finding], "boom"), true)?.lines[1], "The list below is from the last run that worked.")
})

test("no package.json: zero findings are not called clean", () => {
  const s = firstScreen(session([]), false)
  assert.equal(s?.kind, "no-project")
  assert.match(s?.lines[0] ?? "", /^\/p is not a JavaScript/)
})

test("zero findings in a project: clean, with watch as the next step", () => {
  assert.deepEqual(firstScreen(session([]), true)?.next, ["watch.toggle", "run.rerun"])
})

test("review-2 C2: zero findings from a degraded run are not called clean", () => {
  const store = createStore("/p", "fake")
  const diagnostics = [{ code: "source-parse-degraded", message: "a.ts did not parse", degradesAnalysis: true }]
  store.dispatch({ type: "run-finished", at: 1, result: { engineVersion: "1", elapsedMs: 1, findings: [], diagnostics } })
  assert.equal(firstScreen(store.get(), true), undefined)
})

test("findings, or a run still going: nothing to say", () => {
  assert.equal(firstScreen(session([finding]), true), undefined)
  assert.equal(firstScreen(session(undefined), true), undefined)
})
