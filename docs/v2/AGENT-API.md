# Agent API: plan for marks and tui/agent

Owner: agent-api. Status 2026-12-20: the session socket and `vallow session`
commands are built (list, get, findings, navigate, note, mark, rerun).
The agent policy (`src/session/agent.ts`) is built and tested. Waiting on
others: ui wires `vallow mcp` and `runApp`'s `agent` and draws marks; ux makes
the cursor follow `Session.focus` (REQUESTS.md).

## 1. Marks

An agent lights up the rows it is talking about, like `hunk session
highlight`. Marks are visual only. Notes stay the durable record.

**Blocked on core** (REQUESTS.md, `[agent-api → core]`): `Mark`,
`MarkTone`, `Session.marks`, and the `mark-added` and `marks-cleared`
actions. On `run-finished`, the reducer drops marks whose finding is gone.

Once core lands the shape, agent-api adds:

| Piece | Change |
| --- | --- |
| `src/session/protocol.ts` | `{ op: "mark-add"; findingId; tone; label? }`, `{ op: "mark-clear"; findingId? }`, checked by hand like the rest |
| `src/session/server.ts` | `mark-add` checks the finding exists, ids `mark-1`, `mark-2`, …, dispatches `mark-added`; `mark-clear` dispatches `marks-cleared`; `findings --json` returns `marks` |
| `src/cli/index.ts` | `vallow session mark add --finding <id> [--tone info\|warning\|error\|dim] [--label <text>] [--focus]` and `mark clear [--finding <id>]`. `--focus` also sends `navigate` |
| `src/cli/skill.ts` | a Marks section |
| tests | add, replace by id, clear one finding, clear all, a re-run that drops a fixed finding's mark, a bad tone exits 2 |

ui draws the mark: a tone-coloured gutter cell on the row, plus the label in
the detail pane. That is ui's file, so it goes to ui as a request after core
lands the shape.

## 2. tui/agent: snapshot and act on the screen

`tui/agent` gives an app a `yourapp mcp` command. That MCP server has two
tools: `snapshot` returns the screen as text plus the components, and
`act` presses keys or types. Its socket sits in its own per-user
directory, named by PID. rex-pack uses it read-only (`refuseAgentStep`
refuses every step).

### What the agent gets

- **snapshot**: the screen exactly as the user sees it. The session socket
  cannot give that: it returns the data, not the layout, the filter, the
  open overlay or the scroll. Vallow draws its lists by hand, so
  `components` is empty, as in rex-pack. An agent reads `screen`.
- **act**: only keys that change the view, never ones that write files or
  take the terminal. State changes such as focus, notes and marks already
  go through `vallow session`, so the session CLI stays the main write path
  and `act` covers only moving around the screen.

### Policy

`allow(action)` sees the step (`press` with args like `["j"]`), but not
the current mode. One key does different things in different modes:
`enter` opens the editor in `normal` and keeps the filter in `filter`. So
the policy decides per key across **all** modes. It allows a key only when
every command bound to it, in any mode, is on the safe list. It builds
the list from `COMMANDS` in `src/ui/commands.ts`, so a new binding is
refused until someone adds it to the list.

| Allowed (command ids) | Refused, and why |
| --- | --- |
| `panel.*`, `group.*`, `cursor.*`, `preview.*`, `clone.fold`, `help.open`, `help.close`, `filter.clear`, `filter.cancel`, `filter.erase`, `menu.close` | `finding.open`, `menu.open-editor` (enter, o): hand the terminal to `$EDITOR` |
| | `finding.suppress`, `menu.suppress`, `suppress.undo` (s, u): write source files |
| | `finding.copy`, `menu.copy` (y): overwrite the user's clipboard |
| | `app.quit` (q, ctrl+c): close the user's session |
| | `run.rerun` (r), `watch.toggle` (w): use `vallow session rerun` instead, which waits and reports |
| | `filter.keep` (enter): shares its key with `finding.open` |
| | `filter.open` (/), `palette.open` (:): open a text field, and agents may not type |
| | every `type` step: in `normal` mode, typing `s` suppresses |
| | every key while the user types a filter, a `:` command or a comment |

Open choice: allow `type` when the view is in `filter` mode. That needs a
mode getter from ui. Default: refuse, and revisit if agents need to filter.

### Files

| File | Owner | Change |
| --- | --- | --- |
| `src/session/agent.ts` | agent-api | `allowAgentStep(action)` from the table above, and `export const vallowAgent = agentServer({ name: "vallow", allow: allowAgentStep })` |
| `src/session/agent.test.ts` | agent-api | as rex-pack's `agent.test.ts`: `createTestApp` on `vallowApp`, `createAgent` with the policy. The snapshot equals `app.screen()`. Each refused key leaves the store, the screen and the files unchanged, and its command's `run` is never called. `j` and `tab` move the selection |
| `src/ui/app.ts` | ui | pass `agent: vallowAgent` to `runApp` in `runVallow` |
| `src/main.ts` | ui | `if (vallowAgent.serve()) return` before the TUI starts; `serve()` returns true only for `vallow mcp` |
| `src/cli/index.ts`, `skill.ts` | agent-api | `vallow mcp` in the usage text, and an MCP section in the skill |

Each Vallow then has two sockets: the session socket, which holds the
data and the writes, and the tui/agent socket, which holds the screen.
They use the same per-user permission model. Merging them would mean
running tui's undocumented `listenForAgents` protocol on our socket.
Not worth it.

### Order

1. `agent.ts` and its test (agent-api), verified with `createTestApp`, no
   terminal needed.
2. ui wires `runApp` and `main.ts` (a request).
3. Manual check: Vallow in one Rex pane. From another pane, run
   `vallow mcp` through an MCP client: `snapshot` matches `rex capture`,
   `press j` moves the cursor, and `press s` is refused with the file
   unchanged.
