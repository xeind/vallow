// tui/agent access: `vallow mcp` serves an MCP server whose `snapshot` reads
// the running Vallow's screen and whose `act` presses keys in it. Agents may
// only move around the view. State changes (focus, notes, marks, re-runs) go
// through `vallow session`, and keys that write files, take the terminal,
// touch the clipboard or quit are refused.
import { agentServer, type AgentAction } from "tui/agent"
import type { Command } from "../ui/commands.ts"

/** Commands that change only the view. Any command not listed here is refused. */
export const AGENT_SAFE_COMMANDS: readonly string[] = [
  "panel.next",
  "panel.previous",
  "panel.dead-code",
  "panel.dupes",
  "panel.health",
  "group.next",
  "group.previous",
  "cursor.down",
  "cursor.up",
  "cursor.half-page-down",
  "cursor.half-page-up",
  "cursor.first",
  "cursor.last",
  "preview.down",
  "preview.up",
  "clone.fold",
  "menu.open",
  "menu.close",
  "filter.open",
  "filter.clear",
  "filter.keep",
  "filter.cancel",
  "filter.erase",
  "help.open",
  "help.close",
]

/**
 * Decides each agent step against the command table in effect (after user
 * keybindings). The policy cannot see the current mode, so a key passes
 * only when a safe command binds it and no other command does, in any mode:
 * `enter` keeps the filter but also opens the editor, so it is refused.
 * Steps other than a key press on the app itself, including `type`, are refused.
 */
export function agentPolicy(commands: readonly Command[]): (action: AgentAction) => boolean {
  const safe: string[] = []
  const unsafe: string[] = []
  for (const c of commands) {
    for (const k of c.keys) (AGENT_SAFE_COMMANDS.includes(c.id) ? safe : unsafe).push(k)
  }
  return (action) =>
    action.ref === "" &&
    action.action === "press" &&
    action.args.length > 0 &&
    action.args.every((k) => safe.includes(k) && !unsafe.includes(k))
}

/** The `agent` option for runApp: agents in `vallow mcp` reach this app under the policy. */
export function vallowAgent(commands: readonly Command[]): ReturnType<typeof agentServer> {
  return agentServer({ name: "vallow", allow: agentPolicy(commands) })
}

/** `vallow mcp`: serves the MCP server and returns true; false for every other command. */
export function serveAgentMcp(): boolean {
  return agentServer({ name: "vallow", allow: () => false }).serve()
}
