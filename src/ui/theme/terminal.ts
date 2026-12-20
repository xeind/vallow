// The `terminal` theme's source: the terminal's own colours, asked with OSC
// 10 (text), 11 (ground) and 4;0–15 (ANSI). Once before tui starts, fenced by
// DA1; again on focus-in and resize, through tui's `reply` keys, because tui
// drops mode-2031 colour-scheme notices (docs/v2/ux/look.md, "The probe").
import type { Hex } from "./contrast.ts"
import { fromTerminal, type TerminalColors } from "./derive.ts"
import { currentTheme, setTheme } from "./roles.ts"

const ST = "\x1b\\"
/** OSC 10, 11 and 4;0..15 queries, in that order: 4;15's answer is the last one. */
export const PALETTE_QUERY = `\x1b]10;?${ST}\x1b]11;?${ST}${Array.from({ length: 16 }, (_, i) => `\x1b]4;${i};?${ST}`).join("")}`
const DA1 = "\x1b[c"

export interface Reply {
  slot: "fg" | "bg" | number
  color: Hex
}

/**
 * One colour answer, as tui hands it over (`11;rgb:1d1d/1f1f/2121`) or with
 * its `ESC ]` and BEL or ST still on. Channels have 1 to 4 hex digits.
 */
export function parseReply(text: string): Reply | undefined {
  const m = /^(?:\x1b\])?(10|11|4;(\d{1,2}));rgba?:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})(?:\/[0-9a-f]{1,4})?(?:\x07|\x1b\\)?$/i.exec(text)
  if (!m) return undefined
  const ch = (h: string | undefined) => {
    const s = h ?? "0"
    return Math.round((Number.parseInt(s, 16) / (16 ** s.length - 1)) * 255)
  }
  const v = (ch(m[3]) << 16) | (ch(m[4]) << 8) | ch(m[5])
  const color = `#${v.toString(16).padStart(6, "0")}` as Hex
  const slot = m[1] === "10" ? "fg" : m[1] === "11" ? "bg" : Number(m[2])
  if (typeof slot === "number" && slot > 15) return undefined
  return { slot, color }
}

function record(into: TerminalColors, r: Reply): void {
  if (r.slot === "fg") into.fg = r.color
  else if (r.slot === "bg") into.bg = r.color
  else into.ansi[r.slot] = r.color
}

const answered = (c: TerminalColors) => c.fg !== undefined || c.bg !== undefined || c.ansi.some((x) => x !== undefined)

let last: TerminalColors | undefined

/** What the terminal last said, or undefined when it has said nothing. */
export function terminalColors(): TerminalColors | undefined {
  return last
}

/** The parts of process.stdin and process.stdout the probe uses. */
export interface ProbeIO {
  stdin: {
    isTTY?: boolean
    isRaw: boolean
    setRawMode(on: boolean): unknown
    on(event: "data", f: (d: Buffer) => void): unknown
    off(event: "data", f: (d: Buffer) => void): unknown
    resume(): unknown
    pause(): unknown
  }
  stdout: { isTTY?: boolean; write(s: string): unknown }
}

/**
 * Asks before tui owns the terminal. Ends on the DA1 answer, which every
 * terminal sends, or after `timeoutMs`. Keys typed meanwhile are lost.
 * Measured in Rex: 3–9 ms, ANSI only (no OSC 10/11 answer).
 *
 * A timeout that falls inside a reply waits up to `timeoutMs` more for its
 * end: stopping there would leave the tail (`cc/6666/6666`) for tui to read
 * as keys, and `2` focuses Dupes. Whole replies after the stop are safe:
 * tui reads them as `reply` keys and drops the DA1 answer.
 */
export function probeAtStart(io: ProbeIO = { stdin: process.stdin, stdout: process.stdout }, timeoutMs = 150): Promise<TerminalColors | undefined> {
  const { stdin, stdout } = io
  if (!stdin.isTTY || !stdout.isTTY) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const colors: TerminalColors = { ansi: [] }
    const wasRaw = stdin.isRaw
    let buf = ""
    let late = false
    const finish = () => {
      clearTimeout(timer)
      clearTimeout(grace)
      stdin.off("data", onData)
      stdin.setRawMode(wasRaw)
      stdin.pause()
      if (answered(colors)) last = colors
      resolve(answered(colors) ? colors : undefined)
    }
    const onData = (d: Buffer) => {
      buf += d.toString("latin1")
      for (;;) {
        const m = /\x1b\](\d+;[^\x07\x1b]*)(?:\x07|\x1b\\)|\x1b\[\?[\d;]*c/.exec(buf)
        if (!m) {
          if (late && !buf.includes("\x1b")) finish()
          return
        }
        buf = buf.slice(m.index + m[0].length)
        if (m[1] === undefined) return finish()
        const r = parseReply(m[1])
        if (r) record(colors, r)
      }
    }
    let grace: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(() => {
      if (!buf.includes("\x1b")) return finish()
      late = true
      grace = setTimeout(finish, timeoutMs)
    }, timeoutMs)
    stdin.setRawMode(true)
    stdin.on("data", onData)
    stdin.resume()
    stdout.write(PALETTE_QUERY + DA1)
  })
}

export interface PaletteWatcher {
  /** Asks again, debounced; one probe at a time. */
  reprobe(): void
  /** Takes a tui `reply` key's text; true when it was a colour answer. */
  take(text: string): boolean
  stop(): void
}

/**
 * Re-asks while tui runs. When the answer differs from what is known, it is
 * kept, and while the `terminal` theme is on, applied and `changed()` called
 * so the app redraws.
 */
export function createPaletteWatcher(o: { write(s: string): void; changed(): void; debounceMs?: number; timeoutMs?: number }): PaletteWatcher {
  let wait: ReturnType<typeof setTimeout> | undefined
  let deadline: ReturnType<typeof setTimeout> | undefined
  let inFlight: TerminalColors | undefined

  const finish = () => {
    clearTimeout(deadline)
    const got = inFlight
    inFlight = undefined
    if (!got || !answered(got) || JSON.stringify(got) === JSON.stringify(last)) return
    last = got
    if (currentTheme().name === "terminal") {
      setTheme(fromTerminal(got))
      o.changed()
    }
  }
  const start = () => {
    if (inFlight) return
    inFlight = { ansi: [] }
    o.write(PALETTE_QUERY)
    deadline = setTimeout(finish, o.timeoutMs ?? 150)
  }
  return {
    reprobe() {
      clearTimeout(wait)
      wait = setTimeout(start, o.debounceMs ?? 100)
    },
    take(text) {
      const r = parseReply(text)
      if (!r) return false
      if (inFlight) {
        record(inFlight, r)
        if (r.slot === 15) finish()
      }
      return true
    },
    stop() {
      clearTimeout(wait)
      clearTimeout(deadline)
      inFlight = undefined
    },
  }
}
