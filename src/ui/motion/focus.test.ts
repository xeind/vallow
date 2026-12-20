import assert from "node:assert/strict"
import { test } from "node:test"
import type { Panel } from "../../core/types.ts"
import { createClock } from "./clock.ts"
import { createFocusMotion, FOCUS_MS } from "./focus.ts"
import { drive } from "./harness.ts"

function setup(mode: "on" | "off") {
  const clock = createClock({ mode, redraw: () => {} })
  const focus = createFocusMotion(clock)
  let panel: Panel = "dead-code"
  const d = drive((f) => {
    clock.tick(f)
    focus.observe(f, panel)
    return [focus.level(f, "dead-code"), focus.level(f, "dupes"), focus.level(f, "health")]
  })
  return {
    d,
    focus(next: Panel) {
      panel = next
      d.redraw()
    },
  }
}

test("the focused panel starts lit, with no animation", () => {
  const { d } = setup("on")
  assert.deepEqual(d.last(), [1, 0, 0])
  d.step(500)
  assert.equal(d.frames.length, 1)
})

test("a focus change crosses the two borders over FOCUS_MS and leaves the third alone", () => {
  const { d, focus } = setup("on")
  focus("dupes")
  assert.deepEqual(d.last(), [1, 0, 0])
  d.step(FOCUS_MS / 2)
  const [from, to, other] = d.last()
  assert.ok(from !== undefined && from > 0 && from < 1)
  assert.ok(to !== undefined && to > 0 && to < 1)
  assert.equal(other, 0)
  d.step(FOCUS_MS / 2)
  assert.deepEqual(d.last(), [0, 1, 0])
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("motion off: the borders swap at once", () => {
  const { d, focus } = setup("off")
  focus("health")
  assert.deepEqual(d.last(), [0, 0, 1])
})

test("a resize lands the focus", () => {
  const { d, focus } = setup("on")
  focus("health")
  d.app.resize(100, 30)
  d.app.settle()
  assert.deepEqual(d.last(), [0, 0, 1])
})
