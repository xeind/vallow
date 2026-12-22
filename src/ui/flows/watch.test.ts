import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import type { FSWatcher } from "node:fs"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { temporaryFolder } from "../../testing/temporary_folder.ts"
import { watchTree } from "./watch.ts"

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

test("audit 5: fallow's own cache does not count as a change; a source file does", async (t) => {
  const root = temporaryFolder("vallow-watch-")
  mkdirSync(join(root, ".fallow"))
  let changes = 0
  t.after(watchTree(root, () => changes++, assert.fail, 50))
  // macOS may still report the folder's own creation
  await wait(400)
  changes = 0
  writeFileSync(join(root, ".fallow/cache.bin"), "x")
  await wait(400)
  assert.equal(changes, 0)
  writeFileSync(join(root, "a.ts"), "x")
  await wait(400)
  assert.equal(changes, 1)
})

test("audit 5: a watcher that fails says so once and stops", async () => {
  let closed = 0
  const watcher = Object.assign(new EventEmitter(), { close: () => closed++ }) as unknown as FSWatcher
  const errors: string[] = []
  watchTree("/p", assert.fail, (e) => errors.push(e.message), 1, () => watcher)
  watcher.emit("change", "change", "a.ts")
  watcher.emit("error", new Error("EMFILE: too many open files"))
  await wait(20)
  assert.deepEqual(errors, ["EMFILE: too many open files"])
  assert.equal(closed, 1)
})
