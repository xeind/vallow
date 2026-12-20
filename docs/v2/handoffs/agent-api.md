# agent-api handoff (2026-12-20)

Owns `src/session/`, `src/cli/`, `skills/vallow-review/`. Plan: docs/v2/AGENT-API.md; brief: docs/v2/briefs/wave2-usecases.md §2.

**Finished** (committed 0f8861e, ccc2a83, 44d6981; /tmp/vallow-commit-agent-api.txt is stale, already landed as 44d6981):
- Session socket + `vallow session list|get|findings [--introduced]|navigate|note|mark|compare|delegate|rerun [--delegation]`, `vallow skill show`.
- Branch review in get/findings (audit, introduced); clone compare via core's cloneDiff.
- Delegation: `SessionServer.delegate` opens pi (rex split right/below, or rex run window by Vallow's size); `rerun --delegation` settles it. Fake-agent test in src/session/delegation.test.ts.
- Live pi run on /tmp/vallow-live-cd4y (fixture-health copy): `p` on useA → pi removed `export`, left a note, rerun settled fixed ($0.05).
- tui/agent policy in src/session/agent.ts (`vallowAgent`, `serveAgentMcp`, safe/refused lists), tested.

**In progress:** nothing half-written. New placement (right/below/window) is unit-tested, not tried live (needs a paid pi run, ask first).

**Next 3 steps**
1. When ui adds the `mcp` branch: add `vallow mcp` to USAGE in src/cli/index.ts and an MCP section to src/cli/skill.ts; manual check in Rex (snapshot = rex capture, `press j` moves, `press s` refused).
2. When ux adds `Command.agent`: make agentPolicy read it, delete AGENT_SAFE_COMMANDS/AGENT_REFUSED_COMMANDS.
3. Ask approval, then one live pi run to check the new placement in a wide and a narrow pane.

**Open requests (docs/v2/REQUESTS.md)**
- [agent-api → ui] reopen line 12: `vallow mcp` branch in src/main.ts + `agent: vallowAgent(bound.commands)` on runApp (marked DONE but absent).
- [agent-api → ux] required `agent: "safe" | { refused: string }` on Command.
- Marks drawing: covered by be19226 (checked 2026-12-20, marked DONE).

**Traps:** the `vallow` on PATH is Go v1 (~/.go/bin). Under `node --test`, argv[1] is the test file, so pass `command` to startSessionServer. ui edits often break verify mid-edit; never touch src/ui.
