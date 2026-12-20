import assert from "node:assert/strict"
import { mock, test } from "node:test"
import type { Frame } from "tui"
import type { Session } from "../../core/types.ts"
import { initialView, PANELS, type ViewState } from "../state.ts"
import { fixedAt } from "./fixed.ts"
import { deadCode, drive, finished } from "./harness.ts"
import { createMotion, type Motion } from "./motion.ts"

// reads every animation, as view() will
function readAll(m: Motion, f: Frame, s: Session, v: ViewState) {
  m.begin(f, s, v)
  const area = { x: 0, y: 0, columns: 40, rows: 10 }
  return {
    fixed: fixedAt(m.fixed, f, 0),
    flash: m.flash.at(f).level,
    gauge: m.gauge.at(f),
    overlay: m.overlay.at(f),
    panels: PANELS.map((p) => ({
      focus: m.focus.level(f, p),
      leaving: m.rows.leaving(f, p).length,
      confetti: m.confetti.at(f, p, area).length,
    })),
    tint: m.rows.arriving(f, "b"),
    pulse: m.pulse.level(f, "a"),
  }
}

function setup(first: Session) {
  let redraws = 0
  const m = createMotion({ mode: "on", redraw: () => redraws++, seed: 1 })
  let session = first
  let view = initialView()
  const d = drive((f) => readAll(m, f, session, view), { columns: 200, rows: 60 })
  return {
    d,
    redraws: () => redraws,
    set(s: Session, v: ViewState = view) {
      session = s
      view = v
      d.redraw()
    },
  }
}

test("a still session draws one frame and asks for no other in 2 s", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] })
  try {
    const { d, redraws } = setup(finished([deadCode("a")], { healthScore: { score: 80, grade: "B" } }))
    d.step(2000)
    mock.timers.tick(2000)
    assert.equal(d.frames.length, 1)
    assert.equal(redraws(), 0)
  } finally {
    mock.timers.reset()
  }
})

test("begin starts what a re-run and a view change ask for, and all of it comes to rest", () => {
  const before = finished([deadCode("a")], { healthScore: { score: 70, grade: "C" } })
  const { d, set } = setup(before)
  set(finished([deadCode("b")], { healthScore: { score: 90, grade: "A" } }), { ...initialView(), panel: "dupes", overlay: "help" })
  const now = d.last()
  assert.equal(now.panels[0]?.leaving, 1, "a leaves")
  assert.equal(now.tint, 1, "b comes in")
  assert.equal(now.gauge?.direction, 1)
  assert.equal(now.overlay.level, 0)
  assert.equal(now.panels[0]?.focus, 1)
  assert.equal(now.panels[1]?.focus, 0)
  d.step(3000)
  const rest = d.last()
  assert.deepEqual(rest.gauge, { shown: 90, direction: 0 })
  assert.deepEqual(rest.overlay, { offset: 0, level: 1 })
  assert.deepEqual(
    rest.panels.map((p) => [p.focus, p.leaving]),
    [[0, 0], [1, 0], [0, 0]],
  )
  assert.equal(rest.tint, 0)
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("emptying a panel throws confetti through begin", () => {
  const { d, set } = setup(finished([deadCode("a")]))
  set(finished([]))
  assert.ok((d.last().panels[0]?.confetti ?? 0) > 0)
})
