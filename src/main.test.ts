// The real entry point under a real terminal: q must end the process, not
// only the screen (review-3 D1). Python's os.forkpty gives the pty, so the
// test needs no native module.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

// Runs argv[3:] on a pty, presses q once the screen has drawn, and prints
// what happened as JSON: whether it drew, whether it exited in time, and how.
const PTY_QUIT = `
import json, os, select, signal, sys, time
wait_draw, limit, cmd = float(sys.argv[1]), float(sys.argv[2]), sys.argv[3:]
pid, fd = os.forkpty()
if pid == 0:
    os.execvp(cmd[0], cmd)
out, status = b"", None
def pump(until):
    global out, status
    while time.time() < until:
        if select.select([fd], [], [], 0.05)[0]:
            try: out += os.read(fd, 65536)
            except OSError: pass
        done, st = os.waitpid(pid, os.WNOHANG)
        if done:
            status = st
            return True
        if until == draw_until and b"Dead Code" in out:
            return False
    return False
draw_until = time.time() + wait_draw
pump(draw_until)
drew = b"Dead Code" in out
os.write(fd, b"q")
t = time.time()
exited = pump(t + limit)
if not exited:
    os.kill(pid, signal.SIGKILL)
print(json.dumps({"drew": drew, "exited": exited, "seconds": time.time() - t, "code": os.waitstatus_to_exitcode(status) if exited else None}))
`

test("q ends the vallow process within 3 s, not only its screen", () => {
  const state = mkdtempSync(join(tmpdir(), "vallow-quit-"))
  const r = spawnSync("python3", ["-I", "-c", PTY_QUIT, "10", "3", process.execPath, "src/main.ts", "--input", "src/engines/testdata/combined-v3.json"], {
    env: { ...process.env, VALLOW_STATE: state, TERM: "xterm-256color" },
    encoding: "utf8",
    timeout: 20_000,
  })
  assert.equal(r.status, 0, `the pty driver ran: ${r.stderr}`)
  const got = JSON.parse(r.stdout) as { drew: boolean; exited: boolean; seconds: number; code: number | null }
  assert.ok(got.drew, "the TUI drew its first screen before q")
  assert.ok(got.exited, `still running ${got.seconds.toFixed(1)} s after q`)
  assert.equal(got.code, 0)
})
