import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { configPath, loadConfig, parseConfig } from "./config.ts"
import { temporaryFolder } from "../testing/temporary_folder.ts"

test("keybindings take a key or a list; bad entries are issues, not errors", () => {
  const { config, issues } = parseConfig(
    JSON.stringify({ keybindings: { "app.quit": "x", "finding.open": ["o", "enter"], "cursor.up": 3, "cursor.down": [""] } }),
  )
  assert.deepEqual(config.keybindings, { "app.quit": ["x"], "finding.open": ["o", "enter"] })
  assert.deepEqual(issues, [
    "keybindings.cursor.up: expected a key or a list of keys",
    "keybindings.cursor.down: expected a key or a list of keys",
  ])
})

test("a file that is not JSON gives the default config and one issue", () => {
  const { config, issues } = parseConfig("{ nope")
  assert.deepEqual(config, { keybindings: {}, motion: "on" })
  assert.equal(issues.length, 1)
})

test("a missing file is the default config without an issue", () => {
  assert.deepEqual(loadConfig("/nonexistent/vallow.json"), { config: { keybindings: {}, motion: "on" }, issues: [] })
})

test("theme is checked against the known names; motion takes on or off", () => {
  const themes = ["terminal", "nightingale", "nord"]
  assert.deepEqual(parseConfig(JSON.stringify({ theme: "nord", motion: "off" }), { themes }), {
    config: { keybindings: {}, theme: "nord", motion: "off" },
    issues: [],
  })
  assert.deepEqual(parseConfig(JSON.stringify({ theme: "sepia", motion: "slow" }), { themes }), {
    config: { keybindings: {}, motion: "on" },
    issues: ['theme: unknown theme "sepia"; one of terminal, nightingale, nord', 'motion: expected "on" or "off"'],
  })
})

test("loadConfig reads the file and names it in issues", () => {
  const path = join(temporaryFolder("vallow-config-"), "config.json")
  writeFileSync(path, JSON.stringify({ keybindings: { "app.quit": ["x"], bad: {} } }))
  const { config, issues } = loadConfig(path)
  assert.deepEqual(config.keybindings, { "app.quit": ["x"] })
  assert.deepEqual(issues, [`${path}: keybindings.bad: expected a key or a list of keys`])
})

test("configPath: VALLOW_CONFIG, then XDG_CONFIG_HOME, then ~/.config", () => {
  assert.equal(configPath({ VALLOW_CONFIG: "/x.json" }), "/x.json")
  assert.equal(configPath({ XDG_CONFIG_HOME: "/xdg" }), "/xdg/vallow/config.json")
  assert.match(configPath({}), /\.config\/vallow\/config\.json$/)
})
