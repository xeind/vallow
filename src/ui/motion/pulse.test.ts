import assert from "node:assert/strict"
import { test } from "node:test"
import type { Note, Session } from "../../core/types.ts"
import { createClock } from "./clock.ts"
import { deadCode, drive, finished } from "./harness.ts"
import { createPulseMotion, PULSE_MS } from "./pulse.ts"

const note = (id: string, author: Note["author"]): Note => ({ id, author, findingId: "a", body: "x", createdAt: "" })
const withNotes = (notes: Note[]): Session => ({ ...finished([deadCode("a")]), notes })

function setup(mode: "on" | "off", first: Session) {
  const clock = createClock({ mode, redraw: () => {} })
  const pulse = createPulseMotion(clock)
  let session = first
  const d = drive((f) => {
    clock.tick(f)
    pulse.observe(f, session)
    return pulse.level(f, "a")
  })
  return {
    d,
    set(next: Session) {
      session = next
      d.redraw()
    },
  }
}

test("notes there at start do not pulse", () => {
  const { d } = setup("on", withNotes([note("n1", "agent")]))
  assert.equal(d.last(), 0)
  d.step(PULSE_MS)
  assert.equal(d.frames.length, 1)
})

test("a new agent note pulses the badge twice over PULSE_MS, then rests", () => {
  const { d, set } = setup("on", withNotes([]))
  set(withNotes([note("n1", "agent")]))
  const levels = [d.last()]
  for (let t = 0; t < PULSE_MS; t += 16) {
    d.step(16)
    levels.push(d.last())
  }
  const peaks = levels.filter((l, i) => l > 0.9 && (levels[i - 1] ?? 0) <= l && (levels[i + 1] ?? 0) < l)
  assert.equal(peaks.length, 2, levels.map((l) => l.toFixed(2)).join(" "))
  assert.equal(d.last(), 0)
  const drawn = d.frames.length
  d.step(2000)
  assert.equal(d.frames.length, drawn)
})

test("the user's own note does not pulse", () => {
  const { d, set } = setup("on", withNotes([]))
  set(withNotes([note("n1", "user")]))
  d.step(PULSE_MS / 4)
  assert.equal(d.last(), 0)
})

test("motion off: no pulse", () => {
  const { d, set } = setup("off", withNotes([]))
  set(withNotes([note("n1", "agent")]))
  d.step(PULSE_MS / 4)
  assert.equal(d.last(), 0)
})

test("a resize ends the pulse", () => {
  const { d, set } = setup("on", withNotes([]))
  set(withNotes([note("n1", "agent")]))
  d.step(50)
  d.app.resize(100, 30)
  d.app.settle()
  assert.equal(d.last(), 0)
})
