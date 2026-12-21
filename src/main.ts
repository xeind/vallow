#!/usr/bin/env node
// The vallow entry point. `vallow session …` and `vallow skill …` are the
// CLI; anything else opens the TUI on a project:
//
//   vallow [--root DIR] [--fallow CMD] [--input REPORT.json] [-- fallow args]
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { resolve } from "node:path"
import { runCli } from "./cli/index.ts"
import { keepNotes, notesPath } from "./core/notes_file.ts"
import { createStore } from "./core/store.ts"
import type { Engine } from "./core/types.ts"
import { parseAudit } from "./engines/audit.ts"
import { type FallowEngine, fallowEngine, parseReport } from "./engines/fallow.ts"
import { serveAgentMcp } from "./session/agent.ts"
import { startSessionServer } from "./session/server.ts"
import { runVallow } from "./ui/app.ts"

const USAGE = `Usage: vallow [--root DIR] [--base [REF]] [--fallow CMD] [--input REPORT.json] [-- fallow args]

  --base [REF]  review a branch: run \`fallow audit\` against REF, or against
                the merge base fallow finds when REF is left out
       vallow session …    vallow skill …    vallow mcp`

interface Options {
  root: string
  fallow: string
  input?: string
  /** Set for a branch review: the ref, or "" to let fallow find the merge base. */
  base?: string
  args: string[]
}

function parseArgs(argv: string[]): Options | string {
  const o: Options = { root: ".", fallow: "fallow", args: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? ""
    const value = () => argv[++i] ?? ""
    if (a === "--") {
      o.args.push(...argv.slice(i + 1))
      break
    } else if (a === "--root") o.root = value()
    else if (a === "--fallow") o.fallow = value()
    else if (a === "--input") o.input = value()
    else if (a === "--base") o.base = argv[i + 1] !== undefined && !argv[i + 1]?.startsWith("-") ? value() : ""
    else if (a === "-h" || a === "--help") return USAGE
    else if (!a.startsWith("-") && o.root === ".") o.root = a
    else return `unknown argument: ${a}\n${USAGE}`
  }
  return o
}

/** An engine that reads a saved report instead of running fallow: for demos and screenshots. */
function reportEngine(path: string, audit: boolean): Engine {
  return {
    name: "fallow",
    run: async () => (audit ? parseAudit : parseReport)(readFileSync(path, "utf8")),
  }
}

/** Runs `fallow audit` on every run, so a re-run reviews the branch again. */
function auditEngine(fallow: FallowEngine, base: string): Engine {
  return {
    name: fallow.name,
    run: (root, opts) => fallow.audit(root, { ...opts, ...(base ? { base } : {}) }),
  }
}

async function main(argv: string[]): Promise<number> {
  const sub = argv[0]
  if (sub === "session" || sub === "skill") return runCli(argv)
  // agents snapshot the screen and press view-only keys through this MCP server (AGENT-API.md §2)
  if (sub === "mcp") return serveAgentMcp() ? 0 : 2
  const o = parseArgs(argv)
  if (typeof o === "string") {
    ;(o === USAGE ? process.stdout : process.stderr).write(`${o}\n`)
    return o === USAGE ? 0 : 2
  }
  // the real path, so a typed --root and a cd'ed one read the same (macOS: /tmp is /private/tmp)
  const root = existsSync(o.root) ? realpathSync(resolve(o.root)) : resolve(o.root)
  const fallow = fallowEngine(o.fallow)
  const engine = o.input
    ? reportEngine(resolve(o.input), o.base !== undefined)
    : o.base !== undefined
      ? auditEngine(fallow, o.base)
      : fallow
  const store = createStore(root, engine.name)
  // the project's saved comments come back before anything reads the store, so none toasts as new
  const stopSaving = keepNotes(store, notesPath(root))
  const server = await startSessionServer({ store, engine, args: o.args })
  let code = 1
  try {
    // A sends the open comments to one of the user's agent panes; the server builds the prompt with its own id
    const agents = { list: () => server.agents.list(), send: (block: string, prompt: string) => server.agents.send(block, prompt), prompt: () => server.agents.prompt() }
    code = await runVallow({ store, engine, args: o.args, delegate: (ids) => server.delegate(ids), agents })
  } finally {
    stopSaving()
    await server.close()
  }
  // tui's agentServer().listen() drops the stop function of its agent socket,
  // which keeps Node alive after q; ours are closed, so exit (the TUI path only)
  process.exit(code)
}

process.exitCode = await main(process.argv.slice(2))
