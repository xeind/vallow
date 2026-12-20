// Drives one animation in a test app: the view reads it each frame and keeps
// what it returned, so a test steps time and reads the frames.
import { createTestApp, type Frame } from "tui"
import { createSession } from "../../core/session.ts"
import type { DeadCodeFinding, Finding, RunResult, Session } from "../../core/types.ts"

export function deadCode(id: string): DeadCodeFinding {
  return { id, type: "dead-code", engine: "fallow", rule: "unused-export", at: { path: `src/${id}.ts`, line: 1 }, symbol: id, actions: [] }
}

/** A finished session whose result has `findings`: a new result object each call, as a re-run gives. */
export function finished(findings: Finding[], o: Partial<RunResult> & { from?: Session } = {}): Session {
  const { from, ...rest } = o
  const s = from ?? createSession("/p", "fallow")
  return { ...s, run: { state: "done", finishedAt: 0, durationMs: 0 }, result: { engineVersion: "3", elapsedMs: 0, findings, ...rest } }
}

export interface Drive<T> {
  app: ReturnType<typeof createTestApp>
  /** What the probe returned, one entry per frame drawn. */
  frames: { time: number; value: T }[]
  last(): T
  /** Moves time on by `ms` in 16 ms steps, drawing what the app would. */
  step(ms: number): void
  /** Draws one frame now, as a store change would. */
  redraw(): void
}

export function drive<T>(probe: (frame: Frame) => T, size = { columns: 80, rows: 24 }): Drive<T> {
  const frames: { time: number; value: T }[] = []
  const app = createTestApp({ ...size, view: (f) => void frames.push({ time: f.time, value: probe(f) }) })
  app.settle()
  return {
    app,
    frames,
    last() {
      const f = frames.at(-1)
      if (!f) throw new Error("no frame drawn")
      return f.value
    },
    step(ms) {
      for (let t = 0; t < ms; t += 16) app.advance(Math.min(16, ms - t))
    },
    redraw() {
      app.frame.redraw()
      app.settle()
    },
  }
}
