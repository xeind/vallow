import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { test } from "node:test"
import { loadState, statePath } from "../../config/state.ts"
import { rememberView, startView } from "./remember.ts"
import { temporaryFolder } from "../../testing/temporary_folder.ts"

const fresh = () => statePath({ VALLOW_STATE: temporaryFolder("vallow-state-") })

test("a fresh VALLOW_STATE shows the hint once", () => {
  const path = fresh()
  assert.equal(startView("/p", path).firstRunHint, true)
  assert.equal(startView("/p", path).firstRunHint, false)
  assert.equal(startView("/other", path).firstRunHint, false, "once per machine, not per project")
})

test("panel, folds, filter and compare come back per project", () => {
  const path = fresh()
  const v = startView("/p", path)
  rememberView("/p", path, {
    ...v,
    panel: "dupes",
    expanded: ["big"],
    filter: { text: "ta", editing: true },
    compare: { findingId: "big", pair: 2 },
  })
  rememberView("/q", path, { ...v, panel: "health" })
  const back = startView("/p", path)
  assert.equal(back.panel, "dupes")
  assert.deepEqual(back.expanded, ["big"])
  assert.deepEqual(back.filter, { text: "ta", editing: false }, "never reopens in typing mode")
  assert.deepEqual(back.compare, { findingId: "big", pair: 2 })
  assert.equal(startView("/q", path).panel, "health")
  assert.equal(startView("/new", path).panel, "dead-code")
})

test("audit 11: comment drafts come back per project; a damaged one is dropped", () => {
  const path = fresh()
  const v = startView("/p", path)
  rememberView("/p", path, { ...v, drafts: { alpha: "half a thought" } })
  assert.deepEqual(startView("/p", path).drafts, { alpha: "half a thought" })
  assert.deepEqual(startView("/q", path).drafts, {})
  writeFileSync(path, JSON.stringify({ projects: { "/p": { panel: "dupes", drafts: { a: 1, b: "kept" } } } }))
  assert.deepEqual(startView("/p", path).drafts, { b: "kept" })
})

test("a broken state file is the empty state, and the next save repairs it", () => {
  const path = fresh()
  writeFileSync(path, "{ not json")
  assert.deepEqual(loadState(path), { hintSeen: false, projects: {} })
  const v = startView("/p", path)
  rememberView("/p", path, { ...v, panel: "health" })
  assert.equal(JSON.parse(readFileSync(path, "utf8")).projects["/p"].panel, "health")
})

test("an entry with an unknown panel is dropped, the rest kept", () => {
  const path = fresh()
  writeFileSync(path, JSON.stringify({ hintSeen: true, projects: { "/a": { panel: "nope" }, "/b": { panel: "dupes" } } }))
  assert.deepEqual(Object.keys(loadState(path).projects), ["/b"])
})

test("statePath: VALLOW_STATE, then XDG_STATE_HOME, then ~/.local/state", () => {
  assert.equal(statePath({ VALLOW_STATE: "/s" }), "/s/state.json")
  assert.equal(statePath({ XDG_STATE_HOME: "/x" }), "/x/vallow/state.json")
  assert.match(statePath({}), /\.local\/state\/vallow\/state\.json$/)
})
