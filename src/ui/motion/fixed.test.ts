import assert from "node:assert/strict"
import { test } from "node:test"
import { createClock } from "./clock.ts"
import { COUNT_MS, createFixedMotion, fixedAt, GLOW_MS } from "./fixed.ts"
import { drive } from "./harness.ts"

function setup(mode: "on" | "off") {
  const clock = createClock({ mode, redraw: () => {} })
  const m = createFixedMotion(clock)
  let fixed = 0
  const d = drive((f) => {
    clock.tick(f)
    return fixedAt(m, f, fixed)
  })
  return {
    d,
    set(n: number) {
      fixed = n
      d.redraw()
    },
  }
}

test("N fixed counts up over COUNT_MS while the glow fades over GLOW_MS, then draws nothing", () => {
  const { d, set } = setup("on")
  assert.deepEqual(d.last(), { shown: 0, glow: 0 })
  set(8)
  assert.deepEqual(d.last(), { shown: 0, glow: 1 })
  d.step(COUNT_MS / 2)
  assert.ok(d.last().shown > 0 && d.last().shown < 8, JSON.stringify(d.last()))
  d.step(COUNT_MS / 2)
  assert.equal(d.last().shown, 8)
  assert.ok(d.last().glow > 0 && d.last().glow < 1)
  d.step(GLOW_MS)
  assert.deepEqual(d.last(), { shown: 8, glow: 0 })
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("a lower count moves down without a glow", () => {
  const { d, set } = setup("on")
  set(5)
  d.step(GLOW_MS + 100)
  set(2)
  assert.deepEqual(d.last(), { shown: 5, glow: 0 })
  d.step(COUNT_MS + 50)
  assert.deepEqual(d.last(), { shown: 2, glow: 0 })
})

test("motion off: the new number at once, no glow", () => {
  const { d, set } = setup("off")
  set(8)
  assert.deepEqual(d.last(), { shown: 8, glow: 0 })
})

test("a resize mid-count shows the end state", () => {
  const { d, set } = setup("on")
  set(8)
  d.step(100)
  d.app.resize(100, 30)
  d.app.settle()
  assert.deepEqual(d.last(), { shown: 8, glow: 0 })
})
