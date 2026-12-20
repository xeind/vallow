// Every Vallow animation behind one object, made once in app.ts and passed to
// view(). ui calls `begin` first in each frame, then reads the parts it draws.
// docs/v2/ux/motion.md has each animation's trigger, timing and off state.
import type { Frame } from "tui"
import type { Session } from "../../core/types.ts"
import type { ViewState } from "../state.ts"
import { type Clock, createClock, type MotionMode } from "./clock.ts"
import { type ConfettiMotion, createConfettiMotion } from "./confetti.ts"
import { createFixedMotion, type FixedMotion } from "./fixed.ts"
import { createFlash, type Flash } from "./flash.ts"
import { createFocusMotion, type FocusMotion } from "./focus.ts"
import { createGaugeMotion, type GaugeMotion } from "./gauge.ts"
import { createHandOffMotion, type HandOffMotion } from "./handoff.ts"
import { createOverlayMotion, type OverlayMotion } from "./overlay.ts"
import { createPulseMotion, type PulseMotion } from "./pulse.ts"
import { createRowMotion, type RowMotion } from "./rows.ts"

export { motionMode, type MotionMode } from "./clock.ts"

export interface Motion {
  readonly mode: MotionMode
  /** The first call in view(): notes a resize, and starts what the session and view changed. */
  begin(frame: Frame, session: Session, view: ViewState): void
  /** The time a wave draws at, in seconds; call it where a wave is drawn, and a redraw follows. */
  loop(frame: Frame): number
  /** "N fixed": read with fixedAt(motion.fixed, frame, n). */
  fixed: FixedMotion
  /** The row an agent moved focus to; trigger it from outside a frame. */
  flash: Flash
  rows: Pick<RowMotion, "leaving" | "arriving">
  gauge: Pick<GaugeMotion, "at">
  focus: Pick<FocusMotion, "level">
  overlay: Pick<OverlayMotion, "at">
  confetti: Pick<ConfettiMotion, "at">
  pulse: Pick<PulseMotion, "level">
  handOff: HandOffMotion
  /** Cancels a pending loop redraw: call it when the app stops. */
  dispose(): void
}

export function createMotion(o: { mode: MotionMode; redraw: () => void; seed?: number }): Motion {
  const clock: Clock = createClock(o)
  const rows = createRowMotion(clock)
  const gauge = createGaugeMotion(clock)
  const focus = createFocusMotion(clock)
  const overlay = createOverlayMotion(clock)
  const confetti = createConfettiMotion(clock, o.seed ?? Date.now())
  const pulse = createPulseMotion(clock)
  return {
    mode: o.mode,
    begin(frame, session, view) {
      clock.tick(frame)
      rows.observe(frame, session, view)
      gauge.observe(frame, session)
      focus.observe(frame, view.panel)
      overlay.observe(frame, view.overlay)
      confetti.observe(frame, session)
      pulse.observe(frame, session)
    },
    loop: clock.loop,
    fixed: createFixedMotion(clock),
    flash: createFlash(clock),
    rows,
    gauge,
    focus,
    overlay,
    confetti,
    pulse,
    handOff: createHandOffMotion(clock),
    dispose: clock.dispose,
  }
}
