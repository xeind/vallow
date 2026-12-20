// Measures Vallow v2 in a 200×60 pty (macOS `script`), for docs/v2/ux/motion.md:
//   node measure_vallow.mjs first-frame <root> [runs]   ms from spawn to the first drawn header
//   node measure_vallow.mjs idle-cpu <root> [seconds]   CPU of the node process after the run ends,
//                                                       and the bytes it wrote meanwhile
import { execFileSync, spawn } from "node:child_process"
import { closeSync, constants, mkdtempSync, openSync, rmSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const VALLOW = fileURLToPath(new URL("../../main.ts", import.meta.url))
const [mode, root, arg] = process.argv.slice(2)

// `script` refuses a socket or a FIFO on stdin (tcgetattr fails); `cat FIFO |` hands it a pipe
const FIFO = join(mkdtempSync(join(tmpdir(), "vallow-measure-")), "stdin")

function start() {
  rmSync(FIFO, { force: true })
  execFileSync("mkfifo", [FIFO])
  const keys = openSync(FIFO, constants.O_RDWR)
  const inner = `stty cols 200 rows 60; exec node ${VALLOW} '${root}'`
  // `| cat`: script's stdout must be a pipe, not node's socket
  const child = spawn("sh", ["-c", `cat ${FIFO} | script -q /dev/null sh -c "${inner}" | cat`], {
    stdio: ["ignore", "pipe", "inherit"],
  })
  let out = ""
  let bytes = 0
  child.stdout.on("data", (d) => {
    bytes += d.length
    out += d.toString("utf8")
  })
  return { child, press: (s) => writeSync(keys, s), close: () => closeSync(keys), out: () => out, bytes: () => bytes }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function until(pred, timeoutMs) {
  const t0 = Date.now()
  while (!pred()) {
    if (Date.now() - t0 > timeoutMs) throw new Error("timed out")
    await sleep(1)
  }
}

function quit(app) {
  app.press("q")
  app.close()
  return new Promise((r) => app.child.on("exit", r))
}

function cpuSeconds(pid) {
  const t = execFileSync("ps", ["-o", "time=", "-p", String(pid)]).toString().trim()
  const parts = t.split(":").map(Number)
  return parts.reduce((s, p) => s * 60 + p, 0)
}

if (mode === "first-frame") {
  const runs = Number(arg ?? 10)
  const times = []
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    const app = start()
    await until(() => app.out().includes("vallow"), 10000)
    times.push(performance.now() - t0)
    await sleep(200)
    await quit(app)
  }
  times.sort((a, b) => a - b)
  const med = times[Math.floor(times.length / 2)]
  console.log(`first frame over ${runs} runs: median ${med.toFixed(0)} ms, min ${times[0].toFixed(0)}, max ${times.at(-1).toFixed(0)}`)
} else if (mode === "idle-cpu") {
  const seconds = Number(arg ?? 60)
  const app = start()
  // the run is over when the header says "N findings · Xs"
  await until(() => /\d+ findings? · /.test(app.out()), 60000)
  await sleep(3000)
  const pid = execFileSync("pgrep", ["-n", "-f", `main.ts ${root}`]).toString().trim()
  const before = cpuSeconds(pid)
  const bytesBefore = app.bytes()
  await sleep(seconds * 1000)
  const after = cpuSeconds(pid)
  const wrote = app.bytes() - bytesBefore
  await quit(app)
  console.log(`idle: ${(((after - before) / seconds) * 100).toFixed(2)}% of one core over ${seconds}s (cpu ${before}s → ${after}s), ${wrote} bytes written`)
} else {
  console.error("usage: measure_vallow.mjs first-frame|idle-cpu <root> [n]")
  process.exit(2)
}
