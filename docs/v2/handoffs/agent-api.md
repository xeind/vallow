# agent-api handoff (2026-12-21)

Owns `src/session/`, `src/cli/`, `skills/vallow-review/`. Plan: docs/v2/AGENT-API.md; current brief: docs/v2/briefs/wave3-comments.md (loop step 2 and 3).

**Finished:**
- Session socket + `vallow session list|get|findings|navigate|note add|list|rm|reply|resolve|reopen|mark|compare|delegate|rerun`, `vallow skill show`.
- Wave 3 Step 0 (merged 62790df): degraded `rerun --delegation` errors, agentPolicy reads `Command.agent`, EPIPE exits 0. B2 was not a fault (`rex run -s <block>` works).
- Wave 3 loop, agent side: `note list --author user --open`, `note reply|resolve|reopen` (replies hang off the thread root), `get` counts `openComments`. src/session/panes.ts: `listAgentPanes`, `sendComments`, `commentsPrompt`; `SessionServer.agents = { list, send, prompt }` for ux's `Ctx.agents`. Skill text tells agents to read open user comments first and answer in the thread.
- Live check of `listAgentPanes` in Rex: 8 agent panes (7 pi, 1 agy) in 0.93 s.
- Review 3 (merged 4f754fb, then this round): send refuses a pane with a draft or no readable input line (D5); panes carry cwd, state, title, input (D2); `note list` is one entry per thread with `replies` (D6); plain `vallow` in prompts when PATH's vallow is this build (P11); `agentName` on agent notes from `--agent` or the caller's Rex pane (P12); `--help` per subcommand (P14); rex is run as `$REX_BIN_DIR/rex`, skipping the user's zsh wrapper (list of 8 panes: 1.65 s → 0.3–0.5 s under load).

**In progress:** nothing half-written.

**Next steps**
1. When ui wires `ctx.agents = server.agents` and ux builds `A`: send to a real agy/pi pane once and read it with rex capture (needs approval: it types into another session's pane).
2. When ui adds the `mcp` branch: add `vallow mcp` to USAGE and an MCP section to src/cli/skill.ts.
3. Ask approval, then one live pi run to check the delegate placement in a wide and a narrow pane.

**Traps:** the `vallow` on PATH is Go v1 (~/.go/bin). Under `node --test`, argv[1] is the test file, so pass `command` to startSessionServer. Prompts sent with `rex block send` must be one line: a newline submits early. Rex's default block label is "shell".
