import assert from "node:assert/strict"
import { test } from "node:test"
import { createClock } from "./clock.ts"
import { createFlash, FLASH_MS } from "./flash.ts"
import { drive } from "./harness.ts"

function setup(mode: "on" | "off") {
  const clock = createClock({ mode, redraw: () => {} })
  const flash = createFlash(clock)
  const d = drive((f) => {
    clock.tick(f)
    return flash.at(f)
  })
  return { d, flash }
}

test("a flash starts full on the next frame and fades to 0 over FLASH_MS", () => {
  const { d, flash } = setup("on")
  assert.equal(d.last().level, 0)
  flash.trigger("f1")
  d.redraw()
  assert.deepEqual(d.last(), { findingId: "f1", level: 1 })
  d.step(FLASH_MS / 2)
  assert.ok(d.last().level > 0 && d.last().level < 1)
  d.step(FLASH_MS / 2)
  assert.equal(d.last().level, 0)
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("a second trigger moves the flash to the new finding at full", () => {
  const { d, flash } = setup("on")
  flash.trigger("f1")
  d.redraw()
  d.step(600)
  flash.trigger("f2")
  d.redraw()
  assert.deepEqual(d.last(), { findingId: "f2", level: 1 })
})

test("motion off: no flash", () => {
  const { d, flash } = setup("off")
  flash.trigger("f1")
  d.redraw()
  assert.equal(d.last().level, 0)
})

test("a resize ends the flash", () => {
  const { d, flash } = setup("on")
  flash.trigger("f1")
  d.redraw()
  d.step(100)
  d.app.resize(100, 30)
  d.app.settle()
  assert.equal(d.last().level, 0)
})
