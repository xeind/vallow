// Asks the terminal for its colours (OSC 10, 11, 4;0-15), whether it supports
// colour-scheme notices (DECRQM ?2031), and ends on a DA1 reply. Writes the raw
// replies and the time each took to the path in argv[2].
import { writeFileSync } from "node:fs"

const out = process.argv[2] ?? "/tmp/look/probe.json"
const start = performance.now()
const replies = []
let buf = ""
process.stdin.setRawMode(true)
process.stdin.resume()
process.stdin.on("data", (d) => {
  buf += d.toString("latin1")
  const at = Math.round(performance.now() - start)
  for (;;) {
    const m = buf.match(/\x1b\](\d+;[^\x07\x1b]*)(\x07|\x1b\\)|\x1b\[(\?[\d;$]*[a-zA-Z])/)
    if (!m) break
    replies.push({ at, text: m[1] ?? m[3], term: m[2] === "\x07" ? "BEL" : m[2] ? "ST" : "" })
    buf = buf.slice((m.index ?? 0) + m[0].length)
    if (m[3]?.endsWith("c")) finish("da1")
  }
})
const q = ["\x1b]10;?\x1b\\", "\x1b]11;?\x1b\\", "\x1b]10;?\x07", "\x1b]11;?\x07"]
for (let i = 0; i < 16; i++) q.push(`\x1b]4;${i};?\x1b\\`)
q.push("\x1b[?2031$p", "\x1b[c")
process.stdout.write(q.join(""))
const timer = setTimeout(() => finish("timeout"), 1000)
function finish(how) {
  clearTimeout(timer)
  process.stdin.setRawMode(false)
  writeFileSync(out, JSON.stringify({ how, ms: Math.round(performance.now() - start), term: process.env.TERM, termProgram: process.env.TERM_PROGRAM, replies, leftover: JSON.stringify(buf) }, null, 1))
  process.exit(0)
}
