// One fallow process. Never run process.execPath here: in a native build it
// is the binary itself (docs/v2/PLAN.md, "Known scriptc traps").
import { execFile } from "node:child_process"

export interface RunFallowOptions {
  /** Project root. Omit for commands that read no project (`--version`, `explain`). */
  root?: string
  /** Print JSON. Off for `--version`. */
  json?: boolean
  signal?: AbortSignal
}

/**
 * Runs `command` with `args` and returns stdout. fallow exits non-zero when
 * it finds issues, so an exit code alone is not a failure: only an empty
 * stdout is. The reject message is "fallow: " plus stderr.
 */
export function runFallow(command: string, args: string[], opts: RunFallowOptions = {}): Promise<string> {
  const full = [
    ...(opts.json === false ? [] : ["--format", "json", "--quiet"]),
    ...(opts.root !== undefined ? ["--root", opts.root] : []),
    ...args,
  ]
  return new Promise((resolve, reject) => {
    execFile(
      command,
      full,
      { maxBuffer: 256 * 1024 * 1024, ...(opts.signal ? { signal: opts.signal } : {}) },
      (err, stdout, stderr) => {
        if (stdout.trim() === "") {
          reject(new Error(`fallow: ${stderr.trim() || err?.message || "no output"}`))
          return
        }
        resolve(stdout)
      },
    )
  })
}

/** `fallow config --path` exits with this when the project has no config. */
const NO_CONFIG = 3

/** The absolute path of the config fallow reads for `root`, or undefined when it reads none. */
export function configPath(command: string, root: string): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    execFile(command, ["config", "--path", "--root", root], (err, stdout, stderr) => {
      const path = stdout.trim()
      if (path !== "") resolve(path)
      else if (err?.code === NO_CONFIG) resolve(undefined)
      else reject(new Error(`fallow: ${stderr.trim().replace(/^Error: /, "") || err?.message || "no output"}`))
    })
  })
}
