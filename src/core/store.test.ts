import assert from "node:assert/strict"
import { test } from "node:test"
import { createStore, rerun } from "./store.ts"
import type { Engine, RunResult } from "./types.ts"

const empty: RunResult = { engineVersion: "1", elapsedMs: 1, findings: [] }

test("rerun records running then done, and listeners see both", async () => {
  const store = createStore("/p", "fake")
  const seen: string[] = []
  store.subscribe((s) => seen.push(s.run.state))
  const engine: Engine = { name: "fake", run: async () => empty }
  await rerun(store, engine, [])
  assert.deepEqual(seen, ["running", "done"])
})

test("rerun records a failure with the engine's message", async () => {
  const store = createStore("/p", "fake")
  const engine: Engine = {
    name: "fake",
    run: async () => {
      throw new Error("fallow: not found")
    },
  }
  await rerun(store, engine, [])
  const run = store.get().run
  assert.ok(run.state === "failed" && run.error === "fallow: not found")
})

test("a second rerun during a run does not start the engine again", async () => {
  const store = createStore("/p", "fake")
  let calls = 0
  let finish: (r: RunResult) => void = () => {}
  const engine: Engine = {
    name: "fake",
    run: () => {
      calls++
      return new Promise((resolve) => (finish = resolve))
    },
  }
  const first = rerun(store, engine, [])
  await rerun(store, engine, [])
  finish(empty)
  await first
  assert.equal(calls, 1)
})
