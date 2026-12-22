// One fallow process. Never run process.execPath here: in a native build it
// is the binary itself (docs/v2/PLAN.md, "Known scriptc traps").
import { spawn } from "node:child_process"

interface Output {
  stdout: string
  stderr: string
  /** Null when a signal ended it. */
  code: number | null
}

/** Long enough for a large project; without a limit a hung fallow leaves the app "running" for good. */
const TIME_LIMIT_MS = 5 * 60_000

/** Stops each fallow still going, so quitting Vallow leaves none behind. */
const running = new Set<() => void>()
process.on("exit", () => {
  for (const stop of running) stop()
})

/**
 * Runs `command` to its end. fallow's npm launcher starts the real binary as
 * a child and does not pass signals on, so fallow gets its own process group
 * and stopping it kills the group.
 */
function execute(command: string, args: string[], signal?: AbortSignal, timeoutMs = TIME_LIMIT_MS): Promise<Output> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const child = spawn(command, args, { detached: true, stdio: ["ignore", "pipe", "pipe"] })
    let stopped: Error | undefined
    const stop = (why: Error) => {
      stopped ??= why
      if (child.pid === undefined) return
      try {
        process.kill(-child.pid, "SIGKILL")
      } catch {
        // It ended first.
      }
    }
    const quit = () => stop(new Error("fallow: Vallow quit"))
    const abort = () => stop(new Error("fallow: cancelled"))
    const timer = setTimeout(() => stop(new Error(`fallow: no answer after ${timeoutMs / 1000} s, so Vallow stopped it`)), timeoutMs)
    const settle = () => {
      clearTimeout(timer)
      running.delete(quit)
      signal?.removeEventListener("abort", abort)
    }
    running.add(quit)
    signal?.addEventListener("abort", abort)
    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    child.stdout.on("data", (b: Buffer) => stdout.push(b))
    child.stderr.on("data", (b: Buffer) => stderr.push(b))
    child.on("error", (e) => {
      settle()
      reject(new Error(`fallow: ${e.message}`))
    })
    child.on("close", (code) => {
      settle()
      if (stopped) reject(stopped)
      else resolve({ stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8").trim(), code })
    })
  })
}

export interface RunFallowOptions {
  /** Project root. Omit for commands that read no project (`--version`, `explain`). */
  root?: string
  /** Print JSON. Off for `--version`. */
  json?: boolean
  signal?: AbortSignal
  timeoutMs?: number
}

/**
 * Runs `command` with `args` and returns stdout. fallow exits non-zero when
 * it finds issues, so an exit code alone is not a failure: only an empty
 * stdout is. The reject message is "fallow: " plus stderr.
 */
export async function runFallow(command: string, args: string[], opts: RunFallowOptions = {}): Promise<string> {
  const full = [
    ...(opts.json === false ? [] : ["--format", "json", "--quiet"]),
    ...(opts.root !== undefined ? ["--root", opts.root] : []),
    ...args,
  ]
  const { stdout, stderr, code } = await execute(command, full, opts.signal, opts.timeoutMs)
  if (stdout.trim() === "") throw new Error(`fallow: ${stderr || `no output (exit ${code})`}`)
  return stdout
}

/** `fallow config --path` exits with this when the project has no config. */
const NO_CONFIG = 3

/** The absolute path of the config fallow reads for `root`, or undefined when it reads none. */
export async function configPath(command: string, root: string): Promise<string | undefined> {
  const { stdout, stderr, code } = await execute(command, ["config", "--path", "--root", root])
  const path = stdout.trim()
  if (path !== "") return path
  if (code === NO_CONFIG) return undefined
  throw new Error(`fallow: ${stderr.replace(/^Error: /, "") || `no output (exit ${code})`}`)
}
