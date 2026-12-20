import assert from "node:assert/strict"
import { test } from "node:test"
import { waveCells } from "./wave.ts"

const CELLS = 10
const HOLD_MS = 250
const glyphs = (ms: number): string[] => waveCells(ms / 1000, CELLS).map((c) => c.glyph)

test("each step ripples left to right: within a hold, no cell changes before a cell to its left", () => {
  for (let start = 0; start < 3200; start += HOLD_MS) {
    const changed: number[] = []
    let prev = glyphs(start - 1)
    for (let ms = start; ms < start + HOLD_MS; ms++) {
      const now = glyphs(ms)
      for (let i = 0; i < CELLS; i++) if (now[i] !== prev[i]) changed.push(i)
      prev = now
    }
    assert.deepEqual(changed, [...changed].sort((a, b) => a - b), `hold at ${start} ms changed cells in order ${changed.join(",")}`)
  }
})

test("the crest crosses left to right", () => {
  const brightest = (ms: number): number => {
    const levels = waveCells(ms / 1000, CELLS).map((c) => c.level)
    return levels.indexOf(Math.max(...levels))
  }
  const path = Array.from({ length: 6 }, (_, k) => brightest(200 + k * 200))
  assert.deepEqual(path, [...path].sort((a, b) => a - b), path.join(","))
  assert.ok(Math.max(...path) > Math.min(...path), path.join(","))
})
