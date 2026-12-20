import assert from "node:assert/strict"
import { test } from "node:test"
import type { Overlay } from "../state.ts"
import { createClock } from "./clock.ts"
import { drive } from "./harness.ts"
import { createOverlayMotion, OVERLAY_MS, OVERLAY_ROWS } from "./overlay.ts"

function setup(mode: "on" | "off") {
  const clock = createClock({ mode, redraw: () => {} })
  const overlay = createOverlayMotion(clock)
  let open: Overlay | undefined
  const d = drive((f) => {
    clock.tick(f)
    overlay.observe(f, open)
    return overlay.at(f)
  })
  return {
    d,
    set(next: Overlay | undefined) {
      open = next
      d.redraw()
    },
  }
}

test("an overlay rises OVERLAY_ROWS into place over OVERLAY_MS", () => {
  const { d, set } = setup("on")
  set("help")
  assert.deepEqual(d.last(), { offset: OVERLAY_ROWS, level: 0 })
  d.step(OVERLAY_MS / 2)
  assert.ok(d.last().level > 0 && d.last().level < 1)
  d.step(OVERLAY_MS / 2)
  assert.deepEqual(d.last(), { offset: 0, level: 1 })
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("switching from help to the menu does not slide again; closing and opening does", () => {
  const { d, set } = setup("on")
  set("help")
  d.step(OVERLAY_MS)
  set("menu")
  assert.deepEqual(d.last(), { offset: 0, level: 1 })
  set(undefined)
  set("menu")
  assert.deepEqual(d.last(), { offset: OVERLAY_ROWS, level: 0 })
})

test("motion off: in place at once", () => {
  const { d, set } = setup("off")
  set("help")
  assert.deepEqual(d.last(), { offset: 0, level: 1 })
})

test("a resize puts it in place", () => {
  const { d, set } = setup("on")
  set("help")
  d.app.resize(100, 30)
  d.app.settle()
  assert.deepEqual(d.last(), { offset: 0, level: 1 })
})
