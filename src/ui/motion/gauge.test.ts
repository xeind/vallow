import assert from "node:assert/strict"
import { test } from "node:test"
import type { Session } from "../../core/types.ts"
import { createClock } from "./clock.ts"
import { createGaugeMotion, GAUGE_MS } from "./gauge.ts"
import { drive, finished } from "./harness.ts"

const scored = (score: number) => finished([], { healthScore: { score, grade: "B" } })

function setup(mode: "on" | "off", first: Session) {
  const clock = createClock({ mode, redraw: () => {} })
  const gauge = createGaugeMotion(clock)
  let session = first
  const d = drive((f) => {
    clock.tick(f)
    gauge.observe(f, session)
    return gauge.at(f)
  })
  return {
    d,
    rerun(next: Session) {
      session = next
      d.redraw()
    },
  }
}

test("no score, no gauge; the first score shows at once", () => {
  const { d, rerun } = setup("on", finished([]))
  assert.equal(d.last(), undefined)
  rerun(scored(70))
  assert.deepEqual(d.last(), { shown: 70, direction: 0 })
  assert.equal(d.frames.length, 2, "no animation for the first score")
})

test("a new score moves there over GAUGE_MS, then rests", () => {
  const { d, rerun } = setup("on", scored(70))
  rerun(scored(90))
  assert.deepEqual(d.last(), { shown: 70, direction: 1 })
  d.step(GAUGE_MS / 2)
  const mid = d.last()
  assert.ok(mid && mid.shown > 70 && mid.shown < 90 && mid.direction === 1, JSON.stringify(mid))
  d.step(GAUGE_MS / 2)
  assert.deepEqual(d.last(), { shown: 90, direction: 0 })
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("a lower score moves down", () => {
  const { d, rerun } = setup("on", scored(90))
  rerun(scored(60))
  d.step(GAUGE_MS / 2)
  assert.equal(d.last()?.direction, -1)
})

test("motion off: the new score at once", () => {
  const { d, rerun } = setup("off", scored(70))
  rerun(scored(90))
  assert.deepEqual(d.last(), { shown: 90, direction: 0 })
})

test("a resize shows the new score", () => {
  const { d, rerun } = setup("on", scored(70))
  rerun(scored(90))
  d.step(50)
  d.app.resize(100, 30)
  d.app.settle()
  assert.deepEqual(d.last(), { shown: 90, direction: 0 })
})
