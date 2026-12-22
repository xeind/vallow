// The wiring check (review-5 F2): every command that needs an optional ctx
// field must find it filled the way main.ts fills it. Three times a session
// built a command whose field nothing passed (review-2 C1, A, F2), so the
// key stayed dead with every unit test green.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { createStore } from "../core/store.ts"
import type { Engine } from "../core/types.ts"
import { parseReport } from "../engines/fallow.ts"
import { prepareVallow, wiredDeps } from "./app.ts"
import type { Ctx } from "./commands.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

const here = new URL(".", import.meta.url).pathname

/** The ctx as runVallow builds it, wired the way main.ts wires a live project. */
async function productionCtx(): Promise<Ctx> {
  const dir = temporaryFolder("vallow-wiring-")
  process.env["VALLOW_STATE"] = dir
  process.env["VALLOW_CONFIG"] = join(dir, "config.json")
  const store = createStore("src/ui/draw/testdata/project", "fallow")
  const result = parseReport(readFileSync(`${here}../engines/testdata/combined-v3.json`, "utf8"))
  store.dispatch({ type: "run-started", at: 0 })
  store.dispatch({ type: "run-finished", at: 1, result })
  // a state where gated commands can be on: an open comment on the selected dead-code finding
  const dead = result.findings.find((f) => f.type === "dead-code")
  assert.ok(dead)
  store.dispatch({ type: "note-added", note: { id: "n1", author: "user", findingId: dead.id, body: "?", createdAt: new Date(0).toISOString() } })
  const engine: Engine = { name: "fallow", run: () => new Promise(() => {}) }
  const server = {
    delegate: async () => ({ pane: null, prompt: "" }),
    agents: { list: async () => [], send: async () => {}, prompt: () => "" },
  }
  const wired = wiredDeps({ server, root: store.get().root, fixPreview: async () => ({ plans: [], files: [] }) })
  const { v } = await prepareVallow({ store, engine, args: [], ...wired })
  return v.ctx
}

/** Calls every command's enabled() and records which ctx fields each one read. */
function fieldsRead(ctx: Ctx): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  for (const cmd of ctx.commands ?? []) {
    const read = new Set<string>()
    const spy = new Proxy(ctx, {
      get(target, key, receiver) {
        if (typeof key === "string") read.add(key)
        return Reflect.get(target, key, receiver)
      },
    })
    cmd.enabled(spy)
    out.set(cmd.id, read)
  }
  return out
}

test("every ctx field a command's enabled() reads is wired the way main.ts wires it", async () => {
  const ctx = await productionCtx()
  const missing: string[] = []
  for (const [id, read] of fieldsRead(ctx)) {
    for (const key of read) if (Reflect.get(ctx, key) === undefined) missing.push(`${id} needs ctx.${key}`)
  }
  assert.deepEqual(missing, [])
})

test("the wiring check sees the fields the gated commands read", async () => {
  // guards the check itself: if enabled() stopped reading through ctx, the test above would pass on nothing
  const read = fieldsRead(await productionCtx())
  for (const [id, key] of [["menu.fix", "fixPreview"], ["agents.open", "agents"], ["theme.pick", "themes"]] as const)
    assert.ok(read.get(id)?.has(key), `${id} reads ctx.${key}`)
})
