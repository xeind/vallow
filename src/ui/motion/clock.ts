// One clock for every Vallow animation (docs/v2/ux/motion.md). A one-shot
// asks tui for the next frame with frame.animate() while it runs; a loop (the
// waves) asks this clock for a redraw at its own pace. Motion off, and a
// resize, end every one-shot at once.
import type { Frame } from "tui"

export type MotionMode = "on" | "off"

/** VALLOW_MOTION wins over the config; any value but "off" is on. */
export function motionMode(env: Readonly<Record<string, string | undefined>>, config?: MotionMode): MotionMode {
  const set = env["VALLOW_MOTION"]
  if (set) return set === "off" ? "off" : "on"
  return config ?? "on"
}

/** A loop's next frame: the wave changes about this often. */
export const LOOP_MS = 80
/** With motion off a loop holds still, but an elapsed time beside it still counts seconds. */
export const LOOP_OFF_MS = 1000

export interface Clock {
  readonly mode: MotionMode
  /** The first call in every frame: notes a resize. */
  tick(frame: Frame): void
  /**
   * How far a one-shot that started at `start` (a frame time) is, 0 to 1. It is 1 when motion
   * is off, or when the screen resized after it started. Asks for the next frame while below 1.
   */
  progress(frame: Frame, start: number, durationMs: number): number
  /** The time a loop draws at, in seconds (0 when off); a redraw follows in LOOP_MS (LOOP_OFF_MS off). */
  loop(frame: Frame): number
  /**
   * A redraw in `ms`, for a still picture that changes once at a known time (motion off). It
   * shares one timer with loop; a later request is dropped while a sooner one waits, so ask
   * again in every frame.
   */
  wake(ms: number): void
  /** Cancels a pending loop redraw. */
  dispose(): void
}

export function createClock(o: { mode: MotionMode; redraw: () => void }): Clock {
  let size = ""
  let resizedAt = -Infinity
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  // one timer: a new request moves it only when it falls due sooner
  const schedule = (ms: number) => {
    const at = Date.now() + ms
    if (timer && at >= due) return
    if (timer) clearTimeout(timer)
    due = at
    timer = setTimeout(() => {
      timer = undefined
      due = Infinity
      o.redraw()
    }, ms)
  }
  return {
    mode: o.mode,
    tick(frame) {
      const now = `${frame.rect.columns}×${frame.rect.rows}`
      if (size && now !== size) resizedAt = frame.time
      size = now
    },
    progress(frame, start, durationMs) {
      if (o.mode === "off" || start <= resizedAt) return 1
      const p = Math.min(1, Math.max(0, (frame.time - start) / durationMs))
      if (p < 1) frame.animate()
      return p
    },
    loop(frame) {
      schedule(o.mode === "off" ? LOOP_OFF_MS : LOOP_MS)
      return o.mode === "off" ? 0 : frame.time / 1000
    },
    wake: schedule,
    dispose() {
      if (timer) clearTimeout(timer)
      timer = undefined
      due = Infinity
    },
  }
}

/**
 * One-shots keyed by id, each from its own start. `start` without a time starts the shot at
 * the next frame that reads it: for triggers that come between frames.
 */
export interface Shots<K> {
  start(key: K, at?: number): void
  /** The shot's progress, 0 to 1, or undefined when none runs for `key`. */
  at(frame: Frame, key: K, durationMs: number): number | undefined
  clear(): void
}

export function createShots<K>(clock: Clock): Shots<K> {
  const starts = new Map<K, number | undefined>()
  return {
    start(key, at) {
      starts.set(key, at)
    },
    at(frame, key, durationMs) {
      if (!starts.has(key)) return undefined
      let start = starts.get(key)
      if (start === undefined) starts.set(key, (start = frame.time))
      const p = clock.progress(frame, start, durationMs)
      if (p >= 1) starts.delete(key)
      return p
    },
    clear() {
      starts.clear()
    },
  }
}

/** Hunk's overlay curve. */
export const outQuad = (t: number): number => 1 - (1 - t) * (1 - t)
