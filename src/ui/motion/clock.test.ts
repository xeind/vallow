import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { createClock, createShots, LOOP_MS, LOOP_OFF_MS, motionMode } from "./clock.ts"
import { drive } from "./harness.ts"

test("VALLOW_MOTION wins over the config; only off is off", () => {
  assert.equal(motionMode({}), "on")
  assert.equal(motionMode({}, "off"), "off")
  assert.equal(motionMode({ VALLOW_MOTION: "off" }, "on"), "off")
  assert.equal(motionMode({ VALLOW_MOTION: "1" }, "off"), "on")
  assert.equal(motionMode({ VALLOW_MOTION: "" }, "off"), "off")
})

test("a one-shot runs from 0 to 1 over its duration, then stops asking for frames", () => {
  const clock = createClock({ mode: "on", redraw: () => {} })
  let start: number | undefined
  const d = drive((f) => {
    clock.tick(f)
    start ??= f.time
    return clock.progress(f, start, 300)
  })
  assert.equal(d.last(), 0)
  d.step(150)
  assert.ok(d.last() > 0.4 && d.last() < 0.6, String(d.last()))
  d.step(200)
  assert.equal(d.last(), 1)
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn, "no frames after it ends")
})

test("motion off: a one-shot is at its end on its first frame", () => {
  const clock = createClock({ mode: "off", redraw: () => {} })
  const d = drive((f) => clock.progress(f, f.time, 300))
  assert.equal(d.last(), 1)
  d.step(500)
  assert.equal(d.frames.length, 1)
})

test("a resize ends a running one-shot on the next frame", () => {
  const clock = createClock({ mode: "on", redraw: () => {} })
  let start: number | undefined
  const d = drive((f) => {
    clock.tick(f)
    start ??= f.time
    return clock.progress(f, start, 1000)
  })
  d.step(100)
  assert.ok(d.last() < 1)
  d.app.resize(100, 30)
  d.app.settle()
  assert.equal(d.last(), 1)
})

test("shots start at the next frame when triggered between frames", () => {
  const clock = createClock({ mode: "on", redraw: () => {} })
  const shots = createShots<string>(clock)
  const d = drive((f) => shots.at(f, "a", 200))
  assert.equal(d.last(), undefined)
  d.step(500)
  shots.start("a")
  d.redraw()
  assert.equal(d.last(), 0)
  d.step(250)
  assert.equal(d.last(), 1)
  d.redraw()
  assert.equal(d.last(), undefined, "forgotten once over")
})

test("a loop redraws every LOOP_MS while drawn, once a second when off, and not after", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] })
  try {
    for (const [mode, ms] of [["on", LOOP_MS], ["off", LOOP_OFF_MS]] as const) {
      let redraws = 0
      const clock = createClock({ mode, redraw: () => redraws++ })
      const d = drive((f) => clock.loop(f))
      assert.equal(mode === "off" ? d.last() : typeof d.last(), mode === "off" ? 0 : "number")
      clock.loop(d.app.frame)
      mock.timers.tick(ms - 1)
      assert.equal(redraws, 0)
      mock.timers.tick(1)
      assert.equal(redraws, 1, "one timer, however many loops drew")
      mock.timers.tick(ms * 5)
      assert.equal(redraws, 1, "no redraw once nothing loops")
      clock.loop(d.app.frame)
      clock.dispose()
      mock.timers.tick(ms * 5)
      assert.equal(redraws, 1, "dispose cancels it")
    }
  } finally {
    mock.timers.reset()
  }
})

test("wake shares the loop's timer: the sooner request wins; callers ask again on the next frame", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] })
  try {
    let redraws = 0
    const clock = createClock({ mode: "off", redraw: () => redraws++ })
    clock.wake(2000)
    clock.wake(300)
    clock.wake(900)
    mock.timers.tick(300)
    assert.equal(redraws, 1)
    mock.timers.tick(5000)
    assert.equal(redraws, 1, "the later wakes went with the first")
  } finally {
    mock.timers.reset()
  }
})
