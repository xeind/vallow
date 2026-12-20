// How to open a file at a line in the user's editor. Terminal editors take
// the terminal (the app hands it over, per scratch/probes/editor_handoff.ts);
// GUI editors start detached and the app keeps drawing.
import { basename } from "node:path"

export interface EditorLaunch {
  argv: [string, ...string[]]
  /** True for a terminal editor: the app stops drawing until it exits. */
  takesTerminal: boolean
}

/** `editor` is $EDITOR as written, which may carry flags ("code --wait"). */
export function editorLaunch(editor: string, path: string, line: number): EditorLaunch {
  const [program = "vi", ...flags] = editor.trim().split(/\s+/).filter(Boolean)
  const name = basename(program)
  const at = Math.max(line, 1)
  if (name.includes("zed")) return { argv: [program, ...flags, `${path}:${at}`], takesTerminal: false }
  if (name.includes("code") || name.includes("cursor")) {
    return { argv: [program, ...flags, "-g", `${path}:${at}`], takesTerminal: false }
  }
  return { argv: [program, ...flags, `+${at}`, path], takesTerminal: true }
}
