// The vallow entry point. `vallow session …` and `vallow skill …` are the
// CLI; anything else opens the TUI on a project:
//
//   vallow [--root DIR] [--fallow CMD] [--input REPORT.json] [-- fallow args]
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { runCli } from "./cli/index.ts"
import { createStore } from "./core/store.ts"
import type { Engine } from "./core/types.ts"
import { fallowEngine, parseReport } from "./engines/fallow.ts"
import { startSessionServer } from "./session/server.ts"
import { runVallow } from "./ui/app.ts"

const USAGE = `Usage: vallow [--root DIR] [--fallow CMD] [--input REPORT.json] [-- fallow args]
       vallow session …    vallow skill …`

interface Options {
  root: string
  fallow: string
  input?: string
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
    else if (a === "-h" || a === "--help") return USAGE
    else if (!a.startsWith("-") && o.root === ".") o.root = a
    else return `unknown argument: ${a}\n${USAGE}`
  }
  return o
}

/** An engine that reads a saved report instead of running fallow: for demos and screenshots. */
function reportEngine(path: string): Engine {
  return {
    name: "fallow",
    run: async () => parseReport(readFileSync(path, "utf8")),
  }
}

async function main(argv: string[]): Promise<number> {
  const sub = argv[0]
  if (sub === "session" || sub === "skill") return runCli(argv)
  const o = parseArgs(argv)
  if (typeof o === "string") {
    ;(o === USAGE ? process.stdout : process.stderr).write(`${o}\n`)
    return o === USAGE ? 0 : 2
  }
  const root = resolve(o.root)
  const engine = o.input ? reportEngine(resolve(o.input)) : fallowEngine(o.fallow)
  const store = createStore(root, engine.name)
  const server = await startSessionServer({ store, engine, args: o.args })
  try {
    return await runVallow({ store, engine, args: o.args })
  } finally {
    await server.close()
  }
}

process.exitCode = await main(process.argv.slice(2))
