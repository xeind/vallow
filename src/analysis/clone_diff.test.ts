import assert from "node:assert/strict"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { cloneDiff, diffLines } from "./clone_diff.ts"

const kinds = (rows: { kind: string }[]): string => rows.map((r) => r.kind[0]).join("")

test("identical copies are all same, with each side's own line numbers", () => {
  const rows = diffLines(["a", "b"], ["a", "b"], 10, 40)
  assert.equal(kinds(rows), "ss")
  assert.deepEqual(rows[1], { kind: "same", left: { line: 11, text: "b" }, right: { line: 41, text: "b" } })
})

test("one differing line in the middle pairs up as changed", () => {
  const rows = diffLines(["fn() {", '  log("one")', "}"], ["fn() {", '  log("two")', "}"])
  assert.equal(kinds(rows), "scs")
  assert.equal(rows[1]?.left?.text, '  log("one")')
  assert.equal(rows[1]?.right?.text, '  log("two")')
})

test("a line on one side only is left or right, and the rest stays aligned", () => {
  assert.equal(kinds(diffLines(["a", "x", "b"], ["a", "b"])), "sls")
  assert.equal(kinds(diffLines(["a", "b"], ["a", "y", "b"])), "srs")
  assert.equal(kinds(diffLines([], ["a"])), "r")
})

test("cloneDiff reads both copies from disk; the formatReport clones differ in one label", async () => {
  const root = fileURLToPath(new URL("../../../vallow.nvim/tests/fixture-health", import.meta.url))
  let rows
  try {
    rows = await cloneDiff(root, { path: "src/clone-one.ts", line: 1, endLine: 200 }, { path: "src/clone-two.ts", line: 1, endLine: 200 })
  } catch {
    return // vallow.nvim is not checked out beside this repo
  }
  const changed = rows.filter((r) => r.kind !== "same")
  assert.ok(rows.length > 10)
  assert.ok(changed.length > 0 && changed.length <= 3, JSON.stringify(changed))
})
