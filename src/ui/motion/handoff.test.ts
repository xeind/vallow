import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { createClock } from "./clock.ts"
import { createHandOffMotion, HOLD_MS, LAND_MS, SETTLE_MS } from "./handoff.ts"
import { drive } from "./harness.ts"

function setup(mode: "on" | "off", outcome: "fixed" | "remaining", redraw = () => {}) {
  const clock = createClock({ mode, redraw })
  const handOff = createHandOffMotion(clock)
  let settledAt: number | undefined
  return drive((f) => {
    settledAt ??= f.time
    return handOff.level(f, f.time - settledAt, outcome)
  })
}

test("a ✓ ghost holds at full for HOLD_MS, fades, and is gone at SETTLE_MS", () => {
  const d = setup("on", "fixed")
  assert.equal(d.last(), 1)
  d.step(HOLD_MS - 16)
  assert.equal(d.last(), 1)
  d.step((SETTLE_MS - HOLD_MS) / 2)
  assert.ok(d.last() > 0 && d.last() < 1)
  d.step(SETTLE_MS)
  assert.equal(d.last(), 0)
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("a ✗ badge lands bright and rests over LAND_MS", () => {
  const d = setup("on", "remaining")
  assert.equal(d.last(), 1)
  d.step(LAND_MS / 2)
  assert.ok(d.last() > 0 && d.last() < 1)
  d.step(LAND_MS)
  assert.equal(d.last(), 0)
})

test("motion off: the ✓ ghost stays still at full, one redraw takes it away; ✗ rests at once", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] })
  try {
    let redraws = 0
    const d = setup("off", "fixed", () => redraws++)
    assert.equal(d.last(), 1)
    d.step(500)
    assert.equal(d.frames.length, 1, "no animation frames")
    mock.timers.tick(SETTLE_MS)
    assert.equal(redraws, 1)
    assert.equal(setup("off", "remaining").last(), 0)
  } finally {
    mock.timers.reset()
  }
})
