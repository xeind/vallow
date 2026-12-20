import assert from "node:assert/strict"
import { test } from "node:test"
import type { Session } from "../../core/types.ts"
import { initialView } from "../state.ts"
import { createClock } from "./clock.ts"
import { deadCode, drive, finished } from "./harness.ts"
import { ARRIVE_MS, createRowMotion, LEAVE_MS, MAX_ROW_CHANGES } from "./rows.ts"

function setup(mode: "on" | "off", first: Session) {
  const clock = createClock({ mode, redraw: () => {} })
  const rows = createRowMotion(clock)
  const view = initialView()
  let session = first
  const d = drive((f) => {
    clock.tick(f)
    rows.observe(f, session, view)
    return {
      leaving: rows.leaving(f, "dead-code").map((l) => ({ id: l.finding.id, index: l.index, level: l.level })),
      tint: rows.arriving(f, "d"),
    }
  })
  return {
    d,
    rerun(next: Session) {
      session = next
      d.redraw()
    },
  }
}

const abc = () => finished(["a", "b", "c"].map(deadCode))
const acd = (from?: Session) => finished(["a", "c", "d"].map(deadCode), from ? { from } : {})

test("the first result settles no row", () => {
  const { d } = setup("on", finished([]))
  assert.deepEqual(d.last(), { leaving: [], tint: 0 })
  const fresh = setup("on", { ...abc(), result: undefined })
  fresh.rerun(acd())
  assert.deepEqual(fresh.d.last(), { leaving: [], tint: 0 })
})

test("a fixed row fades out at its old place over LEAVE_MS; a new row's tint fades over ARRIVE_MS", () => {
  const { d, rerun } = setup("on", abc())
  rerun(acd())
  assert.deepEqual(d.last(), { leaving: [{ id: "b", index: 1, level: 1 }], tint: 1 })
  d.step(LEAVE_MS / 2)
  const mid = d.last()
  assert.ok(mid.leaving[0] && mid.leaving[0].level > 0 && mid.leaving[0].level < 1)
  assert.ok(mid.tint > 0 && mid.tint < 1)
  d.step(LEAVE_MS / 2)
  assert.deepEqual(d.last().leaving, [])
  d.step(ARRIVE_MS - LEAVE_MS)
  assert.deepEqual(d.last(), { leaving: [], tint: 0 })
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("a finding handed to an agent does not settle here", () => {
  const before = abc()
  const delegated = { ...before, delegations: [{ id: "d-1", findingIds: ["b"], agent: "pi", pane: null, startedAt: 0 }] }
  const { d, rerun } = setup("on", delegated)
  rerun(acd(delegated))
  assert.deepEqual(d.last().leaving, [])
})

test(`more than ${MAX_ROW_CHANGES} changes in a panel settle no row there`, () => {
  const many = Array.from({ length: MAX_ROW_CHANGES }, (_, i) => deadCode(`n${i}`))
  const { d, rerun } = setup("on", abc())
  rerun(finished([deadCode("a"), deadCode("c"), deadCode("d"), ...many]))
  assert.deepEqual(d.last(), { leaving: [], tint: 0 })
})

test("motion off: the row is gone and the new one untinted at once", () => {
  const { d, rerun } = setup("off", abc())
  rerun(acd())
  assert.deepEqual(d.last(), { leaving: [], tint: 0 })
})

test("a resize ends the settle", () => {
  const { d, rerun } = setup("on", abc())
  rerun(acd())
  d.step(50)
  d.app.resize(100, 30)
  d.app.settle()
  assert.deepEqual(d.last(), { leaving: [], tint: 0 })
})
