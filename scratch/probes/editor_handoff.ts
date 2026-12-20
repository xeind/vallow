// Probe: hand the terminal to $EDITOR and take it back.
// Method: stop the app, run the editor with inherited stdio, start runApp again.
// State lives in module variables, so it survives the restart.
// Usage: editor_handoff <file>   (e opens the editor, q quits)
import { spawnSync } from "node:child_process"
import { runApp, text } from "tui"

const file = process.argv[2] ?? "README.md"
const editor = process.env["EDITOR"] ?? "vi"
let returns = 0
let lastExit = "none"
let pendingEdit = false
let keys = 0

async function main(): Promise<void> {
  for (;;) {
    const app = runApp({
      view: (frame) => {
        text(frame, 0, 0, `editor-probe  editor=${editor}  returns=${returns}  last=${lastExit}`, frame.theme.heading)
        text(frame, 0, 1, `keys since start=${keys}   e: edit ${file}   q: quit`, frame.theme.muted)
      },
      keys: (key) => {
        keys++
        if (key.text === "e") {
          pendingEdit = true
          app.stop()
          return true
        }
        if (key.text === "q") {
          app.stop()
          return true
        }
        return false
      },
    })
    await app.done()
    if (!pendingEdit) return
    pendingEdit = false
    const r = spawnSync(editor, ["+3", file], { stdio: "inherit" })
    returns++
    lastExit = r.error ? `error ${String(r.error)}` : `status ${String(r.status)}`
  }
}

await main()
