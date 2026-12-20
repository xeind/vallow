import assert from "node:assert/strict"
import { test } from "node:test"
import type { Note, Session } from "../../core/types.ts"
import { createClock } from "./clock.ts"
import { deadCode, drive, finished } from "./harness.ts"
import { createPulseMotion, PULSE_MS } from "./pulse.ts"

const note = (id: string, author: Note["author"], extra: Partial<Note> = {}): Note => ({
  id,
  author,
  findingId: "a",
  body: "x",
  createdAt: "",
  ...extra,
})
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

test("an agent reply to the user's comment pulses the badge", () => {
  const { d, set } = setup("on", withNotes([note("u1", "user")]))
  set(withNotes([note("u1", "user"), note("r1", "agent", { replyTo: "u1" })]))
  d.step(PULSE_MS / 4)
  assert.ok(d.last() > 0.9, String(d.last()))
})

test("a reply that lands as another agent note goes still pulses", () => {
  const { d, set } = setup("on", withNotes([note("n1", "agent")]))
  set(withNotes([note("r1", "agent", { replyTo: "u1" })]))
  d.step(PULSE_MS / 4)
  assert.ok(d.last() > 0.9, String(d.last()))
})

test("resolving a thread does not pulse", () => {
  const reply = note("r1", "agent", { replyTo: "u1" })
  const { d, set } = setup("on", withNotes([note("u1", "user"), reply]))
  set(withNotes([note("u1", "user", { resolvedAt: "now" }), reply]))
  d.step(PULSE_MS / 4)
  assert.equal(d.last(), 0)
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
