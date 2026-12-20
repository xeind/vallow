import assert from "node:assert/strict"
import { test } from "node:test"
import type { DeadCodeFinding } from "../core/types.ts"
import { DELEGATE_MODEL, delegationPrompt, launchAgent, splitBlockId, splitCommand } from "./delegate.ts"

const lodash: DeadCodeFinding = {
  id: "390e7819",
  engine: "fallow",
  rule: "unused-dependencies",
  type: "dead-code",
  at: { path: "package.json", line: 7 },
  symbol: "lodash",
  actions: [{ type: "remove-dependency", autoFixable: false, description: "Remove lodash from dependencies" }],
}

test("the prompt names the finding, fallow's suggestion, the session and the steps", () => {
  const p = delegationPrompt({ root: "/repo", sessionId: "ab12cd34", delegationId: "d-1", findings: [lodash] })
  assert.match(p, /^Fix this Vallow finding in \/repo:$/m)
  assert.match(p, /^- 390e7819: unused-dependencies at package\.json:7 `lodash`\. Suggested: Remove lodash from dependencies$/m)
  assert.match(p, /`vallow skill show`/)
  assert.match(p, /vallow session note add ab12cd34 --finding <id>/)
  assert.match(p, /`vallow session rerun ab12cd34 --delegation d-1`/)
})

test("several findings go in one prompt", () => {
  const other = { ...lodash, id: "9a0162d9", rule: "unused-exports", symbol: "unusedFn", at: { path: "src/a.ts", line: 7 } }
  const p = delegationPrompt({ root: "/repo", sessionId: "s", delegationId: "d-2", findings: [lodash, other] })
  assert.match(p, /^Fix these 2 Vallow findings/)
  assert.match(p, /which of 390e7819, 9a0162d9 it lists as fixed/)
})

test("in Rex, pi opens in a split right of Vallow's pane and the new block is returned", async () => {
  const calls: string[][] = []
  const run = async (argv: string[]) => {
    calls.push(argv)
    return JSON.stringify({ anchor_id: "block:vallow", block_ids: ["block:pi"] })
  }
  const launch = await launchAgent("/repo", "fix it", { REX_BLOCK: "block:vallow" }, run)
  assert.deepEqual(launch, { pane: "block:pi" })
  assert.deepEqual(calls, [splitCommand("block:vallow", "/repo", "fix it")])
  const argv = calls[0] ?? []
  assert.deepEqual(argv.slice(argv.indexOf("--")), ["--", "pi", "--model", DELEGATE_MODEL, "fix it"])
  assert.ok(argv.includes("--shell=none"), "the prompt must reach pi as one argument, unparsed by a shell")
})

test("outside Rex nothing runs and the prompt comes back to print or copy", async () => {
  const launch = await launchAgent("/repo", "fix it", {}, async () => assert.fail("ran a command outside Rex"))
  assert.deepEqual(launch, { pane: null, prompt: "fix it" })
})

test("a rex reply without a block id is an error", () => {
  assert.throws(() => splitBlockId("{}"), /no block id/)
  assert.throws(() => splitBlockId("nope"), /not JSON/)
})
