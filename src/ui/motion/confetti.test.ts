import assert from "node:assert/strict"
import { test } from "node:test"
import type { Session } from "../../core/types.ts"
import { createClock } from "./clock.ts"
import { CONFETTI_MS, createConfettiMotion, FADE_MS } from "./confetti.ts"
import { deadCode, drive, finished } from "./harness.ts"

const AREA = { x: 2, y: 3, columns: 40, rows: 16 }

function setup(mode: "on" | "off", first: Session) {
  const clock = createClock({ mode, redraw: () => {} })
  const confetti = createConfettiMotion(clock, 7)
  let session = first
  const d = drive((f) => {
    clock.tick(f)
    confetti.observe(f, session)
    return { dead: confetti.at(f, "dead-code", AREA), dupes: confetti.at(f, "dupes", AREA) }
  })
  return {
    d,
    rerun(next: Session) {
      session = next
      d.redraw()
    },
  }
}

test("a panel reaching zero throws confetti inside its list for CONFETTI_MS, then draws nothing", () => {
  const { d, rerun } = setup("on", finished([deadCode("a")]))
  rerun(finished([]))
  const first = d.last().dead
  assert.ok(first.length > 0)
  assert.deepEqual(d.last().dupes, [], "only the panel that emptied")
  for (const p of first) {
    assert.ok(p.x >= AREA.x && p.x < AREA.x + AREA.columns && p.y >= AREA.y && p.y < AREA.y + AREA.rows)
    assert.equal(p.level, 1)
  }
  d.step(1000)
  assert.notDeepEqual(d.last().dead, first, "the pieces move")
  d.step(CONFETTI_MS - FADE_MS / 2 - 1000)
  assert.ok(d.last().dead.every((p) => p.level > 0 && p.level < 1), "fading at the end")
  d.step(FADE_MS)
  assert.deepEqual(d.last().dead, [])
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("the same seed draws the same burst", () => {
  const a = setup("on", finished([deadCode("a")]))
  const b = setup("on", finished([deadCode("a")]))
  a.rerun(finished([]))
  b.rerun(finished([]))
  a.d.step(700)
  b.d.step(700)
  assert.deepEqual(a.d.last(), b.d.last())
})

test("no confetti for a first result that is already empty, or a panel that stays empty", () => {
  const { d, rerun } = setup("on", { ...finished([]), result: undefined })
  rerun(finished([]))
  rerun(finished([]))
  assert.deepEqual(d.last(), { dead: [], dupes: [] })
})

test("motion off: no confetti", () => {
  const { d, rerun } = setup("off", finished([deadCode("a")]))
  rerun(finished([]))
  assert.deepEqual(d.last().dead, [])
})

test("a resize stops it", () => {
  const { d, rerun } = setup("on", finished([deadCode("a")]))
  rerun(finished([]))
  d.step(300)
  d.app.resize(100, 30)
  d.app.settle()
  assert.deepEqual(d.last().dead, [])
})
