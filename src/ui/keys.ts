// Shortcut matching and display for the command table. A one-character
// shortcut matches the typed character exactly: tui's matchesShortcut
// ignores case, and Vallow binds g and G, j and J to different commands.
import { matchesShortcut, type Key } from "tui"

export function matchesKey(key: Key, shortcut: string): boolean {
  if ([...shortcut].length === 1) return key.name === "char" && key.text === shortcut && !key.ctrl && !key.alt
  return matchesShortcut(key, shortcut)
}

/** A typed character with no modifier: what the filter takes as text. */
export function isText(key: Key): boolean {
  return (key.name === "char" || key.name === "paste") && key.text !== "" && !key.ctrl && !key.alt
}

const LABELS: Record<string, string> = {
  enter: "↵",
  space: "␣",
  escape: "esc",
  backspace: "⌫",
  tab: "⇥",
  "shift+tab": "⇧⇥",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
}

/** How help and the footer write a shortcut. */
export function keyLabel(shortcut: string): string {
  return LABELS[shortcut] ?? shortcut
}
